// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const {
  BatchRetentionEngine,
} = await import(join(__dirname, '../dist/index.mjs'));

describe('BatchRetentionEngine', () => {
  const testDate = '2026-11-30';
  const testDateIso = `${testDate}T12:00:00.000Z`;
  const priorDateIso = '2026-11-15T10:00:00.000Z';

  test('1. Normal case: valid multi-tenant batch ingests and computes cohort retention metrics and auditHash', () => {
    const engine = new BatchRetentionEngine();

    const events = [
      // Prior period events for tenant-a
      {
        tenantId: 'tenant-a',
        userId: 'user-1',
        eventType: 'SESSION_START',
        timestampIso: priorDateIso,
        spendCents: 0,
      },
      {
        tenantId: 'tenant-a',
        userId: 'user-2',
        eventType: 'PURCHASE',
        timestampIso: priorDateIso,
        spendCents: 4500,
      },
      // Target date events for tenant-a (user-1 retained, user-3 new active)
      {
        tenantId: 'tenant-a',
        userId: 'user-1',
        eventType: 'PURCHASE',
        timestampIso: `${testDate}T09:15:00.000Z`,
        spendCents: 6200,
      },
      {
        tenantId: 'tenant-a',
        userId: 'user-3',
        eventType: 'SESSION_START',
        timestampIso: `${testDate}T14:30:00.000Z`,
        spendCents: 1800,
      },
      // Event for tenant-b (isolation check)
      {
        tenantId: 'tenant-b',
        userId: 'user-99',
        eventType: 'PURCHASE',
        timestampIso: `${testDate}T16:00:00.000Z`,
        spendCents: 9900,
      },
    ];

    const ingestResult = engine.ingestBatch(events);
    assert.equal(ingestResult.accepted, 5);
    assert.equal(ingestResult.rejected, 0);
    assert.equal(ingestResult.errors.length, 0);

    const metrics = engine.computeNightlyMetrics('tenant-a', testDateIso);

    assert.equal(metrics.tenantId, 'tenant-a');
    assert.equal(metrics.date, testDate);
    assert.equal(metrics.activeUsers, 2); // user-1, user-3
    assert.equal(metrics.retainedUsers, 1); // user-1 was active in prior period
    assert.equal(metrics.retentionRate, 0.5); // 1 / 2
    assert.equal(metrics.churnRiskCount, 0);
    assert.equal(metrics.totalSpendCents, 8000); // 6200 + 1800
    assert.equal(metrics.recommendedAction, 'REENGAGE');
    assert.ok(metrics.auditHash.length === 64, 'SHA-256 audit hash generated');
  });

  test('2. Empty input: empty event array returns zero metrics without errors or exceptions', () => {
    const engine = new BatchRetentionEngine();

    const batchRes = engine.ingestBatch([]);
    assert.equal(batchRes.accepted, 0);
    assert.equal(batchRes.rejected, 0);
    assert.deepEqual(batchRes.errors, []);

    const metrics = engine.computeNightlyMetrics('tenant-empty', testDateIso);
    assert.equal(metrics.tenantId, 'tenant-empty');
    assert.equal(metrics.activeUsers, 0);
    assert.equal(metrics.retainedUsers, 0);
    assert.equal(metrics.retentionRate, 0.0);
    assert.equal(metrics.totalSpendCents, 0);
    assert.equal(metrics.recommendedAction, 'HOLD');
    assert.ok(metrics.auditHash.length === 64);
  });

  test('3. Malformed input: negative spendCents or invalid eventType rejected with schema validation error', () => {
    const engine = new BatchRetentionEngine();

    const badEvents = [
      {
        tenantId: 'tenant-err',
        userId: 'user-1',
        eventType: 'INVALID_EVENT_TYPE',
        timestampIso: testDateIso,
        spendCents: 100,
      },
      {
        tenantId: 'tenant-err',
        userId: 'user-2',
        eventType: 'PURCHASE',
        timestampIso: testDateIso,
        spendCents: -500, // negative spend
      },
      {
        tenantId: '',
        userId: 'user-3',
        eventType: 'PURCHASE',
        timestampIso: testDateIso,
        spendCents: 1000,
      },
      {
        tenantId: 'tenant-err',
        userId: 'user-4',
        eventType: 'PURCHASE',
        timestampIso: 'NOT_A_VALID_DATE',
        spendCents: 1000,
      },
    ];

    const result = engine.ingestBatch(badEvents);
    assert.equal(result.accepted, 0);
    assert.equal(result.rejected, 4);
    assert.equal(result.errors.length, 4);
    assert.ok(result.errors[0].includes('Invalid eventType'));
    assert.ok(result.errors[1].includes('spendCents'));
    assert.ok(result.errors[2].includes('tenantId'));
    assert.ok(result.errors[3].includes('timestampIso'));
  });

  test('4. Boundary value: events at midnight boundary partition accurately into respective dates', () => {
    const engine = new BatchRetentionEngine();

    const midnightBefore = '2026-11-29T23:59:59.999Z';
    const midnightExact = '2026-11-30T00:00:00.000Z';
    const midnightAfter = '2026-11-30T23:59:59.999Z';
    const nextDay = '2026-12-01T00:00:00.000Z';

    engine.ingestBatch([
      { tenantId: 'tenant-bnd', userId: 'u-before', eventType: 'PURCHASE', timestampIso: midnightBefore, spendCents: 100 },
      { tenantId: 'tenant-bnd', userId: 'u-exact', eventType: 'PURCHASE', timestampIso: midnightExact, spendCents: 200 },
      { tenantId: 'tenant-bnd', userId: 'u-after', eventType: 'PURCHASE', timestampIso: midnightAfter, spendCents: 300 },
      { tenantId: 'tenant-bnd', userId: 'u-next', eventType: 'PURCHASE', timestampIso: nextDay, spendCents: 400 },
    ]);

    const metricsNov30 = engine.computeNightlyMetrics('tenant-bnd', '2026-11-30T12:00:00.000Z');
    // Nov 30 should only contain u-exact and u-after
    assert.equal(metricsNov30.activeUsers, 2);
    assert.equal(metricsNov30.totalSpendCents, 500); // 200 + 300
  });

  test('5. Dependent failure / missing data: non-existent tenant queries return safe zeroed metric object', () => {
    const engine = new BatchRetentionEngine();

    // Query non-existent tenant
    const metrics = engine.computeNightlyMetrics('tenant-does-not-exist', '2026-11-30T00:00:00.000Z');
    assert.equal(metrics.tenantId, 'tenant-does-not-exist');
    assert.equal(metrics.activeUsers, 0);
    assert.equal(metrics.retainedUsers, 0);
    assert.equal(metrics.retentionRate, 0);
    assert.equal(metrics.churnRiskCount, 0);
    assert.equal(metrics.totalSpendCents, 0);
    assert.equal(metrics.recommendedAction, 'HOLD');

    // Test warehouse query plan generation
    const plan = engine.generateWarehouseQueryPlan('tenant-does-not-exist', '2026-11-30');
    assert.ok(plan.sql.includes('tenant-does-not-exist'));
    assert.ok(plan.indexes.length === 2);
    assert.equal(plan.partitionKey, 'tenant_id, DATE(event_timestamp)');
  });

  test('6. Invariant property: auditHash of nightly computation is strictly deterministic and identical regardless of ingestion order', () => {
    const engine1 = new BatchRetentionEngine();
    const engine2 = new BatchRetentionEngine();

    const ev1 = { tenantId: 'tenant-ord', userId: 'user-a', eventType: 'SESSION_START', timestampIso: '2026-11-30T08:00:00.000Z', spendCents: 500 };
    const ev2 = { tenantId: 'tenant-ord', userId: 'user-b', eventType: 'PURCHASE', timestampIso: '2026-11-30T10:00:00.000Z', spendCents: 1500 };
    const ev3 = { tenantId: 'tenant-ord', userId: 'user-c', eventType: 'ENGAGEMENT', timestampIso: '2026-11-30T12:00:00.000Z', spendCents: 0 };

    // Ingest in order in engine1
    engine1.ingestBatch([ev1, ev2, ev3]);

    // Ingest shuffled in engine2
    engine2.ingestBatch([ev3, ev1, ev2]);

    const m1 = engine1.computeNightlyMetrics('tenant-ord', '2026-11-30T15:00:00.000Z');
    const m2 = engine2.computeNightlyMetrics('tenant-ord', '2026-11-30T15:00:00.000Z');

    assert.equal(m1.activeUsers, m2.activeUsers);
    assert.equal(m1.totalSpendCents, m2.totalSpendCents);
    assert.equal(m1.retentionRate, m2.retentionRate);
    assert.equal(m1.auditHash, m2.auditHash, 'Audit hashes must match despite shuffled ingestion order');
  });

  test('7. Churn alert recommendation triggers when churn signals exceed threshold', () => {
    const engine = new BatchRetentionEngine();

    engine.ingestBatch([
      { tenantId: 'tenant-churn', userId: 'u1', eventType: 'CHURN_SIGNAL', timestampIso: '2026-11-30T09:00:00.000Z', spendCents: 0 },
      { tenantId: 'tenant-churn', userId: 'u2', eventType: 'CHURN_SIGNAL', timestampIso: '2026-11-30T10:00:00.000Z', spendCents: 0 },
      { tenantId: 'tenant-churn', userId: 'u3', eventType: 'ENGAGEMENT', timestampIso: '2026-11-30T11:00:00.000Z', spendCents: 0 },
    ]);

    const metrics = engine.computeNightlyMetrics('tenant-churn', '2026-11-30T12:00:00.000Z');
    assert.equal(metrics.activeUsers, 3);
    assert.equal(metrics.churnRiskCount, 2);
    assert.equal(metrics.recommendedAction, 'CHURN_ALERT');
  });
});
