import { performance } from 'node:perf_hooks';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import os from 'node:os';
import { SyncForge, LWWMap } from '../dist/index.mjs';

function round2(n) {
  return Math.round(n * 100) / 100;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

export async function runBenchmarks() {
  const results = [];

  // 1. 1,000 writes across 1,000 distinct documents
  const dbDistinct = new SyncForge({ dbName: 'bench-distinct', peerId: 'bench-a' });
  const colDistinct = dbDistinct.collection('docs');
  const t0 = performance.now();
  for (let i = 0; i < 1000; i++) {
    await colDistinct.set(`doc-${i}`, { seq: i, active: i % 2 === 0 });
  }
  const setDistinctMs = performance.now() - t0;
  results.push({
    workload: 'Distinct writes (`col.set`)',
    ops: 1000,
    totalMs: round2(setDistinctMs),
    perOpMs: round4(setDistinctMs / 1000),
    opsPerSec: Math.round(1000 / (setDistinctMs / 1000)),
  });

  // 2. 1,000 reads across 1,000 distinct documents
  const t1 = performance.now();
  for (let i = 0; i < 1000; i++) {
    const doc = await colDistinct.get(`doc-${i}`);
    if (!doc) throw new Error(`missing doc-${i}`);
  }
  const getDistinctMs = performance.now() - t1;
  results.push({
    workload: 'Distinct reads (`col.get`)',
    ops: 1000,
    totalMs: round2(getDistinctMs),
    perOpMs: round4(getDistinctMs / 1000),
    opsPerSec: Math.round(1000 / (getDistinctMs / 1000)),
  });

  // 3. 500 writes to a single hot document (contended path)
  const dbHot = new SyncForge({ dbName: 'bench-hot', peerId: 'bench-b' });
  const colHot = dbHot.collection('hot');
  const t2 = performance.now();
  for (let i = 0; i < 500; i++) {
    await colHot.set('shared', { version: i, note: `edit-${i}` });
  }
  const hotDocMs = performance.now() - t2;
  results.push({
    workload: 'Single-doc writes (`col.set`)',
    ops: 500,
    totalMs: round2(hotDocMs),
    perOpMs: round4(hotDocMs / 500),
    opsPerSec: Math.round(500 / (hotDocMs / 1000)),
  });

  // 4. Snapshot export + idempotent import of 200 operations
  const dbSrc = new SyncForge({ dbName: 'bench-src', peerId: 'peer-src' });
  const srcCol = dbSrc.collection('items');
  for (let i = 0; i < 200; i++) {
    await srcCol.set(`item-${i}`, { v: i });
  }
  const t3 = performance.now();
  const snapshot = await dbSrc.exportData();
  const dbDst = new SyncForge({ dbName: 'bench-dst', peerId: 'peer-dst' });
  await dbDst.importData(snapshot);
  const allDst = await dbDst.collection('items').getAll();
  const syncReplayMs = performance.now() - t3;
  if (allDst.length !== 200) {
    throw new Error(`expected 200 imported docs, got ${allDst.length}`);
  }
  results.push({
    workload: 'Snapshot export + import',
    ops: 200,
    totalMs: round2(syncReplayMs),
    perOpMs: round4(syncReplayMs / 200),
    opsPerSec: Math.round(200 / (syncReplayMs / 1000)),
  });

  // 5. LWWMap 500 direct CRDT merges
  const map = new LWWMap();
  const t4 = performance.now();
  for (let i = 0; i < 500; i++) {
    map.set(`k-${i % 100}`, i, i + 1, i % 2 === 0 ? 'peer-1' : 'peer-2');
  }
  const crdtMergeMs = performance.now() - t4;
  results.push({
    workload: 'CRDT `LWWMap.set` merge',
    ops: 500,
    totalMs: round2(crdtMergeMs),
    perOpMs: round4(crdtMergeMs / 500),
    opsPerSec: Math.round(500 / (crdtMergeMs / 1000)),
  });

  return {
    date: new Date().toISOString().slice(0, 10),
    nodeVersion: process.version,
    platform: `${os.platform()} ${os.arch()}`,
    cpu: os.cpus()[0]?.model ?? 'unknown',
    snapshotBytes: Buffer.byteLength(snapshot, 'utf8'),
    results,
  };
}

export function formatMarkdown(report) {
  const lines = [
    `# SyncForge Benchmark Results (${report.date})`,
    '',
    `- Node: \`${report.nodeVersion}\``,
    `- Host: \`${report.platform}\` — ${report.cpu}`,
    `- Snapshot size (200 ops): \`${report.snapshotBytes} bytes\``,
    `- Command: \`node bench/run.mjs\``,
    '',
    '| Workload | Ops | Total (ms) | Per op (ms) | Ops/sec |',
    '|---|---:|---:|---:|---:|',
  ];
  for (const r of report.results) {
    lines.push(`| ${r.workload} | ${r.ops} | ${r.totalMs.toFixed(2)} | ${r.perOpMs.toFixed(4)} | ${r.opsPerSec.toLocaleString('en-US')} |`);
  }
  lines.push('');
  lines.push('Numbers measured in-memory with `MemoryAdapter` (no network/IndexedDB I/O).');
  return lines.join('\n') + '\n';
}

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const outArgIdx = process.argv.indexOf('--out');
  const report = await runBenchmarks();
  const md = formatMarkdown(report);
  process.stdout.write(md);
  if (outArgIdx !== -1 && process.argv[outArgIdx + 1]) {
    const outPath = resolve(process.argv[outArgIdx + 1]);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, md, 'utf8');
  }
}
