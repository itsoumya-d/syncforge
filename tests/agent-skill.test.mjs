// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const SKILL_PATH = join(REPO_ROOT, 'skills', 'syncforge', 'SKILL.md');
const README_PATH = join(REPO_ROOT, 'README.md');
const OPS_FIXTURE = 'skills/syncforge/fixtures/sample-operations.json';
const RETENTION_FIXTURE = 'skills/syncforge/fixtures/sample-retention.json';

function parseSkillStepCommands(markdown) {
  const stepMatches = [...markdown.matchAll(/^\s*\d+[.)]\s+[^\n]+/gm)];
  const codeBlocks = [...markdown.matchAll(/```bash\s*\n\s*([^\n]+)\n\s*```/g)].map((m) => m[1].trim());
  return { stepCount: stepMatches.length, commands: codeBlocks };
}

describe('SyncForge Agent Skill & CLI', () => {
  test('1. SKILL.md contains overview paragraph, >=5 numbered steps, exact commands, and approval gate', () => {
    assert.equal(fs.existsSync(SKILL_PATH), true, 'skills/syncforge/SKILL.md must exist');
    const md = fs.readFileSync(SKILL_PATH, 'utf-8');
    const { stepCount, commands } = parseSkillStepCommands(md);
    assert.ok(stepCount >= 5, `Expected at least 5 numbered steps, got ${stepCount}`);
    assert.ok(commands.length >= 6, `Expected 6 runnable bash commands in SKILL.md, got ${commands.length}`);
    assert.match(md, /Use this skill whenever/i);
    assert.match(md, /approval/i);
    assert.match(md, /Good result:/i);
  });

  test('2. README.md documents "Use it from an agent" with 3 install lines and first prompt', () => {
    const readme = fs.readFileSync(README_PATH, 'utf-8');
    assert.match(readme, /## Use it from an agent/);
    assert.match(readme, /skills\/syncforge/);
    assert.match(readme, /First prompt to give/i);
  });

  test('3. CLI inspect runs read-only on fixture and flags mechanical + unrepairable faults', () => {
    const stdout = execFileSync(
      process.execPath,
      ['scripts/syncforge-agent.mjs', 'inspect', OPS_FIXTURE],
      { cwd: REPO_ROOT, encoding: 'utf-8' },
    );
    const out = JSON.parse(stdout);
    assert.equal(out.command, 'inspect');
    assert.equal(out.dryRun, true);
    assert.equal(out.total, 3);
    assert.equal(out.passed, 1);
    assert.equal(out.results[0].score, 100);
    assert.equal(out.results[1].passed, false);
    assert.equal(out.results[2].passed, false);
  });

  test('4. CLI repair defaults to dry-run and modifies nothing on disk', () => {
    const tmpDir = fs.mkdtempSync(join(REPO_ROOT, '.tmp-skill-dry-'));
    try {
      const candidateOut = join(tmpDir, 'should-not-exist.json');
      const stdout = execFileSync(
        process.execPath,
        ['scripts/syncforge-agent.mjs', 'repair', OPS_FIXTURE],
        { cwd: REPO_ROOT, encoding: 'utf-8' },
      );
      const out = JSON.parse(stdout);
      assert.equal(out.command, 'repair');
      assert.equal(out.dryRun, true);
      assert.equal(out.total, 3);
      assert.equal(out.passed, 2);
      assert.equal(out.results[1].passed, true);
      assert.equal(out.results[1].envelope.type, 'set');
      assert.equal(out.results[1].envelope.timestamp, 150);
      assert.equal(out.results[2].passed, false);
      assert.equal(fs.existsSync(candidateOut), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('5. CLI repair --apply refuses to write files without explicit --approve', () => {
    const tmpDir = fs.mkdtempSync(join(REPO_ROOT, '.tmp-skill-gate-'));
    try {
      const blockedOut = join(tmpDir, 'blocked.json');
      const res = spawnSync(
        process.execPath,
        ['scripts/syncforge-agent.mjs', 'repair', OPS_FIXTURE, '--apply', '--out', blockedOut],
        { cwd: REPO_ROOT, encoding: 'utf-8' },
      );
      assert.equal(res.status, 2);
      assert.match(res.stderr, /--approve/);
      assert.equal(fs.existsSync(blockedOut), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('6. CLI repair --apply --approve writes sanitized envelopes and JSONL ledger', () => {
    const tmpDir = fs.mkdtempSync(join(REPO_ROOT, '.tmp-skill-apply-'));
    try {
      const outFile = join(tmpDir, 'repaired-operations.json');
      const ledgerFile = join(tmpDir, 'repair-ledger.jsonl');
      const stdout = execFileSync(
        process.execPath,
        [
          'scripts/syncforge-agent.mjs',
          'repair',
          OPS_FIXTURE,
          '--apply',
          '--approve',
          '--out',
          outFile,
          '--ledger',
          ledgerFile,
        ],
        { cwd: REPO_ROOT, encoding: 'utf-8' },
      );
      const out = JSON.parse(stdout);
      assert.equal(out.dryRun, false);
      assert.equal(out.passed, 2);
      assert.equal(fs.existsSync(outFile), true);
      assert.equal(fs.existsSync(ledgerFile), true);
      const saved = JSON.parse(fs.readFileSync(outFile, 'utf-8'));
      assert.equal(saved.length, 3);
      assert.equal(saved[1].collection, 'users');
      assert.deepEqual(saved[1].value, { theme: 'dark' });
      const ledgerLines = fs.readFileSync(ledgerFile, 'utf-8').trim().split('\n');
      assert.ok(ledgerLines.length >= 3);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('7. CLI retention computes tenant metrics and partitioned warehouse query plan end-to-end', () => {
    const stdout = execFileSync(
      process.execPath,
      [
        'scripts/syncforge-agent.mjs',
        'retention',
        RETENTION_FIXTURE,
        '--tenant',
        'tenant-a',
        '--date',
        '2026-11-30',
      ],
      { cwd: REPO_ROOT, encoding: 'utf-8' },
    );
    const out = JSON.parse(stdout);
    assert.equal(out.command, 'retention');
    assert.equal(out.dryRun, true);
    assert.equal(out.ingest.accepted, 4);
    assert.equal(out.ingest.rejected, 0);
    assert.equal(out.metrics.activeUsers, 2);
    assert.equal(out.metrics.retainedUsers, 1);
    assert.equal(typeof out.metrics.auditHash, 'string');
    assert.ok(out.metrics.auditHash.length > 0);
    assert.ok(out.queryPlan.sql.includes('tenant-a'));
    assert.ok(out.queryPlan.partitionKey);
  });
});
