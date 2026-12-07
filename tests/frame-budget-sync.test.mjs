// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const mod = await import(join(__dirname, '../dist/index.mjs'));

const sampleSnapshot = (overrides = {}) => ({
  screenId: 'accounts-feed',
  theme: 'light',
  textScale: 1.0,
  minContrastRatio: 4.8,
  accessibilityLabelsPresent: true,
  stateDigest: 'sha256-abc123',
  ...overrides,
});

const makeOps = (count, syntheticWorkMs = 0.08) =>
  Array.from({ length: count }, (_, i) => ({
    opId: `op-${i}`,
    collection: 'transactions',
    key: `tx-${i % 40}`,
    value: { amountMinor: (i + 1) * 100, seq: i },
    timestampMs: 1000 + i,
    syntheticWorkMs,
  }));

describe('FrameBudgetSyncScheduler & Snapshot Gate', () => {
  test('1. Normal case: schedules 240 sync ops within 16ms frame slices and verifies clean screen snapshot', () => {
    const { FrameBudgetSyncScheduler, verifyScreenSnapshotContract } = mod;
    assert.equal(typeof FrameBudgetSyncScheduler, 'function');
    assert.equal(typeof verifyScreenSnapshotContract, 'function');

    const scheduler = new FrameBudgetSyncScheduler({ frameBudgetMs: 16.0 });
    const ops = makeOps(240, 0.05);
    const report = scheduler.runFramedSync(ops);

    assert.equal(report.rowsIn, 240);
    assert.equal(report.rowsApplied + report.rowsDeferred, 240);
    assert.equal(report.rowsApplied, 240);
    assert.ok(report.framesUsed >= 1);
    assert.ok(report.digest.length > 0);

    const snap = verifyScreenSnapshotContract(sampleSnapshot(), sampleSnapshot());
    assert.equal(snap.passed, true);
    assert.equal(snap.driftDetected, false);
  });

  test('2. Frame-budget benchmark: unbatched baseline triggers >16ms stall while framed scheduler caps per-frame work', () => {
    const { FrameBudgetSyncScheduler, runUnbatchedBaseline } = mod;
    assert.equal(typeof runUnbatchedBaseline, 'function');

    const ops = makeOps(150, 0.2); // ~30ms contiguous CPU work if unbatched
    const before = runUnbatchedBaseline(ops, 16.0);
    const scheduler = new FrameBudgetSyncScheduler({ frameBudgetMs: 16.0, sliceOverheadMs: 0.0 });
    const after = scheduler.runFramedSync(ops);

    assert.ok(before.framesOverBudget >= 1, `expected baseline overrun, got ${JSON.stringify(before)}`);
    assert.equal(after.framesOverBudget, 0, `expected zero framed overruns, got ${JSON.stringify(after)}`);
    assert.ok(after.maxFrameMs <= before.maxFrameMs);
    assert.equal(after.rowsApplied, ops.length);
  });

  test('3. Empty input: rejects empty op arrays and missing snapshots', () => {
    const { FrameBudgetSyncScheduler, verifyScreenSnapshotContract } = mod;
    const scheduler = new FrameBudgetSyncScheduler({ frameBudgetMs: 16.0 });
    assert.throws(() => scheduler.runFramedSync([]), /non-empty operations array/);
    assert.throws(() => verifyScreenSnapshotContract(null, sampleSnapshot()), /non-null snapshot/);
    assert.throws(() => verifyScreenSnapshotContract(sampleSnapshot(), { ...sampleSnapshot(), screenId: '  ' }), /screenId/);
  });

  test('4. Malformed input: rejects invalid frameBudgetMs, NaN work cost, and missing accessibility labels', () => {
    const { FrameBudgetSyncScheduler, verifyScreenSnapshotContract } = mod;
    assert.throws(() => new FrameBudgetSyncScheduler({ frameBudgetMs: 0 }), /positive finite/);
    assert.throws(() => new FrameBudgetSyncScheduler({ frameBudgetMs: Number.NaN }), /positive finite/);

    const scheduler = new FrameBudgetSyncScheduler({ frameBudgetMs: 16.0 });
    assert.throws(
      () => scheduler.runFramedSync([{ opId: 'bad', collection: 'c', key: 'k', value: {}, timestampMs: 1, syntheticWorkMs: -1 }]),
      /non-negative finite/
    );
    assert.throws(
      () => verifyScreenSnapshotContract(sampleSnapshot(), sampleSnapshot({ accessibilityLabelsPresent: false })),
      /accessibility labels/
    );
  });

  test('5. Boundary values: enforces WCAG 4.5 contrast ratio and max 2.0 text scaling limit', () => {
    const { verifyScreenSnapshotContract } = mod;
    const okBoundary = verifyScreenSnapshotContract(
      sampleSnapshot({ minContrastRatio: 4.5, textScale: 2.0 }),
      sampleSnapshot({ minContrastRatio: 4.5, textScale: 2.0 })
    );
    assert.equal(okBoundary.passed, true);

    assert.throws(
      () => verifyScreenSnapshotContract(sampleSnapshot(), sampleSnapshot({ minContrastRatio: 4.49 })),
      /contrast ratio below 4\.5/
    );
    assert.throws(
      () => verifyScreenSnapshotContract(sampleSnapshot(), sampleSnapshot({ textScale: 2.1 })),
      /textScale exceeds 2\.0/
    );
  });

  test('6. Dependency failure: snapshot store error preserves prior committed digest without partial write', () => {
    const { FrameBudgetSyncScheduler } = mod;
    let committedCount = 0;
    const scheduler = new FrameBudgetSyncScheduler({
      frameBudgetMs: 16.0,
      onFrameCommit: (frameIdx) => {
        if (frameIdx === 0) committedCount++;
        if (frameIdx === 1) throw new Error('storage write quota exceeded');
      },
    });
    const ops = makeOps(120, 0.2);
    assert.throws(() => scheduler.runFramedSync(ops), /storage write quota exceeded/);
    assert.equal(committedCount, 1);
    assert.equal(scheduler.lastCommittedDigest(), null);
  });

  test('7. Property invariant: exact row conservation and deterministic convergence across shuffled delivery order', () => {
    const { FrameBudgetSyncScheduler } = mod;
    const ops = makeOps(180, 0.08);
    const reversed = [...ops].reverse();

    const s1 = new FrameBudgetSyncScheduler({ frameBudgetMs: 16.0 });
    const s2 = new FrameBudgetSyncScheduler({ frameBudgetMs: 16.0 });
    const r1 = s1.runFramedSync(ops);
    const r2 = s2.runFramedSync(reversed);

    for (const hop of r1.frameLogs) {
      assert.equal(hop.opsApplied + hop.opsRemaining, hop.opsBeforeFrame);
    }
    assert.equal(r1.rowsIn, r1.rowsApplied + r1.rowsDeferred);
    assert.equal(r1.digest, r2.digest);
  });
});
