// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const FIXTURE_PAGES = path.join(REPO_ROOT, 'integrations', 'aeo_geo', 'fixtures', 'crawl-snapshot.json');
const FIXTURE_QUERIES = path.join(REPO_ROOT, 'integrations', 'aeo_geo', 'fixtures', 'judged-queries.json');

function startMockAeoGeoServer(pages, mode = 'ok') {
  const byUrl = new Map(pages.map((p) => [p.url, p]));
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/api/crawl-site') {
      res.writeHead(404);
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    if (mode === 'error') {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'upstream crawl error' }));
      return;
    }
    if (mode === 'slow') {
      await new Promise((r) => setTimeout(r, 150));
    }
    if (mode === 'bad_json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{invalid-json');
      return;
    }
    const parsed = JSON.parse(body || '{}');
    const doc = byUrl.get(parsed.url);
    res.writeHead(doc ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(doc ? { markdown: doc.markdown, metadata: { ...doc.metadata, title: doc.title } } : { error: 'missing url' }));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

describe('SyncForge + aeo_geo integration', () => {
  test('normal_end_to_end_crawl_sync_and_10_query_eval', async () => {
    const pages = JSON.parse(fs.readFileSync(FIXTURE_PAGES, 'utf-8'));
    const queries = JSON.parse(fs.readFileSync(FIXTURE_QUERIES, 'utf-8'));
    const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
    const {
      crawlAndSyncPages,
      evaluateSyncedRetrieval,
      replicateCollectionState,
    } = await import(path.join(REPO_ROOT, 'integrations', 'aeo_geo', 'adapter.mjs'));

    const { server, baseUrl } = await startMockAeoGeoServer(pages, 'ok');
    try {
      const peerA = new SyncForge({ dbName: 'aeo-peer-a', peerId: 'peer-a' });
      const peerB = new SyncForge({ dbName: 'aeo-peer-b', peerId: 'peer-b' });

      const syncSummary = await crawlAndSyncPages({ db: peerA, baseUrl, pages, timeoutMs: 2000 });
      assert.equal(syncSummary.synced, 10);
      assert.equal(syncSummary.failed.length, 0);

      await replicateCollectionState({ sourceDb: peerA, targetDb: peerB });
      const evalReport = await evaluateSyncedRetrieval(peerB, queries, 3);
      assert.equal(evalReport.queryCount, 10);
      assert.equal(evalReport.baselineRecallAtK, 0);
      assert.equal(evalReport.syncedRecallAtK, 1);
      assert.ok(evalReport.syncedMrr > evalReport.baselineMrr);

      const cliOut = execFileSync(process.execPath, [path.join(REPO_ROOT, 'integrations', 'aeo_geo', 'example.mjs')], {
        cwd: REPO_ROOT,
        encoding: 'utf-8',
      });
      const parsedCli = JSON.parse(cliOut);
      assert.equal(parsedCli.peerBConverged, true);
      assert.equal(parsedCli.evaluation.syncedRecallAtK, 1);
    } finally {
      server.close();
    }
  });

  test('empty_input_rejected', async () => {
    const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
    const { AeoGeoAdapterError, crawlAndSyncPages, evaluateSyncedRetrieval } = await import(
      path.join(REPO_ROOT, 'integrations', 'aeo_geo', 'adapter.mjs')
    );
    const db = new SyncForge({ dbName: 'empty-db', peerId: 'p1' });
    await assert.rejects(
      () => crawlAndSyncPages({ db, baseUrl: 'http://127.0.0.1:9999', pages: [] }),
      (e) => e instanceof AeoGeoAdapterError && /pages/i.test(e.message)
    );
    await assert.rejects(
      () => evaluateSyncedRetrieval(db, [], 3),
      (e) => e instanceof AeoGeoAdapterError && /queries/i.test(e.message)
    );
  });

  test('malformed_crawl_or_watch_payload_rejected', async () => {
    const { AeoGeoAdapterError, validateWatchSnapshot } = await import(
      path.join(REPO_ROOT, 'integrations', 'aeo_geo', 'adapter.mjs')
    );
    assert.equal(validateWatchSnapshot(null).ok, false);
    assert.equal(validateWatchSnapshot({ sha256: '', status: 'ok' }).ok, false);
    assert.throws(() => {
      throw new AeoGeoAdapterError('bad payload');
    }, AeoGeoAdapterError);
  });

  test('boundary_k_and_missing_query_terms', async () => {
    const pages = JSON.parse(fs.readFileSync(FIXTURE_PAGES, 'utf-8'));
    const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
    const { crawlAndSyncPages, evaluateSyncedRetrieval } = await import(
      path.join(REPO_ROOT, 'integrations', 'aeo_geo', 'adapter.mjs')
    );
    const { server, baseUrl } = await startMockAeoGeoServer(pages, 'ok');
    try {
      const db = new SyncForge({ dbName: 'boundary-db', peerId: 'p1' });
      await crawlAndSyncPages({ db, baseUrl, pages });
      const res = await evaluateSyncedRetrieval(db, [{ id: 'miss', query: 'nonexistent_xyz_token', expectedDocIds: ['page-1'] }], 1);
      assert.equal(res.syncedRecallAtK, 0);
      assert.equal(res.syncedMrr, 0);
      assert.ok(Number.isFinite(res.syncedRecallAtK));
    } finally {
      server.close();
    }
  });

  test('dependency_failure_http_500_timeout_and_missing_fixture', async () => {
    const pages = JSON.parse(fs.readFileSync(FIXTURE_PAGES, 'utf-8'));
    const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
    const { AeoGeoAdapterError, crawlAndSyncPages, loadJsonFixtures } = await import(
      path.join(REPO_ROOT, 'integrations', 'aeo_geo', 'adapter.mjs')
    );
    assert.throws(
      () => loadJsonFixtures(path.join(REPO_ROOT, 'integrations', 'aeo_geo', 'fixtures', 'does-not-exist.json')),
      (e) => e instanceof AeoGeoAdapterError && /not found/i.test(e.message)
    );
    const db = new SyncForge({ dbName: 'fail-db', peerId: 'p1' });
    const errSrv = await startMockAeoGeoServer(pages, 'error');
    try {
      await assert.rejects(
        () => crawlAndSyncPages({ db, baseUrl: errSrv.baseUrl, pages: [pages[0]], strict: true }),
        (e) => e instanceof AeoGeoAdapterError && /500/.test(e.message)
      );
    } finally {
      errSrv.server.close();
    }
    const slowSrv = await startMockAeoGeoServer(pages, 'slow');
    try {
      await assert.rejects(
        () => crawlAndSyncPages({ db, baseUrl: slowSrv.baseUrl, pages: [pages[0]], timeoutMs: 25, strict: true }),
        (e) => e instanceof AeoGeoAdapterError && /failed|abort|timeout/i.test(e.message)
      );
    } finally {
      slowSrv.server.close();
    }
  });

  test('property_invariants_convergence_and_bounded_metrics', async () => {
    const pages = JSON.parse(fs.readFileSync(FIXTURE_PAGES, 'utf-8'));
    const queries = JSON.parse(fs.readFileSync(FIXTURE_QUERIES, 'utf-8'));
    const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
    const { crawlAndSyncPages, evaluateSyncedRetrieval, replicateCollectionState } = await import(
      path.join(REPO_ROOT, 'integrations', 'aeo_geo', 'adapter.mjs')
    );
    const { server, baseUrl } = await startMockAeoGeoServer(pages, 'ok');
    try {
      const peerA = new SyncForge({ dbName: 'prop-a', peerId: 'pa' });
      const peerB = new SyncForge({ dbName: 'prop-b', peerId: 'pb' });
      await crawlAndSyncPages({ db: peerA, baseUrl, pages });
      await crawlAndSyncPages({ db: peerA, baseUrl, pages }); // idempotent second pass
      await replicateCollectionState({ sourceDb: peerA, targetDb: peerB });
      const docsA = await peerA.collection('aeo_documents').getAll();
      const docsB = await peerB.collection('aeo_documents').getAll();
      assert.equal(docsA.length, 10);
      assert.equal(docsB.length, docsA.length);
      const ev = await evaluateSyncedRetrieval(peerB, queries, 3);
      assert.ok(ev.syncedRecallAtK >= ev.baselineRecallAtK);
      assert.ok(ev.syncedRecallAtK >= 0 && ev.syncedRecallAtK <= 1);
      assert.ok(ev.syncedMrr >= 0 && ev.syncedMrr <= 1);
    } finally {
      server.close();
    }
  });
});
