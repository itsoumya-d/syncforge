// SPDX-License-Identifier: AGPL-3.0-or-later
// Thin adapter connecting SyncForge CRDT collections with aimer-pos-settlement's public rule packs and CLI.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function assertNonNegInt(value, label) {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer in minor units (got ${value})`);
  }
  return value;
}

export function buildAimerAdapter(options = {}) {
  const { cliCommand, argsPrefix = [], rulesPath, aimerDir } = options;

  function loadRules(country = 'nz') {
    const code = String(country || '').trim().toLowerCase();
    if (!code) {
      throw new Error('country code must be non-empty');
    }

    if (cliCommand) {
      const stdout = execFileSync(cliCommand, [...argsPrefix, 'rules', '--country', code], {
        encoding: 'utf-8',
      });
      try {
        return JSON.parse(stdout);
      } catch (err) {
        throw new SyntaxError(`aimer-pos-settlement CLI returned invalid JSON: ${err.message}`);
      }
    }

    const targetPath = rulesPath
      ? path.resolve(rulesPath)
      : path.resolve(aimerDir || '.', 'packs', code, 'rules.json');
    if (!fs.existsSync(targetPath)) {
      throw new Error(`aimer-pos-settlement rules pack not found: ${targetPath}`);
    }
    const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf-8'));
    if (!parsed || String(parsed.country || '').toLowerCase() !== code || !Array.isArray(parsed.rules)) {
      throw new Error(`Invalid rules pack for country '${code}' at ${targetPath}`);
    }
    return parsed;
  }

  return { loadRules };
}

function validateOrder(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id.trim()) {
    throw new Error('Order id is required');
  }
  if (!Array.isArray(raw.lines) || raw.lines.length === 0) {
    throw new Error(`Order '${raw.id}' must contain at least one line item`);
  }
  let subtotalCents = 0;
  for (const line of raw.lines) {
    const price = assertNonNegInt(line?.unitPriceCents, `${raw.id}.unitPriceCents`);
    const qty = assertNonNegInt(line?.quantity, `${raw.id}.quantity`);
    if (qty === 0) {
      throw new RangeError(`${raw.id}.quantity must be >= 1`);
    }
    subtotalCents += price * qty;
  }

  const discountReq = assertNonNegInt(raw.discountCents ?? 0, `${raw.id}.discountCents`);
  const tipCents = assertNonNegInt(raw.tipCents ?? 0, `${raw.id}.tipCents`);
  const serviceFeeCents = assertNonNegInt(raw.serviceFeeCents ?? 0, `${raw.id}.serviceFeeCents`);

  const payments = Array.isArray(raw.payments) ? raw.payments : [];
  for (const p of payments) {
    assertNonNegInt(p?.amountCents, `${raw.id}.payment.amountCents`);
  }
  const refunds = Array.isArray(raw.refunds) ? raw.refunds : [];
  for (const r of refunds) {
    assertNonNegInt(r?.amountCents, `${raw.id}.refund.amountCents`);
  }

  return { subtotalCents, discountReq, tipCents, serviceFeeCents, payments, refunds };
}

function feeMapFromPack(pack) {
  const fees = { cash: 0, eftpos: 0.015, alipay: 0.02, wechat: 0.02, unionpay: 0.018, upi: 0, card: 0.018 };
  for (const rule of pack.rules) {
    if (rule.decision === 'payment_processor_fee' && rule.method && typeof rule.fee_rate === 'number') {
      fees[rule.method] = rule.fee_rate;
    }
  }
  return fees;
}

export async function syncOrdersToSettlement({
  db,
  aimer,
  ordersCollection = 'pos_orders',
  settlementsCollection = 'pos_settlements',
  auditCollection = 'pos_audit_trail',
  country = 'nz',
}) {
  const pack = aimer.loadRules(country);
  const gstRule = pack.rules.find(
    (r) => r.decision === 'goods_and_services_tax_rate' || r.decision === 'restaurant_gst_rate'
  );
  const gstRate = typeof gstRule?.rate === 'number' ? gstRule.rate : 0.15;
  const fees = feeMapFromPack(pack);

  const ordersCol = db.collection(ordersCollection);
  const settleCol = db.collection(settlementsCollection);
  const auditCol = db.collection(auditCollection);

  const allOrders = (await ordersCol.getAll()).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  let settledCount = 0;
  let skippedExisting = 0;
  const rejected = [];

  for (const order of allOrders) {
    if (!order || !order.id) {
      rejected.push({ id: 'unknown', error: 'Missing order id' });
      continue;
    }
    const existing = await settleCol.get(order.id);
    if (existing) {
      skippedExisting += 1;
      continue;
    }

    let parsed;
    try {
      parsed = validateOrder(order);
    } catch (err) {
      rejected.push({ id: order.id, error: err.message });
      continue;
    }

    const discountCents = Math.min(parsed.subtotalCents, parsed.discountReq);
    const taxableCents = parsed.subtotalCents - discountCents;
    const gstCents = Math.round(taxableCents * gstRate);
    const totalCents = taxableCents + gstCents + parsed.tipCents + parsed.serviceFeeCents;

    let capturedCents = 0;
    let processorFeesCents = 0;
    for (const p of parsed.payments) {
      capturedCents += p.amountCents;
      const rate = fees[p.method] ?? 0;
      processorFeesCents += Math.round(p.amountCents * rate);
    }

    const rawRefunds = parsed.refunds.reduce((sum, r) => sum + r.amountCents, 0);
    const refundsCents = Math.min(capturedCents, rawRefunds);
    const netSettlementCents = capturedCents - refundsCents - processorFeesCents;

    const record = {
      id: order.id,
      orderId: order.id,
      country: pack.country,
      currency: pack.currency,
      subtotalCents: parsed.subtotalCents,
      discountCents,
      taxableCents,
      gstCents,
      tipCents: parsed.tipCents,
      serviceFeeCents: parsed.serviceFeeCents,
      totalCents,
      capturedCents,
      refundsCents,
      processorFeesCents,
      netSettlementCents,
    };

    await settleCol.set(order.id, record);
    await auditCol.set(`audit:${order.id}`, {
      id: `audit:${order.id}`,
      orderId: order.id,
      event: 'order_settled',
      totalCents,
      gstCents,
      netSettlementCents,
    });
    settledCount += 1;
  }

  return { settledCount, skippedExisting, rejected };
}

export async function replicateAndReconcile({
  sourceDb,
  targetDb,
  collectionNames = ['pos_orders', 'pos_settlements', 'pos_audit_trail'],
}) {
  for (const name of collectionNames) {
    const srcCol = sourceDb.collection(name);
    const dstCol = targetDb.collection(name);
    const docs = await srcCol.getAll();
    for (const doc of docs) {
      if (doc && doc.id) {
        await dstCol.set(doc.id, doc);
      }
    }
  }

  const srcSettlements = (await sourceDb.collection('pos_settlements').getAll()).sort((a, b) =>
    String(a.id).localeCompare(String(b.id))
  );
  const dstSettlements = (await targetDb.collection('pos_settlements').getAll()).sort((a, b) =>
    String(a.id).localeCompare(String(b.id))
  );

  const summarize = (rows) =>
    rows.reduce(
      (acc, r) => ({
        ordersCount: acc.ordersCount + 1,
        grossSalesCents: acc.grossSalesCents + r.totalCents,
        gstCents: acc.gstCents + r.gstCents,
        capturedCents: acc.capturedCents + r.capturedCents,
        refundsCents: acc.refundsCents + r.refundsCents,
        processorFeesCents: acc.processorFeesCents + r.processorFeesCents,
        netSettlementCents: acc.netSettlementCents + r.netSettlementCents,
      }),
      {
        ordersCount: 0,
        grossSalesCents: 0,
        gstCents: 0,
        capturedCents: 0,
        refundsCents: 0,
        processorFeesCents: 0,
        netSettlementCents: 0,
      }
    );

  const left = summarize(srcSettlements);
  const right = summarize(dstSettlements);
  const peerConverged = JSON.stringify(left) === JSON.stringify(right);

  return { ...left, peerConverged };
}
