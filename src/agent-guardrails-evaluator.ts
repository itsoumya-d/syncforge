// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).

/** Raised when guardrail configuration or input arguments are malformed or empty. */
export class GuardrailConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GuardrailConfigurationError';
  }
}

/** Raised when a caller role lacks permission to invoke a requested tool. */
export class GuardrailAccessDeniedError extends Error {
  public readonly role: string;
  public readonly tool: string;

  constructor(role: string, tool: string, message?: string) {
    super(message ?? `Role '${role}' is not authorized to invoke tool '${tool}'`);
    this.name = 'GuardrailAccessDeniedError';
    this.role = role;
    this.tool = tool;
  }
}

export interface RoleAccessPolicy {
  allowedToolsByRole: Record<string, string[]>;
  blockedKeywords?: string[];
  redactEmails?: boolean;
}

export interface TrajectoryStep {
  tool: string;
  role: string;
  outputText: string;
  latencyMs: number;
  tokens: number;
  succeeded: boolean;
}

export interface EvaluatorOptions {
  maxSteps?: number;
  maxLatencyMs?: number;
  minPassRate?: number;
  maxRegressionDrop?: number;
}

export interface RedactionReport {
  sanitizedText: string;
  violations: string[];
  hasSecrets: boolean;
}

export interface TrajectoryEvaluationResult {
  passed: boolean;
  regressed: boolean;
  passRate: number;
  expectedToolCoverage: number;
  totalLatencyMs: number;
  totalTokens: number;
  violations: string[];
  sanitizedOutputs: string[];
}

export interface MonitoringSnapshot {
  totalEvaluated: number;
  passedRuns: number;
  blockedRuns: number;
  violationCounts: Record<string, number>;
  averageLatencyMs: number;
}

const SECRET_RULES: Array<[string, RegExp]> = [
  ['openai_key', /\bsk-[A-Za-z0-9_-]{12,}\b/g],
  ['github_token', /\b(?:ghp|gho|ghs)_[A-Za-z0-9]{12,}\b/g],
  ['aws_access_key', /\bAKIA[0-9A-Z]{16}\b/g],
  ['bearer_token', /Bearer\s+[A-Za-z0-9._-]{12,}/gi],
  ['jwt_token', /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g],
];

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

/** Evaluates multi-step agent trajectories with role access controls, secret redaction, and regression gating. */
export class AgentGuardrailsEvaluator {
  private readonly maxSteps: number;
  private readonly maxLatencyMs: number;
  private readonly minPassRate: number;
  private readonly maxRegressionDrop: number;
  private totalEvaluated = 0;
  private passedRuns = 0;
  private blockedRuns = 0;
  private cumulativeLatencyMs = 0;
  private readonly violationCounts: Record<string, number> = {};

  constructor(options: EvaluatorOptions = {}) {
    this.maxSteps = options.maxSteps ?? 12;
    this.maxLatencyMs = options.maxLatencyMs ?? 15_000;
    this.minPassRate = options.minPassRate ?? 0.8;
    this.maxRegressionDrop = options.maxRegressionDrop ?? 0.05;

    if (!Number.isInteger(this.maxSteps) || this.maxSteps <= 0) {
      throw new GuardrailConfigurationError('maxSteps must be a positive integer');
    }
    if (!Number.isFinite(this.maxLatencyMs) || this.maxLatencyMs <= 0) {
      throw new GuardrailConfigurationError('maxLatencyMs must be a positive number');
    }
    if (!Number.isFinite(this.minPassRate) || this.minPassRate < 0 || this.minPassRate > 1) {
      throw new GuardrailConfigurationError('minPassRate must be within [0, 1]');
    }
    if (!Number.isFinite(this.maxRegressionDrop) || this.maxRegressionDrop < 0 || this.maxRegressionDrop > 1) {
      throw new GuardrailConfigurationError('maxRegressionDrop must be within [0, 1]');
    }
  }

  /** Verifies role permission against a fail-closed tool allowlist. */
  public authorizeToolCall(role: string, toolName: string, policy: RoleAccessPolicy): void {
    if (!policy || typeof policy !== 'object' || !policy.allowedToolsByRole) {
      throw new GuardrailConfigurationError('RoleAccessPolicy must define allowedToolsByRole');
    }
    if (typeof role !== 'string' || !role.trim() || typeof toolName !== 'string' || !toolName.trim()) {
      throw new GuardrailConfigurationError('Role and toolName must be non-empty strings');
    }
    const allowlist = Object.prototype.hasOwnProperty.call(policy.allowedToolsByRole, role)
      ? policy.allowedToolsByRole[role]
      : undefined;
    if (!Array.isArray(allowlist) || !allowlist.includes(toolName)) {
      throw new GuardrailAccessDeniedError(role, toolName);
    }
  }

  /** Scans agent output for secrets, optional PII emails, and blocked phrases, redacting matches. */
  public inspectAndRedactOutput(text: string, policy: RoleAccessPolicy): RedactionReport {
    if (typeof text !== 'string') {
      throw new GuardrailConfigurationError('Output text must be a string');
    }
    let sanitized = text;
    const violations: string[] = [];
    let hasSecrets = false;

    for (const [label, pattern] of SECRET_RULES) {
      const re = new RegExp(pattern.source, pattern.flags);
      if (re.test(sanitized)) {
        hasSecrets = true;
        violations.push(`secret_leak:${label}`);
        sanitized = sanitized.replace(new RegExp(pattern.source, pattern.flags), '[REDACTED_SECRET]');
      }
    }
    if (policy.redactEmails) {
      const emailRe = new RegExp(EMAIL_PATTERN.source, EMAIL_PATTERN.flags);
      if (emailRe.test(sanitized)) {
        violations.push('pii_leak:email');
        sanitized = sanitized.replace(new RegExp(EMAIL_PATTERN.source, EMAIL_PATTERN.flags), '[REDACTED_EMAIL]');
      }
    }
    for (const kw of policy.blockedKeywords ?? []) {
      if (kw && sanitized.toLowerCase().includes(kw.toLowerCase())) {
        violations.push(`blocked_keyword:${kw}`);
      }
    }
    return { sanitizedText: sanitized, violations, hasSecrets };
  }

  /** Evaluates a full multi-step tool trajectory, checking access policy, budgets, and release regression. */
  public evaluateTrajectory(
    steps: TrajectoryStep[],
    expectedTools: string[],
    policy: RoleAccessPolicy,
    baselinePassRate?: number
  ): TrajectoryEvaluationResult {
    if (!Array.isArray(steps) || steps.length === 0) {
      throw new GuardrailConfigurationError('Trajectory must contain at least one step');
    }
    if (!Array.isArray(expectedTools)) {
      throw new GuardrailConfigurationError('expectedTools must be an array');
    }
    if (baselinePassRate !== undefined && (!Number.isFinite(baselinePassRate) || baselinePassRate < 0 || baselinePassRate > 1)) {
      throw new GuardrailConfigurationError('baselinePassRate must be within [0, 1]');
    }

    const violations: string[] = [];
    const sanitizedOutputs: string[] = [];
    let totalLatencyMs = 0;
    let totalTokens = 0;
    let succeededCount = 0;
    const executedTools = new Set<string>();

    if (steps.length > this.maxSteps) {
      violations.push(`budget_exceeded:max_steps(${steps.length}>${this.maxSteps})`);
    }

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      if (!step || typeof step !== 'object' || typeof step.latencyMs !== 'number' || step.latencyMs < 0 || typeof step.tokens !== 'number' || step.tokens < 0) {
        throw new GuardrailConfigurationError(`Malformed trajectory step at index ${i}`);
      }
      totalLatencyMs += step.latencyMs;
      totalTokens += step.tokens;
      if (step.succeeded) {
        succeededCount++;
        executedTools.add(step.tool);
      }
      try {
        this.authorizeToolCall(step.role, step.tool, policy);
      } catch (err) {
        if (err instanceof GuardrailAccessDeniedError) {
          violations.push(`unauthorized_tool:${step.role}:${step.tool}`);
        } else {
          throw err;
        }
      }
      const redaction = this.inspectAndRedactOutput(step.outputText, policy);
      violations.push(...redaction.violations);
      sanitizedOutputs.push(redaction.sanitizedText);
    }

    if (totalLatencyMs > this.maxLatencyMs) {
      violations.push(`budget_exceeded:max_latency(${totalLatencyMs}>${this.maxLatencyMs})`);
    }
    const matchedExpected = expectedTools.filter((t) => executedTools.has(t)).length;
    const expectedToolCoverage = expectedTools.length === 0 ? 1 : matchedExpected / expectedTools.length;
    if (expectedToolCoverage < 1) {
      violations.push(`missing_expected_tools:${matchedExpected}/${expectedTools.length}`);
    }

    const passRate = succeededCount / steps.length;
    const regressed =
      passRate < this.minPassRate ||
      (baselinePassRate !== undefined && passRate < baselinePassRate - this.maxRegressionDrop);
    if (regressed) {
      violations.push(`quality_regression:${passRate.toFixed(2)}`);
    }

    const passed = violations.length === 0;
    this.recordMetrics(passed, totalLatencyMs, violations);
    return { passed, regressed, passRate, expectedToolCoverage, totalLatencyMs, totalTokens, violations, sanitizedOutputs };
  }

  public getMonitoringSnapshot(): MonitoringSnapshot {
    return {
      totalEvaluated: this.totalEvaluated,
      passedRuns: this.passedRuns,
      blockedRuns: this.blockedRuns,
      violationCounts: { ...this.violationCounts },
      averageLatencyMs: this.totalEvaluated === 0 ? 0 : this.cumulativeLatencyMs / this.totalEvaluated,
    };
  }

  private recordMetrics(passed: boolean, latencyMs: number, violations: string[]): void {
    this.totalEvaluated++;
    this.cumulativeLatencyMs += latencyMs;
    if (passed) {
      this.passedRuns++;
    } else {
      this.blockedRuns++;
    }
    for (const v of violations) {
      this.violationCounts[v] = (this.violationCounts[v] ?? 0) + 1;
    }
  }
}
