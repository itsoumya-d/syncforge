// SPDX-License-Identifier: AGPL-3.0-or-later
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SyncForge } from '../../dist/index.mjs';
import {
  loadPulseNetFixtures,
  pushTelemetrySummary,
  replicateTelemetryState,
  syncTelemetryBatch,
} from './adapter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.join(__dirname, 'fixtures', 'pulsenet-events.json');

async function main() {
  const received = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/api/collect') {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        received.push(JSON.parse(raw));
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'accepted' }));
      });
      return;
    }
    res.writeHead(404).end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const peerA = new SyncForge({ dbName: 'pn-peer-a', peerId: 'peer-a' });
    const peerB = new SyncForge({ dbName: 'pn-peer-b', peerId: 'peer-b' });
    const payloads = loadPulseNetFixtures(fixturePath);

    const report = await syncTelemetryBatch({ db: peerA, payloads });
    await replicateTelemetryState({ sourceDb: peerA, targetDb: peerB });
    const peerBDocs = await peerB.collection('pulsenet_telemetry').getAll();

    const summaryStatus = await pushTelemetrySummary(baseUrl, {
      appId: 'syncforge-crdt-bridge',
      period: { start: 1700000000, end: 1700010800 },
      pageViews: { '/crdt/replicated': peerBDocs.length },
      events: { rows_synced: report.rowsSynced, rows_quarantined: report.rowsQuarantined },
      sessions: { count: peerBDocs.length, avgDurationSec: 1.0, bounceRate: 0.0 },
      noiseLevel: 0.0,
    });

    console.log(JSON.stringify({
      ...report,
      peerBCount: peerBDocs.length,
      peerBConverged: peerBDocs.length === report.rowsSynced,
      collectorStatus: summaryStatus,
      collectorReceived: received.length,
    }));
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
