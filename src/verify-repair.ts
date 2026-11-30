// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
// See LICENSE file for details. Production use requires a paid license.
// Contact: soumyadebnath1619@gmail.com

interface FileSystemSync {
  appendFileSync(file: string, data: string, options?: string): void;
}

function appendToLedgerFile(filePath: string, content: string): void {
  try {
    const proc = (globalThis as any).process;
    let fsModule: FileSystemSync | null = null;
    if (proc && typeof proc.getBuiltinModule === 'function') {
      fsModule = proc.getBuiltinModule('node:fs');
    } else {
      const gRequire = (globalThis as any).require;
      if (typeof gRequire === 'function') {
        try {
          fsModule = gRequire('node:fs');
        } catch {
          fsModule = null;
        }
      }
    }
    if (fsModule && typeof fsModule.appendFileSync === 'function') {
      fsModule.appendFileSync(filePath, content, 'utf-8');
    }
  } catch {
    // Graceful fallback for non-Node environments
  }
}

export interface RubricCheck {
  id: string;
  weight: number;
  category: string;
  faultType: 'mechanical' | 'non_mechanical' | 'hybrid';
  description: string;
}

export interface RubricConfig {
  name: string;
  version: string;
  minPassingScore: number;
  checks: RubricCheck[];
}

export interface FaultDetail {
  checkId: string;
  isMechanical: boolean;
  field: string;
  message: string;
  actionProposed?: string;
}

export interface VerificationReport {
  score: number;
  minPassingScore: number;
  passed: boolean;
  faults: FaultDetail[];
  summary: string;
}

export interface LedgerEntry {
  round: number;
  timestamp: string;
  scoreBefore: number;
  scoreAfter: number;
  passed: boolean;
  fixesApplied: string[];
  reportedIssues: string[];
}

export interface RepairLoopResult {
  envelope: any;
  rounds: number;
  passed: boolean;
  initialScore: number;
  finalScore: number;
  ledger: LedgerEntry[];
  reportedIssues: string[];
}

export const DEFAULT_RUBRIC: RubricConfig = {
  name: 'syncforge-operation-rubric',
  version: '1.0.0',
  minPassingScore: 80,
  checks: [
    {
      id: 'envelope_schema',
      weight: 25,
      category: 'schema',
      faultType: 'mechanical',
      description: 'Envelope is an object with valid, trimmed identifiers (id, collection, docId, field, peerId).',
    },
    {
      id: 'operation_type',
      weight: 25,
      category: 'semantics',
      faultType: 'mechanical',
      description: 'Operation type matches supported CRDT operation types (set, delete, inc, dec, add, remove).',
    },
    {
      id: 'timestamp_bounds',
      weight: 25,
      category: 'ordering',
      faultType: 'mechanical',
      description: 'Lamport timestamp is a non-negative safe integer within valid bounds.',
    },
    {
      id: 'payload_integrity',
      weight: 25,
      category: 'security_and_type',
      faultType: 'hybrid',
      description: 'Payload matches operation type contract with zero prototype pollution keys.',
    },
  ],
};

const SUPPORTED_TYPES = new Set(['set', 'delete', 'inc', 'dec', 'add', 'remove']);
const FORBIDDEN_FIELDS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * SyncForgeVerifier evaluates operation envelopes against a declarative rubric
 * returning a score (0 - 100), pass status, and categorized faults.
 */
export class SyncForgeVerifier {
  private rubric: RubricConfig;

  constructor(rubric: RubricConfig = DEFAULT_RUBRIC) {
    this.rubric = rubric;
  }

  public getRubric(): RubricConfig {
    return this.rubric;
  }

  public verify(envelope: unknown): VerificationReport {
    const faults: FaultDetail[] = [];
    const checksPassed = new Set<string>();

    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
      faults.push({
        checkId: 'envelope_schema',
        isMechanical: false,
        field: 'root',
        message: 'Envelope must be a non-null JSON object.',
      });
      return {
        score: 0,
        minPassingScore: this.rubric.minPassingScore,
        passed: false,
        faults,
        summary: 'Failed schema: payload is not a valid object envelope.',
      };
    }

    const op = envelope as Record<string, any>;

    // 1. Check: envelope_schema (25 pts)
    let schemaCheckPassed = true;
    for (const key of ['collection', 'docId', 'field', 'peerId']) {
      if (typeof op[key] !== 'string' || op[key].length === 0) {
        faults.push({
          checkId: 'envelope_schema',
          isMechanical: false,
          field: key,
          message: `Missing or non-string identifier '${key}'.`,
        });
        schemaCheckPassed = false;
      } else if (op[key] !== op[key].trim()) {
        faults.push({
          checkId: 'envelope_schema',
          isMechanical: true,
          field: key,
          message: `Identifier '${key}' contains leading/trailing whitespace.`,
          actionProposed: `Trim whitespace for identifier '${key}'.`,
        });
        schemaCheckPassed = false;
      }
    }

    if (typeof op.id !== 'string' || op.id.length === 0) {
      faults.push({
        checkId: 'envelope_schema',
        isMechanical: true,
        field: 'id',
        message: "Missing operation 'id'.",
        actionProposed: "Synthesize 'id' from peerId and timestamp.",
      });
      schemaCheckPassed = false;
    } else if (op.id !== op.id.trim()) {
      faults.push({
        checkId: 'envelope_schema',
        isMechanical: true,
        field: 'id',
        message: "Identifier 'id' contains leading/trailing whitespace.",
        actionProposed: "Trim whitespace for identifier 'id'.",
      });
      schemaCheckPassed = false;
    }

    if (schemaCheckPassed) {
      checksPassed.add('envelope_schema');
    }

    // 2. Check: operation_type (25 pts)
    let typePassed = true;
    if (typeof op.type !== 'string' || op.type.length === 0) {
      faults.push({
        checkId: 'operation_type',
        isMechanical: false,
        field: 'type',
        message: 'Missing or invalid operation type.',
      });
      typePassed = false;
    } else {
      const lowerType = op.type.toLowerCase();
      if (SUPPORTED_TYPES.has(lowerType)) {
        if (op.type !== lowerType) {
          faults.push({
            checkId: 'operation_type',
            isMechanical: true,
            field: 'type',
            message: `Operation type '${op.type}' has incorrect casing.`,
            actionProposed: `Normalize operation type to '${lowerType}'.`,
          });
          typePassed = false;
        }
      } else {
        faults.push({
          checkId: 'operation_type',
          isMechanical: false,
          field: 'type',
          message: `Unsupported operation type '${op.type}'.`,
        });
        typePassed = false;
      }
    }
    if (typePassed) {
      checksPassed.add('operation_type');
    }

    // 3. Check: timestamp_bounds (25 pts)
    let timestampPassed = true;
    if (op.timestamp === undefined || op.timestamp === null) {
      faults.push({
        checkId: 'timestamp_bounds',
        isMechanical: false,
        field: 'timestamp',
        message: 'Missing timestamp.',
      });
      timestampPassed = false;
    } else if (typeof op.timestamp === 'string') {
      const parsed = Number(op.timestamp);
      if (!Number.isNaN(parsed) && Number.isSafeInteger(parsed) && parsed >= 0) {
        faults.push({
          checkId: 'timestamp_bounds',
          isMechanical: true,
          field: 'timestamp',
          message: 'Timestamp is formatted as a numeric string.',
          actionProposed: 'Coerce string timestamp to integer.',
        });
        timestampPassed = false;
      } else {
        faults.push({
          checkId: 'timestamp_bounds',
          isMechanical: false,
          field: 'timestamp',
          message: `Unparseable string timestamp '${op.timestamp}'.`,
        });
        timestampPassed = false;
      }
    } else if (typeof op.timestamp === 'number') {
      if (!Number.isFinite(op.timestamp) || op.timestamp < 0) {
        faults.push({
          checkId: 'timestamp_bounds',
          isMechanical: false,
          field: 'timestamp',
          message: `Timestamp must be a non-negative integer (received ${op.timestamp}).`,
        });
        timestampPassed = false;
      } else if (!Number.isSafeInteger(op.timestamp)) {
        faults.push({
          checkId: 'timestamp_bounds',
          isMechanical: true,
          field: 'timestamp',
          message: 'Floating-point timestamp requires integer truncation.',
          actionProposed: 'Truncate timestamp to safe integer.',
        });
        timestampPassed = false;
      }
    } else {
      faults.push({
        checkId: 'timestamp_bounds',
        isMechanical: false,
        field: 'timestamp',
        message: 'Timestamp must be a number.',
      });
      timestampPassed = false;
    }
    if (timestampPassed) {
      checksPassed.add('timestamp_bounds');
    }

    // 4. Check: payload_integrity (25 pts)
    let payloadPassed = true;
    if (typeof op.field === 'string' && FORBIDDEN_FIELDS.has(op.field.trim())) {
      faults.push({
        checkId: 'payload_integrity',
        isMechanical: false,
        field: 'field',
        message: `Security violation: prototype pollution key '${op.field}' detected.`,
      });
      payloadPassed = false;
    }

    const effectiveType = typeof op.type === 'string' ? op.type.toLowerCase() : '';
    if (effectiveType === 'inc' || effectiveType === 'dec') {
      if (op.value === undefined || op.value === null) {
        faults.push({
          checkId: 'payload_integrity',
          isMechanical: true,
          field: 'value',
          message: 'Missing counter delta value.',
          actionProposed: 'Default counter delta value to 1.',
        });
        payloadPassed = false;
      } else if (typeof op.value === 'string') {
        const parsedVal = Number(op.value);
        if (!Number.isNaN(parsedVal) && Number.isFinite(parsedVal)) {
          faults.push({
            checkId: 'payload_integrity',
            isMechanical: true,
            field: 'value',
            message: 'Counter delta value formatted as numeric string.',
            actionProposed: 'Coerce string value to number.',
          });
          payloadPassed = false;
        } else {
          faults.push({
            checkId: 'payload_integrity',
            isMechanical: false,
            field: 'value',
            message: `Invalid counter value '${op.value}'.`,
          });
          payloadPassed = false;
        }
      } else if (typeof op.value === 'number') {
        if (!Number.isFinite(op.value)) {
          faults.push({
            checkId: 'payload_integrity',
            isMechanical: false,
            field: 'value',
            message: 'Counter delta must be a finite number.',
          });
          payloadPassed = false;
        } else if (op.value < 0) {
          faults.push({
            checkId: 'payload_integrity',
            isMechanical: true,
            field: 'value',
            message: `Negative counter delta (${op.value}) for '${effectiveType}'.`,
            actionProposed: 'Convert negative counter delta to positive magnitude.',
          });
          payloadPassed = false;
        }
      } else {
        faults.push({
          checkId: 'payload_integrity',
          isMechanical: false,
          field: 'value',
          message: 'Counter delta must be numeric.',
        });
        payloadPassed = false;
      }
    } else if (effectiveType === 'set') {
      if (op.value !== null && typeof op.value !== 'object') {
        if (typeof op.value === 'string') {
          try {
            const parsedObj = JSON.parse(op.value);
            if (parsedObj !== null && typeof parsedObj === 'object' && !Array.isArray(parsedObj)) {
              faults.push({
                checkId: 'payload_integrity',
                isMechanical: true,
                field: 'value',
                message: 'Set value is a JSON-encoded object string.',
                actionProposed: 'Parse JSON string into document object.',
              });
              payloadPassed = false;
            } else {
              faults.push({
                checkId: 'payload_integrity',
                isMechanical: false,
                field: 'value',
                message: 'Set value must be an object or null.',
              });
              payloadPassed = false;
            }
          } catch {
            faults.push({
              checkId: 'payload_integrity',
              isMechanical: false,
              field: 'value',
              message: 'Set value must be an object or null.',
            });
            payloadPassed = false;
          }
        } else {
          faults.push({
            checkId: 'payload_integrity',
            isMechanical: false,
            field: 'value',
            message: 'Set value must be an object or null.',
          });
          payloadPassed = false;
        }
      }
    }

    if (payloadPassed) {
      checksPassed.add('payload_integrity');
    }

    let score = 0;
    for (const check of this.rubric.checks) {
      if (checksPassed.has(check.id)) {
        score += check.weight;
      }
    }

    const hasCriticalFault = faults.some((f) => !f.isMechanical);
    const passed = score >= this.rubric.minPassingScore && !hasCriticalFault;

    return {
      score,
      minPassingScore: this.rubric.minPassingScore,
      passed,
      faults,
      summary: `Score: ${score}/100. ${passed ? 'PASSED' : 'FAILED'} (${faults.length} faults detected).`,
    };
  }
}

/**
 * SyncForgeRepairEngine executes up to 3 iterative repair rounds on mechanical faults,
 * leaving non-mechanical faults untouched for human review and recording every round
 * to a JSONL audit ledger.
 */
export class SyncForgeRepairEngine {
  private verifier: SyncForgeVerifier;

  constructor(verifier: SyncForgeVerifier = new SyncForgeVerifier()) {
    this.verifier = verifier;
  }

  public repair(envelope: unknown, ledgerPath?: string, maxRounds: number = 3): RepairLoopResult {
    const ledger: LedgerEntry[] = [];
    const reportedIssues: string[] = [];

    // Deep clone working copy if valid object
    let working: any =
      envelope && typeof envelope === 'object' && !Array.isArray(envelope)
        ? JSON.parse(JSON.stringify(envelope))
        : envelope;

    const initialReport = this.verifier.verify(working);
    const initialScore = initialReport.score;
    let currentReport = initialReport;
    let round = 0;

    while (round < maxRounds) {
      round += 1;
      const scoreBefore = currentReport.score;
      const fixesApplied: string[] = [];

      // Collect non-mechanical faults into reportedIssues
      for (const fault of currentReport.faults) {
        if (!fault.isMechanical) {
          const issueMsg = `[${fault.checkId}] ${fault.field}: ${fault.message}`;
          if (!reportedIssues.includes(issueMsg)) {
            reportedIssues.push(issueMsg);
          }
        }
      }

      // If already passed or no mechanical faults can be fixed, stop
      const mechanicalFaults = currentReport.faults.filter((f) => f.isMechanical);
      if (currentReport.passed || mechanicalFaults.length === 0) {
        ledger.push({
          round,
          timestamp: new Date().toISOString(),
          scoreBefore,
          scoreAfter: scoreBefore,
          passed: currentReport.passed,
          fixesApplied,
          reportedIssues: [...reportedIssues],
        });
        break;
      }

      // Apply mechanical fixes
      for (const fault of mechanicalFaults) {
        if (fault.checkId === 'envelope_schema') {
          if (fault.field === 'id' && (working.id === undefined || working.id === '')) {
            const peer = typeof working.peerId === 'string' ? working.peerId.trim() : 'peer0';
            const ts = working.timestamp !== undefined ? String(working.timestamp).trim() : '0';
            working.id = `${peer}-${ts}`;
            fixesApplied.push("Synthesized missing 'id'");
          } else if (typeof working[fault.field] === 'string') {
            const trimmed = working[fault.field].trim();
            if (trimmed !== working[fault.field]) {
              working[fault.field] = trimmed;
              fixesApplied.push(`Trimmed whitespace on identifier '${fault.field}'`);
            }
          }
        } else if (fault.checkId === 'operation_type') {
          if (typeof working.type === 'string') {
            const norm = working.type.toLowerCase();
            if (norm !== working.type) {
              working.type = norm;
              fixesApplied.push(`Normalized operation type casing to '${norm}'`);
            }
          }
        } else if (fault.checkId === 'timestamp_bounds') {
          if (typeof working.timestamp === 'string') {
            const parsed = Number.parseInt(working.timestamp, 10);
            if (!Number.isNaN(parsed) && parsed >= 0) {
              working.timestamp = parsed;
              fixesApplied.push(`Coerced string timestamp to safe integer (${parsed})`);
            }
          } else if (typeof working.timestamp === 'number' && !Number.isSafeInteger(working.timestamp)) {
            working.timestamp = Math.floor(working.timestamp);
            fixesApplied.push(`Truncated float timestamp to safe integer (${working.timestamp})`);
          }
        } else if (fault.checkId === 'payload_integrity') {
          const effectiveType = typeof working.type === 'string' ? working.type.toLowerCase() : '';
          if (effectiveType === 'inc' || effectiveType === 'dec') {
            if (working.value === undefined || working.value === null) {
              working.value = 1;
              fixesApplied.push('Defaulted counter delta value to 1');
            } else if (typeof working.value === 'string') {
              const num = Number(working.value);
              if (!Number.isNaN(num)) {
                working.value = Math.abs(num);
                fixesApplied.push(`Coerced string counter value to numeric magnitude (${working.value})`);
              }
            } else if (typeof working.value === 'number' && working.value < 0) {
              working.value = Math.abs(working.value);
              fixesApplied.push(`Converted negative counter value to positive magnitude (${working.value})`);
            }
          } else if (effectiveType === 'set' && typeof working.value === 'string') {
            try {
              working.value = JSON.parse(working.value);
              fixesApplied.push('Parsed JSON-encoded string value into document object');
            } catch {
              // Leave for non-mechanical reporting
            }
          }
        }
      }

      // Re-evaluate after fixes
      currentReport = this.verifier.verify(working);
      const scoreAfter = currentReport.score;

      const entry: LedgerEntry = {
        round,
        timestamp: new Date().toISOString(),
        scoreBefore,
        scoreAfter,
        passed: currentReport.passed,
        fixesApplied,
        reportedIssues: [...reportedIssues],
      };
      ledger.push(entry);

      if (currentReport.passed) {
        break;
      }
    }

    if (ledgerPath && typeof ledgerPath === 'string') {
      const lines = ledger.map((e) => JSON.stringify(e)).join('\n') + '\n';
      appendToLedgerFile(ledgerPath, lines);
    }

    return {
      envelope: working,
      rounds: round,
      passed: currentReport.passed,
      initialScore,
      finalScore: currentReport.score,
      ledger,
      reportedIssues,
    };
  }
}
