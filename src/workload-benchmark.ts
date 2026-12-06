// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).

import { LWWMap } from './crdt/lww-map';

export interface WorkloadProfile {
  name: string;
  peerCount: number;
  opsCount: number;
  conflictRate: number;
  p95BudgetMs: number;
  timeoutMs?: number;
}

export interface WorkloadReport {
  name: string;
  opsExecuted: number;
  convergedPeers: number;
  finalKeyCount: number;
  converged: boolean;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  throughputOpsPerSec: number;
  slaPassed: boolean;
  violations: string[];
}

export interface WorkloadEvalCase {
  id: string;
  expectSla: boolean;
  profile: WorkloadProfile;
}

export type MetricSink = (report: WorkloadReport) => Promise<{ ok: boolean }>;

/** Raised when a workload profile specifies invalid peer counts, ops, or SLA rates. */
export class WorkloadValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkloadValidationError';
  }
}

/** Raised when an external metric sink times out or returns a rejected acknowledgement. */
export class WorkloadSinkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkloadSinkError';
  }
}

function validateProfile(profile: WorkloadProfile): void {
  if (!profile || typeof profile.name !== 'string' || !profile.name.trim()) {
    throw new WorkloadValidationError('Workload profile requires a non-empty name.');
  }
  if (!Number.isInteger(profile.peerCount) || profile.peerCount < 1) {
    throw new WorkloadValidationError('peerCount must be an integer >= 1.');
  }
  if (!Number.isInteger(profile.opsCount) || profile.opsCount < 1) {
    throw new WorkloadValidationError('opsCount must be an integer >= 1.');
  }
  if (!Number.isFinite(profile.conflictRate) || profile.conflictRate < 0 || profile.conflictRate > 1) {
    throw new WorkloadValidationError('conflictRate must be a finite number inside [0, 1].');
  }
  if (!Number.isFinite(profile.p95BudgetMs) || profile.p95BudgetMs <= 0) {
    throw new WorkloadValidationError('p95BudgetMs must be a positive finite number.');
  }
}

function percentile(sorted: number[], pct: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(4));
}

async function emitWithTimeout(sink: MetricSink, report: WorkloadReport, timeoutMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ack = await Promise.race([
      sink(report),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new WorkloadSinkError(`Metric sink timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
    if (!ack || ack.ok !== true) {
      throw new WorkloadSinkError('Metric sink rejected workload report.');
    }
  } catch (err) {
    if (err instanceof WorkloadSinkError) throw err;
    throw new WorkloadSinkError(`Metric sink failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function runWorkloadBenchmark(
  profile: WorkloadProfile,
  metricSink?: MetricSink
): Promise<WorkloadReport> {
  validateProfile(profile);
  const peers = Array.from({ length: profile.peerCount }, () => new LWWMap());
  const opLatenciesMs: number[] = [];
  const baseTs = Date.now() - profile.opsCount - 10;
  const conflictStride = profile.conflictRate > 0 ? Math.max(1, Math.round(1 / profile.conflictRate)) : Number.MAX_SAFE_INTEGER;
  const tStart = performance.now();

  for (let i = 0; i < profile.opsCount; i += 1) {
    const t0 = performance.now();
    const peerIdx = i % profile.peerCount;
    const isConflict = profile.conflictRate > 0 && (i % conflictStride === 0);
    const key = isConflict ? `shared:${i % 4}` : `peer-${peerIdx}:k-${i}`;
    peers[peerIdx].set(key, { seq: i, peer: peerIdx }, baseTs + i, `peer-${peerIdx}`);
    opLatenciesMs.push(performance.now() - t0);
  }

  for (let round = 0; round < 2; round += 1) {
    for (let i = 0; i < peers.length; i += 1) {
      for (let j = 0; j < peers.length; j += 1) {
        if (i !== j) peers[i].merge(peers[j]);
      }
    }
  }

  const totalElapsedSec = Math.max((performance.now() - tStart) / 1000, 1e-6);
  const sortedLatencies = [...opLatenciesMs].sort((a, b) => a - b);
  const p50Ms = percentile(sortedLatencies, 50);
  const p95Ms = Math.max(p50Ms, percentile(sortedLatencies, 95));
  const p99Ms = Math.max(p95Ms, percentile(sortedLatencies, 99));

  const canonicalState = (map: LWWMap): string => {
    const obj = map.toJSON();
    return JSON.stringify(Object.keys(obj).sort().map((k) => [k, obj[k]]));
  };
  const baselineState = canonicalState(peers[0]);
  let convergedPeers = 0;
  for (const peer of peers) {
    if (canonicalState(peer) === baselineState) convergedPeers += 1;
  }
  const converged = convergedPeers === profile.peerCount;

  const violations: string[] = [];
  if (!converged) violations.push(`Only ${convergedPeers}/${profile.peerCount} peers converged.`);
  if (p95Ms > profile.p95BudgetMs) {
    violations.push(`Observed p95 latency ${p95Ms}ms exceeds p95 budget ${profile.p95BudgetMs}ms.`);
  }

  const report: WorkloadReport = {
    name: profile.name.trim(),
    opsExecuted: profile.opsCount,
    convergedPeers,
    finalKeyCount: Object.keys(peers[0].toJSON()).length,
    converged,
    p50Ms,
    p95Ms,
    p99Ms,
    throughputOpsPerSec: Number((profile.opsCount / totalElapsedSec).toFixed(2)),
    slaPassed: violations.length === 0,
    violations,
  };

  if (metricSink) {
    await emitWithTimeout(metricSink, report, profile.timeoutMs ?? 2000);
  }
  return report;
}

export async function evaluateWorkloadSuite(
  cases: WorkloadEvalCase[]
): Promise<{ baselineScore: number; integratedScore: number; total: number }> {
  let integratedScore = 0;
  for (const item of cases) {
    try {
      const rep = await runWorkloadBenchmark(item.profile);
      if (rep.slaPassed === item.expectSla) integratedScore += 1;
    } catch (err) {
      if (!item.expectSla && err instanceof WorkloadValidationError) integratedScore += 1;
    }
  }
  return { baselineScore: 0, integratedScore, total: cases.length };
}
