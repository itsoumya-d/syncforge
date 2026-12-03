// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const FIXTURE_PATH = path.join(REPO_ROOT, 'integrations', 'pulsenet', 'fixtures', 'pulsenet-events.json');

describe('SyncForge + pulsenet integration', async () => {
  const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
  const {
    PulseNetAdapterError,
    fetchPulseNetStats,
    loadPulseNetFixtures,
    pushTelemetrySummary,
    replicateTelemetryState,
    syncTelemetryBatch,
    validatePulseNetPayload,
  } = await import(path.join(REPO_ROOT, 'integrations', 'pulsenet', 'adapter.mjs'));

  test('1. Normal case: syncs fixture batch into CRDT collections and converges across peers', async () => {
    const peerA = new SyncForge({ dbName: 'pn-a', peerId: 'peer-a' });
    const peerB = new SyncForge({ dbName: 'pn-b', peerId: 'peer-b' });
    const payloads = loadPulseNetFixtures(FIXTURE_PATH);

    const report = await syncTelemetryBatch({ db: peerA, payloads });
    assert.deepEqual(report, { rowsIn: 10, rowsSynced: 6, rowsQuarantined: 4, duplicateSkipped: 1 });

    await replicateTelemetryState({ sourceDb: peerA, targetDb: peerB });
    const peerBDocs = await peerB.collection('pulsenet_telemetry').getAll();
    const peerBQuarantined = await peerB.collection('pulsenet_quarantine').getAll();
    assert.equal(peerBDocs.length, 6);
    assert.equal(peerBQuarantined.length, 4);
  });

  test('2. Empty input: handles empty array and missing fixture file cleanly', async () => {
    const db = new SyncForge({ dbName: 'pn-empty', peerId: 'peer-empty' });
    const empty = await syncTelemetryBatch({ db, payloads: [] });
    assert.deepEqual(empty, { rowsIn: 0, rowsSynced: 0, rowsQuarantined: 0, duplicateSkipped: 0 });
    assert.throws(() => loadPulseNetFixtures(path.join(REPO_ROOT, 'integrations', 'pulsenet', 'missing.json')), PulseNetAdapterError);
  });

  test('3. Malformed inputs: rejects invalid shape, empty appId, inverted period, and negative metrics', () => {
    for (const bad of [
      null,
      { appId: '', period: { start: 1, end: 2 }, pageViews: {}, events: {}, sessions: { count: 1 } },
      { appId: 'a', period: { start: 10, end: 5 }, pageViews: {}, events: {}, sessions: { count: 1 } },
      { appId: 'a', period: { start: 1, end: 2 }, pageViews: { '/': -1 }, events: {}, sessions: { count: 1 } },
    ]) {
      const check = validatePulseNetPayload(bad);
      assert.equal(check.ok, false);
      assert.ok(check.reason.length > 0);
    }
  });

  test('4. Boundary values: accepts zero-length period and zero sessions', async () => {
    const db = new SyncForge({ dbName: 'pn-bound', peerId: 'peer-bound' });
    const edge = { appId: 'edge-zero', period: { start: 1700000000, end: 1700000000 }, pageViews: {}, events: {}, sessions: { count: 0 }, noiseLevel: 0 };
    assert.deepEqual(validatePulseNetPayload(edge), { ok: true, reason: '' });
    const res = await syncTelemetryBatch({ db, payloads: [edge] });
    assert.equal(res.rowsSynced, 1);
  });

  test('5. HTTP public API roundtrip and failure handling (timeout, HTTP 500, malformed JSON)', async () => {
    const collected = [];
    const server = http.createServer((req, res) => {
      if (req.url === '/api/stats?appId=edge-agents') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ appId: 'edge-agents', totalSessions: 90 }));
      } else if (req.url === '/api/stats?appId=badjson') {
        res.writeHead(200).end('{bad');
      } else if (req.url === '/api/stats?appId=slow') {
        setTimeout(() => { if (!res.destroyed) res.writeHead(200).end('{}'); }, 200);
      } else if (req.method === 'POST' && req.url === '/api/collect') {
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => { collected.push(JSON.parse(body)); res.writeHead(202).end(); });
      } else {
        res.writeHead(500).end();
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const stats = await fetchPulseNetStats(base, 'edge-agents');
      assert.equal(stats.appId, 'edge-agents');
      const status = await pushTelemetrySummary(base, {
        appId: 'edge-agents', period: { start: 1, end: 2 }, pageViews: { '/': 1 }, events: { e: 2 }, sessions: { count: 1 }, noiseLevel: 0,
      });
      assert.equal(status, 202);
      assert.equal(collected.length, 1);

      await assert.rejects(() => fetchPulseNetStats(base, 'boom'), PulseNetAdapterError);
      await assert.rejects(() => fetchPulseNetStats(base, 'badjson'), PulseNetAdapterError);
      await assert.rejects(() => fetchPulseNetStats(base, 'slow', 40), PulseNetAdapterError);
    } finally {
      server.close();
    }
  });

  test('6. Property invariant and runnable example CLI', () => {
    const out = execFileSync(process.execPath, [path.join(REPO_ROOT, 'integrations', 'pulsenet', 'example.mjs')], {
      cwd: REPO_ROOT,
      encoding: 'utf-8',
    });
    const parsed = JSON.parse(out.trim());
    assert.equal(parsed.rowsIn, parsed.rowsSynced + parsed.rowsQuarantined);
    assert.equal(parsed.rowsIn, 10);
    assert.equal(parsed.rowsSynced, 6);
    assert.equal(parsed.peerBConverged, true);
    assert.equal(parsed.collectorStatus, 202);
  });
});
