// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).

export class PipelineValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PipelineValidationError';
  }
}

export class ContextLimitExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContextLimitExceededError';
  }
}

export class ModelExecutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelExecutionError';
  }
}

export interface PromptTemplate {
  name: string;
  template: string;
  requiredVariables: string[];
}

export interface PipelineConfig {
  model: string;
  maxContextTokens?: number;
  maxRetries?: number;
  outputSchema?: Record<string, 'string' | 'number' | 'boolean' | 'object' | 'array'>;
}

export interface ExecutionResult<T = any> {
  success: boolean;
  output: T;
  rawText: string;
  tokensUsed: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  traceId: string;
  durationMs: number;
  fallbackUsed: boolean;
  error?: string;
}

export interface AuditRecord {
  traceId: string;
  timestamp: string;
  model: string;
  promptLength: number;
  tokensUsed: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  durationMs: number;
  success: boolean;
  fallbackUsed: boolean;
  error?: string;
}

export class AISolutionPipeline {
  private config: Required<PipelineConfig>;
  private auditLogs: AuditRecord[] = [];

  constructor(config: PipelineConfig) {
    if (!config || !config.model || typeof config.model !== 'string' || config.model.trim() === '') {
      throw new PipelineValidationError('Model identifier must be a non-empty string');
    }
    this.config = {
      model: config.model.trim(),
      maxContextTokens: config.maxContextTokens ?? 4000,
      maxRetries: config.maxRetries ?? 2,
      outputSchema: config.outputSchema ?? {},
    };
  }

  public formatPrompt(template: PromptTemplate, variables: Record<string, any>): string {
    if (!template || !template.template || typeof template.template !== 'string' || template.template.trim() === '') {
      throw new PipelineValidationError('Prompt template must have a non-empty template string');
    }

    if (!variables || typeof variables !== 'object') {
      throw new PipelineValidationError('Variables must be a valid non-null object');
    }

    // Verify required variables
    for (const reqVar of template.requiredVariables || []) {
      if (!(reqVar in variables) || variables[reqVar] === undefined || variables[reqVar] === null) {
        throw new PipelineValidationError(`Missing required template variable: ${reqVar}`);
      }
    }

    // Interpolate {{variable}} safely without prototype pollution
    let rendered = template.template;
    for (const [key, val] of Object.entries(variables)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        continue;
      }
      const safeVal = typeof val === 'object' ? JSON.stringify(val) : String(val);
      const pattern = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'g');
      rendered = rendered.replace(pattern, safeVal);
    }

    // Check if any unpopulated variables remain
    const unpopulatedMatch = rendered.match(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/);
    if (unpopulatedMatch) {
      throw new PipelineValidationError(`Unresolved variable placeholder in prompt: ${unpopulatedMatch[0]}`);
    }

    return rendered;
  }

  public resolveContext(documents: Array<Record<string, any>>, maxTokens?: number): string {
    if (!Array.isArray(documents)) {
      throw new PipelineValidationError('Documents must be an array of records');
    }

    const limit = maxTokens ?? this.config.maxContextTokens;
    if (limit <= 0) {
      throw new ContextLimitExceededError('Maximum context token limit must be greater than zero');
    }

    const docStrings: string[] = [];
    let estimatedTokens = 0;

    for (let i = 0; i < documents.length; i++) {
      const doc = documents[i];
      if (!doc || typeof doc !== 'object') {
        continue;
      }
      const serialized = JSON.stringify(doc);
      // Rough heuristic: ~4 characters per token
      const tokensForDoc = Math.ceil(serialized.length / 4);

      if (estimatedTokens + tokensForDoc > limit) {
        // Truncate if first doc alone exceeds limit
        if (docStrings.length === 0) {
          const charLimit = limit * 4;
          const truncated = serialized.slice(0, charLimit) + '... [TRUNCATED]';
          docStrings.push(`[Document 0 (truncated)]\n${truncated}`);
        }
        break;
      }

      estimatedTokens += tokensForDoc;
      docStrings.push(`[Document ${i}]\n${serialized}`);
    }

    return docStrings.join('\n\n');
  }

  public async execute<T = any>(
    prompt: string,
    modelCaller: (p: string) => Promise<string>,
    fallback?: () => Promise<T>
  ): Promise<ExecutionResult<T>> {
    if (!prompt || typeof prompt !== 'string' || prompt.trim() === '') {
      throw new PipelineValidationError('Prompt must be a non-empty string');
    }

    if (typeof modelCaller !== 'function') {
      throw new PipelineValidationError('modelCaller must be an executable asynchronous function');
    }

    const traceId = `trace_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const startTime = Date.now();
    let lastError: Error | null = null;
    let attempts = 0;

    while (attempts <= this.config.maxRetries) {
      attempts++;
      try {
        const rawOutput = await modelCaller(prompt);
        if (typeof rawOutput !== 'string') {
          throw new ModelExecutionError('Model response must be a string');
        }

        const durationMs = Date.now() - startTime;
        let parsedOutput: any = rawOutput;

        // If output schema is defined, validate structured output
        if (Object.keys(this.config.outputSchema).length > 0) {
          try {
            parsedOutput = JSON.parse(rawOutput);
          } catch (e: any) {
            throw new PipelineValidationError(`Model output is not valid JSON: ${e.message}`);
          }

          if (!parsedOutput || typeof parsedOutput !== 'object') {
            throw new PipelineValidationError('Parsed model output must be a non-null object');
          }

          for (const [prop, expectedType] of Object.entries(this.config.outputSchema)) {
            if (!(prop in parsedOutput)) {
              throw new PipelineValidationError(`Missing required schema property: ${prop}`);
            }
            const actualType = Array.isArray(parsedOutput[prop]) ? 'array' : typeof parsedOutput[prop];
            if (actualType !== expectedType) {
              throw new PipelineValidationError(
                `Schema type mismatch for '${prop}': expected ${expectedType}, received ${actualType}`
              );
            }
          }
        }

        const promptTokens = Math.ceil(prompt.length / 4);
        const completionTokens = Math.ceil(rawOutput.length / 4);
        const tokensUsed = {
          promptTokens,
          completionTokens,
          totalTokens: promptTokens + completionTokens,
        };

        const result: ExecutionResult<T> = {
          success: true,
          output: parsedOutput,
          rawText: rawOutput,
          tokensUsed,
          traceId,
          durationMs,
          fallbackUsed: false,
        };

        this.recordAudit({
          traceId,
          timestamp: new Date().toISOString(),
          model: this.config.model,
          promptLength: prompt.length,
          tokensUsed,
          durationMs,
          success: true,
          fallbackUsed: false,
        });

        return result;
      } catch (err: any) {
        lastError = err;
        // If it's a schema validation error, do not retry blindly
        if (err instanceof PipelineValidationError) {
          break;
        }
      }
    }

    // If retries failed, attempt fallback if provided
    if (fallback && typeof fallback === 'function') {
      try {
        const fallbackOutput = await fallback();
        const durationMs = Date.now() - startTime;
        const promptTokens = Math.ceil(prompt.length / 4);
        const tokensUsed = { promptTokens, completionTokens: 0, totalTokens: promptTokens };

        const result: ExecutionResult<T> = {
          success: true,
          output: fallbackOutput,
          rawText: JSON.stringify(fallbackOutput),
          tokensUsed,
          traceId,
          durationMs,
          fallbackUsed: true,
          error: lastError?.message,
        };

        this.recordAudit({
          traceId,
          timestamp: new Date().toISOString(),
          model: this.config.model,
          promptLength: prompt.length,
          tokensUsed,
          durationMs,
          success: true,
          fallbackUsed: true,
          error: lastError?.message,
        });

        return result;
      } catch (fbErr: any) {
        lastError = new ModelExecutionError(`Fallback execution also failed: ${fbErr.message}`);
      }
    }

    const durationMs = Date.now() - startTime;
    const promptTokens = Math.ceil(prompt.length / 4);
    const tokensUsed = { promptTokens, completionTokens: 0, totalTokens: promptTokens };

    this.recordAudit({
      traceId,
      timestamp: new Date().toISOString(),
      model: this.config.model,
      promptLength: prompt.length,
      tokensUsed,
      durationMs,
      success: false,
      fallbackUsed: false,
      error: lastError?.message || 'Unknown execution error',
    });

    throw lastError || new ModelExecutionError('Pipeline execution failed');
  }

  private recordAudit(record: AuditRecord): void {
    this.auditLogs.push(Object.freeze({ ...record }));
  }

  public getAuditLogs(): ReadonlyArray<AuditRecord> {
    return [...this.auditLogs];
  }

  public clearAuditLogs(): void {
    this.auditLogs = [];
  }
}
