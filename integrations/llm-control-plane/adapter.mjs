// SPDX-License-Identifier: AGPL-3.0-or-later
// Thin bridge combining SyncForge CRDT collections with llm-control-plane's public CLI interface.

import { execFileSync } from 'node:child_process';
import path from 'node:path';

export function buildAdapter(options = {}) {
  const cliCommand = options.cliCommand || 'python3';
  const argsPrefix = Array.isArray(options.argsPrefix)
    ? [...options.argsPrefix]
    : ['-m', 'llm_control_plane.cli'];
  const env = { ...process.env };
  if (options.controlPlaneDir) {
    const resolved = path.resolve(options.controlPlaneDir);
    env.PYTHONPATH = env.PYTHONPATH ? `${resolved}${path.delimiter}${env.PYTHONPATH}` : resolved;
  }

  return {
    route(prompt, modelAlias = 'smart') {
      const stdout = execFileSync(
        cliCommand,
        [...argsPrefix, 'route', '--prompt', String(prompt), '--model-alias', String(modelAlias)],
        { env, encoding: 'utf-8' }
      );
      try {
        return JSON.parse(stdout);
      } catch (err) {
        throw new SyntaxError(`llm-control-plane returned invalid JSON: ${err.message}`);
      }
    },
    health() {
      const stdout = execFileSync(cliCommand, [...argsPrefix, 'health'], {
        env,
        encoding: 'utf-8',
      });
      return JSON.parse(stdout);
    },
  };
}

export async function dispatchPendingTasks({
  db,
  controlPlane,
  taskCollection = 'llm_tasks',
  auditCollection = 'llm_audit_events',
}) {
  const tasks = db.collection(taskCollection);
  const audits = db.collection(auditCollection);
  const allDocs = await tasks.getAll();
  const pending = allDocs
    .filter((doc) => doc && doc.status === 'pending')
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  const auditEvents = [];
  const failed = [];

  for (const task of pending) {
    const prompt = typeof task.prompt === 'string' ? task.prompt.trim() : '';
    if (!prompt) {
      failed.push({ id: task.id, error: 'Task rejected: empty prompt' });
      continue;
    }

    try {
      const res = controlPlane.route(prompt, task.modelAlias || 'smart');
      const record = {
        id: task.id,
        taskId: task.id,
        provider: res.provider,
        model: res.model,
        traceId: res.trace_id,
        costUsd: Number(res.cost_usd || 0),
        latencyMs: Number(res.latency_ms || 0),
        auditSeq: Number(res.audit_seq || 0),
        text: res.text,
      };
      await audits.set(task.id, record);
      await tasks.set(task.id, { ...task, status: 'routed', traceId: res.trace_id });
      auditEvents.push(record);
    } catch (err) {
      failed.push({ id: task.id, error: err.message });
    }
  }

  return {
    processed: auditEvents.length,
    failed,
    auditEvents,
  };
}

export async function replicateCollectionState({ sourceDb, targetDb }) {
  const snapshot = await sourceDb.exportData();
  await targetDb.importData(snapshot);
  return targetDb;
}
