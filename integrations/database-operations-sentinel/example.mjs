#!/usr/bin/env node
// End-to-end example combining SyncForge CRDT collections with database-operations-sentinel CLI preflight.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SyncForge } from '../../dist/index.mjs';
import { buildSentinelAdapter, gatePendingPromises, replicateGovernanceState } from './adapter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);

function readArg(flag) {
  const idx = argv.indexOf(flag);
  return idx >= 0 ? argv[idx + 1] : undefined;
}

const fixturePath = readArg('--fixture') || path.join(__dirname, 'fixtures', 'manifests.json');
const cliCmd = readArg('--cli-cmd');
const cliArg = readArg('--cli-arg');
const sentinelDir = readArg('--sentinel-dir') || process.env.DATABASE_OPERATIONS_SENTINEL_DIR;

const manifests = JSON.parse(fs.readFileSync(path.resolve(fixturePath), 'utf-8'));

const peerA = new SyncForge({ dbName: 'sentinel-peer-a', peerId: 'peer-a' });
const peerB = new SyncForge({ dbName: 'sentinel-peer-b', peerId: 'peer-b' });

for (const manifest of manifests) {
  await peerA.collection('promise_requests').set(manifest.id, manifest);
}

const sentinel = buildSentinelAdapter({
  cliCommand: cliCmd || 'python3',
  argsPrefix: cliArg ? [cliArg] : undefined,
  sentinelDir,
});

const result = await gatePendingPromises({ db: peerA, sentinel });
await replicateGovernanceState({ sourceDb: peerA, targetDb: peerB });

const peerBApproved = await peerB.collection('governed_promises').getAll();
const peerBBlocked = await peerB.collection('quarantined_promises').getAll();
const peerBConverged =
  peerBApproved.length === result.approved && peerBBlocked.length === result.blocked;

process.stdout.write(
  `${JSON.stringify({
    evaluated: result.evaluated,
    approved: result.approved,
    blocked: result.blocked,
    failed: result.failed,
    peerBConverged,
    decisions: [...peerBApproved, ...peerBBlocked],
  })}\n`
);
