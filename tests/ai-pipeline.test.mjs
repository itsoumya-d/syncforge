// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const {
  AISolutionPipeline,
  PipelineValidationError,
  ContextLimitExceededError,
  ModelExecutionError,
} = await import(join(__dirname, '../dist/index.mjs'));

describe('AISolutionPipeline - Practical AI Solutions with Reuse & Reliability', () => {
  const sampleTemplate = {
    name: 'document_qa',
    template: 'Context:\n{{context}}\n\nQuestion:\n{{question}}\n\nAnswer in JSON format.',
    requiredVariables: ['context', 'question'],
  };

  test('ai pipeline normal execution with valid template and structured output', async () => {
    const pipeline = new AISolutionPipeline({
      model: 'claude-3-5-sonnet',
      outputSchema: {
        summary: 'string',
        confidence: 'number',
      },
    });

    const renderedPrompt = pipeline.formatPrompt(sampleTemplate, {
      context: 'SyncForge provides local-first CRDT synchronization.',
      question: 'What does SyncForge provide?',
    });

    assert.ok(renderedPrompt.includes('SyncForge provides local-first CRDT synchronization.'));
    assert.ok(renderedPrompt.includes('What does SyncForge provide?'));

    const mockCaller = async (p) => {
      assert.ok(p.includes('Question:'));
      return JSON.stringify({
        summary: 'SyncForge provides local-first CRDT synchronization.',
        confidence: 0.98,
      });
    };

    const result = await pipeline.execute(renderedPrompt, mockCaller);
    assert.equal(result.success, true);
    assert.equal(result.fallbackUsed, false);
    assert.equal(result.output.confidence, 0.98);
    assert.ok(result.tokensUsed.totalTokens > 0);
    assert.ok(result.traceId.startsWith('trace_'));
  });

  test('ai pipeline empty template or missing variable raises invalid error', async () => {
    const pipeline = new AISolutionPipeline({ model: 'claude-3-5-sonnet' });

    // Empty template
    assert.throws(
      () => pipeline.formatPrompt({ name: 'empty', template: '', requiredVariables: [] }, {}),
      PipelineValidationError
    );

    // Missing required variable
    assert.throws(
      () => pipeline.formatPrompt(sampleTemplate, { context: 'Some context' }),
      (err) => err instanceof PipelineValidationError && err.message.includes('Missing required template variable')
    );

    // Empty prompt in execute
    await assert.rejects(
      async () => pipeline.execute('', async () => 'ok'),
      PipelineValidationError
    );
  });

  test('ai pipeline malformed llm output throws bad schema error', async () => {
    const pipeline = new AISolutionPipeline({
      model: 'claude-3-5-sonnet',
      maxRetries: 1,
      outputSchema: {
        summary: 'string',
        count: 'number',
      },
    });

    const prompt = 'Generate summary JSON';

    // 1. Malformed JSON
    await assert.rejects(
      async () => pipeline.execute(prompt, async () => '{ bad_json: invalid '),
      (err) => err instanceof PipelineValidationError && err.message.includes('not valid JSON')
    );

    // 2. Missing schema property
    await assert.rejects(
      async () => pipeline.execute(prompt, async () => JSON.stringify({ summary: 'ok' })),
      (err) => err instanceof PipelineValidationError && err.message.includes('Missing required schema property')
    );

    // 3. Schema type mismatch
    await assert.rejects(
      async () => pipeline.execute(prompt, async () => JSON.stringify({ summary: 'ok', count: 'one' })),
      (err) => err instanceof PipelineValidationError && err.message.includes('Schema type mismatch')
    );
  });

  test('ai pipeline boundary context token limit clamping', () => {
    const pipeline = new AISolutionPipeline({ model: 'claude-3-5-sonnet', maxContextTokens: 50 });

    const documents = [
      { id: 1, text: 'Short document inside budget' },
      { id: 2, text: 'Second short document inside budget' },
      { id: 3, text: 'A'.repeat(500) }, // Exceeds budget
    ];

    const context = pipeline.resolveContext(documents, 50);
    assert.ok(context.includes('Document 0'));
    assert.ok(context.includes('Document 1'));
    assert.ok(!context.includes('Document 2')); // 3rd doc excluded due to limit

    // Zero or negative boundary test
    assert.throws(() => pipeline.resolveContext(documents, 0), ContextLimitExceededError);
  });

  test('ai pipeline timeout failing dependency triggers retry and fallback', async () => {
    const pipeline = new AISolutionPipeline({
      model: 'claude-3-5-sonnet',
      maxRetries: 2,
    });

    let calls = 0;
    const failingModelCaller = async () => {
      calls++;
      throw new Error('Connection timeout to inference gateway');
    };

    const fallbackHandler = async () => {
      return { answer: 'Deterministic cached response' };
    };

    const result = await pipeline.execute('Analyze document', failingModelCaller, fallbackHandler);
    assert.equal(result.success, true);
    assert.equal(result.fallbackUsed, true);
    assert.equal(result.output.answer, 'Deterministic cached response');
    assert.equal(calls, 3); // initial + 2 retries
  });

  test('ai pipeline invariance audit trail records every execution', async () => {
    const pipeline = new AISolutionPipeline({ model: 'claude-3-5-sonnet' });
    pipeline.clearAuditLogs();

    // 1. Successful execution
    await pipeline.execute('Test prompt', async () => 'Answer');
    // 2. Failed execution without fallback
    try {
      await pipeline.execute('Failing prompt', async () => {
        throw new Error('Internal model failure');
      });
    } catch {
      // Expected rejection
    }

    const logs = pipeline.getAuditLogs();
    assert.equal(logs.length, 2);
    assert.equal(logs[0].success, true);
    assert.equal(logs[0].fallbackUsed, false);
    assert.equal(logs[1].success, false);
    assert.ok(logs[1].error.includes('Internal model failure'));
  });

  test('ai pipeline prototype pollution rejection and variable sanitization', () => {
    const pipeline = new AISolutionPipeline({ model: 'claude-3-5-sonnet' });
    const template = {
      name: 'security_test',
      template: 'Hello {{name}}',
      requiredVariables: ['name'],
    };

    const maliciousVariables = JSON.parse('{"name": "Developer", "__proto__": {"polluted": true}}');
    const rendered = pipeline.formatPrompt(template, maliciousVariables);

    assert.equal(rendered, 'Hello Developer');
    assert.equal(Object.prototype.polluted, undefined);
  });
});
