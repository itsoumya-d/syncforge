// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const {
  runWorkloadBenchmark,
  evaluateWorkloadSuite,
  WorkloadValidationError,
  WorkloadSinkError,
} = await import(join(__dirname, '../dist/index.mjs'));

const EVAL_WORKLOADS = [
  { id: 'w-fail-empty-name', expectSla: false, profile: { name: '   ', peerCount: 2, opsCount: 20, conflictRate: 0.1, p95BudgetMs: 10 } },
  { id: 'w-fail-zero-peers', expectSla: false, profile: { name: 'p0', peerCount: 0, opsCount: 20, conflictRate: 0.1, p95BudgetMs: 10 } },
  { id: 'w-fail-zero-ops', expectSla: false, profile: { name: 'op0', peerCount: 2, opsCount: 0, conflictRate: 0.1, p95BudgetMs: 10 } },
  { id: 'w-fail-bad-conflict', expectSla: false, profile: { name: 'c12', peerCount: 2, opsCount: 20, conflictRate: 1.5, p95BudgetMs: 10 } },
  { id: 'w-fail-bad-budget', expectSla: false, profile: { name: 'b0', peerCount: 2, opsCount: 20, conflictRate: 0.2, p95BudgetMs: 0 } },
  { id: 'w-fail-impossible-sla', expectSla: false, profile: { name: 'tight', peerCount: 4, opsCount: 300, conflictRate: 0.5, p95BudgetMs: 0.00001 } },
  { id: 'w-pass-low-load', expectSla: true, profile: { name: 'low', peerCount: 2, opsCount: 50, conflictRate: 0.0, p95BudgetMs: 25 } },
  { id: 'w-pass-medium-mix', expectSla: true, profile: { name: 'med', peerCount: 4, opsCount: 200, conflictRate: 0.25, p95BudgetMs: 50 } },
  { id: 'w-pass-high-contention', expectSla: true, profile: { name: 'contend', peerCount: 5, opsCount: 250, conflictRate: 0.9, p95BudgetMs: 50 } },
  { id: 'w-pass-single-peer', expectSla: true, profile: { name: 'solo', peerCount: 1, opsCount: 100, conflictRate: 0.0, p95BudgetMs: 25 } },
  { id: 'w-pass-full-conflict', expectSla: true, profile: { name: 'full', peerCount: 3, opsCount: 150, conflictRate: 1.0, p95BudgetMs: 50 } },
  { id: 'w-pass-spike', expectSla: true, profile: { name: 'spike', peerCount: 6, opsCount: 360, conflictRate: 0.4, p95BudgetMs: 100 } },
];

describe('WorkloadBenchmarkEvaluator', () => {
  test('normal case: models multi-peer CRDT workload, converges replicas, and passes SLA', async () => {
    const report = await runWorkloadBenchmark({
      name: 'checkout-sync-spike',
      peerCount: 4,
      opsCount: 400,
      conflictRate: 0.25,
      p95BudgetMs: 50,
    });
    assert.equal(report.name, 'checkout-sync-spike');
    assert.equal(report.opsExecuted, 400);
    assert.equal(report.convergedPeers, 4);
    assert.equal(report.converged, true);
    assert.equal(report.slaPassed, true);
    assert.deepEqual(report.violations, []);
    assert.ok(report.throughputOpsPerSec > 0);
  });

  test('empty input: rejects blank workload name, zero peers, and zero ops', async () => {
    await assert.rejects(runWorkloadBenchmark({ name: '', peerCount: 2, opsCount: 10, conflictRate: 0.1, p95BudgetMs: 10 }), WorkloadValidationError);
    await assert.rejects(runWorkloadBenchmark({ name: 'ok', peerCount: 0, opsCount: 10, conflictRate: 0.1, p95BudgetMs: 10 }), WorkloadValidationError);
    await assert.rejects(runWorkloadBenchmark({ name: 'ok', peerCount: 2, opsCount: 0, conflictRate: 0.1, p95BudgetMs: 10 }), WorkloadValidationError);
  });

  test('malformed input: rejects out-of-range conflictRate, non-finite budget, and fractional peerCount', async () => {
    await assert.rejects(runWorkloadBenchmark({ name: 'm1', peerCount: 2, opsCount: 10, conflictRate: -0.1, p95BudgetMs: 10 }), WorkloadValidationError);
    await assert.rejects(runWorkloadBenchmark({ name: 'm2', peerCount: 2, opsCount: 10, conflictRate: 1.1, p95BudgetMs: 10 }), WorkloadValidationError);
    await assert.rejects(runWorkloadBenchmark({ name: 'm3', peerCount: 2.5, opsCount: 10, conflictRate: 0.2, p95BudgetMs: 10 }), WorkloadValidationError);
    await assert.rejects(runWorkloadBenchmark({ name: 'm4', peerCount: 2, opsCount: 10, conflictRate: 0.2, p95BudgetMs: Number.NaN }), WorkloadValidationError);
  });

  test('boundary value: single peer 1 op succeeds while impossibly tight p95 budget flags violation', async () => {
    const minOk = await runWorkloadBenchmark({ name: 'min', peerCount: 1, opsCount: 1, conflictRate: 1.0, p95BudgetMs: 25 });
    assert.equal(minOk.opsExecuted, 1);
    assert.equal(minOk.converged, true);
    assert.equal(minOk.slaPassed, true);

    const tight = await runWorkloadBenchmark({ name: 'tight-sla', peerCount: 4, opsCount: 300, conflictRate: 0.5, p95BudgetMs: 0.00001 });
    assert.equal(tight.converged, true);
    assert.equal(tight.slaPassed, false);
    assert.ok(tight.violations.some((v) => v.includes('p95')));
  });

  test('dependency failure: external metric sink timeout and bad ack throw WorkloadSinkError', async () => {
    await assert.rejects(
      runWorkloadBenchmark(
        { name: 'slow-sink', peerCount: 2, opsCount: 20, conflictRate: 0.1, p95BudgetMs: 50, timeoutMs: 20 },
        () => new Promise((resolve) => setTimeout(() => resolve({ ok: true }), 150))
      ),
      WorkloadSinkError
    );
    await assert.rejects(
      runWorkloadBenchmark(
        { name: 'bad-ack', peerCount: 2, opsCount: 20, conflictRate: 0.1, p95BudgetMs: 50 },
        async () => ({ ok: false })
      ),
      WorkloadSinkError
    );
  });

  test('property invariant: p50 <= p95 <= p99, full convergence, and repeat runs preserve key parity', async () => {
    for (const peers of [2, 3, 5]) {
      const a = await runWorkloadBenchmark({ name: `inv-${peers}`, peerCount: peers, opsCount: 120, conflictRate: 0.4, p95BudgetMs: 50 });
      const b = await runWorkloadBenchmark({ name: `inv-${peers}`, peerCount: peers, opsCount: 120, conflictRate: 0.4, p95BudgetMs: 50 });
      assert.ok(a.p50Ms <= a.p95Ms && a.p95Ms <= a.p99Ms);
      assert.equal(a.converged, true);
      assert.equal(a.convergedPeers, peers);
      assert.equal(a.opsExecuted, b.opsExecuted);
      assert.equal(a.finalKeyCount, b.finalKeyCount);
    }
  });

  test('12-case SLA and risk eval suite: lifts baseline 0/12 to 12/12', async () => {
    const evalRes = await evaluateWorkloadSuite(EVAL_WORKLOADS);
    assert.equal(evalRes.total, 12);
    assert.equal(evalRes.baselineScore, 0);
    assert.equal(evalRes.integratedScore, 12);
  });
});
