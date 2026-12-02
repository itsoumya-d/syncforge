// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const { WorkstreamSyncTracker } = await import(join(__dirname, '../dist/index.mjs'));

describe('WorkstreamSyncTracker', () => {
  test('1. Normal case: advances feature and defect records with source control and diagnostics to release', () => {
    const tracker = new WorkstreamSyncTracker();
    tracker.upsertItem({
      issueKey: 'ENG-101',
      title: 'Optimize telemetry batching microservice',
      type: 'ENHANCEMENT',
      stage: 'BACKLOG',
      revision: 0,
      updatedAtMs: 1000,
      unitTestsPassed: false,
    });
    tracker.transitionStage('ENG-101', 'IN_DEVELOPMENT', { updatedAtMs: 1100 });
    tracker.transitionStage('ENG-101', 'IN_REVIEW', {
      updatedAtMs: 1200,
      sourceControl: { branch: 'feat/batch-telemetry', commitSha: 'a1b2c3d', prNumber: 42 },
    });
    tracker.transitionStage('ENG-101', 'VERIFIED', { updatedAtMs: 1300, unitTestsPassed: true });
    const released = tracker.transitionStage('ENG-101', 'RELEASED', { updatedAtMs: 1400 });

    assert.equal(released.stage, 'RELEASED');
    assert.equal(released.revision, 4);
    assert.deepEqual(tracker.summarizeWorkstream(), { total: 1, openDefects: 0, released: 1, blockedKeys: [] });
  });

  test('2. Empty input: rejects empty issue keys, titles, and missing defect root cause', () => {
    const tracker = new WorkstreamSyncTracker();
    assert.throws(() => tracker.upsertItem(null), /non-null object/);
    assert.throws(
      () => tracker.upsertItem({ issueKey: '  ', title: 'X', type: 'FEATURE', stage: 'BACKLOG', revision: 0, updatedAtMs: 1, unitTestsPassed: false }),
      /issueKey must be a non-empty string/
    );
    tracker.upsertItem({
      issueKey: 'DEF-20',
      title: 'Fix null pointer in worker queue',
      type: 'DEFECT',
      stage: 'IN_REVIEW',
      revision: 1,
      updatedAtMs: 10,
      unitTestsPassed: true,
      sourceControl: { branch: 'fix/queue', commitSha: '1234567' },
    });
    assert.throws(
      () => tracker.transitionStage('DEF-20', 'VERIFIED', { updatedAtMs: 20 }),
      /diagnostic\.rootCause/
    );
  });

  test('3. Malformed input: rejects invalid commit SHA, negative revision, and skipped SDLC transitions', () => {
    const tracker = new WorkstreamSyncTracker();
    assert.throws(
      () => tracker.upsertItem({
        issueKey: 'ENG-2',
        title: 'Bad commit',
        type: 'FEATURE',
        stage: 'IN_REVIEW',
        revision: 0,
        updatedAtMs: 10,
        unitTestsPassed: false,
        sourceControl: { branch: 'feat/x', commitSha: 'xyz' },
      }),
      /commitSha must be 7-40 hex characters/
    );
    assert.throws(
      () => tracker.upsertItem({ issueKey: 'ENG-3', title: 'Neg', type: 'FEATURE', stage: 'BACKLOG', revision: -1, updatedAtMs: 10, unitTestsPassed: false }),
      /non-negative integer/
    );
    tracker.upsertItem({ issueKey: 'ENG-4', title: 'Skip check', type: 'FEATURE', stage: 'BACKLOG', revision: 0, updatedAtMs: 10, unitTestsPassed: true });
    assert.throws(() => tracker.transitionStage('ENG-4', 'RELEASED', { updatedAtMs: 20 }), /invalid stage transition/);
  });

  test('4. Boundary values: accepts 200-char title at limit and rejects 201-char overflow', () => {
    const tracker = new WorkstreamSyncTracker();
    const ok = tracker.upsertItem({
      issueKey: 'ENG-200',
      title: 'A'.repeat(200),
      type: 'FEATURE',
      stage: 'BACKLOG',
      revision: 0,
      updatedAtMs: 0,
      unitTestsPassed: false,
    });
    assert.equal(ok, true);
    assert.throws(
      () => tracker.upsertItem({ issueKey: 'ENG-201', title: 'A'.repeat(201), type: 'FEATURE', stage: 'BACKLOG', revision: 0, updatedAtMs: 0, unitTestsPassed: false }),
      /up to 200 characters/
    );
  });

  test('5. Dependency failure: aborts state mutation cleanly when persistence hook throws I/O error', () => {
    const tracker = new WorkstreamSyncTracker({
      onPersist: (rec) => {
        if (rec.stage === 'IN_DEVELOPMENT') throw new Error('disk write timeout');
      },
    });
    tracker.upsertItem({ issueKey: 'ENG-55', title: 'Resilience test', type: 'ENHANCEMENT', stage: 'BACKLOG', revision: 0, updatedAtMs: 100, unitTestsPassed: false });
    assert.throws(() => tracker.transitionStage('ENG-55', 'IN_DEVELOPMENT', { updatedAtMs: 200 }), /disk write timeout/);
    assert.equal(tracker.getItem('ENG-55').stage, 'BACKLOG');
    assert.equal(tracker.getItem('ENG-55').revision, 0);
  });

  test('6. Property invariant: replica merge is deterministic and never regresses newer revisions', () => {
    const peerA = new WorkstreamSyncTracker();
    const peerB = new WorkstreamSyncTracker();
    const v1 = { issueKey: 'DEF-9', title: 'Fix sync ordering', type: 'DEFECT', stage: 'IN_DEVELOPMENT', revision: 1, updatedAtMs: 100, unitTestsPassed: false };
    const v2 = {
      issueKey: 'DEF-9',
      title: 'Fix sync ordering',
      type: 'DEFECT',
      stage: 'VERIFIED',
      revision: 3,
      updatedAtMs: 300,
      unitTestsPassed: true,
      sourceControl: { branch: 'fix/sync', commitSha: 'abcdef1' },
      diagnostic: { symptom: 'Stale replay', rootCause: 'Missing monotonic guard', recordedAtMs: 250 },
    };
    const rA = peerA.mergeReplica([v1, v2]);
    const rB = peerB.mergeReplica([v2, v1]);
    assert.deepEqual(rA, { applied: 2, skippedStale: 0 });
    assert.deepEqual(rB, { applied: 1, skippedStale: 1 });
    assert.deepEqual(peerA.getItem('DEF-9'), peerB.getItem('DEF-9'));
  });
});
