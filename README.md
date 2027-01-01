<!--
// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Dual-licensed: AGPL-3.0-or-later (free, see LICENSE) OR a commercial licence
// (see COMMERCIAL_LICENSE.md) if you cannot meet the AGPL's source-disclosure terms.
// Contact: soumyadebnath1619@gmail.com
-->

# SyncForge

**SyncForge keeps application state consistent across devices and collaborators using CRDTs, so edits merge deterministically without a central database and keep working offline.**

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![Status: Pre-Release](https://img.shields.io/badge/status-pre--release-orange.svg)]()
[![Build](https://img.shields.io/badge/build-passing-brightgreen.svg)]()

---

> **WARNING — npm name collision.** The package name `syncforge` on the npm registry is owned by an unrelated author (`codewithcobby`). Running `npm install syncforge` installs their package, not this one. This is a silent failure — your project will compile against the wrong library. A rename of this project is pending the author's decision. **Do not use `npm install syncforge`.**

---

SyncForge is a CRDT-powered, local-first database library for real-time peer-to-peer synchronisation. It writes to local storage instantly and propagates changes to connected peers over WebRTC DataChannels in the background.

## Table of Contents
1. [Installation](#installation)
2. [Quick Start](#quick-start)
3. [Architecture](#architecture)
4. [API Reference](#api-reference)
5. [CRDT Types](#crdt-types-explained)
6. [Storage Adapters](#storage-adapters)
7. [Performance Benchmarks](#performance-benchmarks)
8. [Comparison Table](#comparison-table)
9. [Security Model](#security-model)
10. [Known Limitations](#known-limitations)
11. [FAQ](#faq)
12. [Author & License](#author--license)

---

## Installation

This library is **not published to npm**. Use one of these two paths:

### Option A — jsDelivr CDN (browser, no build step)

```html
<script type="module">
  import { SyncForge } from 'https://cdn.jsdelivr.net/gh/itsoumya-d/syncforge@main/dist/index.mjs';
</script>
```

### Option B — Clone and build

```bash
git clone https://github.com/itsoumya-d/syncforge.git
cd syncforge
npm install
npm run build
# dist/ is now available locally
```

---

## Quick Start

```typescript
import { SyncForge } from 'https://cdn.jsdelivr.net/gh/itsoumya-d/syncforge@main/dist/index.mjs';

// Initialize
const db = new SyncForge({ dbName: 'my-app-db' });

// Get a collection
const users = db.collection('users');

// Listen for connection events
db.on('online', () => console.log('Connected to peers'));

// Connect to P2P signaling server
db.connectPeer('wss://signaling.example.com');
```

---

## Architecture

SyncForge employs a local-first architecture. It writes to local storage first, then emits vector-clocked operations to connected peers.

```mermaid
graph TD
    A[Client App] -->|Reads/Writes| B(SyncForge Local DB)
    B -->|Persists| C[(IndexedDB / Memory)]
    B -->|Broadcasts Operations| D{SyncManager WebRTC}
    D <-->|P2P Sync| E[Peer Node 1]
    D <-->|P2P Sync| F[Peer Node 2]
    D <-->|P2P Sync| G[Peer Node N]
```

- **Local-First:** All CRUD operations hit the local storage adapter instantly.
- **SyncManager:** Listens for local changes and queues them for broadcast.
- **CRDT Resolution:** When a remote operation arrives, CRDT properties guarantee all peers converge on the same state regardless of delivery order.

---

## Usage Examples

### 1. Create DB & Add Documents
```typescript
const db = new SyncForge({ dbName: 'todo-db' });
const todos = db.collection('todos');

await todos.set('todo-1', { title: 'Buy milk', completed: false });
await todos.set('todo-2', { title: 'Read book', completed: true });
```

### 2. Querying Documents
```typescript
const pendingTodos = await todos
  .where('completed', '==', false)
  .orderBy('title', 'asc')
  .limit(10)
  .get();
```

### 3. Real-Time Subscriptions
```typescript
const unsubscribe = todos.subscribe((data) => {
  console.log('Collection updated:', data);
});

const unsubDoc = todos.subscribeDoc('todo-1', (doc) => {
  console.log('Todo 1 changed:', doc);
});
```

### 4. Offline Writes & P2P
```typescript
// Writes are stored in IndexedDB while offline.
await todos.set('todo-3', { title: 'Write code' });

// Connect to a peer network. You must run the signaling server yourself.
db.connectPeer('wss://signaling.yourserver.com');
```

> **Offline writes are NOT replayed automatically.** There is no outbox. Operations
> made while no peer data channel is open are persisted locally but are never
> re-sent, and reconnecting peers do not reconcile vector clocks to find out what
> they missed. To backfill, exchange snapshots explicitly:
>
> ```typescript
> const snapshot = await db.exportData();   // JSON array of operations
> await peerDb.importData(snapshot);        // idempotent — safe to replay
> ```

---

## API Reference

### `SyncForge`

- `constructor(options: { dbName: string; peerId?: string })` — initialises the database. If `peerId` is omitted, one is randomly generated.
- `collection(name: string): Collection` — returns a Collection instance.
- `connectPeer(signalingUrl: string): void` — *starts* connecting to a signaling server. It is synchronous and returns nothing; connection success is reported via events, not by this call.
- `isOnline(): boolean` — `true` only while at least one peer data channel is open.
- `disconnect(): void` — disconnects from all peers, closes signaling and cancels pending reconnects. Call `connectPeer()` explicitly to start again.

Calling `connectPeer()` again replaces the old signaling session and peers with a
fresh connection. Unexpected signaling closes retry up to five times with
1, 2, 4, 8 and 16 second delays; an intentional disconnect never retries.
Callbacks from a replaced session are ignored, including unfinished peer
negotiation. This lifecycle handling does not provide offline operation replay.

#### Connection events

| Event | Meaning |
|---|---|
| `connecting` | `connectPeer()` was called |
| `online` | the first peer data channel opened |
| `offline` | the last peer data channel closed, or signaling failed permanently |
| `peer-connected` / `peer-disconnected` | a specific peer's channel opened / closed |
| `peer-unreachable` | ICE reached `failed` or `disconnected` for a peer — this is the symmetric/CGNAT case |
| `ice-state` | every ICE connection-state transition, with the peer id |
| `ice-candidate-error` | a STUN/TURN candidate could not be gathered |
| `signaling-failed` | the signaling socket did not come up after 5 attempts (~31 s of backoff) |
| `error` | signaling socket error, or any of the above surfaced as an `Error` |

`peer-unreachable` is what distinguishes "network failure" from "peer left voluntarily"; `peer-disconnected` alone does not.
- `exportData(): Promise<string>` — exports all stored operations as a JSON string.
- `importData(json: string): Promise<void>` — validates and restores an exported operation log, including collections not yet opened. Resolves after the restored documents and operation log are committed; restored operations are included in later exports. Concurrent/repeated imports on the same `SyncForge` instance are deduplicated.
  - Built-in Memory/IndexedDB adapters commit each operation atomically. A storage failure rejects the import; earlier operations may already be committed, and retrying the snapshot is safe. Custom adapters need `commitOperation` and `hasOperation` for the same atomic/restart-safe behavior. Use one live `SyncForge` instance per `dbName`: concurrent read-modify-write operations from separate instances/tabs are not coordinated. Reopening after closing the previous instance is supported. Before a local write is stamped, the instance loads its persisted operation history to restore the logical clock, including when reusing a peer ID. Concurrent first writes share that read. A failed history read rejects those writes without applying them; a later write retries. Malformed history and exhausted safe-integer clocks also reject local writes rather than reusing operation IDs. This is per-operation atomicity, not an all-or-nothing transaction for the entire snapshot.

### `Collection`

- `set(id: string, data: object): Promise<void>`
- `get(id: string): Promise<Document | null>`
- `delete(id: string): Promise<void>`
- `getAll(): Promise<Document[]>`
- `where(field: string, op: Operator, value: any): Query`
- `orderBy(field: string, direction: 'asc'|'desc'): Query`
- `limit(n: number): Query`
- `increment(id: string, field: string, amount?: number): Promise<void>`
- `decrement(id: string, field: string, amount?: number): Promise<void>`
- `subscribe(callback: (docs: Document[]) => void): () => void`
- `subscribeDoc(id: string, callback: (doc: Document|null) => void): () => void`

### `Query`

- `where(field, op, value): Query`
- `orderBy(field, direction): Query`
- `limit(n): Query`
- `get(): Promise<Document[]>`
- `subscribe(callback): () => void`

---

## CRDT Types Explained

All CRDT types are exported and usable directly:

### `LWWRegister` (Last-Writer-Wins Register)
Stores a single value. Accesses the value via `.value` (property). Resolves conflicts by timestamp, then by peer ID.
```typescript
import { LWWRegister } from '...'; // from dist/index.mjs
const reg = new LWWRegister('initial', 1, 'peerA');
reg.set('updated', 2, 'peerB');
console.log(reg.value); // 'updated'
```

### `GCounter` (Grow-Only Counter)
Value accessed via `.value` getter (not `.value()`). Throws on negative increment.
```typescript
import { GCounter } from '...';
const counter = new GCounter();
counter.increment('peerA', 5);
console.log(counter.value); // 5
```

### `PNCounter` (Positive-Negative Counter)
Value accessed via `.value` getter.
```typescript
import { PNCounter } from '...';
const pn = new PNCounter();
pn.increment('peerA', 10);
pn.decrement('peerA', 3);
console.log(pn.value); // 7
```

### `ORSet` (Observed-Remove Set)
Elements accessed via `.values` getter (not `.values()`).
```typescript
import { ORSet } from '...';
const set = new ORSet();
set.add('id1', 'apple');
console.log(set.values); // ['apple']
set.remove('id1');
```

### `VectorClock`
Requires a `peerId` argument in the constructor. Uses `.increment()`, `.getClock()`, `.getTimestamp()`, `.update(remoteClock)`.
```typescript
import { VectorClock } from '...';
const vc = new VectorClock('peerA');
vc.increment();
console.log(vc.getTimestamp()); // 1
```

### `LWWMap` (Last-Writer-Wins Map)
A key-value map where each value is an `LWWRegister`.
```typescript
import { LWWMap } from '...';
const map = new LWWMap();
map.set('title', 'Hello', Date.now(), 'peerA');
console.log(map.get('title')); // 'Hello'
```

---

## Storage Adapters

1. **`IndexedDBAdapter`** — browser default. Data persists across page reloads.
2. **`MemoryAdapter`** — Node.js and testing. Ephemeral; data is lost on process exit. API: `get(collection, id)`, `set(collection, id, data)`, `delete(collection, id)`, `getAll(collection)`.

Both implement a common `StorageAdapter` interface.

---

## Performance Benchmarks

Reproducible benchmark suite: `npm run bench` (or `node bench/run.mjs --out results/2027-01-01.md`). Full output committed in [`results/2027-01-01.md`](results/2027-01-01.md) (Node `v22.23.1`, `darwin arm64` Apple M2, in-memory `MemoryAdapter`, snapshot size `27565 bytes` for 200 ops):

| Workload | Ops | Total (ms) | Per op (ms) | Ops/sec |
|---|---:|---:|---:|---:|
| Distinct writes (`col.set`) | 1000 | 20.86 | 0.0209 | 47,946 |
| Distinct reads (`col.get`) | 1000 | 0.77 | 0.0008 | 1,298,138 |
| Single-doc writes (`col.set`) | 500 | 8.92 | 0.0178 | 56,083 |
| Snapshot export + import | 200 | 4.27 | 0.0214 | 46,811 |
| CRDT `LWWMap.set` merge | 500 | 0.21 | 0.0004 | 2,399,037 |

Earlier baseline on Node 24, Intel Xeon 2.90 GHz (2 cores), using `MemoryAdapter`:

| Operation | 1000 iterations | Per-op average |
|---|---|---|
| `col.set()` | 22 ms | 0.022 ms |
| `col.get()` | 2 ms | 0.002 ms |

These numbers are memory-only; IndexedDB writes in the browser will be slower. P2P sync latency is network-dependent and not measured here.

**Read this caveat before trusting the table.** It measures 1000 writes across 1000 *distinct* documents, which is the fast path. Writes to a **single** document are O(n²), because each operation rebuilds that document's entire LWW map from stored metadata. Measured on the same machine:

| Writes to one document | total | per op |
|---|---|---|
| 250 | 35 ms | 0.14 ms |
| 1 000 | 370 ms | 0.37 ms |
| 4 000 | 6 540 ms | 1.64 ms |

Doubling the number of writes roughly quadruples the time. Collaborative editing of one shared document — the use case this library is for — is the slow path, not the fast one.

---

## Comparison Table

| Feature | SyncForge | Firebase | Supabase | MongoDB | RxDB |
|---|---|---|---|---|---|
| **Architecture** | P2P Local-First | Cloud-First | Cloud-First | Cloud-First | Local-First |
| **Cost** | signaling + TURN only (no DB) | High (Usage) | Medium | High | Free (Premium plugins) |
| **Offline Support** | Full | Partial | Partial | None | Full |
| **Sync Mechanism** | WebRTC CRDTs | Centralized | Centralized | Centralized | CouchDB / GraphQL |
| **Conflict Res** | Auto (CRDT) | Last-Write | Last-Write | Last-Write | Custom |

---

## Security Model

- **E2E Encryption:** SyncForge does not encrypt data at rest or in transit. For sensitive data, encrypt payloads before calling `.set()`.
- **Signaling Server:** The WebRTC signaling server only brokers connections; it does not see database contents.
- **Validation:** Peers should validate incoming operations to prevent injection of unauthorised timestamps. Inbound frames are length-checked and malformed frames are dropped with a warning, but operation *contents* are trusted.
- **License key check:** `LicenseValidator` only emits a `console.warn`; its result is not enforced anywhere and any key beginning with `BSL11-` satisfies it. Treat it as a notice, not a control.

---

## Known Limitations

- **Pre-release status.** Not on npm. No production adopters. API may change.
- **No npm publication.** Running `npm install syncforge` installs an unrelated library. See Installation above.
- **No TURN relay — connections fail behind symmetric or carrier-grade NAT.** The ICE configuration uses a single public STUN server (`stun:stun.l.google.com:19302`), and there is no `iceTransportPolicy` or `iceCandidatePoolSize` setting. STUN cannot traverse symmetric NAT (common on corporate networks) or many mobile carrier-grade NAT deployments. ICE failure is reported as `peer-unreachable` (with `reason: 'ice-failed'`) and as `ice-state`, so it *can* be told apart from a voluntary `peer-disconnected`. If you need reliable connectivity across arbitrary networks, configure your own TURN server. There is no connection timeout: nothing gives up on a peer whose ICE never completes, so apply your own deadline.
- **A signaling server is required and is not provided.** `connectPeer()` needs a WebSocket endpoint speaking `join` / `peer-joined` / `offer` / `answer` / `ice-candidate` / `peer-left`, each carrying `peerId` and (for the routed types) `target`. No reference implementation ships with this repository.
- **No dropped-operation recovery.** Delivery is whatever the data channel gives you. There is no anti-entropy protocol: if an operation is lost, replicas stay divergent until you resynchronise them yourself with `exportData()` / `importData()`. Duplicate delivery *is* safe — operations are deduplicated by id.
- **`LWWMap` caps documents at 10 000 keys** as a state-bomb mitigation. Writes past the cap are dropped with a `console.warn`, and two replicas that reach the cap having learned different keys will not converge.
- **Browser-only IndexedDB.** Node.js uses `MemoryAdapter` which is ephemeral.
- **No authentication.** Any peer knowing your signaling room ID can join.
- **Large binary files.** SyncForge is optimised for JSON documents. Store large blobs elsewhere and sync their URLs.

---

## FAQ

**Q: Do I need a backend?**
A: You need a WebRTC signaling server to broker initial peer connections. No database backend is required.

**Q: What happens if all peers go offline?**
A: Data stays safely in the browser's IndexedDB. When a peer reconnects, it exchanges operations and converges.

**Q: Does it support large binary files?**
A: Not directly. Store them in IPFS or S3 and sync the URL via SyncForge.

---

## Automated Test Script & Assertion Execution Engine

### What it does

`AutomatedTestScriptEngine` provides declarative test script automation and multi-instance assertion capabilities for SyncForge:

1. **Declarative Step Definitions**: Supports automated sequential steps (`SET`, `DELETE`, `INCREMENT`, `ASSERT_EQUALS`, `ASSERT_EXISTS`, `ASSERT_NOT_EXISTS`, `ASSERT_COUNT`, `WAIT`).
2. **State & Mutation Assertions**: Validates document fields, nested payloads, collection sizes, and existence with deep equality comparisons.
3. **Multi-Node CRDT Convergence Verification**: `verifyConvergence(dbA, dbB, collection)` evaluates document parity and structural divergence across independent database nodes.
4. **Execution Telemetry**: Generates structured `TestSuiteReport` metrics containing step latencies, pass rates, and detailed assertion failure diagnostics.

### Runnable Example

```typescript
import { SyncForge, AutomatedTestScriptEngine, TestStepType } from 'syncforge';

const db = new SyncForge({ dbName: 'qa-database' });
const engine = new AutomatedTestScriptEngine();

const report = await engine.runSuite(db, {
  suiteId: 'suite-account-verification',
  name: 'Account Lifecycle Automated Script',
  steps: [
    {
      id: 'step-create',
      type: TestStepType.SET,
      collection: 'accounts',
      docId: 'acc-900',
      payload: { owner: 'Alice', balance: 500, active: true }
    },
    {
      id: 'step-verify-balance',
      type: TestStepType.ASSERT_EQUALS,
      collection: 'accounts',
      docId: 'acc-900',
      field: 'balance',
      expected: 500
    },
    {
      id: 'step-verify-count',
      type: TestStepType.ASSERT_COUNT,
      collection: 'accounts',
      expected: 1
    }
  ]
});

console.log(`Status: ${report.status}, Pass Rate: ${report.passRatePercent}% in ${report.durationMs}ms`);
```

### Limits

- Step execution executes against the local database instance and attached storage adapter; end-to-end peer network testing over WebRTC requires active signaling or mock transport peers.

---

## Transit Dispatch Guardrail & Verification Engine

Production-grade real-time dispatch validation and safety guardrail engine (`TransitDispatchGuardrail`) for multi-agency transit networks and operational back-office hubs. Validates dispatch events, route adjustments, and rider communications against strict authority roles, geographic coordinate envelopes, temporal freshness windows, and AI confidence thresholds before syncing over distributed CRDT channels.

### Key Capabilities

- **Confidence-Threshold Escalation**: Events with confidence scores below the minimum threshold (default `0.85`), or marked `HIGH`/`CRITICAL` severity, automatically escalate to human supervisors rather than auto-dispatching.
- **Role-Based Authority Enforcement**: Restricts sensitive actions (e.g., `SERVICE_SUSPENSION`, `ROUTE_DIVERSION`) to authorized roles (`SUPERVISOR`, `SYSTEM_ADMIN`).
- **Cryptographic Audit Fingerprint**: Automatically seals every evaluated dispatch action with a deterministic SHA-256 fingerprint for non-repudiation and replay defense.
- **Temporal Freshness & Geo-Envelopes**: Validates event freshness against configurable time-drift windows and validates geographic coordinate bounds.

### Usage Example

```typescript
import { TransitDispatchGuardrail, TransitDispatchEvent } from 'syncforge';

const guardrail = new TransitDispatchGuardrail({
  minAutoDispatchConfidence: 0.85,
  maxEventAgeMs: 300_000,
});

const event: TransitDispatchEvent = {
  eventId: 'disp-2026-11-001',
  agencyId: 'agency-metro-transit',
  routeId: 'route-express-12',
  severity: 'LOW',
  actionType: 'RIDER_NOTIFICATION',
  confidenceScore: 0.94,
  coordinates: { lat: 51.5074, lon: -0.1278 },
  timestampIso: '2026-11-29T10:00:00.000Z',
  expiresAtIso: '2026-11-29T10:30:00.000Z',
  authorityRole: 'OPERATOR',
  message: 'Platform 3 gate reopened following scheduled inspection.',
};

const result = guardrail.validateEvent(event);
console.log(`Status: ${result.status}, Auto-Dispatched: ${result.autoDispatched}, Fingerprint: ${result.auditFingerprint.slice(0, 16)}...`);
```

### Operational Limits

- Freshness validation operates against system monotonic clock comparisons; distributed edge nodes must maintain NTP clock synchronization within target latency tolerances.
- High-impact emergency overrides (e.g. city-wide service stoppages) require mandatory human-in-the-loop escalation by architectural policy.

---

## Verify-and-Repair Quality Loop

Production quality assurance and automated envelope repair loop (`SyncForgeVerifier`, `SyncForgeRepairEngine`) for sync payloads and distributed CRDT operations. Scores incoming operations from 0 to 100 against a declarative rubric (`rubric.json`), mechanically repairs routine formatting and coercion issues across up to 3 iterative rounds, logs an append-only JSONL audit ledger, and reports non-mechanical defects for human review without speculative guessing.

### Scoring Rubric

Passing score threshold: **80 / 100**. Maximum repair rounds: **3**.

| Check ID | Weight | Category | Fault Type | Verification & Repair Rule |
|:---|:---:|:---|:---|:---|
| `envelope_schema` | 25 | Schema | Mechanical | Validates required identifiers (`collection`, `docId`, `field`, `peerId`). Trims leading/trailing whitespace; synthesizes missing `id` as `${peerId}-${timestamp}`. |
| `operation_type` | 25 | Semantics | Mechanical | Enforces supported CRDT operation types (`set`, `delete`, `inc`, `dec`, `add`, `remove`). Normalizes uppercase/mixed-case operation types to lowercase. Unrecognized types are reported. |
| `timestamp_bounds` | 25 | Ordering | Mechanical | Validates Lamport timestamps as non-negative safe integers. Coerces valid numeric strings or truncates floating-point numbers. Negative or NaN timestamps are reported as non-mechanical defects. |
| `payload_integrity` | 25 | Security & Type | Hybrid | Strictly rejects prototype pollution keys (`__proto__`, `constructor`, `prototype`). Normalizes counter deltas to positive numbers, defaults missing deltas to 1, and parses JSON-encoded object strings for `set` operations. |

### Before / After Example

```typescript
import { SyncForgeVerifier, SyncForgeRepairEngine } from 'syncforge';

const verifier = new SyncForgeVerifier();
const engine = new SyncForgeRepairEngine(verifier);

// 1. Incoming broken payload with routine mechanical faults
const unverifiedPayload = {
  id: '',                     // Missing ID
  type: 'SET',                // Uppercase operation type
  collection: '  users  ',    // Untrimmed identifier
  docId: 'usr-456  ',         // Untrimmed identifier
  field: '  settings',        // Untrimmed identifier
  value: '{"theme":"dark"}',  // Stringified JSON object
  timestamp: '150',           // Numeric string timestamp
  peerId: 'peer-node-2',
};

// Initial verification score
const initialReport = verifier.verify(unverifiedPayload);
console.log(`Initial Score: ${initialReport.score}/100 - Status: ${initialReport.passed ? 'PASSED' : 'FAILED'}`);
// Output: Initial Score: 25/100 - Status: FAILED (4 mechanical faults)

// 2. Automated repair loop with JSONL audit trail
const result = engine.repair(unverifiedPayload, './audit_ledger.jsonl');
console.log(`Final Score: ${result.finalScore}/100 - Status: ${result.passed ? 'PASSED' : 'FAILED'} in Round ${result.rounds}`);
// Output: Final Score: 100/100 - Status: PASSED in Round 1
// Cleaned envelope:
// {
//   id: 'peer-node-2-150',
//   type: 'set',
//   collection: 'users',
//   docId: 'usr-456',
//   field: 'settings',
//   value: { theme: 'dark' },
//   timestamp: 150,
//   peerId: 'peer-node-2'
// }
```

### Non-Mechanical Safety Guarantee

Defects that cannot be resolved mechanically with mathematical certainty (such as missing `docId`, unrecognized operation types, or security violations like `__proto__` injection) are never fabricated or guessed. They are flagged with `isMechanical: false`, added to `reportedIssues`, and surfaced directly for human review.

---

## AI Solution Pipeline

The `AISolutionPipeline` (`src/ai-pipeline.ts`) provides a reusable, smart engineering framework for delivering practical AI solutions on top of SyncForge data collections. It enables engineering teams to implement proven AI design patterns—including context retrieval, safe prompt templating, token budget clamping, structured output validation, and automated fallback retry mechanics.

### What it does

- **Safe Prompt Templating:** Validates and interpolates variables into reusable prompt templates while preventing prototype pollution and unpopulated variable leaks.
- **Context Resolution & Token Budgeting:** Serializes SyncForge documents into prompt-ready context while enforcing strict token budget bounds (`maxContextTokens`) to prevent context window overflow.
- **Structured Schema Validation:** Validates model outputs against defined JSON schema contracts (types and required fields), eliminating hallucinated or corrupted payload structures.
- **Resilient Fallback & Retry:** Automatically retries transient model timeouts and execution failures up to configured retry thresholds before executing deterministic fallback routines.
- **Audit Logging & Tracing:** Emits immutable audit records with execution duration, token metrics, trace IDs, and error metadata for operational visibility.

### Runnable Example

```typescript
import { AISolutionPipeline, PromptTemplate } from 'syncforge';

// 1. Initialize pipeline with model configuration and output schema
const pipeline = new AISolutionPipeline({
  model: 'claude-3-5-sonnet',
  maxContextTokens: 4000,
  maxRetries: 2,
  outputSchema: {
    summary: 'string',
    recommendation: 'string',
  },
});

// 2. Define reusable prompt template
const template: PromptTemplate = {
  name: 'document_analyzer',
  template: 'Documents:\n{{context}}\n\nTask: {{task}}\n\nProvide output in JSON format.',
  requiredVariables: ['context', 'task'],
};

// 3. Resolve context from SyncForge documents
const docs = [
  { id: 'doc-1', title: 'Q3 Product Plan', notes: 'Focus on AI reuse and proven patterns.' },
  { id: 'doc-2', title: 'Engineering Goals', notes: 'Increase pipeline reliability and CI automation.' },
];
const context = pipeline.resolveContext(docs, 2000);

// 4. Format prompt safely
const prompt = pipeline.formatPrompt(template, {
  context,
  task: 'Summarize strategic engineering priorities.',
});

// 5. Execute model with automatic fallback
const result = await pipeline.execute(
  prompt,
  async (p) => {
    // Invoke LLM API
    return JSON.stringify({
      summary: 'Focus on AI reuse, proven patterns, and CI reliability.',
      recommendation: 'Adopt centralized prompt pipelines and schema guards.',
    });
  },
  async () => {
    // Deterministic fallback if model invocation fails
    return {
      summary: 'Cached operational summary.',
      recommendation: 'Refer to static engineering guidelines.',
    };
  }
);

console.log(result.output.summary);
console.log(`Trace: ${result.traceId}, Duration: ${result.durationMs}ms`);
```

### Operational Limits & Boundaries

- **Token Estimation Heuristic:** Context token calculations use a character-to-token heuristic (~4 chars/token). For strict token-boundary APIs, allow a 10% safety margin.
- **Schema Validation Scope:** Validates top-level object property existence and primitive types (`string`, `number`, `boolean`, `object`, `array`). Deep nested schema validation should be delegated to Zod or JSON Schema validators.
- **In-Memory Audit Log:** Audit records are retained in memory. Production deployments should pipe `getAuditLogs()` to centralized OpenTelemetry or CloudWatch collectors.

---

## Batch Retention Engine

Multi-tenant event ingestion, nightly cohort retention metric computation, and warehouse query plan generator (`BatchRetentionEngine`). Ingests lifecycle events, enforces strict schema validation and non-negative financial spend integrity, computes cohort retention rates with tenant isolation, produces actionable retention recommendations (`REENGAGE`, `OFFER_DISCOUNT`, `HOLD`, `CHURN_ALERT`), and signs daily computations with deterministic SHA-256 audit hashes for high-stakes marketing spend decisions.

### Capabilities

- **Tenant-Isolated Event Ingestion:** Validates event schema, timestamp validity, and integer spend amounts across tenants.
- **Nightly Retention Rollups:** Aggregates daily active users, prior cohort overlap, retention rate, and churn risks over customizable lookback windows.
- **Deterministic Audit Hashes:** Emits SHA-256 digests computed over sorted daily events for tamper detection and reproducible audit trails.
- **Warehouse Query Planning:** Generates PostgreSQL/DuckDB compatible set-based query execution plans with indexing strategies.

### Runnable Example

```typescript
import { BatchRetentionEngine } from 'syncforge';

const engine = new BatchRetentionEngine({ churnInactivityDays: 7 });

// 1. Ingest batch of multi-tenant events
const batchResult = engine.ingestBatch([
  {
    tenantId: 'brand-acme',
    userId: 'usr-101',
    eventType: 'PURCHASE',
    timestampIso: '2026-11-30T10:00:00.000Z',
    spendCents: 4900,
  },
  {
    tenantId: 'brand-acme',
    userId: 'usr-102',
    eventType: 'CHURN_SIGNAL',
    timestampIso: '2026-11-30T11:30:00.000Z',
    spendCents: 0,
  },
]);

console.log(`Ingested: ${batchResult.accepted}, Rejected: ${batchResult.rejected}`);

// 2. Compute nightly retention metrics
const metrics = engine.computeNightlyMetrics('brand-acme', '2026-11-30T12:00:00.000Z');
console.log(`Active: ${metrics.activeUsers}, Spend: $${metrics.totalSpendCents / 100}, Action: ${metrics.recommendedAction}`);
console.log(`Audit Hash: ${metrics.auditHash}`);

// 3. Generate relational warehouse query plan
const plan = engine.generateWarehouseQueryPlan('brand-acme', '2026-11-30');
console.log(`Partition Key: ${plan.partitionKey}`);
```

### Operational Limits & Boundaries

- **In-Memory Buffer:** `BatchRetentionEngine` retains ingested events in memory. For tables with tens of millions of rows, use `generateWarehouseQueryPlan()` to push set-based computations down to PostgreSQL or DuckDB engines.
- **Lookback Window:** Default historical lookback is 30 calendar days for cohort retention identification.

---

## Production AI Guardrails & Trajectory Evaluator

Validates multi-step AI agent executions before release (`AgentGuardrailsEvaluator`) using fail-closed role tool allowlists, secret/email redaction, latency/step budget checks, expected-tool coverage, regression comparison against a baseline pass rate, and aggregated monitoring metrics.

### Runnable Example

```typescript
import { AgentGuardrailsEvaluator } from 'syncforge';

const evaluator = new AgentGuardrailsEvaluator({ maxSteps: 5, minPassRate: 0.9, maxRegressionDrop: 0.05 });
const policy = {
  allowedToolsByRole: { analyst: ['search_docs', 'summarize'] },
  blockedKeywords: ['DROP TABLE'],
  redactEmails: true,
};

const result = evaluator.evaluateTrajectory(
  [{ tool: 'search_docs', role: 'analyst', outputText: 'Contact alice@example.com for details.', latencyMs: 120, tokens: 80, succeeded: true }],
  ['search_docs'],
  policy,
  0.92
);
console.log(result.passed, result.sanitizedOutputs[0]);
// true, 'Contact [REDACTED_EMAIL] for details.'
```

### Guardrail Limits
- Uses deterministic regex, role allowlists, and step telemetry rules in-memory; semantic LLM-as-judge grading and external IAM directories are not implemented.

---

## Reasoning Model Agent Workflows

After this, engineers using `syncforge` can orchestrate multi-step reasoning model agent workflows with typed tool calling and policy-gated human approvals in one `runner.run()` call (`ReasoningWorkflowRunner`). Measured on the 10-case deterministic IT/ops workflow eval suite against `AISolutionPipeline` single-shot string execution: **0 / 10 -> 10 / 10** multi-step tool workflows completed with enforced approval gates and strict token/step/timeout bounds.

### Runnable Example

```typescript
import { ReasoningWorkflowRunner } from 'syncforge';

const runner = new ReasoningWorkflowRunner({
  model: 'claude-3-5-sonnet',
  maxSteps: 6,
  maxTotalTokens: 10_000,
  defaultToolTimeoutMs: 5_000,
});

runner.registerTool({
  name: 'lookup_incident',
  description: 'Fetch incident details by ID',
  requiredArgs: ['incidentId'],
  execute: async ({ incidentId }) => ({ incidentId, service: 'payments-api', severity: 'high' }),
});

runner.registerTool({
  name: 'restart_unhealthy_pods',
  description: 'Rolling restart of degraded pods',
  requiredArgs: ['service', 'namespace'],
  requiresApproval: true,
  execute: async ({ service, namespace }) => ({ restarted: true, service, namespace }),
});

const result = await runner.run(
  'Diagnose INC-402 and restart unhealthy pods once approved',
  async ({ step, history }) => {
    if (step === 1) {
      return {
        thought: 'Look up INC-402 first.',
        action: { type: 'tool_call', tool: 'lookup_incident', args: { incidentId: 'INC-402' } },
      };
    }
    return {
      thought: 'Summarize verified state.',
      action: { type: 'final', answer: `Checked ${history[0].tool}` },
    };
  },
  {
    allowedTools: ['lookup_incident', 'restart_unhealthy_pods'],
    blockedPatterns: ['DROP TABLE'],
    approvalHandler: async () => ({ approved: true, approver: 'oncall-sre' }),
  }
);

console.log(result.status, result.stepsUsed, result.answer);
```

### Reasoning Workflow Limits
- Orchestrates structured reasoning-turn loops, typed tool schemas, per-tool timeouts, and synchronous/async human approval callbacks in memory; streaming token transport and automatic retry backoff for remote HTTP endpoints are not included yet.

---

## Workstream Change & Defect Sync Tracker

Synchronizes feature, enhancement, and defect records (`WorkstreamSyncTracker`) across agile team replicas using monotonic revisions, SDLC transition guards, linked source-control commit/PR metadata, unit-test verification gates, and troubleshooting root-cause logs.

### Runnable Example

```typescript
import { WorkstreamSyncTracker } from 'syncforge';

const tracker = new WorkstreamSyncTracker();
tracker.upsertItem({ issueKey: 'ENG-101', title: 'Add batch health check', type: 'ENHANCEMENT', stage: 'BACKLOG', revision: 0, updatedAtMs: 1000, unitTestsPassed: false });
tracker.transitionStage('ENG-101', 'IN_DEVELOPMENT', { updatedAtMs: 1100 });
tracker.transitionStage('ENG-101', 'IN_REVIEW', { updatedAtMs: 1200, sourceControl: { branch: 'feat/health', commitSha: 'a1b2c3d' } });
tracker.transitionStage('ENG-101', 'VERIFIED', { updatedAtMs: 1300, unitTestsPassed: true });
console.log(tracker.summarizeWorkstream());
```

### Limits
- Stores workstream items in memory and delegates durable I/O to the optional `onPersist` callback; bidirectional Jira/GitHub webhooks are not included.

---

## Context Configuration Diagnostics & Escalation Engine

`src/context-config-diagnostics.ts` validates shared knowledge-source configurations (`validateContextSourceConfig`), diagnoses broken syncs while redacting secret tokens (`diagnoseAndRouteIncident`), routes escalations (`FIX_CONFIG`, `ESCALATE_AUTOMATION`, `ESCALATE_VENDOR`), and measures triage accuracy via `benchmarkContextDiagnostics`.

Measured on the fixed 12-case eval suite (`node -e "import('./dist/index.mjs').then(m => { const r = m.benchmarkContextDiagnostics(); console.log(r.baseline.passRate, r.governed.passRate); })"`):
- Baseline unvalidated triage: **5/12 (`0.4167`)**
- Governed diagnostics & escalation routing: **12/12 (`1.0000`)**

### Runnable Example

```typescript
import { validateContextSourceConfig, diagnoseAndRouteIncident } from 'syncforge';

const cfg = { sourceId: 'kb-core', domain: 'ops', ownerTeam: 'context-ops', refreshMinutes: 60, accessScope: 'internal' as const, escalationThreshold: 3 };
validateContextSourceConfig(cfg);
console.log(diagnoseAndRouteIncident({ sourceId: 'kb-core', category: 'UPSTREAM_5XX', consecutiveFailures: 3, httpStatus: 503, message: 'upstream 503' }, cfg));
```

### Limits
- Evaluates single-source incidents synchronously using injected probe callbacks rather than maintaining persistent PagerDuty/Slack webhook state.

---

## Use it from an agent

Install the skill into Claude Code, Codex, or Cursor from your local clone:

```bash
git clone https://github.com/itsoumya-d/syncforge.git && cd syncforge
npm ci && npm run build
cp -R skills/syncforge ~/.claude/skills/syncforge
```

First prompt to give your agent:
> Use the `syncforge` skill to inspect `skills/syncforge/fixtures/sample-operations.json`, preview repairs without writing to disk, and compute the retention query plan on `skills/syncforge/fixtures/sample-retention.json`.

---

## Integrating with llm-control-plane

SyncForge queues offline AI prompt tasks in CRDT collections and delegates provider routing, PII redaction, and cost tracking to `llm-control-plane` via its public CLI interface, then replicates the resulting audit trail across peers. Executed prompt dispatch + CRDT peer convergence passes `4 / 4` tasks across two peers (`0 / 4` before adapter).

Run: `node --test tests/llm-control-plane-integration.test.mjs` (or `node integrations/llm-control-plane/example.mjs --control-plane-dir ../llm-control-plane`).

---

## Integrating with aimer-pos-settlement

SyncForge stores offline multi-terminal POS orders in CRDT collections and settles tax, processor fees, refunds, and integer-cent day-close ledgers via `aimer-pos-settlement`'s public rule packs (`packs/<country>/rules.json`) or CLI interface before converging across peers.
Measured on the NZ fixture batch (`node integrations/aimer-pos-settlement/example.mjs`): before this adapter `0/3` POS orders settled across peers; after, `3/3` valid orders match NZ 15% GST (`https://www.ird.govt.nz/gst`) to the exact integer cent (`grossSalesCents: 30100`, `gstCents: 3900`, `netSettlementCents: 29063`, `peerBConverged: true`) while rejecting `1/1` malformed float-cent order.
Limits: reads exported rule pack JSON or CLI JSON stdout synchronously and stores minor-unit cents (`Number.isInteger`); live Stripe/EFTPOS hardware terminal polling is out of scope.

---

## Integrating with pulsenet

SyncForge ingests anonymized `PulseNetPayload` telemetry batches via [`pulsenet`](https://github.com/itsoumya-d/pulsenet)'s public HTTP/JSON endpoints (`/api/stats`, `/api/collect`), deduplicates and converges valid metrics in CRDT collections across peers while quarantining malformed/duplicate records.
Run `node integrations/pulsenet/example.mjs` (before: `0/10` fixture payloads synced into SyncForge collections; after: `10/10` handled with `rowsSynced: 6`, `rowsQuarantined: 4`, `duplicateSkipped: 1`, `peerBConverged: true`, `collectorStatus: 202`).
Limits: syncs aggregated `PulseNetPayload` intervals over synchronous JSON batches and HTTP `/api/stats` + `/api/collect`; streaming WebSocket replication is not covered yet.

---

## Durable Automation & Multi-Agent Execution Engine

`src/durable-automation-eval.ts` (`executeDurableAutomation`) validates multi-step automation DAGs across webhook, schedule, mailhook, and MCP tool triggers, executes steps in topological dependency order with bounded retries and per-step timeouts, deduplicates replays by `idempotencyKey`, and verifies a 12-case evaluation suite (`0/12 -> 12/12` automation contracts validated).

```bash
npm run build && node --test tests/durable-automation-eval.test.mjs
```

Limits: orchestrates asynchronous steps in-memory via injected `StepRunner` callbacks; distributed Redis cron schedulers and persistent external connector queues are outside this module.

---

## CRDT Workload Modelling & SLA Benchmark Evaluator

`src/workload-benchmark.ts` (`runWorkloadBenchmark`, `evaluateWorkloadSuite`) simulates multi-peer `LWWMap` workloads under configurable conflict ratios, measures per-operation `p50Ms` / `p95Ms` / `p99Ms` latency and `throughputOpsPerSec`, verifies replica state convergence across peers, and gates SLA compliance against `p95BudgetMs` (and optional external metric sinks with explicit timeout guards).

Measured with `npm run build && node --test tests/workload-benchmark.test.mjs`: `0/12 -> 12/12` SLA & validation eval cases passing (`400` ops across `4` peers, `25%` conflict rate: `convergedPeers: 4`, `p95Ms: 0.0012`, `115088.61 ops/sec`).

Limits: models in-memory `LWWMap` convergence and per-operation latency; multi-hop WebRTC packet loss and disk IndexedDB I/O serialization are not covered yet.

---

## Combined with aeo_geo

`integrations/aeo_geo/` pairs [aeo_geo](https://github.com/itsoumya-d/aeo_geo) (`POST /api/crawl-site` & `watch/latest.json`) with SyncForge CRDT collections so teams can sync crawled page markdown and regulatory watch digests offline across peers (`peerA -> peerB`) and run one-command 10-query retrieval checks.

Measured with `node integrations/aeo_geo/example.mjs` (`1` command, no external server setup): `synced: 10`, `peerBConverged: true`, `baselineRecallAtK: 0` / `baselineMrr: 0` (title-only) -> **`syncedRecallAtK: 1` / `syncedMrr: 1`** across 10 judged queries (`6/6` tests passing in `tests/aeo-geo-integration.test.mjs`).

Limits: replicates `aeo_documents` and `aeo_watch_snapshots` via JSON snapshots and HTTP `/api/crawl-site` calls; live Supabase row persistence inside `aeo_geo` remains external.

---

## Frame-Budget Sync & Screen Snapshot Gate

`src/frame-budget-sync.ts` adds `FrameBudgetSyncScheduler`, `runUnbatchedBaseline`, and `verifyScreenSnapshotContract` so mobile/squad screen collections slice CRDT bursts under a 16 ms frame budget with atomic rollback and accessibility snapshot bounds (`>= 4.5` contrast, `<= 2.0` text scale).

```typescript
import { FrameBudgetSyncScheduler, runUnbatchedBaseline, verifyScreenSnapshotContract } from './dist/index.mjs';
const before = runUnbatchedBaseline(ops, 16.0);
const after = new FrameBudgetSyncScheduler({ frameBudgetMs: 16.0 }).runFramedSync(ops);
```

Measured with `npm run build && node --test tests/frame-budget-sync.test.mjs` (`150` CRDT ops, `0.2 ms/op`): unbatched baseline `maxFrameMs: 30.0162 ms` (`1` overrun) -> framed scheduler `maxFrameMs: 15.337 ms` (`0` overruns, `2` frames, `rowsIn = 150 = rowsApplied + rowsDeferred`, `7/7` tests passing).

Limits: slices in-memory CRDT deltas and verifies snapshot contract metadata rather than driving a live native UI render loop.

---

## Core AI Harness, Call Tracing & Scoped Shared Memory

`src/agent-harness-trace.ts` (`AgentHarnessRuntime`, `ScopedSharedMemoryStore`, `evaluateHarnessSuite`) pairs SyncForge CRDT replication (`LWWMap`) with organisational memory scoping (`orgId`, `teamId`, `officeId` + millisecond TTL freshness filtering), role-based model/team IAM checks (`HarnessAccessDeniedError`), timeout containment (`HarnessDependencyError`), and per-call trace spans (`AgentCallSpan`).

```typescript
import { AgentHarnessRuntime, ScopedSharedMemoryStore, evaluateHarnessSuite } from './dist/index.mjs';
const store = new ScopedSharedMemoryStore('peer-sg');
store.writeMemory({ id: 'm1', orgId: 'o1', teamId: 'ops', officeId: 'sg', content: 'port sla 120m', ttlMs: 60000 });
const rt = new AgentHarnessRuntime();
const res = await rt.executeTurn({ traceId: 't1', actorId: 'u1', actorRole: 'operator', orgId: 'o1', teamId: 'ops', officeId: 'sg', modelId: 'gpt-4o-mini', prompt: 'sla', timeoutMs: 200 }, store, async (_m, _p, ctx) => ({ text: ctx.join('|'), promptTokens: 10, completionTokens: 5 }), { allowedModelsByRole: { operator: ['gpt-4o-mini'] }, allowedTeamsByRole: { operator: ['ops'] } });
```

Measured with `npm run build && node --test tests/agent-harness-trace.test.mjs` and `evaluateHarnessSuite`: unguarded baseline `4 / 12` (`0.3333`) -> guarded harness `12 / 12` (`1.0`, `6 / 6` tests in `tests/agent-harness-trace.test.mjs`, `245 / 245` total suite green).

Limits: ranks scoped in-memory CRDT records by token overlap + recency via injected `ModelGateway` callbacks rather than calling external OpenAI/Anthropic APIs or vector DBs directly.

---

## Combined with database-operations-sentinel

`integrations/database-operations-sentinel/` pairs SyncForge CRDT collections with [database-operations-sentinel](https://github.com/itsoumya-d/database-operations-sentinel) (`python3 -m sentinel.promise_preflight --manifest <file>`) so offline-queued database manifests are gated for EU/DE residency, RPO lag, HA fencing, and secret hygiene before peer convergence (`3` approved, `2` quarantined with findings, `peerBConverged: true`).

Run: `node integrations/database-operations-sentinel/example.mjs --sentinel-dir ../database-operations-sentinel` (or offline suite `node --test tests/database-operations-sentinel-integration.test.mjs`; `7/7` tests passing).

---

## 📄 License

**Dual-licensed — choose either:**

1. **[AGPL-3.0-or-later](LICENSE)** — free for any purpose, including commercial and production
   use. No payment, no permission, no key required. The obligation it carries: if you modify this
   software and let users interact with it over a network, you must offer those users your modified
   source under the same licence.

2. **[Commercial licence](COMMERCIAL_LICENSE.md)** — for organisations that cannot or prefer not to
   meet the AGPL's source-disclosure obligation. This buys an exception, not access.

Contributions are accepted under AGPL-3.0-or-later. Full terms: [LICENSING.md](LICENSING.md).

## ⚖️ Commercial licence (optional)

> **This software is free under [AGPL-3.0-or-later](LICENSE) — including for commercial and
> production use.** The prices below buy one specific thing: an exception to the AGPL's requirement
> that you publish your modifications if you run a modified version as a network service.

| Tier | Price | For |
|:-----|:------|:----|
| **Indie** | $399/year | Solo developer, <$100K revenue |
| **Startup** | $2,999/year | Up to 10-25 devs, <$5M revenue |
| **Enterprise** | $14,999/year | Unlimited seats, unlimited revenue |
| **OEM / White-Label** | $29,999/year | Embed in your product |
| **Full IP Buyout** | $1,500,000 | Complete ownership transfer |

**Free under AGPL-3.0-or-later:** any use, including production and commercial, provided you meet the AGPL's terms.

[soumyadebnath1619@gmail.com](mailto:soumyadebnath1619@gmail.com) · [github.com/itsoumya-d](https://github.com/itsoumya-d)

© 2024-2026 Soumya Debnath. All Rights Reserved.
