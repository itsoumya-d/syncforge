// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).

export type AutomationTriggerKind = 'webhook' | 'schedule' | 'mcp_tool' | 'mailhook';

export interface AutomationStep {
  id: string;
  tool: string;
  dependsOn?: string[];
  maxRetries?: number;
  timeoutMs?: number;
}

export interface AutomationWorkflow {
  workflowId: string;
  idempotencyKey: string;
  trigger: AutomationTriggerKind;
  steps: AutomationStep[];
}

export interface StepTrace {
  stepId: string;
  tool: string;
  attempts: number;
  durationMs: number;
  status: 'succeeded' | 'deduplicated';
}

export interface AutomationRunResult {
  workflowId: string;
  idempotencyKey: string;
  executionOrder: string[];
  stepsExecuted: number;
  sideEffectCalls: number;
  traces: StepTrace[];
  outputs: Record<string, unknown>;
}

export type StepRunner = (step: AutomationStep, priorOutputs: Record<string, unknown>) => Promise<unknown>;

/** Raised when an automation workflow definition or idempotency key is empty, cyclic, or invalid. */
export class AutomationValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AutomationValidationError';
  }
}

/** Raised when a downstream tool step exceeds its timeout or retry budget during durable execution. */
export class AutomationExecutionError extends Error {
  public readonly stepId: string;
  public readonly attempts: number;
  public readonly cause?: unknown;

  constructor(stepId: string, attempts: number, message: string, cause?: unknown) {
    super(`Step '${stepId}' failed after ${attempts} attempt(s): ${message}`);
    this.name = 'AutomationExecutionError';
    this.stepId = stepId;
    this.attempts = attempts;
    this.cause = cause;
  }
}

const VALID_TRIGGERS = new Set<AutomationTriggerKind>(['webhook', 'schedule', 'mcp_tool', 'mailhook']);

function topologicalOrder(steps: AutomationStep[]): AutomationStep[] {
  const byId = new Map<string, AutomationStep>();
  for (const s of steps) {
    if (!s || typeof s.id !== 'string' || !s.id.trim() || typeof s.tool !== 'string' || !s.tool.trim()) {
      throw new AutomationValidationError('Each automation step requires non-empty id and tool.');
    }
    if (byId.has(s.id)) throw new AutomationValidationError(`Duplicate step id '${s.id}'.`);
    if (s.maxRetries !== undefined && (!Number.isInteger(s.maxRetries) || s.maxRetries < 0)) {
      throw new AutomationValidationError(`Step '${s.id}' maxRetries must be a non-negative integer.`);
    }
    if (s.timeoutMs !== undefined && (!Number.isFinite(s.timeoutMs) || s.timeoutMs <= 0)) {
      throw new AutomationValidationError(`Step '${s.id}' timeoutMs must be a positive finite number.`);
    }
    byId.set(s.id, s);
  }

  const ordered: AutomationStep[] = [];
  const state = new Map<string, 'visiting' | 'done'>();

  const visit = (step: AutomationStep): void => {
    const cur = state.get(step.id);
    if (cur === 'done') return;
    if (cur === 'visiting') throw new AutomationValidationError(`Cycle detected at step '${step.id}'.`);
    state.set(step.id, 'visiting');
    for (const depId of step.dependsOn ?? []) {
      const dep = byId.get(depId);
      if (!dep) throw new AutomationValidationError(`Step '${step.id}' references unknown dependency '${depId}'.`);
      visit(dep);
    }
    state.set(step.id, 'done');
    ordered.push(step);
  };

  for (const step of steps) visit(step);
  return ordered;
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, stepId: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timeout after ${timeoutMs}ms at '${stepId}'`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Executes an automation workflow DAG in dependency order with bounded retries,
 * per-step timeout bounds, and optional idempotent deduplication across replays.
 */
export async function executeDurableAutomation(
  workflow: AutomationWorkflow,
  runner: StepRunner,
  idempotencyStore?: Map<string, AutomationRunResult>
): Promise<AutomationRunResult> {
  if (!workflow || typeof workflow !== 'object') {
    throw new AutomationValidationError('Workflow payload must be an object.');
  }
  if (!workflow.workflowId?.trim() || !workflow.idempotencyKey?.trim()) {
    throw new AutomationValidationError('workflowId and idempotencyKey must be non-empty strings.');
  }
  if (!VALID_TRIGGERS.has(workflow.trigger)) {
    throw new AutomationValidationError(`Unsupported trigger '${String(workflow.trigger)}'.`);
  }
  if (!Array.isArray(workflow.steps) || workflow.steps.length === 0) {
    throw new AutomationValidationError('Workflow steps must be a non-empty array.');
  }
  if (typeof runner !== 'function') {
    throw new AutomationValidationError('A step runner callback function is required.');
  }

  const ordered = topologicalOrder(workflow.steps);
  const existing = idempotencyStore?.get(workflow.idempotencyKey);
  if (existing) {
    return {
      ...existing,
      sideEffectCalls: 0,
      traces: existing.traces.map((t) => ({ ...t, status: 'deduplicated' as const })),
    };
  }

  const outputs: Record<string, unknown> = {};
  const traces: StepTrace[] = [];
  let sideEffectCalls = 0;

  for (const step of ordered) {
    const maxAttempts = 1 + (step.maxRetries ?? 1);
    const timeoutMs = step.timeoutMs ?? 2000;
    const t0 = Date.now();
    let lastError: unknown;
    let succeeded = false;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        sideEffectCalls += 1;
        outputs[step.id] = await runWithTimeout(Promise.resolve(runner(step, { ...outputs })), timeoutMs, step.id);
        traces.push({
          stepId: step.id,
          tool: step.tool,
          attempts: attempt,
          durationMs: Date.now() - t0,
          status: 'succeeded',
        });
        succeeded = true;
        break;
      } catch (err) {
        lastError = err;
      }
    }

    if (!succeeded) {
      const msg = lastError instanceof Error ? lastError.message : String(lastError);
      throw new AutomationExecutionError(step.id, maxAttempts, msg, lastError);
    }
  }

  const result: AutomationRunResult = {
    workflowId: workflow.workflowId.trim(),
    idempotencyKey: workflow.idempotencyKey.trim(),
    executionOrder: ordered.map((s) => s.id),
    stepsExecuted: ordered.length,
    sideEffectCalls,
    traces,
    outputs,
  };
  idempotencyStore?.set(result.idempotencyKey, result);
  return result;
}
