// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const {
  SyncForge,
  AutomatedTestScriptEngine,
  TestStepType
} = await import(join(__dirname, '../dist/index.mjs'));

describe('AutomatedTestScriptEngine', () => {
  test('1. Normal case: executes declarative CRUD and assertion steps with 100% pass rate', async () => {
    const db = new SyncForge({ dbName: 'test-qa-normal-' + Math.random().toString(36).substring(2, 9) });
    const engine = new AutomatedTestScriptEngine();

    const suite = {
      suiteId: 'suite-user-flow',
      name: 'User Flow Automation Script',
      steps: [
        {
          id: 'step-1',
          type: TestStepType.SET,
          collection: 'users',
          docId: 'usr-101',
          payload: { name: 'Alice', role: 'admin', balance: 50 }
        },
        {
          id: 'step-2',
          type: TestStepType.ASSERT_EXISTS,
          collection: 'users',
          docId: 'usr-101'
        },
        {
          id: 'step-3',
          type: TestStepType.ASSERT_EQUALS,
          collection: 'users',
          docId: 'usr-101',
          field: 'role',
          expected: 'admin'
        },
        {
          id: 'step-4',
          type: TestStepType.ASSERT_COUNT,
          collection: 'users',
          expected: 1
        },
        {
          id: 'step-5',
          type: TestStepType.DELETE,
          collection: 'users',
          docId: 'usr-101'
        },
        {
          id: 'step-6',
          type: TestStepType.ASSERT_NOT_EXISTS,
          collection: 'users',
          docId: 'usr-101'
        }
      ]
    };

    const report = await engine.runSuite(db, suite);
    assert.equal(report.suiteId, 'suite-user-flow');
    assert.equal(report.totalSteps, 6);
    assert.equal(report.passedSteps, 6);
    assert.equal(report.failedSteps, 0);
    assert.equal(report.passRatePercent, 100.0);
    assert.equal(report.status, 'PASSED');
    assert.ok(report.durationMs >= 0);
  });

  test('2. Empty input validation: rejects empty suite IDs, names, or empty step IDs', async () => {
    const db = new SyncForge({ dbName: 'test-qa-empty-' + Math.random().toString(36).substring(2, 9) });
    const engine = new AutomatedTestScriptEngine();

    await assert.rejects(
      async () => engine.runSuite(db, null),
      /suite must be an object/
    );

    await assert.rejects(
      async () => engine.runSuite(db, { suiteId: '', name: 'Test', steps: [] }),
      /suite.suiteId must be a non-empty string/
    );

    await assert.rejects(
      async () => engine.runSuite(db, { suiteId: 's1', name: '   ', steps: [] }),
      /suite.name must be a non-empty string/
    );

    await assert.rejects(
      async () => engine.executeStep(db, { id: '', type: TestStepType.SET, collection: 'c' }),
      /step.id must be a non-empty string/
    );

    await assert.rejects(
      async () => engine.executeStep(db, { id: 's1', type: TestStepType.SET, collection: '' }),
      /step.collection must be a non-empty string/
    );
  });

  test('3. Malformed input: catches unsupported step types and negative timeouts', async () => {
    const db = new SyncForge({ dbName: 'test-qa-malformed-' + Math.random().toString(36).substring(2, 9) });
    const engine = new AutomatedTestScriptEngine();

    await assert.rejects(
      async () => engine.executeStep(db, {
        id: 's-bad',
        type: 'UNSUPPORTED_ACTION',
        collection: 'test'
      }),
      /Unsupported step type 'UNSUPPORTED_ACTION'/
    );

    await assert.rejects(
      async () => engine.executeStep(db, {
        id: 's-timeout',
        type: TestStepType.WAIT,
        collection: 'test',
        timeoutMs: -50
      }),
      /step.timeoutMs must be a non-negative number/
    );
  });

  test('4. Boundary values: 0 steps suite, boundary collection count (0 vs positive), single-step scripts', async () => {
    const db = new SyncForge({ dbName: 'test-qa-boundary-' + Math.random().toString(36).substring(2, 9) });
    const engine = new AutomatedTestScriptEngine();

    // Empty suite
    const emptySuite = {
      suiteId: 'suite-empty',
      name: 'Empty Suite',
      steps: []
    };
    const emptyReport = await engine.runSuite(db, emptySuite);
    assert.equal(emptyReport.totalSteps, 0);
    assert.equal(emptyReport.passedSteps, 0);
    assert.equal(emptyReport.passRatePercent, 100.0);
    assert.equal(emptyReport.status, 'PASSED');

    // Count 0 boundary
    const countZeroStep = {
      id: 'step-count-zero',
      type: TestStepType.ASSERT_COUNT,
      collection: 'empty_col',
      expected: 0
    };
    const countRes = await engine.executeStep(db, countZeroStep);
    assert.equal(countRes.passed, true);
    assert.equal(countRes.actual, 0);
  });

  test('5. Dependency failure / assertion failure: produces clear error messages and diffs', async () => {
    const db = new SyncForge({ dbName: 'test-qa-fail-' + Math.random().toString(36).substring(2, 9) });
    const engine = new AutomatedTestScriptEngine();

    // Prepare a doc
    await db.collection('accounts').set('acc-1', { status: 'ACTIVE', tier: 'standard' });

    // Expecting GOLD tier should fail with clear diagnostic
    const failingStep = {
      id: 'step-fail-assertion',
      type: TestStepType.ASSERT_EQUALS,
      collection: 'accounts',
      docId: 'acc-1',
      field: 'tier',
      expected: 'gold'
    };

    const res = await engine.executeStep(db, failingStep);
    assert.equal(res.passed, false);
    assert.equal(res.actual, 'standard');
    assert.equal(res.expected, 'gold');
    assert.ok(res.error && res.error.includes('Assertion failed: expected "gold", got "standard"'));

    // Suite containing the failure
    const suite = {
      suiteId: 'suite-failing',
      name: 'Failing Suite',
      steps: [failingStep]
    };
    const report = await engine.runSuite(db, suite);
    assert.equal(report.status, 'FAILED');
    assert.equal(report.failedSteps, 1);
    assert.equal(report.passRatePercent, 0.0);
  });

  test('6. Invariance property: pass rate is strictly bounded in [0.0, 100.0] and totalSteps === passedSteps + failedSteps', async () => {
    const db = new SyncForge({ dbName: 'test-qa-inv-' + Math.random().toString(36).substring(2, 9) });
    const engine = new AutomatedTestScriptEngine();

    // Generate 10 steps (5 pass, 5 fail)
    const steps = [];
    for (let i = 0; i < 5; i++) {
      steps.push({
        id: `step-pass-${i}`,
        type: TestStepType.SET,
        collection: 'inv_col',
        docId: `doc-${i}`,
        payload: { val: i }
      });
    }
    for (let i = 0; i < 5; i++) {
      steps.push({
        id: `step-fail-${i}`,
        type: TestStepType.ASSERT_EQUALS,
        collection: 'inv_col',
        docId: `doc-${i}`,
        field: 'val',
        expected: 9999 // deliberate mismatch
      });
    }

    const suite = {
      suiteId: 'suite-invariance',
      name: 'Invariance Verification Suite',
      steps
    };

    const report = await engine.runSuite(db, suite);
    assert.equal(report.totalSteps, 10);
    assert.equal(report.passedSteps, 5);
    assert.equal(report.failedSteps, 5);
    assert.equal(report.totalSteps, report.passedSteps + report.failedSteps);
    assert.ok(report.passRatePercent >= 0.0 && report.passRatePercent <= 100.0);
    assert.equal(report.passRatePercent, 50.0);
    assert.equal(report.status, 'FAILED');

    // Multi-instance convergence test
    const db2 = new SyncForge({ dbName: 'test-qa-inv-2-' + Math.random().toString(36).substring(2, 9) });
    const conv = await engine.verifyConvergence(db, db2, 'inv_col');
    assert.equal(conv.converged, false);
    assert.ok(conv.diffs.length > 0);
  });
});
