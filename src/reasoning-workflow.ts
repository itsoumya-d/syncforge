// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).

/** Raised when workflow configuration, registered tools, or turn payloads are invalid. */
export class WorkflowValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkflowValidationError';
  }
}

/** Raised when a tool invocation violates the allowlist, blocked pattern, or approval policy. */
export class WorkflowPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkflowPolicyError';
  }
}

/** Raised when an upstream model call, tool execution, or budget bound fails at runtime. */
export class WorkflowExecutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkflowExecutionError';
  }
}

export type ReasoningAction =
  | { type: 'tool_call'; tool: string; args: Record<string, unknown>; reason?: string }
  | { type: 'final'; answer: string; confidence?: number };

export interface ReasoningTurn {
  thought: string;
  action: ReasoningAction;
  tokens?: { prompt: number; completion: number };
}

export interface WorkflowTool {
  name: string;
  description: string;
  requiredArgs: string[];
  requiresApproval?: boolean;
  timeoutMs?: number;
  execute: (args: Record<string, unknown>) => Promise<unknown> | unknown;
}

export interface ApprovalRequest {
  step: number;
  tool: string;
  args: Record<string, unknown>;
  thought: string;
}

export interface ApprovalDecision {
  approved: boolean;
  approver?: string;
  reason?: string;
}

export interface WorkflowPolicy {
  allowedTools: string[];
  blockedPatterns?: string[];
  approvalHandler?: (request: ApprovalRequest) => Promise<ApprovalDecision> | ApprovalDecision;
}

export interface WorkflowConfig {
  model: string;
  maxSteps?: number;
  maxTotalTokens?: number;
  defaultToolTimeoutMs?: number;
}

export interface WorkflowStepTrace {
  step: number;
  thought: string;
  actionType: 'tool_call' | 'final';
  tool?: string;
  args?: Record<string, unknown>;
  approvalStatus?: 'not_required' | 'approved' | 'denied' | 'awaiting_approval';
  approver?: string;
  toolResult?: unknown;
  durationMs: number;
}

export interface WorkflowRunResult {
  status: 'completed' | 'awaiting_approval' | 'denied';
  model: string;
  goal: string;
  answer: string;
  stepsUsed: number;
  totalTokens: number;
  traces: WorkflowStepTrace[];
}

export type ReasoningModelCaller = (input: {
  goal: string;
  model: string;
  step: number;
  history: ReadonlyArray<WorkflowStepTrace>;
}) => Promise<ReasoningTurn | string> | ReasoningTurn | string;

/** Orchestrates bounded reasoning-model workflows with typed tool calls and approval policies. */
export class ReasoningWorkflowRunner {
  private readonly model: string;
  private readonly maxSteps: number;
  private readonly maxTotalTokens: number;
  private readonly defaultToolTimeoutMs: number;
  private readonly tools = new Map<string, WorkflowTool>();

  constructor(config: WorkflowConfig) {
    if (!config || typeof config.model !== 'string' || config.model.trim() === '') {
      throw new WorkflowValidationError('Workflow config model must be a non-empty string');
    }
    const maxSteps = config.maxSteps ?? 6;
    const maxTotalTokens = config.maxTotalTokens ?? 32_000;
    const defaultToolTimeoutMs = config.defaultToolTimeoutMs ?? 5_000;

    if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 50) {
      throw new WorkflowValidationError('maxSteps must be an integer between 1 and 50');
    }
    if (!Number.isInteger(maxTotalTokens) || maxTotalTokens <= 0) {
      throw new WorkflowValidationError('maxTotalTokens must be a positive integer');
    }
    if (!Number.isFinite(defaultToolTimeoutMs) || defaultToolTimeoutMs <= 0) {
      throw new WorkflowValidationError('defaultToolTimeoutMs must be a positive number');
    }

    this.model = config.model.trim();
    this.maxSteps = maxSteps;
    this.maxTotalTokens = maxTotalTokens;
    this.defaultToolTimeoutMs = defaultToolTimeoutMs;
  }

  /** Registers a typed enterprise tool for controlled workflow invocation. */
  public registerTool(tool: WorkflowTool): void {
    if (!tool || typeof tool.name !== 'string' || tool.name.trim() === '') {
      throw new WorkflowValidationError('Tool name must be a non-empty string');
    }
    if (typeof tool.execute !== 'function') {
      throw new WorkflowValidationError(`Tool '${tool.name}' must provide an execute function`);
    }
    if (!Array.isArray(tool.requiredArgs)) {
      throw new WorkflowValidationError(`Tool '${tool.name}' requiredArgs must be an array`);
    }
    this.tools.set(tool.name.trim(), { ...tool, name: tool.name.trim() });
  }

  /** Runs a multi-step reasoning workflow until completion, policy pause, or bounded limit. */
  public async run(
    goal: string,
    modelCaller: ReasoningModelCaller,
    policy: WorkflowPolicy
  ): Promise<WorkflowRunResult> {
    if (typeof goal !== 'string' || goal.trim() === '') {
      throw new WorkflowValidationError('Workflow goal must be a non-empty string');
    }
    if (this.tools.size === 0) {
      throw new WorkflowValidationError('No tools registered in workflow runner');
    }
    if (typeof modelCaller !== 'function') {
      throw new WorkflowValidationError('modelCaller must be a callable function');
    }
    if (!policy || !Array.isArray(policy.allowedTools)) {
      throw new WorkflowPolicyError('WorkflowPolicy must define an allowedTools array');
    }

    const traces: WorkflowStepTrace[] = [];
    let totalTokens = 0;

    for (let step = 1; step <= this.maxSteps; step++) {
      const turnStart = Date.now();
      const turn = await this.invokeModelTurn(goal.trim(), step, traces, modelCaller);
      const stepTokens = (turn.tokens?.prompt ?? 0) + (turn.tokens?.completion ?? 0);
      totalTokens += stepTokens;

      if (totalTokens > this.maxTotalTokens) {
        throw new WorkflowExecutionError(
          `Token budget exceeded at step ${step}: ${totalTokens} > ${this.maxTotalTokens}`
        );
      }

      if (turn.action.type === 'final') {
        traces.push({
          step,
          thought: turn.thought,
          actionType: 'final',
          durationMs: Date.now() - turnStart,
        });
        return {
          status: 'completed',
          model: this.model,
          goal: goal.trim(),
          answer: turn.action.answer,
          stepsUsed: traces.length,
          totalTokens,
          traces,
        };
      }

      const { tool: toolName, args } = turn.action;
      const registered = this.validateToolCall(toolName, args, policy);

      if (registered.requiresApproval) {
        if (typeof policy.approvalHandler !== 'function') {
          traces.push({
            step,
            thought: turn.thought,
            actionType: 'tool_call',
            tool: toolName,
            args: { ...args },
            approvalStatus: 'awaiting_approval',
            durationMs: Date.now() - turnStart,
          });
          return {
            status: 'awaiting_approval',
            model: this.model,
            goal: goal.trim(),
            answer: `Paused before mutating tool '${toolName}': human approval required`,
            stepsUsed: traces.length,
            totalTokens,
            traces,
          };
        }

        const decision = await policy.approvalHandler({ step, tool: toolName, args: { ...args }, thought: turn.thought });
        if (!decision?.approved) {
          traces.push({
            step,
            thought: turn.thought,
            actionType: 'tool_call',
            tool: toolName,
            args: { ...args },
            approvalStatus: 'denied',
            approver: decision?.approver,
            durationMs: Date.now() - turnStart,
          });
          return {
            status: 'denied',
            model: this.model,
            goal: goal.trim(),
            answer: decision?.reason ?? `Tool '${toolName}' denied by reviewer`,
            stepsUsed: traces.length,
            totalTokens,
            traces,
          };
        }

        const toolResult = await this.executeToolWithTimeout(registered, args);
        traces.push({
          step,
          thought: turn.thought,
          actionType: 'tool_call',
          tool: toolName,
          args: { ...args },
          approvalStatus: 'approved',
          approver: decision.approver,
          toolResult,
          durationMs: Date.now() - turnStart,
        });
        continue;
      }

      const toolResult = await this.executeToolWithTimeout(registered, args);
      traces.push({
        step,
        thought: turn.thought,
        actionType: 'tool_call',
        tool: toolName,
        args: { ...args },
        approvalStatus: 'not_required',
        toolResult,
        durationMs: Date.now() - turnStart,
      });
    }

    throw new WorkflowExecutionError(`Max reasoning steps exceeded (${this.maxSteps})`);
  }

  private async invokeModelTurn(
    goal: string,
    step: number,
    history: ReadonlyArray<WorkflowStepTrace>,
    modelCaller: ReasoningModelCaller
  ): Promise<ReasoningTurn> {
    let rawTurn: ReasoningTurn | string;
    try {
      rawTurn = await modelCaller({ goal, model: this.model, step, history: [...history] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new WorkflowExecutionError(`Model turn ${step} failed: ${msg}`);
    }

    let parsed: unknown = rawTurn;
    if (typeof rawTurn === 'string') {
      try {
        parsed = JSON.parse(rawTurn);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new WorkflowValidationError(`Malformed reasoning turn JSON at step ${step}: ${msg}`);
      }
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new WorkflowValidationError(`Reasoning turn at step ${step} must be an object`);
    }

    const turn = parsed as Partial<ReasoningTurn>;
    if (typeof turn.thought !== 'string' || turn.thought.trim() === '') {
      throw new WorkflowValidationError(`Reasoning turn at step ${step} requires non-empty thought`);
    }
    if (!turn.action || typeof turn.action !== 'object') {
      throw new WorkflowValidationError(`Reasoning turn at step ${step} requires an action object`);
    }

    if (turn.action.type === 'final') {
      if (typeof turn.action.answer !== 'string' || turn.action.answer.trim() === '') {
        throw new WorkflowValidationError(`Final action at step ${step} requires non-empty answer`);
      }
      return turn as ReasoningTurn;
    }

    if (turn.action.type === 'tool_call') {
      if (typeof turn.action.tool !== 'string' || turn.action.tool.trim() === '') {
        throw new WorkflowValidationError(`Tool call at step ${step} requires non-empty tool name`);
      }
      if (!turn.action.args || typeof turn.action.args !== 'object' || Array.isArray(turn.action.args)) {
        throw new WorkflowValidationError(`Tool call at step ${step} requires an args object`);
      }
      return turn as ReasoningTurn;
    }

    throw new WorkflowValidationError(`Unsupported action type at step ${step}`);
  }

  private validateToolCall(
    toolName: string,
    args: Record<string, unknown>,
    policy: WorkflowPolicy
  ): WorkflowTool {
    const registered = this.tools.get(toolName);
    if (!registered) {
      throw new WorkflowValidationError(`Unknown tool requested: '${toolName}'`);
    }
    if (!policy.allowedTools.includes(toolName)) {
      throw new WorkflowPolicyError(`Tool '${toolName}' is not allowed by active WorkflowPolicy`);
    }
    for (const reqArg of registered.requiredArgs) {
      if (!(reqArg in args) || args[reqArg] === undefined || args[reqArg] === null) {
        throw new WorkflowValidationError(`Tool '${toolName}' missing required arg '${reqArg}'`);
      }
    }
    const serializedArgs = JSON.stringify(args).toLowerCase();
    for (const pattern of policy.blockedPatterns ?? []) {
      if (pattern && serializedArgs.includes(pattern.toLowerCase())) {
        throw new WorkflowPolicyError(`Tool '${toolName}' arguments matched blocked pattern '${pattern}'`);
      }
    }
    return registered;
  }

  private async executeToolWithTimeout(
    tool: WorkflowTool,
    args: Record<string, unknown>
  ): Promise<unknown> {
    const timeoutMs = tool.timeoutMs ?? this.defaultToolTimeoutMs;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new WorkflowValidationError(`Invalid timeoutMs for tool '${tool.name}'`);
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new WorkflowExecutionError(`Tool '${tool.name}' timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      });
      return await Promise.race([Promise.resolve(tool.execute(args)), timeoutPromise]);
    } catch (err) {
      if (err instanceof WorkflowExecutionError) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      throw new WorkflowExecutionError(`Tool '${tool.name}' execution failed: ${msg}`);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }
}
