// SPDX-License-Identifier: AGPL-3.0-or-later
// Subprocess bridge combining SyncForge CRDT collections with database-operations-sentinel preflight CLI.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function buildSentinelAdapter(options = {}) {
  const cliCommand = options.cliCommand || 'python3';
  const argsPrefix = Array.isArray(options.argsPrefix) ? [...options.argsPrefix] : ['-m', 'sentinel.promise_preflight'];
  const timeoutMs = Number.isFinite(options.timeoutMs) ? Number(options.timeoutMs) : 10000;
  const env = { ...process.env };
  if (options.sentinelDir) {
    const resolved = path.resolve(options.sentinelDir);
    env.PYTHONPATH = env.PYTHONPATH ? `${resolved}${path.delimiter}${env.PYTHONPATH}` : resolved;
  }

  return {
    evaluateManifest(manifest) {
      if (!manifest || typeof manifest !== 'object') throw new TypeError('Manifest must be an object');
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-sentinel-'));
      const manifestPath = path.join(tmpDir, 'manifest.json');
      try {
        fs.writeFileSync(manifestPath, JSON.stringify(manifest), 'utf-8');
        let stdout = '';
        let exitStatus = 0;
        try {
          stdout = execFileSync(cliCommand, [...argsPrefix, '--manifest', manifestPath], {
            env, encoding: 'utf-8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'],
          });
        } catch (err) {
          // sentinel.promise_preflight exits 2 for policy blocks while emitting structured JSON findings.
          if (err && err.status === 2 && typeof err.stdout === 'string' && err.stdout.trim()) {
            stdout = err.stdout;
            exitStatus = 2;
          } else {
            throw new Error(`database-operations-sentinel CLI failed: ${err?.stderr ? String(err.stderr).trim() : (err?.message || 'unknown error')}`);
          }
        }
        let parsed;
        try {
          parsed = JSON.parse(stdout);
        } catch (err) {
          throw new SyntaxError(`database-operations-sentinel returned invalid JSON: ${err.message}`);
        }
        if (typeof parsed?.ready !== 'boolean') throw new Error('database-operations-sentinel JSON missing boolean ready field');
        return { ...parsed, exit_code: Number.isInteger(parsed.exit_code) ? parsed.exit_code : exitStatus };
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    },
  };
}

export async function gatePendingPromises({
  db, sentinel,
  requestCollection = 'promise_requests',
  approvedCollection = 'governed_promises',
  blockedCollection = 'quarantined_promises',
}) {
  const requests = db.collection(requestCollection);
  const approved = db.collection(approvedCollection);
  const blocked = db.collection(blockedCollection);
  const pending = (await requests.getAll())
    .filter((doc) => doc && doc.status === 'pending')
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  const approvedEvents = [];
  const blockedEvents = [];
  const failed = [];
  for (const doc of pending) {
    const promiseId = typeof doc.promise_id === 'string' ? doc.promise_id.trim() : '';
    const engine = typeof doc.engine === 'string' ? doc.engine.trim() : '';
    if (!promiseId || !engine) {
      failed.push({ id: doc.id, error: 'Malformed manifest: promise_id and engine must be non-empty strings' });
      continue;
    }
    try {
      const res = sentinel.evaluateManifest(doc);
      const record = {
        id: doc.id, promiseId: res.promise_id || promiseId, ready: Boolean(res.ready),
        exitCode: Number(res.exit_code ?? (res.ready ? 0 : 2)),
        checksPassed: Number(res.checks_passed || 0), checksTotal: Number(res.checks_total || 0),
        findings: Array.isArray(res.findings) ? res.findings : [],
      };
      if (record.ready && record.exitCode === 0) {
        await approved.set(doc.id, record);
        await requests.set(doc.id, { ...doc, status: 'approved' });
        approvedEvents.push(record);
      } else {
        await blocked.set(doc.id, record);
        await requests.set(doc.id, { ...doc, status: 'blocked' });
        blockedEvents.push(record);
      }
    } catch (err) {
      failed.push({ id: doc.id, error: err.message });
    }
  }
  return {
    evaluated: approvedEvents.length + blockedEvents.length,
    approved: approvedEvents.length,
    blocked: blockedEvents.length,
    failed,
    decisions: [...approvedEvents, ...blockedEvents],
  };
}

export async function replicateGovernanceState({ sourceDb, targetDb }) {
  await targetDb.importData(await sourceDb.exportData());
  return targetDb;
}
