// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).

/** Category of engineering change tracked across distributed replicas. */
export type WorkItemType = 'FEATURE' | 'ENHANCEMENT' | 'DEFECT';

/** Supported SDLC workflow states for product development and defect resolution. */
export type WorkItemStage = 'BACKLOG' | 'IN_DEVELOPMENT' | 'IN_REVIEW' | 'VERIFIED' | 'RELEASED';

/** Linked source control update and issue-tracking metadata for auditability. */
export interface SourceControlLink {
  branch: string;
  commitSha: string;
  prNumber?: number;
}

/** Diagnostic entry recorded while troubleshooting defects or regressions. */
export interface DiagnosticEntry {
  symptom: string;
  rootCause: string;
  recordedAtMs: number;
}

/** Replicated engineering work item synchronized across agile team nodes. */
export interface WorkItemRecord {
  issueKey: string;
  title: string;
  type: WorkItemType;
  stage: WorkItemStage;
  revision: number;
  updatedAtMs: number;
  unitTestsPassed: boolean;
  sourceControl?: SourceControlLink;
  diagnostic?: DiagnosticEntry;
}

export interface TransitionUpdate {
  updatedAtMs: number;
  unitTestsPassed?: boolean;
  sourceControl?: SourceControlLink;
  diagnostic?: DiagnosticEntry;
}

export interface ReplicaMergeReport {
  applied: number;
  skippedStale: number;
}

export interface WorkstreamSummary {
  total: number;
  openDefects: number;
  released: number;
  blockedKeys: string[];
}

export interface WorkstreamTrackerOptions {
  /** Optional persistence hook invoked before committing state changes. */
  onPersist?: (record: WorkItemRecord) => void;
}

const VALID_TYPES = new Set<WorkItemType>(['FEATURE', 'ENHANCEMENT', 'DEFECT']);
const VALID_STAGES = new Set<WorkItemStage>(['BACKLOG', 'IN_DEVELOPMENT', 'IN_REVIEW', 'VERIFIED', 'RELEASED']);
const ALLOWED_TRANSITIONS: Record<WorkItemStage, WorkItemStage[]> = {
  BACKLOG: ['IN_DEVELOPMENT'],
  IN_DEVELOPMENT: ['IN_REVIEW', 'BACKLOG'],
  IN_REVIEW: ['VERIFIED', 'IN_DEVELOPMENT'],
  VERIFIED: ['RELEASED', 'IN_DEVELOPMENT'],
  RELEASED: ['IN_DEVELOPMENT'],
};
const COMMIT_SHA_RX = /^[0-9a-f]{7,40}$/i;

function assertValidRecord(record: WorkItemRecord): void {
  if (!record || typeof record !== 'object') {
    throw new Error('work item must be a non-null object');
  }
  if (typeof record.issueKey !== 'string' || record.issueKey.trim().length === 0) {
    throw new Error('issueKey must be a non-empty string');
  }
  if (typeof record.title !== 'string' || record.title.trim().length === 0 || record.title.length > 200) {
    throw new Error('title must be a non-empty string up to 200 characters');
  }
  if (!VALID_TYPES.has(record.type)) {
    throw new Error(`unsupported work item type: ${String(record.type)}`);
  }
  if (!VALID_STAGES.has(record.stage)) {
    throw new Error(`unsupported work item stage: ${String(record.stage)}`);
  }
  if (!Number.isInteger(record.revision) || record.revision < 0) {
    throw new Error('revision must be a non-negative integer');
  }
  if (!Number.isFinite(record.updatedAtMs) || record.updatedAtMs < 0) {
    throw new Error('updatedAtMs must be a finite non-negative timestamp');
  }
  if (record.sourceControl) {
    if (!record.sourceControl.branch || record.sourceControl.branch.trim().length === 0) {
      throw new Error('sourceControl.branch must be a non-empty string');
    }
    if (!COMMIT_SHA_RX.test(record.sourceControl.commitSha)) {
      throw new Error('sourceControl.commitSha must be 7-40 hex characters');
    }
  }
  if (record.diagnostic) {
    if (!record.diagnostic.rootCause || record.diagnostic.rootCause.trim().length === 0) {
      throw new Error('diagnostic.rootCause must be a non-empty string');
    }
  }
}

function isNewerVersion(candidate: WorkItemRecord, current: WorkItemRecord): boolean {
  if (candidate.revision !== current.revision) {
    return candidate.revision > current.revision;
  }
  return candidate.updatedAtMs > current.updatedAtMs;
}

/**
 * Coordinates documented feature enhancements, defect diagnostics, and SDLC
 * verification gates across distributed SyncForge replicas.
 */
export class WorkstreamSyncTracker {
  private readonly items = new Map<string, WorkItemRecord>();
  private readonly onPersist?: (record: WorkItemRecord) => void;

  constructor(options: WorkstreamTrackerOptions = {}) {
    this.onPersist = options.onPersist;
  }

  /** Inserts or updates a work item if no newer revision is already stored. */
  upsertItem(input: WorkItemRecord): boolean {
    assertValidRecord(input);
    const key = input.issueKey.trim();
    const existing = this.items.get(key);
    if (existing && !isNewerVersion(input, existing)) {
      return false;
    }
    const normalized: WorkItemRecord = {
      ...input,
      issueKey: key,
      title: input.title.trim(),
      sourceControl: input.sourceControl ? { ...input.sourceControl } : undefined,
      diagnostic: input.diagnostic ? { ...input.diagnostic } : undefined,
    };
    if (this.onPersist) {
      this.onPersist(normalized);
    }
    this.items.set(key, normalized);
    return true;
  }

  /** Advances an item through the SDLC workflow after validating quality and trace gates. */
  transitionStage(issueKey: string, nextStage: WorkItemStage, update: TransitionUpdate): WorkItemRecord {
    if (!issueKey || issueKey.trim().length === 0) {
      throw new Error('issueKey must be a non-empty string');
    }
    if (!VALID_STAGES.has(nextStage)) {
      throw new Error(`unsupported work item stage: ${String(nextStage)}`);
    }
    const current = this.items.get(issueKey.trim());
    if (!current) {
      throw new Error(`unknown work item: ${issueKey}`);
    }
    if (!ALLOWED_TRANSITIONS[current.stage].includes(nextStage)) {
      throw new Error(`invalid stage transition from ${current.stage} to ${nextStage}`);
    }

    const nextLink = update.sourceControl ?? current.sourceControl;
    const nextDiag = update.diagnostic ?? current.diagnostic;
    const nextTested = update.unitTestsPassed ?? current.unitTestsPassed;

    if ((nextStage === 'IN_REVIEW' || nextStage === 'VERIFIED' || nextStage === 'RELEASED') && !nextLink) {
      throw new Error(`sourceControl reference required before entering ${nextStage}`);
    }
    if ((nextStage === 'VERIFIED' || nextStage === 'RELEASED') && !nextTested) {
      throw new Error(`unitTestsPassed must be true before entering ${nextStage}`);
    }
    if (current.type === 'DEFECT' && (nextStage === 'VERIFIED' || nextStage === 'RELEASED') && !nextDiag?.rootCause) {
      throw new Error('defect resolution requires documented diagnostic.rootCause');
    }

    const updated: WorkItemRecord = {
      ...current,
      stage: nextStage,
      revision: current.revision + 1,
      updatedAtMs: update.updatedAtMs,
      unitTestsPassed: nextTested,
      sourceControl: nextLink,
      diagnostic: nextDiag,
    };
    assertValidRecord(updated);
    if (this.onPersist) {
      this.onPersist(updated);
    }
    this.items.set(updated.issueKey, updated);
    return updated;
  }

  /** Deterministically merges remote workstream updates by revision and timestamp. */
  mergeReplica(remoteItems: WorkItemRecord[]): ReplicaMergeReport {
    if (!Array.isArray(remoteItems)) {
      throw new Error('remoteItems must be an array');
    }
    let applied = 0;
    let skippedStale = 0;
    for (const item of remoteItems) {
      if (this.upsertItem(item)) {
        applied++;
      } else {
        skippedStale++;
      }
    }
    return { applied, skippedStale };
  }

  getItem(issueKey: string): WorkItemRecord | undefined {
    return this.items.get(issueKey.trim());
  }

  summarizeWorkstream(): WorkstreamSummary {
    let openDefects = 0;
    let released = 0;
    const blockedKeys: string[] = [];
    for (const item of this.items.values()) {
      if (item.stage === 'RELEASED') {
        released++;
      } else {
        if (item.type === 'DEFECT') openDefects++;
        if (!item.unitTestsPassed || !item.sourceControl) {
          blockedKeys.push(item.issueKey);
        }
      }
    }
    return { total: this.items.size, openDefects, released, blockedKeys: blockedKeys.sort() };
  }
}
