// SPDX-License-Identifier: AGPL-3.0-or-later
// Thin adapter bridging SyncForge CRDT collections with pulsenet public HTTP/JSON contracts.

import fs from 'node:fs';
import path from 'node:path';

export class PulseNetAdapterError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PulseNetAdapterError';
  }
}

function isNonNegativeFinite(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function validateCountMap(mapping, name) {
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) {
    return `${name} must be a plain object`;
  }
  for (const [k, v] of Object.entries(mapping)) {
    if (!k) return `${name} keys must be non-empty strings`;
    if (!isNonNegativeFinite(v)) return `${name}.${k} must be a non-negative finite number`;
  }
  return '';
}

export function validatePulseNetPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: 'payload must be an object' };
  }
  if (typeof raw.appId !== 'string' || !raw.appId.trim()) {
    return { ok: false, reason: 'missing or empty appId' };
  }
  if (!raw.period || typeof raw.period !== 'object') {
    return { ok: false, reason: 'missing period object' };
  }
  const { start, end } = raw.period;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
    return { ok: false, reason: 'period.end must be >= period.start >= 0' };
  }
  for (const field of ['pageViews', 'events']) {
    const err = validateCountMap(raw[field], field);
    if (err) return { ok: false, reason: err };
  }
  if (!raw.sessions || typeof raw.sessions !== 'object' || !isNonNegativeFinite(raw.sessions.count)) {
    return { ok: false, reason: 'sessions.count must be a non-negative finite number' };
  }
  return { ok: true, reason: '' };
}

export function payloadKey(payload) {
  return `${payload.appId.trim()}:${payload.period.start}:${payload.period.end}`;
}

export function sumValues(mapping) {
  return Object.values(mapping).reduce((acc, v) => acc + Number(v), 0);
}

export function loadPulseNetFixtures(fixturePath) {
  const abs = path.resolve(fixturePath);
  if (!fs.existsSync(abs)) {
    throw new PulseNetAdapterError(`Fixture file not found: ${abs}`);
  }
  const parsed = JSON.parse(fs.readFileSync(abs, 'utf-8'));
  if (!Array.isArray(parsed)) {
    throw new PulseNetAdapterError('Fixture file must contain a JSON array');
  }
  return parsed;
}

export async function fetchPulseNetStats(baseUrl, appId, timeoutMs = 3000) {
  if (!String(baseUrl || '').trim() || !String(appId || '').trim()) {
    throw new PulseNetAdapterError('baseUrl and appId must be non-empty');
  }
  const url = `${String(baseUrl).replace(/\/+$/, '')}/api/stats?appId=${encodeURIComponent(String(appId).trim())}`;
  let resp;
  try {
    resp = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new PulseNetAdapterError(`GET ${url} failed: ${err.message}`);
  }
  if (!resp.ok) {
    throw new PulseNetAdapterError(`GET ${url} returned HTTP ${resp.status}`);
  }
  let data;
  try {
    data = await resp.json();
  } catch (err) {
    throw new PulseNetAdapterError(`Invalid JSON from ${url}: ${err.message}`);
  }
  if (!data || typeof data !== 'object' || !data.appId) {
    throw new PulseNetAdapterError('Malformed /api/stats response missing appId');
  }
  return data;
}

export async function pushTelemetrySummary(baseUrl, payload, timeoutMs = 3000) {
  const check = validatePulseNetPayload(payload);
  if (!check.ok) {
    throw new PulseNetAdapterError(`Invalid PulseNetPayload: ${check.reason}`);
  }
  const url = `${String(baseUrl).replace(/\/+$/, '')}/api/collect`;
  let resp;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new PulseNetAdapterError(`POST ${url} failed: ${err.message}`);
  }
  if (resp.status !== 200 && resp.status !== 202) {
    throw new PulseNetAdapterError(`POST ${url} returned HTTP ${resp.status}`);
  }
  return resp.status;
}

export async function syncTelemetryBatch({
  db,
  payloads,
  telemetryCollection = 'pulsenet_telemetry',
  quarantineCollection = 'pulsenet_quarantine',
}) {
  if (!db) throw new PulseNetAdapterError('db is required');
  if (!Array.isArray(payloads)) throw new PulseNetAdapterError('payloads must be an array');

  const telemetry = db.collection(telemetryCollection);
  const quarantine = db.collection(quarantineCollection);
  const seen = new Set();
  let rowsSynced = 0;
  let rowsQuarantined = 0;
  let duplicateSkipped = 0;

  for (let i = 0; i < payloads.length; i += 1) {
    const raw = payloads[i];
    const check = validatePulseNetPayload(raw);
    if (!check.ok) {
      rowsQuarantined += 1;
      await quarantine.set(`bad:${i}`, { id: `bad:${i}`, index: i, reason: check.reason });
      continue;
    }
    const key = payloadKey(raw);
    if (seen.has(key)) {
      duplicateSkipped += 1;
      rowsQuarantined += 1;
      await quarantine.set(`dup:${i}:${key}`, { id: `dup:${i}:${key}`, index: i, reason: `duplicate period: ${key}` });
      continue;
    }
    seen.add(key);
    await telemetry.set(key, {
      id: key,
      appId: raw.appId.trim(),
      periodStart: raw.period.start,
      periodEnd: raw.period.end,
      sessionCount: Number(raw.sessions.count),
      totalPageViews: sumValues(raw.pageViews),
      totalEvents: sumValues(raw.events),
      noiseLevel: Number(raw.noiseLevel || 0),
    });
    rowsSynced += 1;
  }

  return {
    rowsIn: payloads.length,
    rowsSynced,
    rowsQuarantined,
    duplicateSkipped,
  };
}

export async function replicateTelemetryState({ sourceDb, targetDb }) {
  const snapshot = await sourceDb.exportData();
  await targetDb.importData(snapshot);
  return targetDb;
}
