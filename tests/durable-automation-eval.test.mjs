// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const {
  executeDurableAutomation,
  AutomationValidationError,
  AutomationExecutionError,
} = await import(join(__dirname, '../dist/index.mjs'));

const EVAL_FIXTURES = [
  { id: 'eval-fail-empty-steps', valid: false, wf: { workflowId: 'w1', idempotencyKey: 'k1', trigger: 'webhook', steps: [] } },
  { id: 'eval-fail-missing-key', valid: false, wf: { workflowId: 'w2', idempotencyKey: '  ', trigger: 'webhook', steps: [{ id: 'a', tool: 'ingest' }] } },
  { id: 'eval-fail-bad-trigger', valid: false, wf: { workflowId: 'w3', idempotencyKey: 'k3', trigger: 'ftp', steps: [{ id: 'a', tool: 'ingest' }] } },
  { id: 'eval-fail-cycle', valid: false, wf: { workflowId: 'w4', idempotencyKey: 'k4', trigger: 'schedule', steps: [{ id: 'a', tool: 't1', dependsOn: ['b'] }, { id: 'b', tool: 't2', dependsOn: ['a'] }] } },
  { id: 'eval-fail-unknown-dep', valid: false, wf: { workflowId: 'w5', idempotencyKey: 'k5', trigger: 'mcp_tool', steps: [{ id: 'a', tool: 't1', dependsOn: ['missing'] }] } },
  { id: 'eval-fail-negative-retry', valid: false, wf: { workflowId: 'w6', idempotencyKey: 'k6', trigger: 'mailhook', steps: [{ id: 'a', tool: 't1', maxRetries: -1 }] } },
  { id: 'eval-pass-webhook', valid: true, wf: { workflowId: 'w7', idempotencyKey: 'k7', trigger: 'webhook', steps: [{ id: 'a', tool: 'slack.post' }] } },
  { id: 'eval-pass-schedule', valid: true, wf: { workflowId: 'w8', idempotencyKey: 'k8', trigger: 'schedule', steps: [{ id: 'a', tool: 'sql.rollup' }, { id: 'b', tool: 'llm.summarize', dependsOn: ['a'] }] } },
  { id: 'eval-pass-mcp', valid: true, wf: { workflowId: 'w9', idempotencyKey: 'k9', trigger: 'mcp_tool', steps: [{ id: 'a', tool: 'mcp.read' }, { id: 'b', tool: 'mcp.write', dependsOn: ['a'] }] } },
  { id: 'eval-pass-mailhook', valid: true, wf: { workflowId: 'w10', idempotencyKey: 'k10', trigger: 'mailhook', steps: [{ id: 'a', tool: 'email.parse' }] } },
  { id: 'eval-pass-diamond-dag', valid: true, wf: { workflowId: 'w11', idempotencyKey: 'k11', trigger: 'webhook', steps: [{ id: 'c', tool: 'notify', dependsOn: ['a', 'b'] }, { id: 'a', tool: 'pdf.ingest' }, { id: 'b', tool: 'yt.ingest' }] } },
  { id: 'eval-pass-zero-retry-ok', valid: true, wf: { workflowId: 'w12', idempotencyKey: 'k12', trigger: 'mcp_tool', steps: [{ id: 'a', tool: 'kv.put', maxRetries: 0 }] } },
];

describe('executeDurableAutomation', () => {
  test('normal case: runs multi-step automation DAG in dependency order and records traces', async () => {
    const res = await executeDurableAutomation(
      {
        workflowId: 'wf-genesis-sync',
        idempotencyKey: 'idem-001',
        trigger: 'webhook',
        steps: [
          { id: 'publish', tool: 'slack.notify', dependsOn: ['summarize'] },
          { id: 'ingest', tool: 'knowledge.ingest' },
          { id: 'summarize', tool: 'agent.summarize', dependsOn: ['ingest'] },
        ],
      },
      async (step, prior) => ({ ran: step.tool, prevCount: Object.keys(prior).length })
    );
    assert.deepEqual(res.executionOrder, ['ingest', 'summarize', 'publish']);
    assert.equal(res.stepsExecuted, 3);
    assert.equal(res.sideEffectCalls, 3);
    assert.equal(res.outputs.publish.prevCount, 2);
  });

  test('empty input: rejects missing workflowId, blank idempotencyKey, and empty steps', async () => {
    await assert.rejects(
      executeDurableAutomation({ workflowId: '', idempotencyKey: 'k', trigger: 'webhook', steps: [{ id: 'a', tool: 't' }] }, async () => 'ok'),
      AutomationValidationError
    );
    await assert.rejects(
      executeDurableAutomation({ workflowId: 'w', idempotencyKey: '  ', trigger: 'webhook', steps: [{ id: 'a', tool: 't' }] }, async () => 'ok'),
      AutomationValidationError
    );
    await assert.rejects(
      executeDurableAutomation({ workflowId: 'w', idempotencyKey: 'k', trigger: 'webhook', steps: [] }, async () => 'ok'),
      AutomationValidationError
    );
  });

  test('malformed input: rejects cyclic dependencies, unknown triggers, and negative retries', async () => {
    await assert.rejects(
      executeDurableAutomation(
        { workflowId: 'w-cyc', idempotencyKey: 'k-cyc', trigger: 'schedule', steps: [{ id: 'a', tool: 't', dependsOn: ['b'] }, { id: 'b', tool: 'u', dependsOn: ['a'] }] },
        async () => 'ok'
      ),
      AutomationValidationError
    );
    await assert.rejects(
      executeDurableAutomation(
        { workflowId: 'w-trig', idempotencyKey: 'k-trig', trigger: 'invalid', steps: [{ id: 'a', tool: 't' }] },
        async () => 'ok'
      ),
      AutomationValidationError
    );
  });

  test('boundary values: enforces maxRetries=0 vs transient recovery on retry=1 and step timeout bounds', async () => {
    let calls = 0;
    const recovered = await executeDurableAutomation(
      { workflowId: 'w-retry', idempotencyKey: 'k-retry', trigger: 'mcp_tool', steps: [{ id: 'fetch', tool: 'http.get', maxRetries: 1, timeoutMs: 200 }] },
      async () => {
        calls += 1;
        if (calls === 1) throw new Error('429 rate limited');
        return 'ok';
      }
    );
    assert.equal(recovered.traces[0].attempts, 2);

    await assert.rejects(
      executeDurableAutomation(
        { workflowId: 'w-zero', idempotencyKey: 'k-zero', trigger: 'mcp_tool', steps: [{ id: 'fetch', tool: 'http.get', maxRetries: 0 }] },
        async () => { throw new Error('upstream 502'); }
      ),
      (err) => err instanceof AutomationExecutionError && err.attempts === 1 && err.stepId === 'fetch'
    );
  });

  test('dependency timeout/failure: surfaces AutomationExecutionError when runner exceeds timeoutMs or keeps failing', async () => {
    await assert.rejects(
      executeDurableAutomation(
        { workflowId: 'w-to', idempotencyKey: 'k-to', trigger: 'webhook', steps: [{ id: 'slow', tool: 'llm.call', maxRetries: 0, timeoutMs: 15 }] },
        () => new Promise((resolve) => setTimeout(() => resolve('late'), 80))
      ),
      (err) => err instanceof AutomationExecutionError && err.message.includes('timeout after 15ms')
    );
  });

  test('property & 12-case eval invariant: idempotent replay calls runner once and 12/12 eval cases match expected pass/fail', async () => {
    const store = new Map();
    let invocations = 0;
    const wf = {
      workflowId: 'w-idem',
      idempotencyKey: 'fixed-key-42',
      trigger: 'webhook',
      steps: [{ id: 's1', tool: 'stripe.sync' }, { id: 's2', tool: 'hubspot.upsert', dependsOn: ['s1'] }],
    };
    const first = await executeDurableAutomation(wf, async () => ++invocations, store);
    const replay = await executeDurableAutomation(wf, async () => ++invocations, store);
    assert.equal(invocations, 2);
    assert.equal(first.sideEffectCalls, 2);
    assert.equal(replay.sideEffectCalls, 0);
    assert.ok(replay.traces.every((t) => t.status === 'deduplicated'));

    let matched = 0;
    for (const c of EVAL_FIXTURES) {
      let ok = false;
      try {
        await executeDurableAutomation(c.wf, async () => 'ok');
        ok = true;
      } catch (e) {
        assert.ok(e instanceof AutomationValidationError, c.id);
      }
      assert.equal(ok, c.valid, c.id);
      matched += 1;
    }
    assert.equal(matched, 12);
  });
});
