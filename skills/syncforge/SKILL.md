---
name: syncforge
description: Build, test, inspect CRDT operation envelopes, preview or apply verified repairs, and compute deterministic retention query plans in SyncForge using Claude Code, Codex, or Cursor.
---

# SyncForge Agent Skill

Use this skill whenever you need an AI coding agent in Claude Code, Codex, or Cursor to verify, repair, inspect, or validate SyncForge CRDT operations and batch retention pipelines inside a repository checkout without manually reading the README. Every mutating write (`--apply`) is gated behind an explicit dry-run preview and human approval (`--approve`) so nothing alters files on disk unreviewed.

## Steps

1. Install dependencies and build the CJS/ESM distribution bundles:
   ```bash
   npm ci && npm run build
   ```
   Good result: Exits `0` and produces `dist/index.js`, `dist/index.mjs`, and `dist/index.d.ts` with no compiler errors.

2. Run TypeScript typechecking and the automated test suite:
   ```bash
   npm run typecheck && npm test
   ```
   Good result: `tsc --noEmit` reports zero diagnostics and `node --test tests/*.test.mjs` completes with `0` failed tests.

3. Inspect a fixture or batch of CRDT operation envelopes against `rubric.json` (read-only):
   ```bash
   node scripts/syncforge-agent.mjs inspect skills/syncforge/fixtures/sample-operations.json
   ```
   Good result: Prints JSON with `dryRun: true`, `total`, `passed`, and per-operation `score` and `faults` array without writing any files.

4. Preview deterministic repairs on failing CRDT operation envelopes before any file write:
   ```bash
   node scripts/syncforge-agent.mjs repair skills/syncforge/fixtures/sample-operations.json
   ```
   Good result: Prints JSON with `dryRun: true`, initial vs final scores, `fixesApplied`, and unrepairable `reportedIssues` while leaving disk unchanged; stop here and ask the human reviewer for approval before running `--apply`.

5. Write repaired envelopes and ledger entries only after explicit human approval:
   ```bash
   node scripts/syncforge-agent.mjs repair skills/syncforge/fixtures/sample-operations.json --apply --approve --out .tmp/repaired-operations.json --ledger .tmp/repair-ledger.jsonl
   ```
   Good result: Without `--approve`, the command fails closed with exit code `2` and writes nothing; with `--apply --approve`, exits `0` and writes sanitized envelopes to `--out` plus JSONL audit entries to `--ledger`.

6. Compute cohort retention metrics and a warehouse partition query plan from event fixtures (read-only):
   ```bash
   node scripts/syncforge-agent.mjs retention skills/syncforge/fixtures/sample-retention.json --tenant tenant-a --date 2026-11-30
   ```
   Good result: Exits `0` and prints deterministic JSON containing `metrics` (`activeUsers`, `retainedUsers`, `retentionRate`, `auditHash`, `recommendedAction`) and `queryPlan` (`sql`, `indexes`, `partitionKey`).
