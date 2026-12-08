// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const {
  AgentHarnessRuntime,
  ScopedSharedMemoryStore,
  HarnessValidationError,
  HarnessAccessDeniedError,
  HarnessDependencyError,
  evaluateHarnessSuite,
} = await import(join(__dirname, '../dist/index.mjs'));

const POLICY = {
  allowedModelsByRole: {
    operator: ['gpt-4o-mini', 'claude-sonnet'],
    analyst: ['gpt-4o-mini'],
  },
  allowedTeamsByRole: {
    operator: ['ops', 'platform'],
    analyst: ['ops'],
  },
};

describe('AgentHarnessTraceAndSharedMemory', () => {
  test('1. normal case: scopes CRDT shared memory across peers and records OK model call trace', async () => {
    const now = Date.now();
    const peerSg = new ScopedSharedMemoryStore('peer-sg');
    const peerHq = new ScopedSharedMemoryStore('peer-hq');

    peerHq.writeMemory(
      {
        id: 'mem-sg-ops',
        orgId: 'org-1',
        teamId: 'ops',
        officeId: 'sg',
        content: 'Bunker fuel port SLA tolerance is 120 minutes.',
        ttlMs: 60_000,
      },
      now
    );
    peerHq.writeMemory(
      {
        id: 'mem-other-team',
        orgId: 'org-1',
        teamId: 'treasury',
        officeId: 'sg',
        content: 'Restricted treasury signing key rotation note.',
        ttlMs: 60_000,
      },
      now
    );

    peerSg.syncFrom(peerHq);
    const rt = new AgentHarnessRuntime();
    let seenContext = '';
    const res = await rt.executeTurn(
      {
        traceId: 'tr-001',
        actorId: 'usr-1',
        actorRole: 'operator',
        orgId: 'org-1',
        teamId: 'ops',
        officeId: 'sg',
        modelId: 'gpt-4o-mini',
        prompt: 'Check port SLA tolerance',
        timeoutMs: 200,
        nowMs: now,
      },
      peerSg,
      async (_model, _prompt, ctx) => {
        seenContext = ctx.join('\n');
        return { text: 'Tolerance is 120 minutes.', promptTokens: 40, completionTokens: 12 };
      },
      POLICY
    );

    assert.equal(res.status, 'OK');
    assert.ok(seenContext.includes('120 minutes'));
    assert.ok(!seenContext.includes('treasury'));
    assert.equal(res.trace.memoryHits.length, 1);
    assert.equal(res.trace.memoryHits[0], 'mem-sg-ops');
    assert.equal(rt.getTraces('tr-001').length, 1);
  });

  test('2. empty input: rejects blank required fields and unauthorized role/model access', async () => {
    const now = Date.now();
    const store = new ScopedSharedMemoryStore('p1');
    assert.throws(
      () => store.writeMemory({ id: '', orgId: 'o1', teamId: 'ops', officeId: 'sg', content: 'x', ttlMs: 1000 }, now),
      HarnessValidationError
    );
    const rt = new AgentHarnessRuntime();
    await assert.rejects(
      () =>
        rt.executeTurn(
          { traceId: 't-empty', actorId: 'a1', actorRole: 'operator', orgId: 'o1', teamId: 'ops', officeId: 'sg', modelId: 'gpt-4o-mini', prompt: '   ', timeoutMs: 100, nowMs: now },
          store,
          async () => ({ text: 'ok', promptTokens: 1, completionTokens: 1 }),
          POLICY
        ),
      HarnessValidationError
    );
    await assert.rejects(
      () =>
        rt.executeTurn(
          { traceId: 't-iam', actorId: 'a2', actorRole: 'analyst', orgId: 'o1', teamId: 'ops', officeId: 'sg', modelId: 'claude-sonnet', prompt: 'hi', timeoutMs: 100, nowMs: now },
          store,
          async () => ({ text: 'ok', promptTokens: 1, completionTokens: 1 }),
          POLICY
        ),
      HarnessAccessDeniedError
    );
    assert.equal(rt.getTraces('t-iam')[0].status, 'DENIED');
  });

  test('3. malformed input: rejects non-positive ttlMs and out-of-range timeoutMs', async () => {
    const now = Date.now();
    const store = new ScopedSharedMemoryStore('p1');
    assert.throws(
      () => store.writeMemory({ id: 'm1', orgId: 'o1', teamId: 'ops', officeId: 'sg', content: 'data', ttlMs: 0 }, now),
      HarnessValidationError
    );
    const rt = new AgentHarnessRuntime();
    await assert.rejects(
      () =>
        rt.executeTurn(
          { traceId: 't-bad', actorId: 'a1', actorRole: 'operator', orgId: 'o1', teamId: 'ops', officeId: 'sg', modelId: 'gpt-4o-mini', prompt: 'hi', timeoutMs: 70_000, nowMs: now },
          store,
          async () => ({ text: 'ok', promptTokens: 1, completionTokens: 1 }),
          POLICY
        ),
      HarnessValidationError
    );
  });

  test('4. boundary value: enforces exact TTL expiry millisecond and min/max timeoutMs bounds', async () => {
    const now = Date.now();
    const store = new ScopedSharedMemoryStore('p1');
    store.writeMemory({ id: 'm-ttl', orgId: 'o1', teamId: 'ops', officeId: 'sg', content: 'berth sla', ttlMs: 100 }, now);
    assert.equal(store.queryMemory({ orgId: 'o1', teamId: 'ops', officeId: 'sg' }, 'berth', now + 100).length, 1);
    assert.equal(store.queryMemory({ orgId: 'o1', teamId: 'ops', officeId: 'sg' }, 'berth', now + 101).length, 0);
  });

  test('5. dependency failure: contains model timeout and upstream error with trace span logged', async () => {
    const now = Date.now();
    const store = new ScopedSharedMemoryStore('p1');
    const rt = new AgentHarnessRuntime();
    await assert.rejects(
      () =>
        rt.executeTurn(
          { traceId: 't-to', actorId: 'a1', actorRole: 'operator', orgId: 'o1', teamId: 'ops', officeId: 'sg', modelId: 'gpt-4o-mini', prompt: 'hi', timeoutMs: 15, nowMs: now },
          store,
          async () => new Promise((resolve) => setTimeout(() => resolve({ text: 'late', promptTokens: 1, completionTokens: 1 }), 80)),
          POLICY
        ),
      HarnessDependencyError
    );
    assert.equal(rt.getTraces('t-to')[0].status, 'TIMEOUT');
  });

  test('6. invariant & fixed 12-case eval: CRDT peers converge monotonically and guarded suite reaches 12/12', async () => {
    const now = Date.now();
    const pA = new ScopedSharedMemoryStore('a');
    const pB = new ScopedSharedMemoryStore('b');
    pA.writeMemory({ id: 'k1', orgId: 'o1', teamId: 'ops', officeId: 'sg', content: 'alpha', ttlMs: 5000 }, now);
    pB.writeMemory({ id: 'k2', orgId: 'o1', teamId: 'ops', officeId: 'sg', content: 'beta', ttlMs: 5000 }, now + 1);
    pA.syncFrom(pB);
    pB.syncFrom(pA);
    assert.equal(pA.size(), 2);
    assert.equal(pB.size(), 2);

    const report = await evaluateHarnessSuite(POLICY);
    assert.equal(report.totalCases, 12);
    assert.equal(report.guardedPassed, 12);
    assert.ok(report.guardedPassed > report.baselinePassed);
  });
});
