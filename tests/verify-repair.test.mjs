// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as fs from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));

const {
  SyncForgeVerifier,
  SyncForgeRepairEngine,
  DEFAULT_RUBRIC,
} = await import(join(__dirname, '../dist/index.mjs'));

describe('SyncForge Verify-and-Repair Loop', () => {
  const tmpDir = join(__dirname, '../.tmp_test');

  test('1. Normal case: valid envelope scores 100/100 and passes rubric without repair', () => {
    const verifier = new SyncForgeVerifier();
    const envelope = {
      id: 'peer-node-1-100',
      type: 'set',
      collection: 'users',
      docId: 'usr-123',
      field: 'profile',
      value: { name: 'Alice', role: 'admin' },
      timestamp: 100,
      peerId: 'peer-node-1',
    };

    const report = verifier.verify(envelope);
    assert.equal(report.score, 100);
    assert.equal(report.passed, true);
    assert.equal(report.faults.length, 0);

    const engine = new SyncForgeRepairEngine(verifier);
    const result = engine.repair(envelope);
    assert.equal(result.passed, true);
    assert.equal(result.initialScore, 100);
    assert.equal(result.finalScore, 100);
    assert.equal(result.rounds, 1);
    assert.equal(result.reportedIssues.length, 0);
  });

  test('2. Broken fixture with mechanical faults scores below threshold (<80) and passes after repair', () => {
    const verifier = new SyncForgeVerifier();
    const brokenFixture = {
      id: '', // missing id
      type: 'SET', // uppercase
      collection: '  users  ', // un-trimmed
      docId: 'usr-456  ', // un-trimmed
      field: '  settings', // un-trimmed
      value: '{"theme":"dark"}', // stringified JSON object
      timestamp: '150', // string timestamp
      peerId: 'peer-node-2',
    };

    const initialReport = verifier.verify(brokenFixture);
    assert.ok(initialReport.score < 80, `Initial score ${initialReport.score} should be < 80`);
    assert.equal(initialReport.passed, false);
    assert.ok(initialReport.faults.some((f) => f.isMechanical));

    const engine = new SyncForgeRepairEngine(verifier);
    const result = engine.repair(brokenFixture);

    assert.equal(result.passed, true, 'Repaired fixture must pass rubric');
    assert.ok(result.finalScore >= 80, `Final score ${result.finalScore} should be >= 80`);
    assert.equal(result.envelope.id, 'peer-node-2-150');
    assert.equal(result.envelope.type, 'set');
    assert.equal(result.envelope.collection, 'users');
    assert.equal(result.envelope.docId, 'usr-456');
    assert.equal(result.envelope.field, 'settings');
    assert.deepEqual(result.envelope.value, { theme: 'dark' });
    assert.equal(result.envelope.timestamp, 150);
  });

  test('3. invalid_operation_type: fixture with unrecognized operation is reported as non-mechanical fault and left alone', () => {
    const verifier = new SyncForgeVerifier();
    const unfixableFixture = {
      id: 'peer-node-1-200',
      type: 'arbitrary_mutation', // invalid type
      collection: 'orders',
      docId: 'ord-789',
      field: 'status',
      value: { status: 'cancelled' },
      timestamp: 200,
      peerId: 'peer-node-1',
    };

    const engine = new SyncForgeRepairEngine(verifier);
    const result = engine.repair(unfixableFixture);

    assert.equal(result.passed, false);
    assert.equal(result.envelope.type, 'arbitrary_mutation', 'Unrecognized type must not be guessed or altered');
    assert.ok(
      result.reportedIssues.some((issue) => issue.includes('Unsupported operation type')),
      'Non-mechanical issue must be reported'
    );
  });

  test('4. missing_required_identifier: fixture with missing docId cannot be fabricated and is reported for human review', () => {
    const verifier = new SyncForgeVerifier();
    const missingDocFixture = {
      id: 'peer-node-1-300',
      type: 'set',
      collection: 'documents',
      // docId is completely missing
      field: 'body',
      value: { text: 'hello' },
      timestamp: 300,
      peerId: 'peer-node-1',
    };

    const engine = new SyncForgeRepairEngine(verifier);
    const result = engine.repair(missingDocFixture);

    assert.equal(result.passed, false);
    assert.equal(result.envelope.docId, undefined, 'Missing docId must never be fabricated');
    assert.ok(
      result.reportedIssues.some((issue) => issue.includes("Missing or non-string identifier 'docId'")),
      'Missing docId must be logged in reportedIssues'
    );
  });

  test('5. invalid_security_pollution: prototype pollution attack in field is rejected as security fault', () => {
    const verifier = new SyncForgeVerifier();
    const attackFixture = {
      id: 'peer-node-1-400',
      type: 'set',
      collection: 'accounts',
      docId: 'acc-999',
      field: '__proto__', // security attack
      value: { isAdmin: true },
      timestamp: 400,
      peerId: 'peer-node-1',
    };

    const engine = new SyncForgeRepairEngine(verifier);
    const result = engine.repair(attackFixture);

    assert.equal(result.passed, false);
    assert.ok(
      result.reportedIssues.some((issue) => issue.includes('prototype pollution')),
      'Prototype pollution must be caught and reported'
    );
  });

  test('6. empty_or_null_payload: non-object envelope scores 0 and is reported as unrecoverable', () => {
    const verifier = new SyncForgeVerifier();
    const reportNull = verifier.verify(null);
    assert.equal(reportNull.score, 0);
    assert.equal(reportNull.passed, false);

    const reportEmptyString = verifier.verify('');
    assert.equal(reportEmptyString.score, 0);
    assert.equal(reportEmptyString.passed, false);

    const engine = new SyncForgeRepairEngine(verifier);
    const result = engine.repair(null);
    assert.equal(result.passed, false);
    assert.equal(result.finalScore, 0);
    assert.ok(
      result.reportedIssues.some((issue) => issue.includes('Envelope must be a non-null JSON object') || issue.includes('not a valid object envelope'))
    );
  });

  test('7. JSONL ledger logging: multi-round repair persists audit trail entries to disk', () => {
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
    const ledgerFile = join(tmpDir, `audit_ledger_${Date.now()}.jsonl`);

    const engine = new SyncForgeRepairEngine();
    const fixture = {
      id: 'peer-node-3-500',
      type: 'INC',
      collection: 'counters',
      docId: 'c-1',
      field: 'views',
      value: '-5', // negative string -> should become 5
      timestamp: 500,
      peerId: 'peer-node-3',
    };

    const result = engine.repair(fixture, ledgerFile);
    assert.equal(result.passed, true);
    assert.ok(fs.existsSync(ledgerFile), 'Audit ledger file must exist on disk');

    const content = fs.readFileSync(ledgerFile, 'utf-8').trim();
    const lines = content.split('\n');
    assert.ok(lines.length >= 1, 'At least one round logged to JSONL');

    const firstEntry = JSON.parse(lines[0]);
    assert.ok(firstEntry.round >= 1);
    assert.ok(typeof firstEntry.scoreBefore === 'number');
    assert.ok(typeof firstEntry.scoreAfter === 'number');
    assert.ok(Array.isArray(firstEntry.fixesApplied));

    // Cleanup
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });
});
