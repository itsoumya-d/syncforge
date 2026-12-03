// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function writeMockCliScript(tmpDir, mode = 'ok') {
  const scriptPath = path.join(tmpDir, 'mock_lcp_cli.mjs');
  const code = `
const args = process.argv.slice(2);
const cmd = args[0];
if ('${mode}' === 'fail') {
  process.stderr.write(JSON.stringify({ error: 'upstream provider timeout' }));
  process.exit(1);
}
if ('${mode}' === 'malformed') {
  process.stdout.write('{not-valid-json');
  process.exit(0);
}
if (cmd === 'route') {
  const promptIdx = args.indexOf('--prompt');
  const aliasIdx = args.indexOf('--model-alias');
  const prompt = promptIdx >= 0 ? args[promptIdx + 1] : '';
  const modelAlias = aliasIdx >= 0 ? args[aliasIdx + 1] : 'smart';
  process.stdout.write(JSON.stringify({
    text: 'routed:' + prompt.slice(0, 40),
    provider: 'anthropic',
    model: modelAlias === 'fast' ? 'claude-haiku' : 'claude-sonnet',
    trace_id: 'tr-' + Buffer.from(prompt).toString('hex').slice(0, 10),
    usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
    cost_usd: 0.0004,
    latency_ms: 14.2,
    audit_seq: 1
  }));
  process.exit(0);
}
if (cmd === 'health') {
  process.stdout.write(JSON.stringify({ status: 'healthy', audit_chain_valid: true, audit_events_count: 1 }));
  process.exit(0);
}
process.exit(1);
`;
  fs.writeFileSync(scriptPath, code, 'utf-8');
  return scriptPath;
}

describe('SyncForge + llm-control-plane integration', () => {
  test('integration_end_to_end_cli_and_crdt_replication', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-lcp-'));
    try {
      const mockCli = writeMockCliScript(tmpDir, 'ok');
      const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
      const {
        buildAdapter,
        dispatchPendingTasks,
        replicateCollectionState,
      } = await import(path.join(REPO_ROOT, 'integrations', 'llm-control-plane', 'adapter.mjs'));

      const peerA = new SyncForge({ dbName: 'peer-a', peerId: 'peer-a' });
      const peerB = new SyncForge({ dbName: 'peer-b', peerId: 'peer-b' });

      const tasks = peerA.collection('llm_tasks');
      await tasks.set('task-1', {
        id: 'task-1',
        prompt: 'Summarize Q4 APAC service SLA alerts',
        modelAlias: 'smart',
        status: 'pending',
      });
      await tasks.set('task-2', {
        id: 'task-2',
        prompt: 'Classify telemetry incident severity',
        modelAlias: 'fast',
        status: 'pending',
      });

      const controlPlane = buildAdapter({
        cliCommand: process.execPath,
        argsPrefix: [mockCli],
      });

      const summary = await dispatchPendingTasks({ db: peerA, controlPlane });
      assert.equal(summary.processed, 2);
      assert.equal(summary.failed.length, 0);
      assert.equal(summary.auditEvents.length, 2);

      await replicateCollectionState({ sourceDb: peerA, targetDb: peerB });
      const peerBAudit1 = await peerB.collection('llm_audit_events').get('task-1');
      const peerBAudit2 = await peerB.collection('llm_audit_events').get('task-2');
      assert.equal(peerBAudit1.provider, 'anthropic');
      assert.equal(peerBAudit1.model, 'claude-sonnet');
      assert.equal(peerBAudit2.model, 'claude-haiku');
      assert.ok(peerBAudit1.traceId.startsWith('tr-'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('integration_example_script_executes_cleanly', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-lcp-ex-'));
    try {
      const mockCli = writeMockCliScript(tmpDir, 'ok');
      const examplePath = path.join(REPO_ROOT, 'integrations', 'llm-control-plane', 'example.mjs');
      const stdout = execFileSync(
        process.execPath,
        [examplePath, '--cli-cmd', process.execPath, '--cli-arg', mockCli],
        { cwd: REPO_ROOT, encoding: 'utf-8' }
      );
      const out = JSON.parse(stdout);
      assert.equal(out.processed, 2);
      assert.equal(out.peerBConverged, true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('integration_empty_task_collection_returns_zero', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-lcp-empty-'));
    try {
      const mockCli = writeMockCliScript(tmpDir, 'ok');
      const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
      const { buildAdapter, dispatchPendingTasks } = await import(
        path.join(REPO_ROOT, 'integrations', 'llm-control-plane', 'adapter.mjs')
      );
      const db = new SyncForge({ dbName: 'empty-db', peerId: 'p1' });
      const controlPlane = buildAdapter({ cliCommand: process.execPath, argsPrefix: [mockCli] });
      const res = await dispatchPendingTasks({ db, controlPlane });
      assert.equal(res.processed, 0);
      assert.deepEqual(res.auditEvents, []);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('integration_rejects_empty_prompt_before_spawn', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-lcp-blank-'));
    try {
      const mockCli = writeMockCliScript(tmpDir, 'ok');
      const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
      const { buildAdapter, dispatchPendingTasks } = await import(
        path.join(REPO_ROOT, 'integrations', 'llm-control-plane', 'adapter.mjs')
      );
      const db = new SyncForge({ dbName: 'blank-db', peerId: 'p2' });
      await db.collection('llm_tasks').set('bad-1', { id: 'bad-1', prompt: '   ', modelAlias: 'smart', status: 'pending' });
      const controlPlane = buildAdapter({ cliCommand: process.execPath, argsPrefix: [mockCli] });
      const res = await dispatchPendingTasks({ db, controlPlane });
      assert.equal(res.processed, 0);
      assert.equal(res.failed.length, 1);
      assert.match(res.failed[0].error, /empty prompt/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('integration_handles_cli_nonzero_exit_gracefully', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-lcp-err-'));
    try {
      const mockCli = writeMockCliScript(tmpDir, 'fail');
      const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
      const { buildAdapter, dispatchPendingTasks } = await import(
        path.join(REPO_ROOT, 'integrations', 'llm-control-plane', 'adapter.mjs')
      );
      const db = new SyncForge({ dbName: 'err-db', peerId: 'p3' });
      await db.collection('llm_tasks').set('t-fail', { id: 't-fail', prompt: 'Ping model', modelAlias: 'smart', status: 'pending' });
      const controlPlane = buildAdapter({ cliCommand: process.execPath, argsPrefix: [mockCli] });
      const res = await dispatchPendingTasks({ db, controlPlane });
      assert.equal(res.processed, 0);
      assert.equal(res.failed.length, 1);
      assert.match(res.failed[0].error, /timeout|exit/i);
      assert.equal(await db.collection('llm_audit_events').get('t-fail'), null);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('integration_rejects_malformed_json_from_cli', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-lcp-badjson-'));
    try {
      const mockCli = writeMockCliScript(tmpDir, 'malformed');
      const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
      const { buildAdapter, dispatchPendingTasks } = await import(
        path.join(REPO_ROOT, 'integrations', 'llm-control-plane', 'adapter.mjs')
      );
      const db = new SyncForge({ dbName: 'badjson-db', peerId: 'p4' });
      await db.collection('llm_tasks').set('t-json', { id: 't-json', prompt: 'Hello', modelAlias: 'smart', status: 'pending' });
      const controlPlane = buildAdapter({ cliCommand: process.execPath, argsPrefix: [mockCli] });
      const res = await dispatchPendingTasks({ db, controlPlane });
      assert.equal(res.processed, 0);
      assert.equal(res.failed.length, 1);
      assert.match(res.failed[0].error, /JSON/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('integration_invariant_crdt_merge_is_commutative', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-lcp-comm-'));
    try {
      const mockCli = writeMockCliScript(tmpDir, 'ok');
      const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
      const { buildAdapter, dispatchPendingTasks, replicateCollectionState } = await import(
        path.join(REPO_ROOT, 'integrations', 'llm-control-plane', 'adapter.mjs')
      );
      const peer1 = new SyncForge({ dbName: 'comm-1', peerId: 'c1' });
      const peer2 = new SyncForge({ dbName: 'comm-2', peerId: 'c2' });
      await peer1.collection('llm_tasks').set('a', { id: 'a', prompt: 'Alpha task', modelAlias: 'smart', status: 'pending' });
      await peer2.collection('llm_tasks').set('b', { id: 'b', prompt: 'Beta task', modelAlias: 'fast', status: 'pending' });
      const cp = buildAdapter({ cliCommand: process.execPath, argsPrefix: [mockCli] });
      await dispatchPendingTasks({ db: peer1, controlPlane: cp });
      await dispatchPendingTasks({ db: peer2, controlPlane: cp });

      await replicateCollectionState({ sourceDb: peer1, targetDb: peer2 });
      await replicateCollectionState({ sourceDb: peer2, targetDb: peer1 });

      const p1A = await peer1.collection('llm_audit_events').get('a');
      const p2A = await peer2.collection('llm_audit_events').get('a');
      const p1B = await peer1.collection('llm_audit_events').get('b');
      const p2B = await peer2.collection('llm_audit_events').get('b');
      assert.deepEqual(p1A, p2A);
      assert.deepEqual(p1B, p2B);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
