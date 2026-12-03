#!/usr/bin/env node
// End-to-end example combining SyncForge CRDT collections with llm-control-plane CLI routing.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SyncForge } from '../../dist/index.mjs';
import { buildAdapter, dispatchPendingTasks, replicateCollectionState } from './adapter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);

function readArg(flag) {
  const idx = argv.indexOf(flag);
  return idx >= 0 ? argv[idx + 1] : undefined;
}

const fixturePath = readArg('--fixture') || path.join(__dirname, 'fixtures', 'tasks.json');
const cliCmd = readArg('--cli-cmd');
const cliArg = readArg('--cli-arg');
const controlPlaneDir = readArg('--control-plane-dir') || process.env.LLM_CONTROL_PLANE_DIR;

const tasksFixture = JSON.parse(fs.readFileSync(path.resolve(fixturePath), 'utf-8'));

const peerA = new SyncForge({ dbName: 'example-peer-a', peerId: 'peer-a' });
const peerB = new SyncForge({ dbName: 'example-peer-b', peerId: 'peer-b' });

for (const task of tasksFixture) {
  await peerA.collection('llm_tasks').set(task.id, task);
}

const controlPlane = buildAdapter({
  cliCommand: cliCmd || 'python3',
  argsPrefix: cliArg ? [cliArg] : undefined,
  controlPlaneDir,
});

const result = await dispatchPendingTasks({ db: peerA, controlPlane });
await replicateCollectionState({ sourceDb: peerA, targetDb: peerB });

const peerBAudits = await peerB.collection('llm_audit_events').getAll();
const peerBConverged = peerBAudits.length === result.processed;

process.stdout.write(`${JSON.stringify({ processed: result.processed, peerBConverged, auditEvents: peerBAudits })}\n`);
