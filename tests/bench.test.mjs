import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runBenchmarks, formatMarkdown } from '../bench/run.mjs';

test('benchmark runner executes fixed workloads with positive timings', async () => {
  const report = await runBenchmarks();
  assert.equal(report.results.length, 5);
  assert.ok(report.snapshotBytes > 0);
  for (const row of report.results) {
    assert.ok(row.ops > 0);
    assert.ok(Number.isFinite(row.totalMs) && row.totalMs >= 0);
    assert.ok(Number.isFinite(row.opsPerSec) && row.opsPerSec > 0);
  }
  const md = formatMarkdown(report);
  assert.match(md, /\| Workload \| Ops \| Total \(ms\) \| Per op \(ms\) \| Ops\/sec \|/);
  assert.match(md, /Snapshot export \+ import/);
});

test('committed benchmark result file exists and has 5 workload rows', () => {
  const resultPath = resolve('results/2027-01-01.md');
  assert.ok(existsSync(resultPath), 'results/2027-01-01.md must exist');
  const content = readFileSync(resultPath, 'utf8');
  assert.match(content, /\| Distinct writes \(`col\.set`\) \| 1000 \|/);
  assert.match(content, /\| Distinct reads \(`col\.get`\) \| 1000 \|/);
  assert.match(content, /\| Single-doc writes \(`col\.set`\) \| 500 \|/);
  assert.match(content, /\| Snapshot export \+ import \| 200 \|/);
  assert.match(content, /\| CRDT `LWWMap\.set` merge \| 500 \|/);
});
