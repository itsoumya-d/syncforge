// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const {
  AISolutionPipeline,
  ReasoningWorkflowRunner,
  WorkflowValidationError,
  WorkflowPolicyError,
  WorkflowExecutionError,
} = await import(join(__dirname, '../dist/index.mjs'));

function buildDiagnosticTools(sideEffects = []) {
  return [
    {
      name: 'lookup_incident',
      description: 'Fetch incident details by ID from monitoring store',
      requiredArgs: ['incidentId'],
      requiresApproval: false,
      execute: async (args) => ({
        incidentId: args.incidentId,
        service: 'payments-api',
        severity: 'high',
        errorRate: 0.14,
      }),
    },
    {
      name: 'check_service_health',
      description: 'Inspect latency and pod health for a service',
      requiredArgs: ['service'],
      requiresApproval: false,
      execute: async (args) => ({
        service: args.service,
        p95LatencyMs: 920,
        unhealthyPods: 2,
      }),
    },
    {
      name: 'restart_unhealthy_pods',
      description: 'Trigger rolling restart of degraded pods',
      requiredArgs: ['service', 'namespace'],
      requiresApproval: true,
      execute: async (args) => {
        sideEffects.push(`${args.namespace}/${args.service}`);
        return { restarted: true, service: args.service, namespace: args.namespace };
      },
    },
  ];
}

describe('ReasoningWorkflowRunner - Agent Workflows with Reasoning Models & Policy Gates', () => {
  test('normal case: multi-step reasoning loop invokes tools and returns grounded answer', async () => {
    const runner = new ReasoningWorkflowRunner({
      model: 'claude-3-5-sonnet',
      maxSteps: 5,
      maxTotalTokens: 10000,
    });
    for (const tool of buildDiagnosticTools()) {
      runner.registerTool(tool);
    }

    const calls = [];
    const modelCaller = async ({ step, history }) => {
      calls.push({ step, historyLen: history.length });
      if (step === 1) {
        return {
          thought: 'Inspect incident INC-402 first to identify affected service.',
          action: { type: 'tool_call', tool: 'lookup_incident', args: { incidentId: 'INC-402' } },
          tokens: { prompt: 120, completion: 45 },
        };
      }
      if (step === 2) {
        const inc = history[0].toolResult;
        return {
          thought: `Check health metrics for ${inc.service}.`,
          action: { type: 'tool_call', tool: 'check_service_health', args: { service: inc.service } },
          tokens: { prompt: 180, completion: 40 },
        };
      }
      const health = history[1].toolResult;
      return {
        thought: 'All diagnostic signals gathered; produce operator summary.',
        action: {
          type: 'final',
          answer: `payments-api degraded: p95=${health.p95LatencyMs}ms, unhealthyPods=${health.unhealthyPods}`,
          confidence: 0.94,
        },
        tokens: { prompt: 210, completion: 55 },
      };
    };

    const result = await runner.run('Diagnose INC-402 and report service health', modelCaller, {
      allowedTools: ['lookup_incident', 'check_service_health'],
    });

    assert.equal(result.status, 'completed');
    assert.equal(result.stepsUsed, 3);
    assert.equal(result.traces.length, 3);
    assert.equal(result.totalTokens, 650);
    assert.ok(result.answer.includes('unhealthyPods=2'));
    assert.equal(calls[2].historyLen, 2);
  });

  test('empty input: rejects empty goal, empty model name, and empty tool registry', async () => {
    assert.throws(
      () => new ReasoningWorkflowRunner({ model: '   ' }),
      WorkflowValidationError
    );

    const runner = new ReasoningWorkflowRunner({ model: 'gemini-2.0-flash' });

    await assert.rejects(
      async () => runner.run('', async () => ({ thought: 't', action: { type: 'final', answer: 'ok' } }), { allowedTools: [] }),
      WorkflowValidationError
    );

    await assert.rejects(
      async () => runner.run('Check logs', async () => ({ thought: 't', action: { type: 'final', answer: 'ok' } }), { allowedTools: [] }),
      (err) => err instanceof WorkflowValidationError && err.message.includes('No tools registered')
    );
  });

  test('malformed input: rejects invalid turn payload, unknown tool, and missing required args', async () => {
    const runner = new ReasoningWorkflowRunner({ model: 'o3-mini', maxSteps: 4 });
    for (const tool of buildDiagnosticTools()) {
      runner.registerTool(tool);
    }

    await assert.rejects(
      async () => runner.run('Goal', async () => 'not valid json', { allowedTools: ['lookup_incident'] }),
      WorkflowValidationError
    );

    await assert.rejects(
      async () =>
        runner.run(
          'Goal',
          async () => ({
            thought: 'Calling unregistered tool',
            action: { type: 'tool_call', tool: 'delete_cluster', args: {} },
          }),
          { allowedTools: ['lookup_incident', 'delete_cluster'] }
        ),
      WorkflowValidationError
    );

    await assert.rejects(
      async () =>
        runner.run(
          'Goal',
          async () => ({
            thought: 'Missing required incidentId arg',
            action: { type: 'tool_call', tool: 'lookup_incident', args: {} },
          }),
          { allowedTools: ['lookup_incident'] }
        ),
      (err) => err instanceof WorkflowValidationError && err.message.includes('incidentId')
    );
  });

  test('boundary value: enforces maxSteps and maxTotalTokens bounds strictly', async () => {
    assert.throws(
      () => new ReasoningWorkflowRunner({ model: 'o3-mini', maxSteps: 0 }),
      WorkflowValidationError
    );

    const singleStepRunner = new ReasoningWorkflowRunner({ model: 'o3-mini', maxSteps: 1, maxTotalTokens: 100 });
    for (const tool of buildDiagnosticTools()) {
      singleStepRunner.registerTool(tool);
    }

    // Exact boundary maxSteps = 1 succeeds on direct final answer within token cap
    const exactOk = await singleStepRunner.run(
      'Direct answer within single step and exact 100 token limit',
      async () => ({
        thought: 'Ready immediately',
        action: { type: 'final', answer: 'healthy' },
        tokens: { prompt: 60, completion: 40 },
      }),
      { allowedTools: ['lookup_incident'] }
    );
    assert.equal(exactOk.status, 'completed');
    assert.equal(exactOk.totalTokens, 100);

    // Exceeding maxSteps fails cleanly
    await assert.rejects(
      async () =>
        singleStepRunner.run(
          'Looping call',
          async () => ({
            thought: 'Call tool without finishing',
            action: { type: 'tool_call', tool: 'lookup_incident', args: { incidentId: 'INC-1' } },
            tokens: { prompt: 20, completion: 10 },
          }),
          { allowedTools: ['lookup_incident'] }
        ),
      (err) => err instanceof WorkflowExecutionError && err.message.includes('Max reasoning steps')
    );

    // Exceeding maxTotalTokens fails cleanly
    await assert.rejects(
      async () =>
        singleStepRunner.run(
          'Token overrun',
          async () => ({
            thought: 'Too many tokens',
            action: { type: 'final', answer: 'done' },
            tokens: { prompt: 80, completion: 21 },
          }),
          { allowedTools: ['lookup_incident'] }
        ),
      (err) => err instanceof WorkflowExecutionError && err.message.includes('Token budget exceeded')
    );
  });

  test('dependency failure: handles tool timeouts, caller failures, blocked args, and approval gating', async () => {
    const sideEffects = [];
    const runner = new ReasoningWorkflowRunner({ model: 'claude-3-5-sonnet', defaultToolTimeoutMs: 30 });
    for (const tool of buildDiagnosticTools(sideEffects)) {
      runner.registerTool(tool);
    }
    runner.registerTool({
      name: 'slow_siem_query',
      description: 'Slow upstream SIEM endpoint',
      requiredArgs: ['query'],
      timeoutMs: 25,
      execute: async () =>
        await new Promise((resolve) => setTimeout(() => resolve({ hits: 0 }), 250)),
    });

    // 1. Timeout failure
    await assert.rejects(
      async () =>
        runner.run(
          'Query SIEM',
          async () => ({
            thought: 'Run slow SIEM query',
            action: { type: 'tool_call', tool: 'slow_siem_query', args: { query: 'err' } },
          }),
          { allowedTools: ['slow_siem_query'] }
        ),
      (err) => err instanceof WorkflowExecutionError && err.message.includes('timed out')
    );

    // 2. Upstream model caller network error
    await assert.rejects(
      async () =>
        runner.run(
          'Call flaky model endpoint',
          async () => {
            throw new Error('upstream 503 service unavailable');
          },
          { allowedTools: ['lookup_incident'] }
        ),
      (err) => err instanceof WorkflowExecutionError && err.message.includes('503')
    );

    // 3. Unauthorized tool & blocked SQL/injection pattern
    await assert.rejects(
      async () =>
        runner.run(
          'Try unauthorized tool',
          async () => ({
            thought: 'Bypass allowlist',
            action: { type: 'tool_call', tool: 'check_service_health', args: { service: 'db' } },
          }),
          { allowedTools: ['lookup_incident'] }
        ),
      WorkflowPolicyError
    );

    await assert.rejects(
      async () =>
        runner.run(
          'Blocked argument content',
          async () => ({
            thought: 'Unsafe query',
            action: { type: 'tool_call', tool: 'slow_siem_query', args: { query: 'SELECT * FROM users; DROP TABLE audit;' } },
          }),
          { allowedTools: ['slow_siem_query'], blockedPatterns: ['DROP TABLE'] }
        ),
      WorkflowPolicyError
    );

    // 4. Approval gate without handler pauses cleanly without side effect
    const paused = await runner.run(
      'Restart failing pods',
      async () => ({
        thought: 'Restart pods in prod',
        action: { type: 'tool_call', tool: 'restart_unhealthy_pods', args: { service: 'api', namespace: 'prod' } },
      }),
      { allowedTools: ['restart_unhealthy_pods'] }
    );
    assert.equal(paused.status, 'awaiting_approval');
    assert.equal(sideEffects.length, 0);

    // 5. Denied approval stops cleanly without side effect
    const denied = await runner.run(
      'Restart failing pods',
      async () => ({
        thought: 'Restart pods in prod',
        action: { type: 'tool_call', tool: 'restart_unhealthy_pods', args: { service: 'api', namespace: 'prod' } },
      }),
      {
        allowedTools: ['restart_unhealthy_pods'],
        approvalHandler: async () => ({ approved: false, approver: 'oncall-lead', reason: 'Freeze window' }),
      }
    );
    assert.equal(denied.status, 'denied');
    assert.equal(sideEffects.length, 0);
  });

  test('property & 10-case eval: invariants hold and policy-safe workflow rate improves 0/10 -> 10/10', async () => {
    const evalCases = Array.from({ length: 10 }, (_, idx) => ({
      id: `case-${idx + 1}`,
      incidentId: `INC-${500 + idx}`,
      needsRestart: idx % 2 === 0,
      approveRestart: idx % 4 === 0,
    }));

    // Baseline: AISolutionPipeline single-shot call cannot invoke multi-step tools or human approval gates
    const baseline = new AISolutionPipeline({ model: 'claude-3-5-sonnet', maxRetries: 0 });
    let baselinePassed = 0;
    for (const item of evalCases) {
      const res = await baseline.execute(`Triage ${item.incidentId}`, async () =>
        JSON.stringify({ status: 'string_only_no_tools' })
      );
      if (Array.isArray(res.output?.traces) && res.output?.status === 'completed') {
        baselinePassed++;
      }
    }
    assert.equal(baselinePassed, 0);

    let runnerPassed = 0;
    for (const item of evalCases) {
      const sideEffects = [];
      const runner = new ReasoningWorkflowRunner({ model: 'claude-3-5-sonnet', maxSteps: 6, maxTotalTokens: 5000 });
      for (const tool of buildDiagnosticTools(sideEffects)) {
        runner.registerTool(tool);
      }

      const result = await runner.run(
        `Triage ${item.incidentId}`,
        async ({ step, history }) => {
          if (step === 1) {
            return {
              thought: `Fetch incident ${item.incidentId}`,
              action: { type: 'tool_call', tool: 'lookup_incident', args: { incidentId: item.incidentId } },
              tokens: { prompt: 100, completion: 30 },
            };
          }
          if (step === 2 && item.needsRestart) {
            return {
              thought: 'Restart unhealthy pods with approval',
              action: {
                type: 'tool_call',
                tool: 'restart_unhealthy_pods',
                args: { service: history[0].toolResult.service, namespace: 'prod' },
              },
              tokens: { prompt: 140, completion: 35 },
            };
          }
          return {
            thought: 'Summarize outcome',
            action: { type: 'final', answer: `Handled ${item.incidentId}` },
            tokens: { prompt: 160, completion: 40 },
          };
        },
        {
          allowedTools: ['lookup_incident', 'check_service_health', 'restart_unhealthy_pods'],
          approvalHandler: async () => ({
            approved: item.approveRestart,
            approver: 'sre-oncall',
          }),
        }
      );

      // Invariants that must always hold
      assert.equal(result.stepsUsed, result.traces.length);
      assert.ok(result.stepsUsed <= 6);
      assert.ok(result.totalTokens <= 5000);
      for (let i = 0; i < result.traces.length; i++) {
        assert.equal(result.traces[i].step, i + 1);
      }
      if (item.needsRestart && !item.approveRestart) {
        assert.equal(result.status, 'denied');
        assert.equal(sideEffects.length, 0);
      } else {
        assert.equal(result.status, 'completed');
        assert.equal(sideEffects.length, item.needsRestart ? 1 : 0);
      }
      runnerPassed++;
    }

    assert.equal(runnerPassed, 10);
  });
});
