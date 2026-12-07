#!/usr/bin/env node
// End-to-end example combining SyncForge CRDT collections with aeo_geo crawl & watch outputs.

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SyncForge } from '../../dist/index.mjs';
import {
  loadJsonFixtures,
  crawlAndSyncPages,
  evaluateSyncedRetrieval,
  replicateCollectionState,
} from './adapter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const readArg = (flag) => {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
};

const pages = loadJsonFixtures(readArg('--fixture') || path.join(__dirname, 'fixtures', 'crawl-snapshot.json'));
const queries = loadJsonFixtures(readArg('--queries') || path.join(__dirname, 'fixtures', 'judged-queries.json'));
const externalBaseUrl = readArg('--base-url');

let server = null;
let baseUrl = externalBaseUrl;
if (!baseUrl) {
  const byUrl = new Map(pages.map((p) => [p.url, p]));
  server = http.createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/api/crawl-site') {
      res.writeHead(404);
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const { url } = JSON.parse(body || '{}');
    const doc = byUrl.get(url);
    res.writeHead(doc ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(doc ? { markdown: doc.markdown, metadata: { ...doc.metadata, title: doc.title } } : { error: 'Unknown URL' }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
}

try {
  const peerA = new SyncForge({ dbName: 'aeo-geo-peer-a', peerId: 'peer-a' });
  const peerB = new SyncForge({ dbName: 'aeo-geo-peer-b', peerId: 'peer-b' });
  const syncSummary = await crawlAndSyncPages({ db: peerA, baseUrl, pages, strict: true });
  await replicateCollectionState({ sourceDb: peerA, targetDb: peerB });
  const peerBDocs = await peerB.collection('aeo_documents').getAll();
  const evaluation = await evaluateSyncedRetrieval(peerB, queries, 3);
  process.stdout.write(`${JSON.stringify({ synced: syncSummary.synced, peerBConverged: peerBDocs.length === syncSummary.synced, evaluation })}\n`);
} finally {
  if (server) server.close();
}
