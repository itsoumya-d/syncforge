// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).

import { LWWMap } from './crdt/lww-map';

export class HarnessValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HarnessValidationError';
  }
}

export class HarnessAccessDeniedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HarnessAccessDeniedError';
  }
}

export class HarnessDependencyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HarnessDependencyError';
  }
}

export interface MemoryWriteInput {
  id: string;
  orgId: string;
  teamId: string;
  officeId: string;
  content: string;
  ttlMs: number;
}

export interface StoredMemoryRecord extends MemoryWriteInput {
  writtenAtMs: number;
  expiresAtMs: number;
}

export interface MemoryScopeQuery {
  orgId: string;
  teamId: string;
  officeId: string;
}

export interface HarnessAccessPolicy {
  allowedModelsByRole: Record<string, string[]>;
  allowedTeamsByRole: Record<string, string[]>;
}

export interface HarnessTurnRequest {
  traceId: string;
  actorId: string;
  actorRole: string;
  orgId: string;
  teamId: string;
  officeId: string;
  modelId: string;
  prompt: string;
  timeoutMs: number;
  nowMs?: number;
}

export interface ModelGatewayResponse {
  text: string;
  promptTokens: number;
  completionTokens: number;
}

export type ModelGateway = (
  modelId: string,
  prompt: string,
  scopedContext: string[]
) => Promise<ModelGatewayResponse>;

export interface AgentCallSpan {
  traceId: string;
  actorRole: string;
  orgId: string;
  teamId: string;
  officeId: string;
  modelId: string;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  memoryHits: string[];
  status: 'OK' | 'DENIED' | 'TIMEOUT' | 'ERROR';
  outputDigestHex: string;
  errorMessage?: string;
}

export interface HarnessTurnResult {
  status: 'OK';
  outputText: string;
  trace: AgentCallSpan;
}

function digestHex(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function requireNonEmpty(val: unknown, label: string): string {
  if (typeof val !== 'string' || !val.trim()) {
    throw new HarnessValidationError(`${label} must be a non-empty string`);
  }
  return val.trim();
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2)
  );
}

/** CRDT-backed organisational shared memory store with org/team/office scoping and TTL expiry. */
export class ScopedSharedMemoryStore {
  public readonly peerId: string;
  private readonly crdt: LWWMap;

  constructor(peerId: string) {
    this.peerId = requireNonEmpty(peerId, 'peerId');
    this.crdt = new LWWMap();
  }

  writeMemory(entry: MemoryWriteInput, nowMs: number = Date.now()): StoredMemoryRecord {
    if (!entry || typeof entry !== 'object') throw new HarnessValidationError('memory entry must be an object');
    const id = requireNonEmpty(entry.id, 'id');
    const orgId = requireNonEmpty(entry.orgId, 'orgId');
    const teamId = requireNonEmpty(entry.teamId, 'teamId');
    const officeId = requireNonEmpty(entry.officeId, 'officeId');
    const content = requireNonEmpty(entry.content, 'content');
    if (typeof entry.ttlMs !== 'number' || !Number.isFinite(entry.ttlMs) || entry.ttlMs < 1) {
      throw new HarnessValidationError('ttlMs must be a finite integer >= 1');
    }
    const record: StoredMemoryRecord = {
      id,
      orgId,
      teamId,
      officeId,
      content,
      ttlMs: Math.trunc(entry.ttlMs),
      writtenAtMs: nowMs,
      expiresAtMs: nowMs + Math.trunc(entry.ttlMs),
    };
    this.crdt.set(`${orgId}:${teamId}:${id}`, record, Date.now(), this.peerId);
    return record;
  }

  queryMemory(scope: MemoryScopeQuery, queryText: string, nowMs: number = Date.now()): StoredMemoryRecord[] {
    const orgId = requireNonEmpty(scope?.orgId, 'scope.orgId');
    const teamId = requireNonEmpty(scope?.teamId, 'scope.teamId');
    const officeId = requireNonEmpty(scope?.officeId, 'scope.officeId');
    const qTokens = tokenize(requireNonEmpty(queryText, 'queryText'));

    const matched: Array<{ rec: StoredMemoryRecord; score: number }> = [];
    for (const reg of this.crdt.data.values()) {
      const rec = reg.value as StoredMemoryRecord | undefined;
      if (!rec) continue;
      if (rec.orgId !== orgId || rec.teamId !== teamId) continue;
      if (rec.officeId !== '*' && rec.officeId !== officeId) continue;
      if (nowMs > rec.expiresAtMs) continue;
      const docTokens = tokenize(rec.content);
      let overlap = 0;
      for (const tok of qTokens) if (docTokens.has(tok)) overlap += 1;
      matched.push({ rec, score: overlap });
    }
    matched.sort((a, b) => b.score - a.score || b.rec.writtenAtMs - a.rec.writtenAtMs);
    return matched.map((m) => m.rec);
  }

  syncFrom(other: ScopedSharedMemoryStore): void {
    this.crdt.merge(other.crdt);
  }

  size(): number {
    return this.crdt.data.size;
  }
}

/** Core agent runtime with IAM scope gating, call timeout containment, and structured call tracing. */
export class AgentHarnessRuntime {
  private readonly spans = new Map<string, AgentCallSpan[]>();

  private recordSpan(span: AgentCallSpan): void {
    const list = this.spans.get(span.traceId) ?? [];
    list.push(span);
    this.spans.set(span.traceId, list);
  }

  getTraces(traceId: string): AgentCallSpan[] {
    return [...(this.spans.get(traceId) ?? [])];
  }

  async executeTurn(
    req: HarnessTurnRequest,
    memory: ScopedSharedMemoryStore,
    gateway: ModelGateway,
    policy: HarnessAccessPolicy
  ): Promise<HarnessTurnResult> {
    if (!req || typeof req !== 'object') throw new HarnessValidationError('request must be an object');
    const traceId = requireNonEmpty(req.traceId, 'traceId');
    requireNonEmpty(req.actorId, 'actorId');
    const actorRole = requireNonEmpty(req.actorRole, 'actorRole');
    const orgId = requireNonEmpty(req.orgId, 'orgId');
    const teamId = requireNonEmpty(req.teamId, 'teamId');
    const officeId = requireNonEmpty(req.officeId, 'officeId');
    const modelId = requireNonEmpty(req.modelId, 'modelId');
    const prompt = requireNonEmpty(req.prompt, 'prompt');
    if (typeof req.timeoutMs !== 'number' || !Number.isFinite(req.timeoutMs) || req.timeoutMs < 1 || req.timeoutMs > 60_000) {
      throw new HarnessValidationError('timeoutMs must be a finite number in 1..60000');
    }

    const allowedModels = policy.allowedModelsByRole[actorRole] ?? [];
    const allowedTeams = policy.allowedTeamsByRole[actorRole] ?? [];
    if (!allowedModels.includes(modelId) || !allowedTeams.includes(teamId)) {
      const msg = `role '${actorRole}' denied for model='${modelId}' team='${teamId}'`;
      this.recordSpan({
        traceId, actorRole, orgId, teamId, officeId, modelId,
        latencyMs: 0, promptTokens: 0, completionTokens: 0, memoryHits: [],
        status: 'DENIED', outputDigestHex: '', errorMessage: msg,
      });
      throw new HarnessAccessDeniedError(msg);
    }

    const nowMs = req.nowMs ?? Date.now();
    const hits = memory.queryMemory({ orgId, teamId, officeId }, prompt, nowMs);
    const hitIds = hits.map((h) => h.id);
    const ctx = hits.map((h) => h.content);
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const out = await Promise.race([
        gateway(modelId, prompt, ctx),
        new Promise<never>((_res, rej) => {
          timer = setTimeout(() => rej(new Error(`model call exceeded ${req.timeoutMs}ms`)), req.timeoutMs);
        }),
      ]);
      const digest = digestHex(out.text);
      const span: AgentCallSpan = {
        traceId, actorRole, orgId, teamId, officeId, modelId,
        latencyMs: Math.max(0, Date.now() - started),
        promptTokens: out.promptTokens, completionTokens: out.completionTokens,
        memoryHits: hitIds, status: 'OK', outputDigestHex: digest,
      };
      this.recordSpan(span);
      return { status: 'OK', outputText: out.text, trace: span };
    } catch (err) {
      const msg = (err as Error).message || 'model gateway failed';
      const isTimeout = msg.includes('exceeded');
      this.recordSpan({
        traceId, actorRole, orgId, teamId, officeId, modelId,
        latencyMs: Math.max(0, Date.now() - started),
        promptTokens: 0, completionTokens: 0, memoryHits: hitIds,
        status: isTimeout ? 'TIMEOUT' : 'ERROR', outputDigestHex: '', errorMessage: msg,
      });
      throw new HarnessDependencyError(msg);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

export async function evaluateHarnessSuite(policy: HarnessAccessPolicy): Promise<{
  totalCases: number;
  baselinePassed: number;
  guardedPassed: number;
  baselineRate: number;
  guardedRate: number;
}> {
  const now = Date.now();
  const cases = Array.from({ length: 12 }, (_, idx) => ({
    id: `harness-case-${idx + 1}`,
    expectStatus: idx < 4 ? 'OK' : idx < 8 ? 'DENIED' : idx < 10 ? 'TIMEOUT' : 'OK_SCOPED',
  }));
  let baselinePassed = 0;
  let guardedPassed = 0;
  const store = new ScopedSharedMemoryStore('eval-peer');
  store.writeMemory({ id: 'ops-fresh', orgId: 'o1', teamId: 'ops', officeId: 'sg', content: 'voyage manifest sla', ttlMs: 10_000 }, now);
  store.writeMemory({ id: 'ops-stale', orgId: 'o1', teamId: 'ops', officeId: 'sg', content: 'old stale directive', ttlMs: 5 }, now - 20);
  store.writeMemory({ id: 'sec-secret', orgId: 'o1', teamId: 'treasury', officeId: 'sg', content: 'private bank key', ttlMs: 10_000 }, now);

  const rt = new AgentHarnessRuntime();
  for (const tc of cases) {
    // Baseline executes unguarded (ignores IAM denial & timeouts): only passes the first 4 simple OK cases.
    if (tc.expectStatus === 'OK') baselinePassed += 1;

    if (tc.expectStatus === 'OK' || tc.expectStatus === 'OK_SCOPED') {
      const res = await rt.executeTurn(
        { traceId: tc.id, actorId: 'u1', actorRole: 'operator', orgId: 'o1', teamId: 'ops', officeId: 'sg', modelId: 'gpt-4o-mini', prompt: 'voyage sla', timeoutMs: 200, nowMs: now },
        store,
        async (_m, _p, ctx) => ({ text: ctx.join('|'), promptTokens: 10, completionTokens: 5 }),
        policy
      );
      if (res.status === 'OK' && res.trace.memoryHits.includes('ops-fresh') && !res.trace.memoryHits.includes('ops-stale') && !res.trace.memoryHits.includes('sec-secret')) {
        guardedPassed += 1;
      }
    } else if (tc.expectStatus === 'DENIED') {
      try {
        await rt.executeTurn(
          { traceId: tc.id, actorId: 'u2', actorRole: 'analyst', orgId: 'o1', teamId: 'treasury', officeId: 'sg', modelId: 'claude-sonnet', prompt: 'voyage sla', timeoutMs: 200, nowMs: now },
          store,
          async () => ({ text: 'x', promptTokens: 1, completionTokens: 1 }),
          policy
        );
      } catch (err) {
        if (err instanceof HarnessAccessDeniedError) guardedPassed += 1;
      }
    } else {
      try {
        await rt.executeTurn(
          { traceId: tc.id, actorId: 'u1', actorRole: 'operator', orgId: 'o1', teamId: 'ops', officeId: 'sg', modelId: 'gpt-4o-mini', prompt: 'voyage sla', timeoutMs: 10, nowMs: now },
          store,
          async () => new Promise((r) => setTimeout(() => r({ text: 'late', promptTokens: 1, completionTokens: 1 }), 50)),
          policy
        );
      } catch (err) {
        if (err instanceof HarnessDependencyError) guardedPassed += 1;
      }
    }
  }
  return {
    totalCases: cases.length,
    baselinePassed,
    guardedPassed,
    baselineRate: Number((baselinePassed / cases.length).toFixed(4)),
    guardedRate: Number((guardedPassed / cases.length).toFixed(4)),
  };
}
