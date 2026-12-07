// SPDX-License-Identifier: AGPL-3.0-or-later
// Thin adapter bridging SyncForge CRDT collections with aeo_geo's public HTTP crawl & watch interfaces.

import fs from 'node:fs';
import path from 'node:path';

export class AeoGeoAdapterError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AeoGeoAdapterError';
  }
}

export function loadJsonFixtures(fixturePath) {
  const abs = path.resolve(fixturePath);
  if (!fs.existsSync(abs)) {
    throw new AeoGeoAdapterError(`Fixture file not found: ${abs}. Pass --fixture <path> or run from repo root.`);
  }
  const parsed = JSON.parse(fs.readFileSync(abs, 'utf-8'));
  if (!Array.isArray(parsed)) {
    throw new AeoGeoAdapterError(`Fixture file ${abs} must contain a JSON array.`);
  }
  return parsed;
}

export function validateWatchSnapshot(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return { ok: false, reason: 'watch entry must be an object' };
  }
  if (typeof entry.sha256 !== 'string' || !entry.sha256.trim()) {
    return { ok: false, reason: 'missing or empty sha256 digest' };
  }
  if (!['ok', 'error'].includes(entry.status)) {
    return { ok: false, reason: 'status must be "ok" or "error"' };
  }
  return { ok: true, reason: '' };
}

export async function fetchCrawledPage(baseUrl, url, timeoutMs = 3000) {
  if (!String(baseUrl || '').trim() || !String(url || '').trim()) {
    throw new AeoGeoAdapterError('baseUrl and url must be non-empty strings');
  }
  const endpoint = `${String(baseUrl).replace(/\/+$/, '')}/api/crawl-site`;
  let resp;
  try {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'SCRAPE', url }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new AeoGeoAdapterError(`POST ${endpoint} failed or timed out: ${err.message}`);
  }
  if (!resp.ok) {
    throw new AeoGeoAdapterError(`POST ${endpoint} returned HTTP ${resp.status}`);
  }
  let data;
  try {
    data = await resp.json();
  } catch (err) {
    throw new AeoGeoAdapterError(`Invalid JSON from ${endpoint}: ${err.message}`);
  }
  if (!data || typeof data.markdown !== 'string' || !data.markdown.trim()) {
    throw new AeoGeoAdapterError('Malformed /api/crawl-site response: missing markdown');
  }
  return data;
}

export async function crawlAndSyncPages({
  db,
  baseUrl,
  pages,
  docCollection = 'aeo_documents',
  watchCollection = 'aeo_watch_snapshots',
  timeoutMs = 3000,
  strict = false,
}) {
  if (!db || typeof db.collection !== 'function') {
    throw new AeoGeoAdapterError('SyncForge db instance with collection() is required');
  }
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new AeoGeoAdapterError('pages must be a non-empty array of crawl targets');
  }
  const docs = db.collection(docCollection);
  const watches = db.collection(watchCollection);
  let synced = 0;
  const failed = [];

  for (const page of pages) {
    if (!page || typeof page.docId !== 'string' || !page.url) {
      if (strict) throw new AeoGeoAdapterError('Malformed page entry missing docId or url');
      failed.push({ id: page?.docId || 'unknown', error: 'Malformed page entry missing docId or url' });
      continue;
    }
    const watchCheck = page.watchEntry ? validateWatchSnapshot(page.watchEntry) : { ok: true, reason: '' };
    const stale = !watchCheck.ok || page.watchEntry?.status === 'error';
    if (page.watchEntry) {
      await watches.set(page.docId, { id: page.docId, ...page.watchEntry, valid: watchCheck.ok, stale });
    }
    try {
      const crawled = await fetchCrawledPage(baseUrl, page.url, timeoutMs);
      await docs.set(page.docId, {
        id: page.docId,
        url: page.url,
        title: String(crawled.metadata?.title || page.title || ''),
        markdown: crawled.markdown,
        country: String(crawled.metadata?.country || page.metadata?.country || ''),
        checkedOn: String(crawled.metadata?.checkedOn || page.metadata?.checkedOn || ''),
        stale,
      });
      synced++;
    } catch (err) {
      if (strict) throw err;
      failed.push({ id: page.docId, error: err.message });
    }
  }
  return { synced, failed };
}

function rankDocs(docs, queryText, fields, k) {
  const tokens = String(queryText || '').toLowerCase().split(/[^a-z0-9-]+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) return [];
  return docs
    .map((doc) => {
      const hay = fields.map((f) => String(doc[f] || '')).join(' ').toLowerCase();
      let hits = 0;
      for (const t of tokens) if (hay.includes(t)) hits++;
      return { id: doc.id, hits };
    })
    .filter((row) => row.hits > 0)
    .sort((a, b) => b.hits - a.hits || String(a.id).localeCompare(String(b.id)))
    .slice(0, k);
}

export async function evaluateSyncedRetrieval(db, queries, k = 3, docCollection = 'aeo_documents') {
  if (!Array.isArray(queries) || queries.length === 0) {
    throw new AeoGeoAdapterError('queries must be a non-empty array');
  }
  if (!Number.isInteger(k) || k < 1) {
    throw new AeoGeoAdapterError('k must be a positive integer');
  }
  const allDocs = await db.collection(docCollection).getAll();
  let baseRecallSum = 0;
  let syncRecallSum = 0;
  let baseMrrSum = 0;
  let syncMrrSum = 0;

  for (const q of queries) {
    const expected = new Set(q.expectedDocIds || []);
    const baseTop = rankDocs(allDocs, q.query, ['title'], k);
    const syncTop = rankDocs(allDocs, q.query, ['title', 'markdown', 'country'], k);
    const baseMatched = baseTop.filter((r) => expected.has(r.id));
    const syncMatched = syncTop.filter((r) => expected.has(r.id));
    if (expected.size > 0) {
      baseRecallSum += baseMatched.length / expected.size;
      syncRecallSum += syncMatched.length / expected.size;
    }
    const baseRank = baseTop.findIndex((r) => expected.has(r.id));
    const syncRank = syncTop.findIndex((r) => expected.has(r.id));
    if (baseRank >= 0) baseMrrSum += 1 / (baseRank + 1);
    if (syncRank >= 0) syncMrrSum += 1 / (syncRank + 1);
  }
  const n = queries.length;
  return {
    queryCount: n,
    k,
    baselineRecallAtK: Number((baseRecallSum / n).toFixed(4)),
    syncedRecallAtK: Number((syncRecallSum / n).toFixed(4)),
    baselineMrr: Number((baseMrrSum / n).toFixed(4)),
    syncedMrr: Number((syncMrrSum / n).toFixed(4)),
  };
}

export async function replicateCollectionState({ sourceDb, targetDb }) {
  const snapshot = await sourceDb.exportData();
  await targetDb.importData(snapshot);
  return targetDb;
}
