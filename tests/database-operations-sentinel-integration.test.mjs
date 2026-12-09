// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_PATH = path.join(REPO_ROOT, 'integrations', 'database-operations-sentinel', 'fixtures', 'manifests.json');

function writeMockSentinelCli(tmpDir, mode = 'ok') {
  const scriptPath = path.join(tmpDir, 'mock_sentinel_cli.mjs');
  const code = `import fs from 'node:fs';
const args = process.argv.slice(2);
if ('${mode}' === 'error') { process.stderr.write('policy engine unavailable'); process.exit(1); }
if ('${mode}' === 'malformed') { process.stdout.write('{not-json'); process.exit(0); }
const m = JSON.parse(fs.readFileSync(args[args.indexOf('--manifest') + 1], 'utf-8'));
const findings = [];
if (m.country === 'de' && !String(m.region || '').startsWith('eu-')) findings.push({ control_id: 'country_pack_governance', reason: 'Outside EU residency', remediation: 'Use eu-* region' });
if (m.environment === 'prod' && !m.fencing_enabled) findings.push({ control_id: 'prod_ha_quorum', reason: 'Fencing disabled', remediation: 'Enable fencing_enabled' });
for (const [k, v] of Object.entries(m.labels || {})) {
  if (/token|secret/i.test(k) || /sk_live_/.test(String(v))) findings.push({ control_id: 'secret_hygiene', reason: 'Inline secret redacted', remediation: 'Move to secret manager' });
}
const ready = findings.length === 0;
const exitCode = ready ? 0 : 2;
process.stdout.write(JSON.stringify({ promise_id: m.promise_id, ready, exit_code: exitCode, checks_total: 6, checks_passed: 6 - findings.length, findings }));
process.exit(exitCode);`;
  fs.writeFileSync(scriptPath, code, 'utf-8');
  return scriptPath;
}

async function withMockEnv(mode, fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-sentinel-'));
  try {
    const mockCli = writeMockSentinelCli(tmpDir, mode);
    const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
    const mod = await import(path.join(REPO_ROOT, 'integrations', 'database-operations-sentinel', 'adapter.mjs'));
    const sentinel = mod.buildSentinelAdapter({ cliCommand: process.execPath, argsPrefix: [mockCli] });
    return await fn({ SyncForge, sentinel, mockCli, ...mod });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

describe('SyncForge + database-operations-sentinel integration', () => {
  test('integration_end_to_end_fixture_eval_and_crdt_replication', async () => {
    await withMockEnv('ok', async ({ SyncForge, sentinel, gatePendingPromises, replicateGovernanceState }) => {
      const fixtures = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf-8'));
      const peerA = new SyncForge({ dbName: 'sent-a', peerId: 'peer-a' });
      const peerB = new SyncForge({ dbName: 'sent-b', peerId: 'peer-b' });
      for (const m of fixtures) await peerA.collection('promise_requests').set(m.id, m);
      const res = await gatePendingPromises({ db: peerA, sentinel });
      assert.equal(res.evaluated, 5);
      assert.equal(res.approved, 3);
      assert.equal(res.blocked, 2);
      assert.equal(res.failed.length, 0);
      await replicateGovernanceState({ sourceDb: peerA, targetDb: peerB });
      const blocked = await peerB.collection('quarantined_promises').get('de-pg-bad-region-04');
      assert.equal(blocked.ready, false);
      assert.equal(blocked.exitCode, 2);
      assert.ok(blocked.findings.some((f) => f.control_id === 'country_pack_governance'));
    });
  });

  test('integration_example_script_executes_cleanly', async () => {
    await withMockEnv('ok', async ({ mockCli }) => {
      const examplePath = path.join(REPO_ROOT, 'integrations', 'database-operations-sentinel', 'example.mjs');
      const stdout = execFileSync(process.execPath, [examplePath, '--cli-cmd', process.execPath, '--cli-arg', mockCli], {
        cwd: REPO_ROOT, encoding: 'utf-8',
      });
      const out = JSON.parse(stdout);
      assert.equal(out.evaluated, 5);
      assert.equal(out.approved, 3);
      assert.equal(out.blocked, 2);
      assert.equal(out.peerBConverged, true);
    });
  });

  test('integration_empty_promise_collection_returns_zero', async () => {
    await withMockEnv('ok', async ({ SyncForge, sentinel, gatePendingPromises }) => {
      const db = new SyncForge({ dbName: 'sent-empty', peerId: 'p1' });
      const res = await gatePendingPromises({ db, sentinel });
      assert.equal(res.evaluated, 0);
      assert.deepEqual(res.decisions, []);
    });
  });

  test('integration_rejects_malformed_manifest_before_spawn', async () => {
    await withMockEnv('ok', async ({ SyncForge, sentinel, gatePendingPromises }) => {
      const db = new SyncForge({ dbName: 'sent-bad', peerId: 'p2' });
      await db.collection('promise_requests').set('bad-1', { id: 'bad-1', promise_id: '', engine: 'postgresql', status: 'pending' });
      const res = await gatePendingPromises({ db, sentinel });
      assert.equal(res.evaluated, 0);
      assert.equal(res.failed.length, 1);
      assert.match(res.failed[0].error, /Malformed manifest/i);
    });
  });

  test('integration_handles_cli_nonzero_error_without_leaking_decisions', async () => {
    await withMockEnv('error', async ({ SyncForge, sentinel, gatePendingPromises }) => {
      const db = new SyncForge({ dbName: 'sent-err', peerId: 'p3' });
      await db.collection('promise_requests').set('p-err', { id: 'p-err', promise_id: 'pg-err', engine: 'postgresql', status: 'pending' });
      const res = await gatePendingPromises({ db, sentinel });
      assert.equal(res.evaluated, 0);
      assert.equal(res.failed.length, 1);
      assert.equal(await db.collection('governed_promises').get('p-err'), null);
      assert.equal(await db.collection('quarantined_promises').get('p-err'), null);
    });
  });

  test('integration_rejects_malformed_json_from_cli', async () => {
    await withMockEnv('malformed', async ({ SyncForge, sentinel, gatePendingPromises }) => {
      const db = new SyncForge({ dbName: 'sent-json', peerId: 'p4' });
      await db.collection('promise_requests').set('p-json', { id: 'p-json', promise_id: 'pg-json', engine: 'postgresql', status: 'pending' });
      const res = await gatePendingPromises({ db, sentinel });
      assert.equal(res.evaluated, 0);
      assert.equal(res.failed.length, 1);
      assert.match(res.failed[0].error, /JSON/i);
    });
  });

  test('integration_invariant_idempotent_rerun_and_commutative_crdt_merge', async () => {
    await withMockEnv('ok', async ({ SyncForge, sentinel, gatePendingPromises, replicateGovernanceState }) => {
      const fixtures = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf-8'));
      const peer1 = new SyncForge({ dbName: 'idem-1', peerId: 'c1' });
      const peer2 = new SyncForge({ dbName: 'idem-2', peerId: 'c2' });
      await peer1.collection('promise_requests').set(fixtures[0].id, fixtures[0]);
      await peer2.collection('promise_requests').set(fixtures[3].id, fixtures[3]);
      assert.equal((await gatePendingPromises({ db: peer1, sentinel })).approved, 1);
      assert.equal((await gatePendingPromises({ db: peer1, sentinel })).evaluated, 0);
      await gatePendingPromises({ db: peer2, sentinel });
      await replicateGovernanceState({ sourceDb: peer1, targetDb: peer2 });
      await replicateGovernanceState({ sourceDb: peer2, targetDb: peer1 });
      assert.deepEqual(await peer1.collection('governed_promises').get(fixtures[0].id), await peer2.collection('governed_promises').get(fixtures[0].id));
      assert.deepEqual(await peer1.collection('quarantined_promises').get(fixtures[3].id), await peer2.collection('quarantined_promises').get(fixtures[3].id));
    });
  });
});
