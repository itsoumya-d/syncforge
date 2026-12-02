#!/usr/bin/env node
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_URL = pathToFileURL(path.resolve(__dirname, '../dist/index.mjs')).href;

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i += 1;
      }
    } else {
      positional.push(token);
    }
  }
  return { command: positional[0], inputPath: positional[1], flags };
}

function readJsonArray(filePath) {
  const resolved = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Input file not found: ${resolved}`);
  }
  const parsed = JSON.parse(fs.readFileSync(resolved, 'utf-8'));
  return Array.isArray(parsed) ? parsed : [parsed];
}

export async function runCli(argv, io = { stdout: process.stdout, stderr: process.stderr }) {
  const { command, inputPath, flags } = parseArgs(argv);
  if (!command || !inputPath) {
    io.stderr.write(
      'Usage: syncforge-agent <inspect|repair|retention> <input.json> [--apply --approve --out <path>] [--ledger <path>] [--tenant <id> --date <YYYY-MM-DD>]\n',
    );
    return 1;
  }

  let mod;
  try {
    mod = await import(DIST_URL);
  } catch {
    io.stderr.write('Built bundle dist/index.mjs is missing. Run "npm run build" first.\n');
    return 1;
  }

  const { SyncForgeVerifier, SyncForgeRepairEngine, BatchRetentionEngine } = mod;

  if (command === 'inspect') {
    const items = readJsonArray(inputPath);
    const verifier = new SyncForgeVerifier();
    const results = items.map((item, index) => ({ index, ...verifier.verify(item) }));
    const passed = results.filter((r) => r.passed).length;
    io.stdout.write(JSON.stringify({ command, dryRun: true, total: results.length, passed, results }, null, 2) + '\n');
    return 0;
  }

  if (command === 'repair') {
    const apply = Boolean(flags.apply);
    const approved = Boolean(flags.approve);
    if (apply && !approved) {
      io.stderr.write('Refusing to modify files on disk: pass --approve together with --apply after human review.\n');
      return 2;
    }
    if (apply && !flags.out) {
      io.stderr.write('Missing required --out <path> when using --apply --approve.\n');
      return 2;
    }

    const items = readJsonArray(inputPath);
    const engine = new SyncForgeRepairEngine(new SyncForgeVerifier());
    const ledgerPath = apply && flags.ledger ? path.resolve(process.cwd(), String(flags.ledger)) : undefined;
    if (ledgerPath) {
      fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
    }

    const results = items.map((item) => engine.repair(item, ledgerPath));
    const passed = results.filter((r) => r.passed).length;

    if (apply) {
      const outPath = path.resolve(process.cwd(), String(flags.out));
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, JSON.stringify(results.map((r) => r.envelope), null, 2) + '\n', 'utf-8');
    }

    io.stdout.write(
      JSON.stringify(
        {
          command,
          dryRun: !apply,
          total: results.length,
          passed,
          results: results.map((r, index) => ({
            index,
            initialScore: r.initialScore,
            finalScore: r.finalScore,
            passed: r.passed,
            rounds: r.rounds,
            reportedIssues: r.reportedIssues,
            envelope: r.envelope,
          })),
        },
        null,
        2,
      ) + '\n',
    );
    return 0;
  }

  if (command === 'retention') {
    const events = readJsonArray(inputPath);
    const tenantId = String(flags.tenant || events[0]?.tenantId || 'default');
    const dateStr = String(flags.date || new Date().toISOString().slice(0, 10));
    const engine = new BatchRetentionEngine();
    const ingest = engine.ingestBatch(events);
    const metrics = engine.computeNightlyMetrics(tenantId, `${dateStr}T12:00:00.000Z`);
    const queryPlan = engine.generateWarehouseQueryPlan(tenantId, dateStr);
    io.stdout.write(JSON.stringify({ command, dryRun: true, tenantId, date: dateStr, ingest, metrics, queryPlan }, null, 2) + '\n');
    return 0;
  }

  io.stderr.write(`Unknown command: ${command}\n`);
  return 1;
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 1;
    });
}
