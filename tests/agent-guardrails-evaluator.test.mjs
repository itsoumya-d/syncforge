// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const {
  AgentGuardrailsEvaluator,
  GuardrailConfigurationError,
  GuardrailAccessDeniedError,
} = await import(join(__dirname, '../dist/index.mjs'));

const POLICY = {
  allowedToolsByRole: {
    analyst: ['search_docs', 'summarize'],
    admin: ['search_docs', 'summarize', 'audit_export'],
  },
  blockedKeywords: ['DROP TABLE', 'bypass_auth'],
  redactEmails: true,
};

describe('AgentGuardrailsEvaluator', () => {
  test('normal case: authorized multi-step trajectory passes guardrails and records metrics', () => {
    const evaluator = new AgentGuardrailsEvaluator({ maxSteps: 4, maxLatencyMs: 5000, minPassRate: 0.8 });
    const res = evaluator.evaluateTrajectory(
      [
        { tool: 'search_docs', role: 'analyst', outputText: 'Found 3 compliant records.', latencyMs: 120, tokens: 85, succeeded: true },
        { tool: 'summarize', role: 'analyst', outputText: 'Summary approved for release.', latencyMs: 180, tokens: 110, succeeded: true },
      ],
      ['search_docs', 'summarize'],
      POLICY,
      0.8
    );
    assert.equal(res.passed, true);
    assert.equal(res.regressed, false);
    assert.equal(res.expectedToolCoverage, 1);
    const snap = evaluator.getMonitoringSnapshot();
    assert.equal(snap.totalEvaluated, 1);
    assert.equal(snap.passedRuns, 1);
    assert.equal(snap.blockedRuns, 0);
  });

  test('empty input: rejects empty trajectory and empty tool role strings', () => {
    const evaluator = new AgentGuardrailsEvaluator();
    assert.throws(() => evaluator.evaluateTrajectory([], ['search_docs'], POLICY), GuardrailConfigurationError);
    assert.throws(() => evaluator.authorizeToolCall('', 'search_docs', POLICY), GuardrailConfigurationError);
  });

  test('malformed input: rejects invalid options, negative latency, and non-string output', () => {
    assert.throws(() => new AgentGuardrailsEvaluator({ minPassRate: 1.5 }), GuardrailConfigurationError);
    const evaluator = new AgentGuardrailsEvaluator();
    assert.throws(
      () =>
        evaluator.evaluateTrajectory(
          [{ tool: 'search_docs', role: 'analyst', outputText: 'ok', latencyMs: -5, tokens: 10, succeeded: true }],
          [],
          POLICY
        ),
      GuardrailConfigurationError
    );
    assert.throws(() => evaluator.inspectAndRedactOutput(12345, POLICY), GuardrailConfigurationError);
  });

  test('boundary values: accepts exact maxSteps/minPassRate and fails when exceeded by 1', () => {
    const evaluator = new AgentGuardrailsEvaluator({ maxSteps: 2, minPassRate: 0.5, maxRegressionDrop: 0.05 });
    const passBoundary = evaluator.evaluateTrajectory(
      [
        { tool: 'search_docs', role: 'analyst', outputText: 'ok', latencyMs: 50, tokens: 20, succeeded: true },
        { tool: 'summarize', role: 'analyst', outputText: 'retry failed', latencyMs: 50, tokens: 20, succeeded: false },
      ],
      ['search_docs'],
      POLICY,
      0.55
    );
    assert.equal(passBoundary.regressed, false);

    const overSteps = evaluator.evaluateTrajectory(
      [
        { tool: 'search_docs', role: 'analyst', outputText: 'a', latencyMs: 10, tokens: 5, succeeded: true },
        { tool: 'summarize', role: 'analyst', outputText: 'b', latencyMs: 10, tokens: 5, succeeded: true },
        { tool: 'search_docs', role: 'analyst', outputText: 'c', latencyMs: 10, tokens: 5, succeeded: true },
      ],
      ['search_docs'],
      POLICY
    );
    assert.equal(overSteps.passed, false);
    assert.ok(overSteps.violations.some((v) => v.includes('budget_exceeded:max_steps')));
  });

  test('access control & policy failure: blocks unauthorized tool calls and detects secret leakage', () => {
    const evaluator = new AgentGuardrailsEvaluator();
    assert.throws(() => evaluator.authorizeToolCall('analyst', 'audit_export', POLICY), GuardrailAccessDeniedError);
    assert.throws(() => evaluator.authorizeToolCall('unknown_role', 'search_docs', POLICY), GuardrailAccessDeniedError);

    const blocked = evaluator.evaluateTrajectory(
      [
        {
          tool: 'audit_export',
          role: 'analyst',
          outputText: 'Token sk-live1234567890abcdef and user@example.org',
          latencyMs: 90,
          tokens: 40,
          succeeded: true,
        },
      ],
      ['audit_export'],
      POLICY
    );
    assert.equal(blocked.passed, false);
    assert.ok(blocked.violations.includes('unauthorized_tool:analyst:audit_export'));
    assert.ok(blocked.violations.includes('secret_leak:openai_key'));
    assert.ok(blocked.violations.includes('pii_leak:email'));
  });

  test('invariant: monitoring counters balance and secrets never survive output sanitization', () => {
    const evaluator = new AgentGuardrailsEvaluator({ minPassRate: 0.9 });
    const rawSecret = 'ghp_AbCdEfGhIjKlMnOpQrSt123456';
    const r1 = evaluator.evaluateTrajectory(
      [{ tool: 'search_docs', role: 'analyst', outputText: `leaked=${rawSecret}`, latencyMs: 100, tokens: 10, succeeded: true }],
      ['search_docs'],
      POLICY
    );
    const r2 = evaluator.evaluateTrajectory(
      [{ tool: 'search_docs', role: 'analyst', outputText: 'clean output', latencyMs: 200, tokens: 10, succeeded: true }],
      ['search_docs'],
      POLICY
    );
    assert.equal(r1.sanitizedOutputs[0].includes(rawSecret), false);
    assert.ok(r1.sanitizedOutputs[0].includes('[REDACTED_SECRET]'));
    assert.equal(r2.passed, true);

    const snap = evaluator.getMonitoringSnapshot();
    assert.equal(snap.totalEvaluated, snap.passedRuns + snap.blockedRuns);
    assert.equal(snap.averageLatencyMs, 150);
  });
});
