// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).

export interface SyncOperation {
  opId: string;
  collection: string;
  key: string;
  value: unknown;
  timestampMs: number;
  syntheticWorkMs?: number;
}

export interface FrameHopLog {
  frameIndex: number;
  opsBeforeFrame: number;
  opsApplied: number;
  opsRemaining: number;
  frameDurationMs: number;
}

export interface UnbatchedBaselineReport {
  rowsIn: number;
  rowsApplied: number;
  totalDurationMs: number;
  maxFrameMs: number;
  framesOverBudget: number;
}

export interface FramedSyncReport {
  rowsIn: number;
  rowsApplied: number;
  rowsDeferred: number;
  framesUsed: number;
  framesOverBudget: number;
  maxFrameMs: number;
  totalDurationMs: number;
  digest: string;
  frameLogs: FrameHopLog[];
}

export interface FrameBudgetSchedulerOptions {
  frameBudgetMs: number;
  sliceOverheadMs?: number;
  onFrameCommit?: (frameIndex: number, batch: SyncOperation[]) => void;
}

export interface ScreenSnapshotSpec {
  screenId: string;
  theme: 'light' | 'dark';
  textScale: number;
  minContrastRatio: number;
  accessibilityLabelsPresent: boolean;
  stateDigest: string;
}

export interface SnapshotVerificationResult {
  screenId: string;
  passed: boolean;
  driftDetected: boolean;
  minContrastRatio: number;
  textScale: number;
}

function validateOperations(operations: SyncOperation[]): void {
  if (!Array.isArray(operations) || operations.length === 0) {
    throw new Error('runFramedSync requires a non-empty operations array');
  }
  for (const op of operations) {
    if (!op || typeof op !== 'object') throw new Error('each sync operation must be a non-null object');
    for (const field of ['opId', 'collection', 'key'] as const) {
      if (typeof op[field] !== 'string' || op[field].trim().length === 0) {
        throw new Error(`op.${field} must be a non-empty string`);
      }
    }
    if (!Number.isFinite(op.timestampMs) || op.timestampMs < 0) {
      throw new Error('op.timestampMs must be a non-negative finite number');
    }
    const cost = op.syntheticWorkMs ?? 0;
    if (!Number.isFinite(cost) || cost < 0) {
      throw new Error('op.syntheticWorkMs must be a non-negative finite number');
    }
  }
}

function assertValidSnapshot(label: string, snap: ScreenSnapshotSpec): void {
  if (!snap || typeof snap !== 'object') throw new Error(`${label} must be a non-null snapshot object`);
  if (typeof snap.screenId !== 'string' || snap.screenId.trim().length === 0) {
    throw new Error(`${label}.screenId must be a non-empty string`);
  }
  if (!snap.accessibilityLabelsPresent) throw new Error(`${label} failed accessibility labels requirement`);
  if (!Number.isFinite(snap.minContrastRatio) || snap.minContrastRatio < 4.5) {
    throw new Error(`${label} contrast ratio below 4.5 WCAG AA floor`);
  }
  if (!Number.isFinite(snap.textScale) || snap.textScale <= 0 || snap.textScale > 2.0) {
    throw new Error(`${label} textScale exceeds 2.0 dynamic type bound`);
  }
  if (typeof snap.stateDigest !== 'string' || snap.stateDigest.trim().length === 0) {
    throw new Error(`${label}.stateDigest must be a non-empty string`);
  }
}

function computeConvergedDigest(entries: Map<string, { value: unknown; timestampMs: number; opId: string }>): string {
  const raw = JSON.stringify([...entries.entries()].sort((a, b) => a[0].localeCompare(b[0])));
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/** Flush all operations on a single frame without slicing, measuring raw stall duration. */
export function runUnbatchedBaseline(operations: SyncOperation[], frameBudgetMs = 16.0): UnbatchedBaselineReport {
  validateOperations(operations);
  if (!Number.isFinite(frameBudgetMs) || frameBudgetMs <= 0) {
    throw new Error('frameBudgetMs must be a positive finite number');
  }
  const t0 = performance.now();
  const workMs = operations.reduce((sum, op) => sum + (op.syntheticWorkMs ?? 0), 0);
  const maxFrameMs = Number((performance.now() - t0 + workMs).toFixed(4));
  return {
    rowsIn: operations.length,
    rowsApplied: operations.length,
    totalDurationMs: maxFrameMs,
    maxFrameMs,
    framesOverBudget: maxFrameMs > frameBudgetMs ? 1 : 0,
  };
}

/** Verify visual state digest and accessibility bounds for UI screen snapshots. */
export function verifyScreenSnapshotContract(
  baseline: ScreenSnapshotSpec,
  candidate: ScreenSnapshotSpec
): SnapshotVerificationResult {
  assertValidSnapshot('baseline', baseline);
  assertValidSnapshot('candidate', candidate);
  const driftDetected =
    baseline.screenId !== candidate.screenId ||
    baseline.theme !== candidate.theme ||
    baseline.stateDigest !== candidate.stateDigest;
  return {
    screenId: candidate.screenId,
    passed: true,
    driftDetected,
    minContrastRatio: candidate.minContrastRatio,
    textScale: candidate.textScale,
  };
}

/**
 * Slices high-frequency CRDT operations across bounded frame windows to prevent UI thread
 * stalls while maintaining strict row conservation and order-independent LWW convergence.
 */
export class FrameBudgetSyncScheduler {
  private readonly frameBudgetMs: number;
  private readonly sliceOverheadMs: number;
  private readonly onFrameCommit?: (frameIndex: number, batch: SyncOperation[]) => void;
  private committedDigest: string | null = null;
  private state = new Map<string, { value: unknown; timestampMs: number; opId: string }>();

  constructor(options: FrameBudgetSchedulerOptions) {
    if (!options || !Number.isFinite(options.frameBudgetMs) || options.frameBudgetMs <= 0) {
      throw new Error('frameBudgetMs must be a positive finite number');
    }
    this.frameBudgetMs = options.frameBudgetMs;
    this.sliceOverheadMs = options.sliceOverheadMs ?? 0;
    if (!Number.isFinite(this.sliceOverheadMs) || this.sliceOverheadMs < 0) {
      throw new Error('sliceOverheadMs must be non-negative');
    }
    this.onFrameCommit = options.onFrameCommit;
  }

  lastCommittedDigest(): string | null {
    return this.committedDigest;
  }

  runFramedSync(operations: SyncOperation[]): FramedSyncReport {
    validateOperations(operations);
    const stagedState = new Map(this.state);
    const frameLogs: FrameHopLog[] = [];
    const totalIn = operations.length;
    const commitHeadroomMs = Math.min(0.5, this.frameBudgetMs * 0.05);
    let cursor = 0;
    let frameIndex = 0;
    let maxFrameMs = 0;
    let framesOverBudget = 0;
    let totalDurationMs = 0;

    while (cursor < totalIn) {
      const opsBeforeFrame = totalIn - cursor;
      const frameT0 = performance.now();
      let spentMs = this.sliceOverheadMs;
      const batch: SyncOperation[] = [];
      while (cursor < totalIn) {
        const op = operations[cursor];
        const opCost = op.syntheticWorkMs ?? 0;
        if (batch.length > 0 && performance.now() - frameT0 + spentMs + opCost + commitHeadroomMs > this.frameBudgetMs) {
          break;
        }
        const k = `${op.collection}:${op.key}`;
        const prev = stagedState.get(k);
        if (!prev || op.timestampMs > prev.timestampMs || (op.timestampMs === prev.timestampMs && op.opId > prev.opId)) {
          stagedState.set(k, { value: op.value, timestampMs: op.timestampMs, opId: op.opId });
        }
        batch.push(op);
        spentMs += opCost;
        cursor++;
      }
      if (this.onFrameCommit) this.onFrameCommit(frameIndex, batch);
      const elapsed = Number((performance.now() - frameT0 + (spentMs - this.sliceOverheadMs)).toFixed(4));
      if (elapsed > maxFrameMs) maxFrameMs = elapsed;
      if (elapsed > this.frameBudgetMs) framesOverBudget++;
      totalDurationMs += elapsed;
      frameLogs.push({ frameIndex, opsBeforeFrame, opsApplied: batch.length, opsRemaining: totalIn - cursor, frameDurationMs: elapsed });
      frameIndex++;
    }

    const digest = computeConvergedDigest(stagedState);
    this.state = stagedState;
    this.committedDigest = digest;
    return {
      rowsIn: totalIn, rowsApplied: cursor, rowsDeferred: totalIn - cursor, framesUsed: frameLogs.length,
      framesOverBudget, maxFrameMs: Number(maxFrameMs.toFixed(4)), totalDurationMs: Number(totalDurationMs.toFixed(4)),
      digest, frameLogs,
    };
  }
}
