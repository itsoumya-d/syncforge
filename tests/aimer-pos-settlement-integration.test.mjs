// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const FIXTURE_ORDERS = path.join(REPO_ROOT, 'integrations', 'aimer-pos-settlement', 'fixtures', 'pos-orders.json');
const FIXTURE_RULES = path.join(REPO_ROOT, 'integrations', 'aimer-pos-settlement', 'fixtures', 'nz-rules.json');

describe('SyncForge + aimer-pos-settlement integration', () => {
  test('integration_nz_gst_worked_example_and_crdt_convergence', async () => {
    const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
    const {
      buildAimerAdapter,
      syncOrdersToSettlement,
      replicateAndReconcile,
    } = await import(path.join(REPO_ROOT, 'integrations', 'aimer-pos-settlement', 'adapter.mjs'));

    const orders = JSON.parse(fs.readFileSync(FIXTURE_ORDERS, 'utf-8'));
    const peerA = new SyncForge({ dbName: 'pos-a', peerId: 'pos-a' });
    const peerB = new SyncForge({ dbName: 'pos-b', peerId: 'pos-b' });
    for (const o of orders) {
      await peerA.collection('pos_orders').set(o.id, o);
    }

    const aimer = buildAimerAdapter({ rulesPath: FIXTURE_RULES });
    const res = await syncOrdersToSettlement({ db: peerA, aimer, country: 'nz' });
    assert.equal(res.settledCount, 3);
    assert.equal(res.rejected.length, 1);
    assert.equal(res.rejected[0].id, 'ord-bad-float');

    // Official NZ IRD 15% GST worked example (https://www.ird.govt.nz/gst): 20000c taxable -> 3000c GST -> 23000c total
    const ord101 = await peerA.collection('pos_settlements').get('ord-nz-101');
    assert.equal(ord101.subtotalCents, 20000);
    assert.equal(ord101.gstCents, 3000);
    assert.equal(ord101.totalCents, 23000);
    assert.equal(ord101.processorFeesCents, Math.round(23000 * 0.015)); // 345c
    assert.equal(ord101.netSettlementCents, 23000 - 345); // 22655c

    const dayClose = await replicateAndReconcile({ sourceDb: peerA, targetDb: peerB });
    assert.equal(dayClose.peerConverged, true);
    assert.equal(dayClose.ordersCount, 3);
    assert.equal(dayClose.gstCents, 3000 + 300 + 600);
    assert.equal(dayClose.grossSalesCents, 23000 + 2500 + 4600);
  });

  test('integration_idempotent_rerun_changes_zero_totals', async () => {
    const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
    const { buildAimerAdapter, syncOrdersToSettlement } = await import(
      path.join(REPO_ROOT, 'integrations', 'aimer-pos-settlement', 'adapter.mjs')
    );

    const orders = JSON.parse(fs.readFileSync(FIXTURE_ORDERS, 'utf-8'));
    const db = new SyncForge({ dbName: 'pos-idem', peerId: 'pos-idem' });
    for (const o of orders) {
      await db.collection('pos_orders').set(o.id, o);
    }
    const aimer = buildAimerAdapter({ rulesPath: FIXTURE_RULES });
    const first = await syncOrdersToSettlement({ db, aimer, country: 'nz' });
    const second = await syncOrdersToSettlement({ db, aimer, country: 'nz' });
    assert.equal(first.settledCount, 3);
    assert.equal(second.settledCount, 0);
    assert.equal(second.skippedExisting, 3);
    const all = await db.collection('pos_settlements').getAll();
    assert.equal(all.length, 3);
  });

  test('integration_empty_and_malformed_float_cents_rejected', async () => {
    const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
    const { buildAimerAdapter, syncOrdersToSettlement } = await import(
      path.join(REPO_ROOT, 'integrations', 'aimer-pos-settlement', 'adapter.mjs')
    );
    const db = new SyncForge({ dbName: 'pos-bad', peerId: 'pos-bad' });
    const aimer = buildAimerAdapter({ rulesPath: FIXTURE_RULES });
    const empty = await syncOrdersToSettlement({ db, aimer, country: 'nz' });
    assert.equal(empty.settledCount, 0);
    assert.equal(empty.rejected.length, 0);

    await db.collection('pos_orders').set('bad-neg', {
      id: 'bad-neg',
      lines: [{ sku: 'x', unitPriceCents: -100, quantity: 1 }],
      payments: [],
      refunds: [],
    });
    const res = await syncOrdersToSettlement({ db, aimer, country: 'nz' });
    assert.equal(res.settledCount, 0);
    assert.equal(res.rejected.length, 1);
  });

  test('integration_boundary_discount_and_refund_clamps', async () => {
    const { SyncForge } = await import(path.join(REPO_ROOT, 'dist', 'index.mjs'));
    const { buildAimerAdapter, syncOrdersToSettlement } = await import(
      path.join(REPO_ROOT, 'integrations', 'aimer-pos-settlement', 'adapter.mjs')
    );
    const db = new SyncForge({ dbName: 'pos-bound', peerId: 'pos-bound' });
    await db.collection('pos_orders').set('ord-free', {
      id: 'ord-free',
      lines: [{ sku: 'meal', unitPriceCents: 1000, quantity: 1 }],
      discountCents: 5000,
      tipCents: 0,
      serviceFeeCents: 0,
      payments: [{ id: 'p1', method: 'cash', amountCents: 500 }],
      refunds: [{ id: 'r1', paymentId: 'p1', amountCents: 999 }],
    });
    const aimer = buildAimerAdapter({ rulesPath: FIXTURE_RULES });
    const res = await syncOrdersToSettlement({ db, aimer, country: 'nz' });
    assert.equal(res.settledCount, 1);
    const settled = await db.collection('pos_settlements').get('ord-free');
    assert.equal(settled.discountCents, 1000);
    assert.equal(settled.gstCents, 0);
    assert.equal(settled.refundsCents, 500);
    assert.equal(settled.netSettlementCents, 0);
  });

  test('integration_dependency_failure_throws_clear_error', async () => {
    const { buildAimerAdapter } = await import(
      path.join(REPO_ROOT, 'integrations', 'aimer-pos-settlement', 'adapter.mjs')
    );
    assert.throws(() => buildAimerAdapter({ rulesPath: '/nonexistent/path/rules.json' }).loadRules('nz'));

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-aimer-'));
    try {
      const badCli = path.join(tmp, 'bad_cli.mjs');
      fs.writeFileSync(badCli, 'process.stderr.write("cli failed"); process.exit(2);', 'utf-8');
      const adapter = buildAimerAdapter({ cliCommand: process.execPath, argsPrefix: [badCli] });
      assert.throws(() => adapter.loadRules('nz'), /Command failed|cli failed|status 2/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('integration_example_cli_runs_end_to_end', () => {
    const stdout = execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'integrations', 'aimer-pos-settlement', 'example.mjs')],
      { cwd: REPO_ROOT, encoding: 'utf-8' }
    );
    const out = JSON.parse(stdout);
    assert.equal(out.settledCount, 3);
    assert.equal(out.rejectedCount, 1);
    assert.equal(out.peerBConverged, true);
    assert.equal(out.gstCents, 3900);
    assert.equal(out.grossSalesCents, 30100);
  });
});
