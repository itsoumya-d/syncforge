// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).

import { SyncForge } from './syncforge';

export enum TestStepType {
  SET = 'SET',
  DELETE = 'DELETE',
  INCREMENT = 'INCREMENT',
  ASSERT_EQUALS = 'ASSERT_EQUALS',
  ASSERT_EXISTS = 'ASSERT_EXISTS',
  ASSERT_NOT_EXISTS = 'ASSERT_NOT_EXISTS',
  ASSERT_COUNT = 'ASSERT_COUNT',
  WAIT = 'WAIT'
}

export interface TestStep {
  id: string;
  type: TestStepType;
  collection: string;
  docId?: string;
  field?: string;
  payload?: any;
  expected?: any;
  timeoutMs?: number;
  description?: string;
}

export interface TestStepResult {
  stepId: string;
  type: TestStepType;
  passed: boolean;
  durationMs: number;
  error?: string;
  actual?: any;
  expected?: any;
  description?: string;
}

export interface TestSuite {
  suiteId: string;
  name: string;
  steps: TestStep[];
  description?: string;
}

export interface TestSuiteReport {
  suiteId: string;
  name: string;
  totalSteps: number;
  passedSteps: number;
  failedSteps: number;
  passRatePercent: number;
  durationMs: number;
  status: 'PASSED' | 'FAILED';
  stepResults: TestStepResult[];
}

function deepEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (a == null || b == null) return a === b;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, k) || !deepEqual(a[k], b[k])) return false;
  }
  return true;
}

export class AutomatedTestScriptEngine {
  /**
   * Execute an individual declarative test step against a SyncForge instance.
   */
  async executeStep(db: SyncForge, step: TestStep): Promise<TestStepResult> {
    if (!step || typeof step !== 'object') {
      throw new TypeError('AutomatedTestScriptEngine: step must be an object');
    }
    if (!step.id || typeof step.id !== 'string' || !step.id.trim()) {
      throw new TypeError('AutomatedTestScriptEngine: step.id must be a non-empty string');
    }
    if (!step.collection || typeof step.collection !== 'string' || !step.collection.trim()) {
      throw new TypeError('AutomatedTestScriptEngine: step.collection must be a non-empty string');
    }
    if (step.timeoutMs !== undefined && (typeof step.timeoutMs !== 'number' || step.timeoutMs < 0)) {
      throw new RangeError('AutomatedTestScriptEngine: step.timeoutMs must be a non-negative number');
    }
    if (!Object.values(TestStepType).includes(step.type)) {
      throw new TypeError(`AutomatedTestScriptEngine: Unsupported step type '${step.type}'`);
    }

    const start = Date.now();
    const col = db.collection(step.collection);

    try {
      switch (step.type) {
        case TestStepType.SET: {
          if (!step.docId || typeof step.docId !== 'string') {
            throw new TypeError(`SET step '${step.id}' requires non-empty string docId`);
          }
          if (step.payload === undefined || typeof step.payload !== 'object' || step.payload === null) {
            throw new TypeError(`SET step '${step.id}' requires object payload`);
          }
          await col.set(step.docId, step.payload);
          return {
            stepId: step.id,
            type: step.type,
            passed: true,
            durationMs: Date.now() - start,
            description: step.description
          };
        }

        case TestStepType.DELETE: {
          if (!step.docId || typeof step.docId !== 'string') {
            throw new TypeError(`DELETE step '${step.id}' requires non-empty string docId`);
          }
          await col.delete(step.docId);
          return {
            stepId: step.id,
            type: step.type,
            passed: true,
            durationMs: Date.now() - start,
            description: step.description
          };
        }

        case TestStepType.INCREMENT: {
          if (!step.docId || typeof step.docId !== 'string') {
            throw new TypeError(`INCREMENT step '${step.id}' requires docId`);
          }
          if (!step.field || typeof step.field !== 'string') {
            throw new TypeError(`INCREMENT step '${step.id}' requires field`);
          }
          const amt = typeof step.payload === 'number' ? step.payload : 1;
          await col.increment(step.docId, step.field, amt);
          return {
            stepId: step.id,
            type: step.type,
            passed: true,
            durationMs: Date.now() - start,
            description: step.description
          };
        }

        case TestStepType.ASSERT_EQUALS: {
          if (!step.docId || typeof step.docId !== 'string') {
            throw new TypeError(`ASSERT_EQUALS step '${step.id}' requires docId`);
          }
          const doc = await col.get(step.docId);
          const actual = step.field ? (doc ? (doc as any)[step.field] : undefined) : doc;
          const passed = deepEqual(actual, step.expected);
          return {
            stepId: step.id,
            type: step.type,
            passed,
            durationMs: Date.now() - start,
            actual,
            expected: step.expected,
            error: passed ? undefined : `Assertion failed: expected ${JSON.stringify(step.expected)}, got ${JSON.stringify(actual)}`,
            description: step.description
          };
        }

        case TestStepType.ASSERT_EXISTS: {
          if (!step.docId || typeof step.docId !== 'string') {
            throw new TypeError(`ASSERT_EXISTS step '${step.id}' requires docId`);
          }
          const doc = await col.get(step.docId);
          const passed = doc !== null && doc !== undefined;
          return {
            stepId: step.id,
            type: step.type,
            passed,
            durationMs: Date.now() - start,
            actual: passed,
            expected: true,
            error: passed ? undefined : `Assertion failed: document '${step.docId}' does not exist`,
            description: step.description
          };
        }

        case TestStepType.ASSERT_NOT_EXISTS: {
          if (!step.docId || typeof step.docId !== 'string') {
            throw new TypeError(`ASSERT_NOT_EXISTS step '${step.id}' requires docId`);
          }
          const doc = await col.get(step.docId);
          const passed = doc === null || doc === undefined;
          return {
            stepId: step.id,
            type: step.type,
            passed,
            durationMs: Date.now() - start,
            actual: !passed,
            expected: false,
            error: passed ? undefined : `Assertion failed: document '${step.docId}' unexpectedly exists`,
            description: step.description
          };
        }

        case TestStepType.ASSERT_COUNT: {
          const docs = await col.getAll();
          const actual = docs.length;
          const expected = typeof step.expected === 'number' ? step.expected : 0;
          const passed = actual === expected;
          return {
            stepId: step.id,
            type: step.type,
            passed,
            durationMs: Date.now() - start,
            actual,
            expected,
            error: passed ? undefined : `Assertion failed: collection count expected ${expected}, got ${actual}`,
            description: step.description
          };
        }

        case TestStepType.WAIT: {
          const duration = typeof step.payload === 'number' ? step.payload : (step.timeoutMs || 10);
          await new Promise((resolve) => setTimeout(resolve, duration));
          return {
            stepId: step.id,
            type: step.type,
            passed: true,
            durationMs: Date.now() - start,
            description: step.description
          };
        }

        default:
          throw new TypeError(`Unhandled step type '${step.type}'`);
      }
    } catch (err: any) {
      return {
        stepId: step.id,
        type: step.type,
        passed: false,
        durationMs: Date.now() - start,
        error: err?.message || String(err),
        description: step.description
      };
    }
  }

  /**
   * Run a full test suite sequentially and produce a structured execution report.
   */
  async runSuite(db: SyncForge, suite: TestSuite): Promise<TestSuiteReport> {
    if (!suite || typeof suite !== 'object') {
      throw new TypeError('AutomatedTestScriptEngine: suite must be an object');
    }
    if (!suite.suiteId || typeof suite.suiteId !== 'string' || !suite.suiteId.trim()) {
      throw new TypeError('AutomatedTestScriptEngine: suite.suiteId must be a non-empty string');
    }
    if (!suite.name || typeof suite.name !== 'string' || !suite.name.trim()) {
      throw new TypeError('AutomatedTestScriptEngine: suite.name must be a non-empty string');
    }
    if (!Array.isArray(suite.steps)) {
      throw new TypeError('AutomatedTestScriptEngine: suite.steps must be an array');
    }

    const start = Date.now();
    const stepResults: TestStepResult[] = [];

    for (const step of suite.steps) {
      const result = await this.executeStep(db, step);
      stepResults.push(result);
    }

    const totalSteps = stepResults.length;
    const passedSteps = stepResults.filter((r) => r.passed).length;
    const failedSteps = totalSteps - passedSteps;
    const passRatePercent = totalSteps > 0 ? Math.round((passedSteps / totalSteps) * 1000) / 10 : 100.0;
    const status = failedSteps === 0 ? 'PASSED' : 'FAILED';

    return {
      suiteId: suite.suiteId,
      name: suite.name,
      totalSteps,
      passedSteps,
      failedSteps,
      passRatePercent,
      durationMs: Date.now() - start,
      status,
      stepResults
    };
  }

  /**
   * Verify CRDT convergence between two distinct SyncForge instances for a given collection.
   */
  async verifyConvergence(
    dbA: SyncForge,
    dbB: SyncForge,
    collectionName: string
  ): Promise<{ converged: boolean; diffs: string[] }> {
    if (!collectionName || typeof collectionName !== 'string' || !collectionName.trim()) {
      throw new TypeError('AutomatedTestScriptEngine: collectionName must be a non-empty string');
    }

    const docsA = await dbA.collection(collectionName).getAll();
    const docsB = await dbB.collection(collectionName).getAll();

    const mapA = new Map(docsA.map((d: any) => [d.id || (d as any)._id, d]));
    const mapB = new Map(docsB.map((d: any) => [d.id || (d as any)._id, d]));

    const diffs: string[] = [];

    for (const [id, valA] of mapA.entries()) {
      if (!mapB.has(id)) {
        diffs.push(`Document '${id}' exists in Node A but missing in Node B`);
      } else {
        const valB = mapB.get(id);
        if (!deepEqual(valA, valB)) {
          diffs.push(`Document '${id}' state mismatch between Node A and Node B: ${JSON.stringify(valA)} vs ${JSON.stringify(valB)}`);
        }
      }
    }

    for (const id of mapB.keys()) {
      if (!mapA.has(id)) {
        diffs.push(`Document '${id}' exists in Node B but missing in Node A`);
      }
    }

    return {
      converged: diffs.length === 0,
      diffs
    };
  }
}
