#!/usr/bin/env node
// End-to-end example settling POS orders across SyncForge CRDT peers via aimer-pos-settlement rule packs.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SyncForge } from '../../dist/index.mjs';
import { buildAimerAdapter, replicateAndReconcile, syncOrdersToSettlement } from './adapter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ordersPath = path.join(__dirname, 'fixtures', 'pos-orders.json');
const rulesPath = path.join(__dirname, 'fixtures', 'nz-rules.json');

const orders = JSON.parse(fs.readFileSync(ordersPath, 'utf-8'));

const peerA = new SyncForge({ dbName: 'pos-peer-a', peerId: 'pos-peer-a' });
const peerB = new SyncForge({ dbName: 'pos-peer-b', peerId: 'pos-peer-b' });

for (const order of orders) {
  await peerA.collection('pos_orders').set(order.id, order);
}

const aimer = buildAimerAdapter({ rulesPath });
const settled = await syncOrdersToSettlement({ db: peerA, aimer, country: 'nz' });
const summary = await replicateAndReconcile({ sourceDb: peerA, targetDb: peerB });

process.stdout.write(
  `${JSON.stringify({
    settledCount: settled.settledCount,
    rejectedCount: settled.rejected.length,
    peerBConverged: summary.peerConverged,
    ...summary,
  })}\n`
);
