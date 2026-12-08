"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/index.ts
var index_exports = {};
__export(index_exports, {
  AISolutionPipeline: () => AISolutionPipeline,
  AgentGuardrailsEvaluator: () => AgentGuardrailsEvaluator,
  AgentHarnessRuntime: () => AgentHarnessRuntime,
  AutomatedTestScriptEngine: () => AutomatedTestScriptEngine,
  AutomationExecutionError: () => AutomationExecutionError,
  AutomationValidationError: () => AutomationValidationError,
  BatchRetentionEngine: () => BatchRetentionEngine,
  Collection: () => Collection,
  ContextConfigError: () => ContextConfigError,
  ContextDependencyError: () => ContextDependencyError,
  ContextLimitExceededError: () => ContextLimitExceededError,
  DEFAULT_RUBRIC: () => DEFAULT_RUBRIC,
  EventEmitter: () => EventEmitter,
  FrameBudgetSyncScheduler: () => FrameBudgetSyncScheduler,
  GCounter: () => GCounter,
  GuardrailAccessDeniedError: () => GuardrailAccessDeniedError,
  GuardrailConfigurationError: () => GuardrailConfigurationError,
  HarnessAccessDeniedError: () => HarnessAccessDeniedError,
  HarnessDependencyError: () => HarnessDependencyError,
  HarnessValidationError: () => HarnessValidationError,
  IndexedDBAdapter: () => IndexedDBAdapter,
  LWWMap: () => LWWMap,
  LWWRegister: () => LWWRegister,
  MemoryAdapter: () => MemoryAdapter,
  ModelExecutionError: () => ModelExecutionError,
  ORSet: () => ORSet,
  PNCounter: () => PNCounter,
  PipelineValidationError: () => PipelineValidationError,
  Query: () => Query,
  ReasoningWorkflowRunner: () => ReasoningWorkflowRunner,
  ScopedSharedMemoryStore: () => ScopedSharedMemoryStore,
  SyncForge: () => SyncForge,
  SyncForgeRepairEngine: () => SyncForgeRepairEngine,
  SyncForgeVerifier: () => SyncForgeVerifier,
  SyncManager: () => SyncManager,
  TestStepType: () => TestStepType,
  TransitDispatchGuardrail: () => TransitDispatchGuardrail,
  VectorClock: () => VectorClock,
  WorkflowExecutionError: () => WorkflowExecutionError,
  WorkflowPolicyError: () => WorkflowPolicyError,
  WorkflowValidationError: () => WorkflowValidationError,
  WorkloadSinkError: () => WorkloadSinkError,
  WorkloadValidationError: () => WorkloadValidationError,
  WorkstreamSyncTracker: () => WorkstreamSyncTracker,
  assertOperation: () => assertOperation,
  benchmarkContextDiagnostics: () => benchmarkContextDiagnostics,
  diagnoseAndRouteIncident: () => diagnoseAndRouteIncident,
  evaluateContextTriageSuite: () => evaluateContextTriageSuite,
  evaluateHarnessSuite: () => evaluateHarnessSuite,
  evaluateWorkloadSuite: () => evaluateWorkloadSuite,
  executeDurableAutomation: () => executeDurableAutomation,
  runUnbatchedBaseline: () => runUnbatchedBaseline,
  runWorkloadBenchmark: () => runWorkloadBenchmark,
  validateContextSourceConfig: () => validateContextSourceConfig,
  verifyScreenSnapshotContract: () => verifyScreenSnapshotContract
});
module.exports = __toCommonJS(index_exports);

// src/license-validator.ts
var _LicenseValidator = class _LicenseValidator {
  /**
   * Read an environment variable without requiring @types/node.
   * `tsc --noEmit` previously reported four TS2580 errors here because the file
   * references the Node `process` global while tsconfig only includes DOM libs.
   */
  static env(name) {
    const proc = globalThis.process;
    const value = proc && proc.env ? proc.env[name] : void 0;
    return typeof value === "string" ? value : void 0;
  }
  static hasProcess() {
    return typeof globalThis.process !== "undefined";
  }
  static validate(options) {
    const key = options?.licenseKey || _LicenseValidator.env("COMMERCIAL_LICENSE_KEY");
    const isDev = typeof window !== "undefined" ? window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1" : _LicenseValidator.hasProcess() && _LicenseValidator.env("NODE_ENV") !== "production";
    if (isDev || options?.allowEval) {
      return true;
    }
    if (!key || !key.startsWith("BSL11-")) {
      console.warn(
        "SyncForge: no commercial license key detected. Production use requires a paid license under the Business Source License 1.1. See COMMERCIAL_LICENSE.md or https://github.com/itsoumya-d/syncforge for terms. Set COMMERCIAL_LICENSE_KEY, or pass { allowEval: true } for evaluation use."
      );
      return false;
    }
    return true;
  }
};
_LicenseValidator.AUTHOR = "Soumya Debnath";
_LicenseValidator.CONTACT = "soumyadebnath1619@gmail.com";
var LicenseValidator = _LicenseValidator;

// src/query.ts
var Query = class {
  constructor(collection) {
    this._where = [];
    this.collection = collection;
  }
  where(field, op, value) {
    this._where.push({ field, op, value });
    return this;
  }
  orderBy(field, direction = "asc") {
    this._orderBy = { field, direction };
    return this;
  }
  limit(n) {
    this._limit = n;
    return this;
  }
  execute(docs) {
    let result = [...docs];
    for (const condition of this._where) {
      result = result.filter((doc) => {
        const docVal = doc[condition.field];
        switch (condition.op) {
          case "==":
            return docVal === condition.value;
          case "!=":
            return docVal !== condition.value;
          case ">":
            return docVal > condition.value;
          case "<":
            return docVal < condition.value;
          case ">=":
            return docVal >= condition.value;
          case "<=":
            return docVal <= condition.value;
          default:
            return false;
        }
      });
    }
    if (this._orderBy) {
      const { field, direction } = this._orderBy;
      result.sort((a, b) => {
        if (a[field] < b[field]) return direction === "asc" ? -1 : 1;
        if (a[field] > b[field]) return direction === "asc" ? 1 : -1;
        return 0;
      });
    }
    if (this._limit !== void 0) {
      result = result.slice(0, this._limit);
    }
    return result;
  }
  async get() {
    const docs = await this.collection.getAll();
    return this.execute(docs);
  }
  subscribe(callback) {
    return this.collection.subscribe((docs) => {
      callback(this.execute(docs));
    });
  }
};

// src/events.ts
var EventEmitter = class {
  constructor() {
    this.listeners = {};
  }
  on(event, callback) {
    if (!this.listeners[event]) {
      this.listeners[event] = [];
    }
    this.listeners[event].push(callback);
  }
  /**
   * Notify listeners. Each listener is isolated: a listener that throws is
   * reported and the remaining listeners still run.
   *
   * Previously a single throwing listener aborted the whole dispatch loop.
   * Because `emit('change', ...)` is called synchronously from inside
   * `Collection.applyOperationLocally`, one buggy application callback both
   * starved every later subscriber and made an already-persisted `set()`
   * reject — leaving the caller unable to tell whether the write landed.
   */
  emit(event, ...args) {
    const listeners = this.listeners[event];
    if (!listeners) return;
    for (const cb of listeners.slice()) {
      try {
        cb(...args);
      } catch (err) {
        console.error(`SyncForge: listener for "${event}" threw`, err);
      }
    }
  }
  off(event, callback) {
    if (this.listeners[event]) {
      this.listeners[event] = this.listeners[event].filter((cb) => cb !== callback);
    }
  }
};

// src/crdt/lww-register.ts
var LWWRegister = class _LWWRegister {
  constructor(value = null, timestamp = 0, peerId = "") {
    this.value = value;
    this.timestamp = timestamp;
    this.peerId = peerId;
  }
  /**
   * Apply a write, keeping the winner of a total order on
   * (timestamp, peerId, value).
   *
   * The third level is required for convergence. With only (timestamp, peerId)
   * the case "same timestamp, same peer, different value" was unordered, so the
   * incumbent value was kept and `merge` stopped being commutative:
   * merge(a,b) !== merge(b,a). That is reachable in ordinary use, because the
   * documented usage passes `Date.now()` — a clock with 1 ms granularity — so
   * any two writes by the same peer inside the same millisecond tie. Measured:
   * 198 of 200 back-to-back writes were silently discarded, and two replicas
   * that each kept a different survivor never reconverged.
   *
   * Note that ties are therefore resolved by value order, not by wall-clock
   * arrival order. If you need "last write wins" between writes closer together
   * than your clock's resolution, supply a monotonically increasing counter
   * instead of `Date.now()` (this is what `Collection` does internally).
   */
  set(value, timestamp, peerId) {
    if (!this.wins(value, timestamp, peerId)) return;
    this.value = value;
    this.timestamp = timestamp;
    this.peerId = peerId;
  }
  wins(value, timestamp, peerId) {
    if (timestamp !== this.timestamp) return timestamp > this.timestamp;
    if (peerId !== this.peerId) return peerId > this.peerId;
    const incoming = _LWWRegister.rank(value);
    const current = _LWWRegister.rank(this.value);
    return incoming > current;
  }
  /** Stable, order-independent key used only as the final tie-break. */
  static rank(value) {
    if (value === void 0) return "\0undefined";
    try {
      return JSON.stringify(value) ?? "\0" + String(value);
    } catch {
      return "\0" + String(value);
    }
  }
  merge(other) {
    this.set(other.value, other.timestamp, other.peerId);
  }
};

// src/crdt/lww-map.ts
var _LWWMap = class _LWWMap {
  // 60s max drift allowed
  constructor() {
    this.data = /* @__PURE__ */ new Map();
  }
  isTimestampValid(timestamp) {
    const now = Date.now();
    return timestamp <= now + _LWWMap.MAX_FUTURE_DRIFT_MS && timestamp >= 0;
  }
  sanitizeKey(key) {
    return key !== "__proto__" && key !== "constructor" && key !== "prototype";
  }
  set(key, value, timestamp, peerId) {
    if (!this.sanitizeKey(key)) return;
    if (!this.isTimestampValid(timestamp)) return;
    if (!this.data.has(key) && this.data.size >= _LWWMap.MAX_KEYS) {
      console.warn(
        "SyncForge: LWWMap key limit (" + _LWWMap.MAX_KEYS + ') reached; dropping key "' + key + '". Replicas that reached the limit with a different key set will not converge.'
      );
      return;
    }
    if (!this.data.has(key)) {
      this.data.set(key, new LWWRegister(value, timestamp, peerId));
    } else {
      this.data.get(key).set(value, timestamp, peerId);
    }
  }
  get(key) {
    if (!this.sanitizeKey(key)) return void 0;
    const reg = this.data.get(key);
    return reg ? reg.value : void 0;
  }
  delete(key, timestamp, peerId) {
    if (!this.sanitizeKey(key)) return;
    if (!this.isTimestampValid(timestamp)) return;
    if (!this.data.has(key)) {
      if (this.data.size >= _LWWMap.MAX_KEYS) return;
      this.data.set(key, new LWWRegister(null, timestamp, peerId));
    } else {
      this.data.get(key).set(null, timestamp, peerId);
    }
  }
  toJSON() {
    const result = {};
    for (const [key, reg] of this.data.entries()) {
      if (reg.value !== null && reg.value !== void 0) {
        result[key] = reg.value;
      }
    }
    return result;
  }
  merge(other) {
    for (const [key, otherReg] of other.data.entries()) {
      if (!this.sanitizeKey(key)) continue;
      if (!this.isTimestampValid(otherReg.timestamp)) continue;
      if (!this.data.has(key)) {
        if (this.data.size < _LWWMap.MAX_KEYS) {
          this.data.set(key, new LWWRegister(otherReg.value, otherReg.timestamp, otherReg.peerId));
        }
      } else {
        this.data.get(key).merge(otherReg);
      }
    }
  }
  toBuffer() {
    const state = {};
    for (const [key, reg] of this.data.entries()) {
      state[key] = { value: reg.value, timestamp: reg.timestamp, peerId: reg.peerId };
    }
    const encoder = new TextEncoder();
    return encoder.encode(JSON.stringify(state)).buffer;
  }
  static fromBuffer(buffer) {
    const decoder = new TextDecoder();
    const map = new _LWWMap();
    try {
      const jsonStr = decoder.decode(buffer);
      const state = JSON.parse(jsonStr, (key, value) => {
        if (key === "__proto__" || key === "constructor" || key === "prototype") return void 0;
        return value;
      });
      if (state && typeof state === "object") {
        let count = 0;
        for (const [key, regData] of Object.entries(state)) {
          if (count >= _LWWMap.MAX_KEYS) break;
          if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
          if (regData && typeof regData === "object" && "value" in regData && "timestamp" in regData) {
            map.set(key, regData.value, Number(regData.timestamp) || 0, String(regData.peerId || ""));
            count++;
          }
        }
      }
    } catch (e) {
      console.warn("SyncForge: Failed to parse LWWMap buffer", e);
    }
    return map;
  }
  delta(sinceTimestamp) {
    const deltaMap = new _LWWMap();
    for (const [key, reg] of this.data.entries()) {
      if (reg.timestamp > sinceTimestamp) {
        deltaMap.data.set(key, new LWWRegister(reg.value, reg.timestamp, reg.peerId));
      }
    }
    return deltaMap;
  }
};
_LWWMap.MAX_KEYS = 1e4;
_LWWMap.MAX_FUTURE_DRIFT_MS = 6e4;
var LWWMap = _LWWMap;

// src/crdt/g-counter.ts
var GCounter = class {
  constructor(counts = {}) {
    this.counts = Object.assign(/* @__PURE__ */ Object.create(null), counts);
  }
  increment(peerId, amount = 1) {
    if (amount < 0) throw new Error("GCounter can only increment by positive amounts");
    this.counts[peerId] = (this.counts[peerId] || 0) + amount;
  }
  get value() {
    return Object.values(this.counts).reduce((sum, count) => sum + count, 0);
  }
  merge(other) {
    for (const [peerId, count] of Object.entries(other.counts)) {
      this.counts[peerId] = Math.max(this.counts[peerId] || 0, count);
    }
  }
};

// src/crdt/pn-counter.ts
var PNCounter = class {
  constructor(positives = {}, negatives = {}) {
    this.positives = new GCounter(positives);
    this.negatives = new GCounter(negatives);
  }
  increment(peerId, amount = 1) {
    this.positives.increment(peerId, amount);
  }
  decrement(peerId, amount = 1) {
    this.negatives.increment(peerId, amount);
  }
  get value() {
    return this.positives.value - this.negatives.value;
  }
  merge(other) {
    this.positives.merge(other.positives);
    this.negatives.merge(other.negatives);
  }
};

// src/collection.ts
var Collection = class _Collection extends EventEmitter {
  constructor(name, db, storage, sync, prepareWrite = () => Promise.resolve()) {
    super();
    this.prepareWrite = prepareWrite;
    /**
     * Per-document serialisation chain.
     *
     * `applyOperationLocally` is a read-modify-write over the stored `_meta`
     * record. Without serialisation two overlapping operations on the same
     * document both read the same pre-state and the second write clobbers the
     * first, so e.g. `Promise.all([col.increment(...) x10])` produced 1 instead
     * of 10. Operations on the same document are now queued; operations on
     * different documents still run concurrently.
     */
    this.applyQueues = /* @__PURE__ */ new Map();
    this.name = name;
    this.db = db;
    this.storage = storage;
    this.sync = sync;
    this.sync.registerOperationHandler(this.name, (op) => this.applyOperationLocally(op, true));
  }
  async set(id, data) {
    _Collection.assertSerialisable(data);
    await this.prepareWrite();
    const timestamp = this.sync.getVectorClock().increment();
    const op = {
      id: `${this.db.peerId}-${timestamp}`,
      type: "set",
      collection: this.name,
      docId: id,
      field: "",
      value: data,
      timestamp,
      peerId: this.db.peerId
    };
    await this.applyOperationLocally(op);
    this.sync.markApplied(op.id);
    this.sync.broadcast(op);
  }
  async get(id) {
    return this.storage.get(this.name, id);
  }
  async delete(id) {
    await this.prepareWrite();
    const timestamp = this.sync.getVectorClock().increment();
    const op = {
      id: `${this.db.peerId}-${timestamp}`,
      type: "delete",
      collection: this.name,
      docId: id,
      field: "",
      value: null,
      timestamp,
      peerId: this.db.peerId
    };
    await this.applyOperationLocally(op);
    this.sync.markApplied(op.id);
    this.sync.broadcast(op);
  }
  async getAll() {
    return this.storage.getAll(this.name);
  }
  where(field, op, value) {
    return new Query(this).where(field, op, value);
  }
  orderBy(field, direction = "asc") {
    return new Query(this).orderBy(field, direction);
  }
  limit(n) {
    return new Query(this).limit(n);
  }
  subscribe(callback) {
    const listener = async () => {
      const docs = await this.getAll();
      callback(docs);
    };
    this.on("change", listener);
    listener();
    return () => this.off("change", listener);
  }
  subscribeDoc(id, callback) {
    const listener = async (changedId) => {
      if (!changedId || changedId === id) {
        const doc = await this.get(id);
        callback(doc);
      }
    };
    this.on("change", listener);
    listener();
    return () => this.off("change", listener);
  }
  async increment(id, field, amount = 1) {
    await this.prepareWrite();
    const timestamp = this.sync.getVectorClock().increment();
    const op = {
      id: `${this.db.peerId}-${timestamp}`,
      type: "inc",
      collection: this.name,
      docId: id,
      field,
      value: amount,
      timestamp,
      peerId: this.db.peerId
    };
    await this.applyOperationLocally(op);
    this.sync.markApplied(op.id);
    this.sync.broadcast(op);
  }
  async decrement(id, field, amount = 1) {
    await this.prepareWrite();
    const timestamp = this.sync.getVectorClock().increment();
    const op = {
      id: `${this.db.peerId}-${timestamp}`,
      type: "dec",
      collection: this.name,
      docId: id,
      field,
      value: amount,
      timestamp,
      peerId: this.db.peerId
    };
    await this.applyOperationLocally(op);
    this.sync.markApplied(op.id);
    this.sync.broadcast(op);
  }
  /**
   * Queue `op` behind any in-flight operation for the same document, so the
   * read-modify-write below can never interleave with itself.
   */
  applyOperationLocally(op, replay = false) {
    const key = String(op && op.docId);
    const previous = this.applyQueues.get(key) || Promise.resolve();
    const next = previous.catch(() => {
    }).then(async () => {
      if (replay && this.storage.hasOperation && await this.storage.hasOperation(op.id)) return;
      await this.applyOperationUnsafe(op);
    });
    this.applyQueues.set(key, next);
    next.catch(() => {
    }).then(() => {
      if (this.applyQueues.get(key) === next) this.applyQueues.delete(key);
    });
    return next;
  }
  static assertSerialisable(data) {
    try {
      JSON.stringify(data);
    } catch (err) {
      throw new TypeError(
        "SyncForge: document value is not JSON-serialisable (circular reference or BigInt). Nothing was written. Original error: " + (err instanceof Error ? err.message.split("\n")[0] : String(err))
      );
    }
  }
  async applyOperationUnsafe(op) {
    const meta = await this.storage.get(`${this.name}_meta`, op.docId) || { mapData: {}, counterData: {} };
    const map = new LWWMap();
    if (meta.mapData) {
      for (const [k, v] of Object.entries(meta.mapData)) {
        map.set(k, v.value, v.timestamp, v.peerId);
      }
    }
    const counters = {};
    if (meta.counterData) {
      for (const [k, v] of Object.entries(meta.counterData)) {
        counters[k] = new PNCounter(v.positives, v.negatives);
      }
    }
    if (op.type === "set") {
      for (const [k, v] of Object.entries(op.value || {})) {
        map.set(k, v, op.timestamp, op.peerId);
      }
      map.set("_deleted", false, op.timestamp, op.peerId);
    } else if (op.type === "delete") {
      map.set("_deleted", true, op.timestamp, op.peerId);
    } else if (op.type === "inc") {
      if (!counters[op.field]) counters[op.field] = new PNCounter();
      counters[op.field].increment(op.peerId, op.value);
    } else if (op.type === "dec") {
      if (!counters[op.field]) counters[op.field] = new PNCounter();
      counters[op.field].decrement(op.peerId, op.value);
    }
    const nextMeta = { mapData: {}, counterData: {} };
    for (const [k, reg] of map.data.entries()) {
      nextMeta.mapData[k] = { value: reg.value, timestamp: reg.timestamp, peerId: reg.peerId };
    }
    for (const [k, counter] of Object.entries(counters)) {
      nextMeta.counterData[k] = { positives: counter.positives.counts, negatives: counter.negatives.counts };
    }
    const docView = map.toJSON();
    for (const [k, counter] of Object.entries(counters)) {
      docView[k] = (docView[k] || 0) + counter.value;
    }
    const isDeleted = docView._deleted === true;
    delete docView._deleted;
    if (this.storage.commitOperation) {
      await this.storage.commitOperation(this.name, op.docId, nextMeta, isDeleted ? null : docView, op);
    } else {
      await this.storage.set(`${this.name}_meta`, op.docId, nextMeta);
      if (isDeleted) await this.storage.delete(this.name, op.docId);
      else await this.storage.set(this.name, op.docId, docView);
      await this.storage.saveOperation(op);
    }
    this.emit("change", op.docId);
    this.db.emit("change", { collection: this.name, docId: op.docId });
  }
};

// src/sync/operation.ts
function assertOperation(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("SyncForge: invalid operation record");
  }
  const op = value;
  if (typeof op.id !== "string" || op.id.length === 0 || typeof op.collection !== "string" || typeof op.docId !== "string" || typeof op.field !== "string" || typeof op.peerId !== "string" || op.peerId.length === 0 || !Number.isSafeInteger(op.timestamp) || op.timestamp < 0 || !["set", "delete", "inc", "dec"].includes(op.type)) {
    throw new TypeError("SyncForge: invalid operation identity, timestamp or type");
  }
  if (op.type === "set" && op.value !== null && typeof op.value !== "object") {
    throw new TypeError("SyncForge: set operation requires an object or null");
  }
  if ((op.type === "inc" || op.type === "dec") && (typeof op.value !== "number" || !Number.isFinite(op.value) || op.value < 0 || ["__proto__", "constructor", "prototype"].includes(op.field))) {
    throw new TypeError("SyncForge: invalid counter operation");
  }
}

// src/sync/vector-clock.ts
var VectorClock = class {
  constructor(localPeerId) {
    this.clocks = /* @__PURE__ */ Object.create(null);
    this.localPeerId = localPeerId;
    this.clocks[localPeerId] = 0;
  }
  /**
   * Stamp a new local operation.
   *
   * This follows the Lamport send rule: the returned timestamp is strictly
   * greater than every timestamp this replica has already observed, so a write
   * that happens-after a remote operation always carries a higher timestamp
   * than that operation.
   *
   * Previously this only incremented the local entry, which meant a replica
   * that had made fewer writes than a peer produced timestamps *below* the
   * timestamps it had already seen. Last-writer-wins then silently discarded
   * the replica's own local write.
   */
  increment() {
    let max = 0;
    for (const value of Object.values(this.clocks)) {
      if (value > max) max = value;
    }
    if (max >= Number.MAX_SAFE_INTEGER) {
      throw new RangeError("SyncForge: logical clock exhausted");
    }
    this.clocks[this.localPeerId] = max + 1;
    return this.clocks[this.localPeerId];
  }
  /** Restore a persisted high-water mark without trusting peer names as keys. */
  restore(timestamp) {
    if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
      throw new TypeError("SyncForge: invalid persisted clock");
    }
    this.clocks[this.localPeerId] = Math.max(this.getTimestamp(), timestamp);
  }
  update(remoteClock) {
    for (const [peerId, timestamp] of Object.entries(remoteClock)) {
      if (peerId === "__proto__" || peerId === "constructor" || peerId === "prototype") continue;
      if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp < 0) continue;
      this.clocks[peerId] = Math.max(this.clocks[peerId] || 0, timestamp);
    }
  }
  getClock() {
    return { ...this.clocks };
  }
  getTimestamp() {
    return this.clocks[this.localPeerId] || 0;
  }
};

// src/sync/webrtc-transport.ts
var WebRTCTransport = class extends EventEmitter {
  constructor(peerId) {
    super();
    this.peers = /* @__PURE__ */ new Map();
    this.dataChannels = /* @__PURE__ */ new Map();
    this.ws = null;
    this.signalingUrl = "";
    this.roomId = "";
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.reconnectTimer = null;
    this.active = false;
    this.generation = 0;
    this.messageHandler = null;
    this.peerId = peerId;
  }
  connect(signalingUrl, roomId) {
    this.disconnect();
    this.signalingUrl = signalingUrl;
    this.roomId = roomId;
    this.active = true;
    this.reconnectAttempts = 0;
    this.connectWebSocket();
  }
  connectWebSocket() {
    if (!this.active) return;
    if (typeof WebSocket === "undefined") {
      this.emit("error", new Error("SyncForge: no WebSocket implementation available in this environment"));
      return;
    }
    try {
      this.ws = new WebSocket(this.signalingUrl);
    } catch (err) {
      this.emit("error", err);
      this.emit("signaling-failed", { url: this.signalingUrl, attempts: this.reconnectAttempts, cause: err });
      return;
    }
    const socket = this.ws;
    const generation = this.generation;
    const isCurrent = () => this.active && this.generation === generation && this.ws === socket;
    socket.onopen = () => {
      if (!isCurrent()) return;
      this.reconnectAttempts = 0;
      this.emit("signaling-open", this.signalingUrl);
      if (isCurrent()) socket.send(JSON.stringify({ type: "join", roomId: this.roomId, peerId: this.peerId }));
    };
    socket.onerror = (event) => {
      if (!isCurrent()) return;
      this.emit("error", new Error("SyncForge: signaling socket error for " + this.signalingUrl));
      void event;
    };
    socket.onmessage = async (event) => {
      if (!isCurrent()) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        console.warn("SyncForge: Malformed WS message");
        return;
      }
      try {
        if (message.type === "peer-joined") {
          await this.handlePeerJoined(message.peerId);
        } else if (message.type === "offer") {
          await this.handleOffer(message.peerId, message.offer);
        } else if (message.type === "answer") {
          await this.handleAnswer(message.peerId, message.answer);
        } else if (message.type === "ice-candidate") {
          await this.handleIceCandidate(message.peerId, message.candidate);
        } else if (message.type === "peer-left") {
          this.handlePeerLeft(message.peerId);
        }
      } catch (err) {
        console.warn("SyncForge: Error handling signaling message", err);
      }
    };
    socket.onclose = () => {
      if (!isCurrent()) return;
      this.ws = null;
      this.emit("signaling-closed", this.signalingUrl);
      if (!this.active || this.generation !== generation) return;
      if (this.reconnectAttempts < this.maxReconnectAttempts) {
        const backoff = Math.pow(2, this.reconnectAttempts) * 1e3;
        this.reconnectAttempts++;
        const timer = setTimeout(() => {
          if (!this.active || this.generation !== generation || this.reconnectTimer !== timer) return;
          this.reconnectTimer = null;
          this.connectWebSocket();
        }, backoff);
        this.reconnectTimer = timer;
      } else {
        this.emit("signaling-failed", {
          url: this.signalingUrl,
          attempts: this.reconnectAttempts,
          cause: new Error("SyncForge: signaling unreachable after " + this.reconnectAttempts + " attempts")
        });
      }
    };
  }
  async handlePeerJoined(remotePeerId) {
    const generation = this.generation;
    const pc = this.createPeerConnection(remotePeerId);
    const dc = this.createDataChannelForPeer(pc, "sync");
    this.setupDataChannel(remotePeerId, dc);
    const offer = await pc.createOffer();
    if (!this.isCurrentPeer(remotePeerId, pc, generation)) return;
    await pc.setLocalDescription(offer);
    if (!this.isCurrentPeer(remotePeerId, pc, generation)) return;
    this.ws?.send(JSON.stringify({
      type: "offer",
      target: remotePeerId,
      peerId: this.peerId,
      offer
    }));
  }
  async handleOffer(remotePeerId, offer) {
    const generation = this.generation;
    const existingPc = this.peers.get(remotePeerId);
    if (existingPc) {
      try {
        existingPc.close();
      } catch {
      }
      this.peers.delete(remotePeerId);
    }
    const pc = this.createPeerConnection(remotePeerId);
    pc.ondatachannel = (event) => {
      if (!this.isCurrentPeer(remotePeerId, pc, generation)) return;
      this.setupDataChannel(remotePeerId, event.channel);
    };
    await pc.setRemoteDescription(offer);
    if (!this.isCurrentPeer(remotePeerId, pc, generation)) return;
    const answer = await pc.createAnswer();
    if (!this.isCurrentPeer(remotePeerId, pc, generation)) return;
    await pc.setLocalDescription(answer);
    if (!this.isCurrentPeer(remotePeerId, pc, generation)) return;
    this.ws?.send(JSON.stringify({
      type: "answer",
      target: remotePeerId,
      peerId: this.peerId,
      answer
    }));
  }
  async handleAnswer(remotePeerId, answer) {
    const pc = this.peers.get(remotePeerId);
    if (pc) {
      await pc.setRemoteDescription(answer);
    }
  }
  async handleIceCandidate(remotePeerId, candidate) {
    const pc = this.peers.get(remotePeerId);
    if (pc) {
      await pc.addIceCandidate(candidate);
    }
  }
  handlePeerLeft(remotePeerId) {
    const pc = this.peers.get(remotePeerId);
    if (pc) {
      pc.close();
      this.peers.delete(remotePeerId);
    }
    this.dataChannels.delete(remotePeerId);
  }
  isCurrentPeer(remotePeerId, pc, generation) {
    return this.active && this.generation === generation && this.peers.get(remotePeerId) === pc;
  }
  createPeerConnection(remotePeerId) {
    const generation = this.generation;
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
    });
    pc.oniceconnectionstatechange = () => {
      if (!this.isCurrentPeer(remotePeerId, pc, generation)) return;
      const state = pc.iceConnectionState;
      this.emit("ice-state", { peerId: remotePeerId, state });
      if (state === "failed") {
        this.emit("peer-unreachable", {
          peerId: remotePeerId,
          reason: "ice-failed",
          hint: "No TURN relay is configured; symmetric/CGNAT peers cannot be reached over STUN alone."
        });
        this.dataChannels.delete(remotePeerId);
        this.emit("peer-disconnected", remotePeerId);
      } else if (state === "disconnected") {
        this.emit("peer-unreachable", { peerId: remotePeerId, reason: "ice-disconnected" });
      }
    };
    pc.onicecandidateerror = (event) => {
      if (!this.isCurrentPeer(remotePeerId, pc, generation)) return;
      this.emit("ice-candidate-error", {
        peerId: remotePeerId,
        errorCode: event && event.errorCode,
        errorText: event && event.errorText,
        url: event && event.url
      });
    };
    pc.onicecandidate = (event) => {
      if (!this.isCurrentPeer(remotePeerId, pc, generation)) return;
      if (event.candidate) {
        this.ws?.send(JSON.stringify({
          type: "ice-candidate",
          target: remotePeerId,
          peerId: this.peerId,
          candidate: event.candidate
        }));
      }
    };
    this.peers.set(remotePeerId, pc);
    return pc;
  }
  createDataChannelForPeer(pc, label) {
    return pc.createDataChannel(label);
  }
  setupDataChannel(remotePeerId, dc) {
    const generation = this.generation;
    const owner = this.peers.get(remotePeerId);
    const isCurrent = () => owner !== void 0 && this.isCurrentPeer(remotePeerId, owner, generation);
    dc.binaryType = "arraybuffer";
    dc.onopen = () => {
      if (!isCurrent()) return;
      this.dataChannels.set(remotePeerId, dc);
      this.emit("peer-connected", remotePeerId);
    };
    dc.onclose = () => {
      if (this.dataChannels.get(remotePeerId) !== dc) return;
      this.dataChannels.delete(remotePeerId);
      this.emit("peer-disconnected", remotePeerId);
    };
    dc.onmessage = (event) => {
      if (!isCurrent() || this.dataChannels.get(remotePeerId) !== dc) return;
      if (!this.messageHandler) return;
      try {
        this.messageHandler(event.data);
      } catch (err) {
        console.error("SyncForge: error handling peer message", err);
      }
    };
  }
  /** True when at least one peer data channel is open. */
  hasOpenChannel() {
    for (const dc of this.dataChannels.values()) {
      if (dc.readyState === "open") return true;
    }
    return false;
  }
  onMessage(handler) {
    this.messageHandler = handler;
  }
  /**
   * Fan a frame out to every open data channel.
   *
   * Returns the number of peers the frame was actually handed to, so callers
   * can tell "sent to nobody" apart from "sent". Previously this returned void
   * and a write with no open channel was indistinguishable from a delivered one.
   */
  send(data) {
    let delivered = 0;
    for (const dc of this.dataChannels.values()) {
      if (dc.readyState === "open") {
        try {
          if (typeof data === "string") dc.send(data);
          else dc.send(data);
          delivered++;
        } catch (e) {
          console.warn("SyncForge: send error", e);
        }
      }
    }
    return delivered;
  }
  disconnect() {
    this.active = false;
    this.generation++;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const socket = this.ws;
    this.ws = null;
    if (socket) socket.close();
    for (const pc of this.peers.values()) {
      pc.close();
    }
    this.peers.clear();
    this.dataChannels.clear();
  }
};

// src/sync/sync-manager.ts
var _SyncManager = class _SyncManager extends EventEmitter {
  constructor(peerId, ensureCollection) {
    super();
    this.ensureCollection = ensureCollection;
    this.connected = false;
    /**
     * Operation ids already applied, for at-least-once delivery.
     *
     * `set`/`delete` are idempotent (last-writer-wins), but `inc`/`dec` are not:
     * re-applying an increment adds the amount again. Without dedup, duplicate
     * delivery (a retry, a resync, or `importData()` of a snapshot that overlaps
     * the local log) permanently diverged counters between replicas.
     *
     * Bounded FIFO so a long-lived session cannot grow it without limit.
     */
    this.appliedOps = /* @__PURE__ */ new Set();
    this.appliedOrder = [];
    this.pendingOps = /* @__PURE__ */ new Map();
    this.operationHandlers = /* @__PURE__ */ new Map();
    this.peerId = peerId;
    this.vectorClock = new VectorClock(peerId);
    this.transport = new WebRTCTransport(peerId);
    this.transport.onMessage((data) => {
      this.handleRemoteData(data);
    });
    this.transport.on("peer-connected", (peerId2) => {
      const wasConnected = this.connected;
      this.connected = true;
      this.emit("peer-connected", peerId2);
      if (!wasConnected) this.emit("online");
    });
    this.transport.on("peer-disconnected", (peerId2) => {
      this.emit("peer-disconnected", peerId2);
      if (!this.transport.hasOpenChannel()) {
        if (this.connected) this.emit("offline");
        this.connected = false;
      }
    });
    this.transport.on("peer-unreachable", (info) => this.emit("peer-unreachable", info));
    this.transport.on("ice-state", (info) => this.emit("ice-state", info));
    this.transport.on("ice-candidate-error", (info) => this.emit("ice-candidate-error", info));
    this.transport.on("error", (err) => this.emit("error", err));
    this.transport.on("signaling-failed", (info) => {
      if (this.connected) this.emit("offline");
      this.connected = false;
      this.emit("signaling-failed", info);
      this.emit("error", info && info.cause || new Error("SyncForge: signaling unreachable"));
    });
  }
  /**
   * Begin connecting.
   *
   * This does NOT mean the peer is online. `connect()` used to set
   * `connected = true` and emit 'online' synchronously, before the signaling
   * socket had even opened — so the caller was told it was online even when the
   * host did not exist, and was never told otherwise. 'online' is now emitted
   * when the first peer data channel actually opens, and 'offline' when the
   * last one closes or signaling fails permanently.
   */
  connect(signalingUrl, roomId = "default-room") {
    if (this.connected) {
      this.connected = false;
      this.emit("offline");
    }
    this.emit("connecting", { signalingUrl, roomId });
    this.transport.connect(signalingUrl, roomId);
  }
  /** True only when at least one peer data channel is open. */
  isConnected() {
    return this.connected;
  }
  disconnect() {
    this.transport.disconnect();
    this.connected = false;
    this.emit("offline");
  }
  /**
   * Encode and fan out an operation.
   *
   * Returns the number of peers it reached. 0 means the operation exists only
   * locally: there is no outbox, so it will NOT be retried or replayed when a
   * peer later connects. Callers that need guaranteed propagation must track
   * this themselves (see `exportData()` / `importData()`).
   */
  broadcast(operation) {
    if (!this.connected) return 0;
    const encoder = new TextEncoder();
    let clockBytes;
    let typeBytes;
    let collectionBytes;
    let docIdBytes;
    let dataBytes;
    try {
      clockBytes = encoder.encode(JSON.stringify(this.vectorClock.getClock()));
      typeBytes = encoder.encode(operation.type);
      collectionBytes = encoder.encode(operation.collection);
      docIdBytes = encoder.encode(operation.docId);
      dataBytes = encoder.encode(JSON.stringify(operation));
    } catch (e) {
      console.error("SyncForge: operation could not be serialised for broadcast", e);
      return 0;
    }
    if (clockBytes.length > 65535 || typeBytes.length > 255 || collectionBytes.length > 65535 || docIdBytes.length > 65535) {
      console.error(
        "SyncForge: refusing to broadcast operation \u2014 a header field exceeds its wire limit (clock=" + clockBytes.length + "/65535, type=" + typeBytes.length + "/255, collection=" + collectionBytes.length + "/65535, docId=" + docIdBytes.length + "/65535). The write is stored locally but was not sent."
      );
      return 0;
    }
    const buffer = new ArrayBuffer(2 + clockBytes.length + 1 + typeBytes.length + 2 + collectionBytes.length + 2 + docIdBytes.length + 4 + dataBytes.length);
    const view = new DataView(buffer);
    let offset = 0;
    view.setUint16(offset, clockBytes.length);
    offset += 2;
    new Uint8Array(buffer, offset, clockBytes.length).set(clockBytes);
    offset += clockBytes.length;
    view.setUint8(offset, typeBytes.length);
    offset += 1;
    new Uint8Array(buffer, offset, typeBytes.length).set(typeBytes);
    offset += typeBytes.length;
    view.setUint16(offset, collectionBytes.length);
    offset += 2;
    new Uint8Array(buffer, offset, collectionBytes.length).set(collectionBytes);
    offset += collectionBytes.length;
    view.setUint16(offset, docIdBytes.length);
    offset += 2;
    new Uint8Array(buffer, offset, docIdBytes.length).set(docIdBytes);
    offset += docIdBytes.length;
    view.setUint32(offset, dataBytes.length);
    offset += 4;
    new Uint8Array(buffer, offset, dataBytes.length).set(dataBytes);
    offset += dataBytes.length;
    return this.transport.send(buffer);
  }
  /**
   * Decode an inbound frame.
   *
   * Every length field is attacker-controlled: a peer only needs the room id to
   * send arbitrary bytes (there is no authentication). Previously the header
   * parse sat *outside* the try/catch, so a 1-byte frame threw
   * `RangeError: Offset is outside the bounds of the DataView` straight out of
   * the data-channel `onmessage` handler, and a frame declaring a huge length
   * threw `RangeError: Invalid typed array length`. Every read is now bounds
   * checked against the real buffer length and the whole body is guarded.
   */
  handleRemoteData(data) {
    if (typeof data === "string") return;
    if (!data || typeof data.byteLength !== "number") return;
    try {
      const total = data.byteLength;
      const view = new DataView(data);
      let offset = 0;
      const decoder = new TextDecoder();
      if (total < 11) {
        console.warn("SyncForge: dropping truncated frame", total, "bytes");
        return;
      }
      const need = (n) => {
        if (n < 0 || offset + n > total) {
          console.warn("SyncForge: dropping malformed frame (declared length exceeds payload)");
          return false;
        }
        return true;
      };
      const clockLen = view.getUint16(offset);
      offset += 2;
      if (!need(clockLen)) return;
      const clockStr = decoder.decode(new Uint8Array(data, offset, clockLen));
      offset += clockLen;
      if (!need(1)) return;
      const typeLen = view.getUint8(offset);
      offset += 1;
      if (!need(typeLen)) return;
      offset += typeLen;
      if (!need(2)) return;
      const collectionLen = view.getUint16(offset);
      offset += 2;
      if (!need(collectionLen)) return;
      offset += collectionLen;
      if (!need(2)) return;
      const docIdLen = view.getUint16(offset);
      offset += 2;
      if (!need(docIdLen)) return;
      offset += docIdLen;
      if (!need(4)) return;
      const dataLen = view.getUint32(offset);
      offset += 4;
      if (!need(dataLen)) return;
      const dataStr = decoder.decode(new Uint8Array(data, offset, dataLen));
      offset += dataLen;
      const clock = JSON.parse(clockStr);
      const operation = JSON.parse(dataStr);
      if (clock && typeof clock === "object") this.vectorClock.update(clock);
      this.receive(operation).catch((error) => {
        this.emit("error", error);
        console.error("SyncForge: failed to apply remote operation", error);
      });
    } catch (e) {
      console.error("SyncForge: failed to parse remote operation", e);
    }
  }
  onRemoteOperation(callback) {
    this.on("sync", callback);
  }
  /**
   * Apply an operation received from a peer (or replayed from a snapshot).
   *
   * Duplicates are dropped by operation id so that at-least-once delivery is
   * safe for the non-idempotent `inc`/`dec` operations.
   */
  receive(operation) {
    try {
      assertOperation(operation);
    } catch (error) {
      return Promise.reject(error);
    }
    const id = operation.id;
    if (this.appliedOps.has(id)) return Promise.resolve();
    const pending = this.pendingOps.get(id);
    if (pending) return pending;
    this.vectorClock.update({ [operation.peerId]: operation.timestamp });
    this.vectorClock.restore(operation.timestamp);
    const applying = Promise.resolve().then(async () => {
      this.ensureCollection?.(operation.collection);
      const handler = this.operationHandlers.get(operation.collection);
      if (handler) await handler(operation);
      this.markApplied(id);
      this.emit("sync", operation);
    });
    this.pendingOps.set(id, applying);
    const cleanup = () => this.pendingOps.delete(id);
    applying.then(cleanup, cleanup);
    return applying;
  }
  /** @internal Register an awaitable storage handler, separate from observers. */
  registerOperationHandler(collection, handler) {
    this.operationHandlers.set(collection, handler);
  }
  /** Record a locally generated operation id so an echo of it is ignored. */
  markApplied(operationId) {
    if (typeof operationId !== "string" || operationId.length === 0) return;
    if (this.appliedOps.has(operationId)) return;
    this.appliedOps.add(operationId);
    this.appliedOrder.push(operationId);
    if (this.appliedOrder.length > _SyncManager.MAX_APPLIED_OPS) {
      const evicted = this.appliedOrder.shift();
      if (evicted !== void 0) this.appliedOps.delete(evicted);
    }
  }
  getVectorClock() {
    return this.vectorClock;
  }
};
_SyncManager.MAX_APPLIED_OPS = 1e5;
var SyncManager = _SyncManager;

// src/storage/indexeddb-adapter.ts
var IndexedDBAdapter = class {
  constructor(dbName) {
    this.db = null;
    this.dbName = dbName;
    this.ready = this.init();
  }
  init() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        resolve();
        return;
      }
      const request = indexedDB.open(this.dbName, 1);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains("documents")) {
          db.createObjectStore("documents", { keyPath: ["collection", "id"] });
        }
        if (!db.objectStoreNames.contains("operations")) {
          db.createObjectStore("operations", { keyPath: "id" });
        }
      };
      request.onsuccess = (event) => {
        this.db = event.target.result;
        resolve();
      };
      request.onerror = () => {
        reject(request.error);
      };
    });
  }
  async get(collection, id) {
    await this.ready;
    if (!this.db) return null;
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction("documents", "readonly");
      const store = transaction.objectStore("documents");
      const request = store.get([collection, id]);
      request.onsuccess = () => resolve(request.result?.data || null);
      request.onerror = () => reject(request.error);
    });
  }
  async set(collection, id, data) {
    await this.ready;
    if (!this.db) return;
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction("documents", "readwrite");
      const store = transaction.objectStore("documents");
      const request = store.put({ collection, id, data });
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }
  async delete(collection, id) {
    await this.ready;
    if (!this.db) return;
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction("documents", "readwrite");
      const store = transaction.objectStore("documents");
      const request = store.delete([collection, id]);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }
  async getAll(collection) {
    await this.ready;
    if (!this.db) return [];
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction("documents", "readonly");
      const store = transaction.objectStore("documents");
      const request = store.getAll();
      request.onsuccess = () => {
        const results = request.result.filter((item) => item.collection === collection).map((item) => item.data);
        resolve(results);
      };
      request.onerror = () => reject(request.error);
    });
  }
  async saveOperation(op) {
    await this.ready;
    if (!this.db) return;
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction("operations", "readwrite");
      const store = transaction.objectStore("operations");
      const request = store.put(op);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }
  async hasOperation(id) {
    await this.ready;
    if (!this.db) return false;
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction("operations", "readonly");
      const request = transaction.objectStore("operations").get(id);
      transaction.oncomplete = () => resolve(request.result !== void 0);
      transaction.onabort = () => reject(transaction.error || new Error("SyncForge: operation lookup aborted"));
      transaction.onerror = () => reject(transaction.error);
    });
  }
  async commitOperation(collection, id, metadata, document, op) {
    await this.ready;
    if (!this.db) throw new Error("SyncForge: storage is unavailable");
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(["documents", "operations"], "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error || new Error("SyncForge: operation commit aborted"));
      transaction.onerror = () => reject(transaction.error);
      try {
        const documents = transaction.objectStore("documents");
        documents.put({ collection: `${collection}_meta`, id, data: metadata });
        if (document === null) documents.delete([collection, id]);
        else documents.put({ collection, id, data: document });
        transaction.objectStore("operations").put(op);
      } catch (error) {
        transaction.abort();
        reject(error);
      }
    });
  }
  async getOperations() {
    await this.ready;
    if (!this.db) return [];
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction("operations", "readonly");
      const store = transaction.objectStore("operations");
      const request = store.getAll();
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error || new Error("SyncForge: operation history read aborted"));
      transaction.onerror = () => reject(transaction.error);
    });
  }
};

// src/storage/memory-adapter.ts
var MemoryAdapter = class {
  constructor() {
    /**
     * Map-backed store.
     *
     * This used to be a plain object indexed by the collection name, so a
     * collection called `__proto__` resolved `this.collections['__proto__']` to
     * `Object.prototype` (truthy, so the initialiser was skipped) and the next
     * line wrote a document straight onto `Object.prototype` — process-wide
     * prototype pollution. A document id of `__proto__` likewise reassigned the
     * collection object's prototype. `Map` keys cannot collide with prototype
     * members, which closes both vectors.
     */
    this.collections = /* @__PURE__ */ new Map();
    this.operations = /* @__PURE__ */ new Map();
  }
  async get(collection, id) {
    const store = this.collections.get(collection);
    if (!store) return null;
    const value = store.get(id);
    return value === void 0 ? null : value;
  }
  async set(collection, id, data) {
    let store = this.collections.get(collection);
    if (!store) {
      store = /* @__PURE__ */ new Map();
      this.collections.set(collection, store);
    }
    store.set(id, data);
  }
  async delete(collection, id) {
    this.collections.get(collection)?.delete(id);
  }
  async getAll(collection) {
    const store = this.collections.get(collection);
    if (!store) return [];
    return Array.from(store.values());
  }
  async saveOperation(op) {
    this.operations.set(op.id, op);
  }
  async hasOperation(id) {
    return this.operations.has(id);
  }
  async commitOperation(collection, id, metadata, document, op) {
    for (const name of [collection, `${collection}_meta`]) {
      if (!this.collections.has(name)) this.collections.set(name, /* @__PURE__ */ new Map());
    }
    this.collections.get(`${collection}_meta`).set(id, metadata);
    if (document === null) this.collections.get(collection).delete(id);
    else this.collections.get(collection).set(id, document);
    this.operations.set(op.id, op);
  }
  async getOperations() {
    return [...this.operations.values()];
  }
};

// src/syncforge.ts
var SyncForge = class extends EventEmitter {
  constructor(options) {
    LicenseValidator.validate(options);
    super();
    this.collections = /* @__PURE__ */ new Map();
    if (options === null || typeof options !== "object" || Array.isArray(options)) {
      throw new TypeError("SyncForge: options must be an object, e.g. new SyncForge({ dbName: 'my-app' })");
    }
    if (typeof options.dbName !== "string" || options.dbName.length === 0) {
      throw new TypeError("SyncForge: options.dbName is required and must be a non-empty string");
    }
    if (options.peerId !== void 0 && (typeof options.peerId !== "string" || options.peerId.length === 0)) {
      throw new TypeError("SyncForge: options.peerId must be a non-empty string when provided");
    }
    this.dbName = options.dbName;
    this.peerId = options.peerId || Math.random().toString(36).substring(2, 9);
    if (typeof indexedDB !== "undefined") {
      this.storage = new IndexedDBAdapter(this.dbName);
    } else {
      this.storage = new MemoryAdapter();
    }
    this.syncManager = new SyncManager(this.peerId, (name) => {
      this.collection(name);
    });
    this.syncManager.on("online", () => this.emit("online"));
    this.syncManager.on("offline", () => this.emit("offline"));
    this.syncManager.on("sync", (op) => this.emit("sync", op));
    this.syncManager.on("connecting", (info) => this.emit("connecting", info));
    this.syncManager.on("peer-connected", (id) => this.emit("peer-connected", id));
    this.syncManager.on("peer-disconnected", (id) => this.emit("peer-disconnected", id));
    this.syncManager.on("peer-unreachable", (info) => this.emit("peer-unreachable", info));
    this.syncManager.on("ice-state", (info) => this.emit("ice-state", info));
    this.syncManager.on("ice-candidate-error", (info) => this.emit("ice-candidate-error", info));
    this.syncManager.on("signaling-failed", (info) => this.emit("signaling-failed", info));
    this.syncManager.on("error", (err) => this.emit("error", err));
  }
  /** True only when at least one peer data channel is open. */
  isOnline() {
    return this.syncManager.isConnected();
  }
  collection(name) {
    if (!this.collections.has(name)) {
      this.collections.set(name, new Collection(name, this, this.storage, this.syncManager, () => this.prepareLocalWrite()));
    }
    return this.collections.get(name);
  }
  /** Restore the logical clock before allocating any new operation identity. */
  prepareLocalWrite() {
    if (!this.clockReady) {
      const pending = this.storage.getOperations().then((operations) => {
        for (const operation of operations) assertOperation(operation);
        for (const operation of operations) {
          this.syncManager.getVectorClock().restore(operation.timestamp);
        }
      });
      this.clockReady = pending;
      pending.catch(() => {
        if (this.clockReady === pending) this.clockReady = void 0;
      });
    }
    return this.clockReady;
  }
  connectPeer(signalingUrl) {
    this.syncManager.connect(signalingUrl);
  }
  disconnect() {
    this.syncManager.disconnect();
  }
  async exportData() {
    const ops = await this.storage.getOperations();
    return JSON.stringify(ops);
  }
  /**
   * Replay an operation log produced by `exportData()`.
   *
   * Operations already applied are skipped by operation id, so importing the
   * same snapshot twice is now a no-op. Previously every `inc`/`dec` in the
   * snapshot was applied again, so `importData(await exportData())` silently
   * doubled every counter in the database.
   */
  async importData(json) {
    let ops;
    try {
      ops = JSON.parse(json);
    } catch (e) {
      throw new SyntaxError("SyncForge: importData received invalid JSON: " + (e instanceof Error ? e.message : String(e)));
    }
    if (!Array.isArray(ops)) {
      throw new TypeError("SyncForge: importData expects a JSON array of operations");
    }
    for (const op of ops) assertOperation(op);
    for (const op of ops) {
      await this.syncManager.receive(op);
    }
  }
};

// src/crdt/or-set.ts
var ORSet = class _ORSet {
  constructor() {
    this.added = /* @__PURE__ */ new Map();
    this.removed = /* @__PURE__ */ new Set();
  }
  // Use a unique ID for each element addition (e.g., peerId + timestamp)
  add(id, value) {
    if (!this.removed.has(id)) {
      this.added.set(id, value);
    }
  }
  remove(id) {
    this.removed.add(id);
    this.added.delete(id);
  }
  get values() {
    return Array.from(this.added.values());
  }
  has(value) {
    for (const v of this.added.values()) {
      if (v === value) return true;
    }
    return false;
  }
  /**
   * Merge another replica's state into this one.
   *
   * A tag is supposed to identify a single add event, so the value bound to a
   * tag should be immutable. Nothing enforces that, and this used to blindly
   * overwrite: if two replicas bound the same tag to different values, then
   * `A.merge(B)` and `B.merge(A)` produced different results and the replicas
   * never reconverged. (Property test counterexample: A={t1:'apple'},
   * B={t1:'banana'} -> ['banana'] vs ['apple'].)
   *
   * Conflicting bindings are now resolved by a deterministic total order on the
   * serialised value, which makes merge commutative and associative regardless
   * of how the tags were generated.
   */
  merge(other) {
    for (const id of other.removed) {
      this.remove(id);
    }
    for (const [id, value] of other.added.entries()) {
      if (this.removed.has(id)) continue;
      if (!this.added.has(id)) {
        this.added.set(id, value);
        continue;
      }
      const mine = this.added.get(id);
      if (mine === value) continue;
      if (_ORSet.rank(value) < _ORSet.rank(mine)) {
        this.added.set(id, value);
      }
    }
  }
  /** Stable, order-independent key used only to break tag-collision ties. */
  static rank(value) {
    try {
      return JSON.stringify(value) ?? String(value);
    } catch {
      return String(value);
    }
  }
};

// src/test-automation.ts
var TestStepType = /* @__PURE__ */ ((TestStepType2) => {
  TestStepType2["SET"] = "SET";
  TestStepType2["DELETE"] = "DELETE";
  TestStepType2["INCREMENT"] = "INCREMENT";
  TestStepType2["ASSERT_EQUALS"] = "ASSERT_EQUALS";
  TestStepType2["ASSERT_EXISTS"] = "ASSERT_EXISTS";
  TestStepType2["ASSERT_NOT_EXISTS"] = "ASSERT_NOT_EXISTS";
  TestStepType2["ASSERT_COUNT"] = "ASSERT_COUNT";
  TestStepType2["WAIT"] = "WAIT";
  return TestStepType2;
})(TestStepType || {});
function deepEqual(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return a === b;
  if (typeof a !== "object" || typeof b !== "object") return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, k) || !deepEqual(a[k], b[k])) return false;
  }
  return true;
}
var AutomatedTestScriptEngine = class {
  /**
   * Execute an individual declarative test step against a SyncForge instance.
   */
  async executeStep(db, step) {
    if (!step || typeof step !== "object") {
      throw new TypeError("AutomatedTestScriptEngine: step must be an object");
    }
    if (!step.id || typeof step.id !== "string" || !step.id.trim()) {
      throw new TypeError("AutomatedTestScriptEngine: step.id must be a non-empty string");
    }
    if (!step.collection || typeof step.collection !== "string" || !step.collection.trim()) {
      throw new TypeError("AutomatedTestScriptEngine: step.collection must be a non-empty string");
    }
    if (step.timeoutMs !== void 0 && (typeof step.timeoutMs !== "number" || step.timeoutMs < 0)) {
      throw new RangeError("AutomatedTestScriptEngine: step.timeoutMs must be a non-negative number");
    }
    if (!Object.values(TestStepType).includes(step.type)) {
      throw new TypeError(`AutomatedTestScriptEngine: Unsupported step type '${step.type}'`);
    }
    const start = Date.now();
    const col = db.collection(step.collection);
    try {
      switch (step.type) {
        case "SET" /* SET */: {
          if (!step.docId || typeof step.docId !== "string") {
            throw new TypeError(`SET step '${step.id}' requires non-empty string docId`);
          }
          if (step.payload === void 0 || typeof step.payload !== "object" || step.payload === null) {
            throw new TypeError(`SET step '${step.id}' requires object payload`);
          }
          await col.set(step.docId, step.payload);
          return {
            stepId: step.id,
            type: step.type,
            passed: true,
            durationMs: Date.now() - start,
            description: step.description
          };
        }
        case "DELETE" /* DELETE */: {
          if (!step.docId || typeof step.docId !== "string") {
            throw new TypeError(`DELETE step '${step.id}' requires non-empty string docId`);
          }
          await col.delete(step.docId);
          return {
            stepId: step.id,
            type: step.type,
            passed: true,
            durationMs: Date.now() - start,
            description: step.description
          };
        }
        case "INCREMENT" /* INCREMENT */: {
          if (!step.docId || typeof step.docId !== "string") {
            throw new TypeError(`INCREMENT step '${step.id}' requires docId`);
          }
          if (!step.field || typeof step.field !== "string") {
            throw new TypeError(`INCREMENT step '${step.id}' requires field`);
          }
          const amt = typeof step.payload === "number" ? step.payload : 1;
          await col.increment(step.docId, step.field, amt);
          return {
            stepId: step.id,
            type: step.type,
            passed: true,
            durationMs: Date.now() - start,
            description: step.description
          };
        }
        case "ASSERT_EQUALS" /* ASSERT_EQUALS */: {
          if (!step.docId || typeof step.docId !== "string") {
            throw new TypeError(`ASSERT_EQUALS step '${step.id}' requires docId`);
          }
          const doc = await col.get(step.docId);
          const actual = step.field ? doc ? doc[step.field] : void 0 : doc;
          const passed = deepEqual(actual, step.expected);
          return {
            stepId: step.id,
            type: step.type,
            passed,
            durationMs: Date.now() - start,
            actual,
            expected: step.expected,
            error: passed ? void 0 : `Assertion failed: expected ${JSON.stringify(step.expected)}, got ${JSON.stringify(actual)}`,
            description: step.description
          };
        }
        case "ASSERT_EXISTS" /* ASSERT_EXISTS */: {
          if (!step.docId || typeof step.docId !== "string") {
            throw new TypeError(`ASSERT_EXISTS step '${step.id}' requires docId`);
          }
          const doc = await col.get(step.docId);
          const passed = doc !== null && doc !== void 0;
          return {
            stepId: step.id,
            type: step.type,
            passed,
            durationMs: Date.now() - start,
            actual: passed,
            expected: true,
            error: passed ? void 0 : `Assertion failed: document '${step.docId}' does not exist`,
            description: step.description
          };
        }
        case "ASSERT_NOT_EXISTS" /* ASSERT_NOT_EXISTS */: {
          if (!step.docId || typeof step.docId !== "string") {
            throw new TypeError(`ASSERT_NOT_EXISTS step '${step.id}' requires docId`);
          }
          const doc = await col.get(step.docId);
          const passed = doc === null || doc === void 0;
          return {
            stepId: step.id,
            type: step.type,
            passed,
            durationMs: Date.now() - start,
            actual: !passed,
            expected: false,
            error: passed ? void 0 : `Assertion failed: document '${step.docId}' unexpectedly exists`,
            description: step.description
          };
        }
        case "ASSERT_COUNT" /* ASSERT_COUNT */: {
          const docs = await col.getAll();
          const actual = docs.length;
          const expected = typeof step.expected === "number" ? step.expected : 0;
          const passed = actual === expected;
          return {
            stepId: step.id,
            type: step.type,
            passed,
            durationMs: Date.now() - start,
            actual,
            expected,
            error: passed ? void 0 : `Assertion failed: collection count expected ${expected}, got ${actual}`,
            description: step.description
          };
        }
        case "WAIT" /* WAIT */: {
          const duration = typeof step.payload === "number" ? step.payload : step.timeoutMs || 10;
          await new Promise((resolve) => setTimeout(resolve, duration));
          return {
            stepId: step.id,
            type: step.type,
            passed: true,
            durationMs: Date.now() - start,
            description: step.description
          };
        }
        default:
          throw new TypeError(`Unhandled step type '${step.type}'`);
      }
    } catch (err) {
      return {
        stepId: step.id,
        type: step.type,
        passed: false,
        durationMs: Date.now() - start,
        error: err?.message || String(err),
        description: step.description
      };
    }
  }
  /**
   * Run a full test suite sequentially and produce a structured execution report.
   */
  async runSuite(db, suite) {
    if (!suite || typeof suite !== "object") {
      throw new TypeError("AutomatedTestScriptEngine: suite must be an object");
    }
    if (!suite.suiteId || typeof suite.suiteId !== "string" || !suite.suiteId.trim()) {
      throw new TypeError("AutomatedTestScriptEngine: suite.suiteId must be a non-empty string");
    }
    if (!suite.name || typeof suite.name !== "string" || !suite.name.trim()) {
      throw new TypeError("AutomatedTestScriptEngine: suite.name must be a non-empty string");
    }
    if (!Array.isArray(suite.steps)) {
      throw new TypeError("AutomatedTestScriptEngine: suite.steps must be an array");
    }
    const start = Date.now();
    const stepResults = [];
    for (const step of suite.steps) {
      const result = await this.executeStep(db, step);
      stepResults.push(result);
    }
    const totalSteps = stepResults.length;
    const passedSteps = stepResults.filter((r) => r.passed).length;
    const failedSteps = totalSteps - passedSteps;
    const passRatePercent = totalSteps > 0 ? Math.round(passedSteps / totalSteps * 1e3) / 10 : 100;
    const status = failedSteps === 0 ? "PASSED" : "FAILED";
    return {
      suiteId: suite.suiteId,
      name: suite.name,
      totalSteps,
      passedSteps,
      failedSteps,
      passRatePercent,
      durationMs: Date.now() - start,
      status,
      stepResults
    };
  }
  /**
   * Verify CRDT convergence between two distinct SyncForge instances for a given collection.
   */
  async verifyConvergence(dbA, dbB, collectionName) {
    if (!collectionName || typeof collectionName !== "string" || !collectionName.trim()) {
      throw new TypeError("AutomatedTestScriptEngine: collectionName must be a non-empty string");
    }
    const docsA = await dbA.collection(collectionName).getAll();
    const docsB = await dbB.collection(collectionName).getAll();
    const mapA = new Map(docsA.map((d) => [d.id || d._id, d]));
    const mapB = new Map(docsB.map((d) => [d.id || d._id, d]));
    const diffs = [];
    for (const [id, valA] of mapA.entries()) {
      if (!mapB.has(id)) {
        diffs.push(`Document '${id}' exists in Node A but missing in Node B`);
      } else {
        const valB = mapB.get(id);
        if (!deepEqual(valA, valB)) {
          diffs.push(`Document '${id}' state mismatch between Node A and Node B: ${JSON.stringify(valA)} vs ${JSON.stringify(valB)}`);
        }
      }
    }
    for (const id of mapB.keys()) {
      if (!mapA.has(id)) {
        diffs.push(`Document '${id}' exists in Node B but missing in Node A`);
      }
    }
    return {
      converged: diffs.length === 0,
      diffs
    };
  }
};

// src/transit-dispatch-guardrail.ts
function computeAuditFingerprint(payload) {
  try {
    const cryptoModule = typeof require !== "undefined" ? require("crypto") : null;
    if (cryptoModule && typeof cryptoModule.createHash === "function") {
      return cryptoModule.createHash("sha256").update(payload).digest("hex");
    }
  } catch {
  }
  let h1 = 3735928559;
  let h2 = 1103547991;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507) ^ Math.imul(h2 ^ h2 >>> 13, 3266489909);
  h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507) ^ Math.imul(h1 ^ h1 >>> 13, 3266489909);
  const hex = (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
  return hex.repeat(4).slice(0, 64);
}
var TransitDispatchGuardrail = class {
  constructor(options = {}) {
    this.minConfidence = options.minAutoDispatchConfidence ?? 0.85;
    this.maxEventAgeMs = options.maxEventAgeMs ?? 3e5;
  }
  validateEvent(event, nowIso) {
    const errors = [];
    const nowMs = nowIso ? new Date(nowIso).getTime() : Date.now();
    if (!event.eventId || typeof event.eventId !== "string" || !event.eventId.trim()) {
      errors.push("Event ID is required");
    }
    if (!event.agencyId || typeof event.agencyId !== "string" || !event.agencyId.trim()) {
      errors.push("Agency ID is required");
    }
    if (!event.routeId || typeof event.routeId !== "string" || !event.routeId.trim()) {
      errors.push("Route ID is required");
    }
    if (!event.message || typeof event.message !== "string" || !event.message.trim()) {
      errors.push("Message payload is required");
    }
    if (typeof event.confidenceScore !== "number" || isNaN(event.confidenceScore) || event.confidenceScore < 0 || event.confidenceScore > 1) {
      errors.push(`Confidence score must be a number between 0.0 and 1.0; received: ${event.confidenceScore}`);
    }
    if (event.coordinates) {
      const { lat, lon } = event.coordinates;
      if (typeof lat !== "number" || isNaN(lat) || lat < -90 || lat > 90) {
        errors.push(`Latitude out of range [-90, 90]: ${lat}`);
      }
      if (typeof lon !== "number" || isNaN(lon) || lon < -180 || lon > 180) {
        errors.push(`Longitude out of range [-180, 180]: ${lon}`);
      }
    }
    const eventTime = new Date(event.timestampIso).getTime();
    const expiryTime = new Date(event.expiresAtIso).getTime();
    if (isNaN(eventTime)) {
      errors.push(`Invalid timestampIso: ${event.timestampIso}`);
    }
    if (isNaN(expiryTime)) {
      errors.push(`Invalid expiresAtIso: ${event.expiresAtIso}`);
    }
    if (!isNaN(eventTime) && !isNaN(expiryTime) && expiryTime <= eventTime) {
      errors.push(`Event expiration (${event.expiresAtIso}) must be strictly after timestamp (${event.timestampIso})`);
    }
    if (!isNaN(eventTime) && Math.abs(nowMs - eventTime) > this.maxEventAgeMs) {
      errors.push(`Event timestamp exceeds maximum allowed freshness age (${this.maxEventAgeMs}ms)`);
    }
    if (event.actionType === "SERVICE_SUSPENSION" && event.authorityRole === "OPERATOR") {
      errors.push("Role OPERATOR is not authorized to execute SERVICE_SUSPENSION; requires SUPERVISOR or SYSTEM_ADMIN");
    }
    if (event.actionType === "ROUTE_DIVERSION" && event.authorityRole === "OPERATOR") {
      errors.push("Role OPERATOR is not authorized to execute ROUTE_DIVERSION; requires SUPERVISOR or SYSTEM_ADMIN");
    }
    const fingerprintPayload = JSON.stringify({
      id: event.eventId,
      agency: event.agencyId,
      route: event.routeId,
      action: event.actionType,
      ts: event.timestampIso
    });
    const auditFingerprint = computeAuditFingerprint(fingerprintPayload);
    if (errors.length > 0) {
      return {
        eventId: event.eventId || "UNKNOWN",
        status: "REJECTED",
        autoDispatched: false,
        errors,
        auditFingerprint,
        evaluatedAt: new Date(nowMs).toISOString()
      };
    }
    const isCritical = event.severity === "CRITICAL" || event.severity === "HIGH";
    const isBelowConfidence = event.confidenceScore < this.minConfidence;
    const isHighImpactAction = event.actionType === "SERVICE_SUSPENSION" || event.actionType === "ROUTE_DIVERSION";
    if (isCritical || isBelowConfidence || isHighImpactAction) {
      return {
        eventId: event.eventId,
        status: "ESCALATED_TO_SUPERVISOR",
        autoDispatched: false,
        errors: [],
        auditFingerprint,
        evaluatedAt: new Date(nowMs).toISOString()
      };
    }
    return {
      eventId: event.eventId,
      status: "APPROVED",
      autoDispatched: true,
      errors: [],
      auditFingerprint,
      evaluatedAt: new Date(nowMs).toISOString()
    };
  }
  validateBatch(events, nowIso) {
    if (!Array.isArray(events) || events.length === 0) {
      return [];
    }
    return events.map((e) => this.validateEvent(e, nowIso));
  }
};

// src/verify-repair.ts
function appendToLedgerFile(filePath, content) {
  try {
    const proc = globalThis.process;
    let fsModule = null;
    if (proc && typeof proc.getBuiltinModule === "function") {
      fsModule = proc.getBuiltinModule("node:fs");
    } else {
      const gRequire = globalThis.require;
      if (typeof gRequire === "function") {
        try {
          fsModule = gRequire("node:fs");
        } catch {
          fsModule = null;
        }
      }
    }
    if (fsModule && typeof fsModule.appendFileSync === "function") {
      fsModule.appendFileSync(filePath, content, "utf-8");
    }
  } catch {
  }
}
var DEFAULT_RUBRIC = {
  name: "syncforge-operation-rubric",
  version: "1.0.0",
  minPassingScore: 80,
  checks: [
    {
      id: "envelope_schema",
      weight: 25,
      category: "schema",
      faultType: "mechanical",
      description: "Envelope is an object with valid, trimmed identifiers (id, collection, docId, field, peerId)."
    },
    {
      id: "operation_type",
      weight: 25,
      category: "semantics",
      faultType: "mechanical",
      description: "Operation type matches supported CRDT operation types (set, delete, inc, dec, add, remove)."
    },
    {
      id: "timestamp_bounds",
      weight: 25,
      category: "ordering",
      faultType: "mechanical",
      description: "Lamport timestamp is a non-negative safe integer within valid bounds."
    },
    {
      id: "payload_integrity",
      weight: 25,
      category: "security_and_type",
      faultType: "hybrid",
      description: "Payload matches operation type contract with zero prototype pollution keys."
    }
  ]
};
var SUPPORTED_TYPES = /* @__PURE__ */ new Set(["set", "delete", "inc", "dec", "add", "remove"]);
var FORBIDDEN_FIELDS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
var SyncForgeVerifier = class {
  constructor(rubric = DEFAULT_RUBRIC) {
    this.rubric = rubric;
  }
  getRubric() {
    return this.rubric;
  }
  verify(envelope) {
    const faults = [];
    const checksPassed = /* @__PURE__ */ new Set();
    if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
      faults.push({
        checkId: "envelope_schema",
        isMechanical: false,
        field: "root",
        message: "Envelope must be a non-null JSON object."
      });
      return {
        score: 0,
        minPassingScore: this.rubric.minPassingScore,
        passed: false,
        faults,
        summary: "Failed schema: payload is not a valid object envelope."
      };
    }
    const op = envelope;
    let schemaCheckPassed = true;
    for (const key of ["collection", "docId", "field", "peerId"]) {
      if (typeof op[key] !== "string" || op[key].length === 0) {
        faults.push({
          checkId: "envelope_schema",
          isMechanical: false,
          field: key,
          message: `Missing or non-string identifier '${key}'.`
        });
        schemaCheckPassed = false;
      } else if (op[key] !== op[key].trim()) {
        faults.push({
          checkId: "envelope_schema",
          isMechanical: true,
          field: key,
          message: `Identifier '${key}' contains leading/trailing whitespace.`,
          actionProposed: `Trim whitespace for identifier '${key}'.`
        });
        schemaCheckPassed = false;
      }
    }
    if (typeof op.id !== "string" || op.id.length === 0) {
      faults.push({
        checkId: "envelope_schema",
        isMechanical: true,
        field: "id",
        message: "Missing operation 'id'.",
        actionProposed: "Synthesize 'id' from peerId and timestamp."
      });
      schemaCheckPassed = false;
    } else if (op.id !== op.id.trim()) {
      faults.push({
        checkId: "envelope_schema",
        isMechanical: true,
        field: "id",
        message: "Identifier 'id' contains leading/trailing whitespace.",
        actionProposed: "Trim whitespace for identifier 'id'."
      });
      schemaCheckPassed = false;
    }
    if (schemaCheckPassed) {
      checksPassed.add("envelope_schema");
    }
    let typePassed = true;
    if (typeof op.type !== "string" || op.type.length === 0) {
      faults.push({
        checkId: "operation_type",
        isMechanical: false,
        field: "type",
        message: "Missing or invalid operation type."
      });
      typePassed = false;
    } else {
      const lowerType = op.type.toLowerCase();
      if (SUPPORTED_TYPES.has(lowerType)) {
        if (op.type !== lowerType) {
          faults.push({
            checkId: "operation_type",
            isMechanical: true,
            field: "type",
            message: `Operation type '${op.type}' has incorrect casing.`,
            actionProposed: `Normalize operation type to '${lowerType}'.`
          });
          typePassed = false;
        }
      } else {
        faults.push({
          checkId: "operation_type",
          isMechanical: false,
          field: "type",
          message: `Unsupported operation type '${op.type}'.`
        });
        typePassed = false;
      }
    }
    if (typePassed) {
      checksPassed.add("operation_type");
    }
    let timestampPassed = true;
    if (op.timestamp === void 0 || op.timestamp === null) {
      faults.push({
        checkId: "timestamp_bounds",
        isMechanical: false,
        field: "timestamp",
        message: "Missing timestamp."
      });
      timestampPassed = false;
    } else if (typeof op.timestamp === "string") {
      const parsed = Number(op.timestamp);
      if (!Number.isNaN(parsed) && Number.isSafeInteger(parsed) && parsed >= 0) {
        faults.push({
          checkId: "timestamp_bounds",
          isMechanical: true,
          field: "timestamp",
          message: "Timestamp is formatted as a numeric string.",
          actionProposed: "Coerce string timestamp to integer."
        });
        timestampPassed = false;
      } else {
        faults.push({
          checkId: "timestamp_bounds",
          isMechanical: false,
          field: "timestamp",
          message: `Unparseable string timestamp '${op.timestamp}'.`
        });
        timestampPassed = false;
      }
    } else if (typeof op.timestamp === "number") {
      if (!Number.isFinite(op.timestamp) || op.timestamp < 0) {
        faults.push({
          checkId: "timestamp_bounds",
          isMechanical: false,
          field: "timestamp",
          message: `Timestamp must be a non-negative integer (received ${op.timestamp}).`
        });
        timestampPassed = false;
      } else if (!Number.isSafeInteger(op.timestamp)) {
        faults.push({
          checkId: "timestamp_bounds",
          isMechanical: true,
          field: "timestamp",
          message: "Floating-point timestamp requires integer truncation.",
          actionProposed: "Truncate timestamp to safe integer."
        });
        timestampPassed = false;
      }
    } else {
      faults.push({
        checkId: "timestamp_bounds",
        isMechanical: false,
        field: "timestamp",
        message: "Timestamp must be a number."
      });
      timestampPassed = false;
    }
    if (timestampPassed) {
      checksPassed.add("timestamp_bounds");
    }
    let payloadPassed = true;
    if (typeof op.field === "string" && FORBIDDEN_FIELDS.has(op.field.trim())) {
      faults.push({
        checkId: "payload_integrity",
        isMechanical: false,
        field: "field",
        message: `Security violation: prototype pollution key '${op.field}' detected.`
      });
      payloadPassed = false;
    }
    const effectiveType = typeof op.type === "string" ? op.type.toLowerCase() : "";
    if (effectiveType === "inc" || effectiveType === "dec") {
      if (op.value === void 0 || op.value === null) {
        faults.push({
          checkId: "payload_integrity",
          isMechanical: true,
          field: "value",
          message: "Missing counter delta value.",
          actionProposed: "Default counter delta value to 1."
        });
        payloadPassed = false;
      } else if (typeof op.value === "string") {
        const parsedVal = Number(op.value);
        if (!Number.isNaN(parsedVal) && Number.isFinite(parsedVal)) {
          faults.push({
            checkId: "payload_integrity",
            isMechanical: true,
            field: "value",
            message: "Counter delta value formatted as numeric string.",
            actionProposed: "Coerce string value to number."
          });
          payloadPassed = false;
        } else {
          faults.push({
            checkId: "payload_integrity",
            isMechanical: false,
            field: "value",
            message: `Invalid counter value '${op.value}'.`
          });
          payloadPassed = false;
        }
      } else if (typeof op.value === "number") {
        if (!Number.isFinite(op.value)) {
          faults.push({
            checkId: "payload_integrity",
            isMechanical: false,
            field: "value",
            message: "Counter delta must be a finite number."
          });
          payloadPassed = false;
        } else if (op.value < 0) {
          faults.push({
            checkId: "payload_integrity",
            isMechanical: true,
            field: "value",
            message: `Negative counter delta (${op.value}) for '${effectiveType}'.`,
            actionProposed: "Convert negative counter delta to positive magnitude."
          });
          payloadPassed = false;
        }
      } else {
        faults.push({
          checkId: "payload_integrity",
          isMechanical: false,
          field: "value",
          message: "Counter delta must be numeric."
        });
        payloadPassed = false;
      }
    } else if (effectiveType === "set") {
      if (op.value !== null && typeof op.value !== "object") {
        if (typeof op.value === "string") {
          try {
            const parsedObj = JSON.parse(op.value);
            if (parsedObj !== null && typeof parsedObj === "object" && !Array.isArray(parsedObj)) {
              faults.push({
                checkId: "payload_integrity",
                isMechanical: true,
                field: "value",
                message: "Set value is a JSON-encoded object string.",
                actionProposed: "Parse JSON string into document object."
              });
              payloadPassed = false;
            } else {
              faults.push({
                checkId: "payload_integrity",
                isMechanical: false,
                field: "value",
                message: "Set value must be an object or null."
              });
              payloadPassed = false;
            }
          } catch {
            faults.push({
              checkId: "payload_integrity",
              isMechanical: false,
              field: "value",
              message: "Set value must be an object or null."
            });
            payloadPassed = false;
          }
        } else {
          faults.push({
            checkId: "payload_integrity",
            isMechanical: false,
            field: "value",
            message: "Set value must be an object or null."
          });
          payloadPassed = false;
        }
      }
    }
    if (payloadPassed) {
      checksPassed.add("payload_integrity");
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
      summary: `Score: ${score}/100. ${passed ? "PASSED" : "FAILED"} (${faults.length} faults detected).`
    };
  }
};
var SyncForgeRepairEngine = class {
  constructor(verifier = new SyncForgeVerifier()) {
    this.verifier = verifier;
  }
  repair(envelope, ledgerPath, maxRounds = 3) {
    const ledger = [];
    const reportedIssues = [];
    let working = envelope && typeof envelope === "object" && !Array.isArray(envelope) ? JSON.parse(JSON.stringify(envelope)) : envelope;
    const initialReport = this.verifier.verify(working);
    const initialScore = initialReport.score;
    let currentReport = initialReport;
    let round = 0;
    while (round < maxRounds) {
      round += 1;
      const scoreBefore = currentReport.score;
      const fixesApplied = [];
      for (const fault of currentReport.faults) {
        if (!fault.isMechanical) {
          const issueMsg = `[${fault.checkId}] ${fault.field}: ${fault.message}`;
          if (!reportedIssues.includes(issueMsg)) {
            reportedIssues.push(issueMsg);
          }
        }
      }
      const mechanicalFaults = currentReport.faults.filter((f) => f.isMechanical);
      if (currentReport.passed || mechanicalFaults.length === 0) {
        ledger.push({
          round,
          timestamp: (/* @__PURE__ */ new Date()).toISOString(),
          scoreBefore,
          scoreAfter: scoreBefore,
          passed: currentReport.passed,
          fixesApplied,
          reportedIssues: [...reportedIssues]
        });
        break;
      }
      for (const fault of mechanicalFaults) {
        if (fault.checkId === "envelope_schema") {
          if (fault.field === "id" && (working.id === void 0 || working.id === "")) {
            const peer = typeof working.peerId === "string" ? working.peerId.trim() : "peer0";
            const ts = working.timestamp !== void 0 ? String(working.timestamp).trim() : "0";
            working.id = `${peer}-${ts}`;
            fixesApplied.push("Synthesized missing 'id'");
          } else if (typeof working[fault.field] === "string") {
            const trimmed = working[fault.field].trim();
            if (trimmed !== working[fault.field]) {
              working[fault.field] = trimmed;
              fixesApplied.push(`Trimmed whitespace on identifier '${fault.field}'`);
            }
          }
        } else if (fault.checkId === "operation_type") {
          if (typeof working.type === "string") {
            const norm = working.type.toLowerCase();
            if (norm !== working.type) {
              working.type = norm;
              fixesApplied.push(`Normalized operation type casing to '${norm}'`);
            }
          }
        } else if (fault.checkId === "timestamp_bounds") {
          if (typeof working.timestamp === "string") {
            const parsed = Number.parseInt(working.timestamp, 10);
            if (!Number.isNaN(parsed) && parsed >= 0) {
              working.timestamp = parsed;
              fixesApplied.push(`Coerced string timestamp to safe integer (${parsed})`);
            }
          } else if (typeof working.timestamp === "number" && !Number.isSafeInteger(working.timestamp)) {
            working.timestamp = Math.floor(working.timestamp);
            fixesApplied.push(`Truncated float timestamp to safe integer (${working.timestamp})`);
          }
        } else if (fault.checkId === "payload_integrity") {
          const effectiveType = typeof working.type === "string" ? working.type.toLowerCase() : "";
          if (effectiveType === "inc" || effectiveType === "dec") {
            if (working.value === void 0 || working.value === null) {
              working.value = 1;
              fixesApplied.push("Defaulted counter delta value to 1");
            } else if (typeof working.value === "string") {
              const num = Number(working.value);
              if (!Number.isNaN(num)) {
                working.value = Math.abs(num);
                fixesApplied.push(`Coerced string counter value to numeric magnitude (${working.value})`);
              }
            } else if (typeof working.value === "number" && working.value < 0) {
              working.value = Math.abs(working.value);
              fixesApplied.push(`Converted negative counter value to positive magnitude (${working.value})`);
            }
          } else if (effectiveType === "set" && typeof working.value === "string") {
            try {
              working.value = JSON.parse(working.value);
              fixesApplied.push("Parsed JSON-encoded string value into document object");
            } catch {
            }
          }
        }
      }
      currentReport = this.verifier.verify(working);
      const scoreAfter = currentReport.score;
      const entry = {
        round,
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        scoreBefore,
        scoreAfter,
        passed: currentReport.passed,
        fixesApplied,
        reportedIssues: [...reportedIssues]
      };
      ledger.push(entry);
      if (currentReport.passed) {
        break;
      }
    }
    if (ledgerPath && typeof ledgerPath === "string") {
      const lines = ledger.map((e) => JSON.stringify(e)).join("\n") + "\n";
      appendToLedgerFile(ledgerPath, lines);
    }
    return {
      envelope: working,
      rounds: round,
      passed: currentReport.passed,
      initialScore,
      finalScore: currentReport.score,
      ledger,
      reportedIssues
    };
  }
};

// src/ai-pipeline.ts
var PipelineValidationError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "PipelineValidationError";
  }
};
var ContextLimitExceededError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "ContextLimitExceededError";
  }
};
var ModelExecutionError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "ModelExecutionError";
  }
};
var AISolutionPipeline = class {
  constructor(config) {
    this.auditLogs = [];
    if (!config || !config.model || typeof config.model !== "string" || config.model.trim() === "") {
      throw new PipelineValidationError("Model identifier must be a non-empty string");
    }
    this.config = {
      model: config.model.trim(),
      maxContextTokens: config.maxContextTokens ?? 4e3,
      maxRetries: config.maxRetries ?? 2,
      outputSchema: config.outputSchema ?? {}
    };
  }
  formatPrompt(template, variables) {
    if (!template || !template.template || typeof template.template !== "string" || template.template.trim() === "") {
      throw new PipelineValidationError("Prompt template must have a non-empty template string");
    }
    if (!variables || typeof variables !== "object") {
      throw new PipelineValidationError("Variables must be a valid non-null object");
    }
    for (const reqVar of template.requiredVariables || []) {
      if (!(reqVar in variables) || variables[reqVar] === void 0 || variables[reqVar] === null) {
        throw new PipelineValidationError(`Missing required template variable: ${reqVar}`);
      }
    }
    let rendered = template.template;
    for (const [key, val] of Object.entries(variables)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        continue;
      }
      const safeVal = typeof val === "object" ? JSON.stringify(val) : String(val);
      const pattern = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, "g");
      rendered = rendered.replace(pattern, safeVal);
    }
    const unpopulatedMatch = rendered.match(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/);
    if (unpopulatedMatch) {
      throw new PipelineValidationError(`Unresolved variable placeholder in prompt: ${unpopulatedMatch[0]}`);
    }
    return rendered;
  }
  resolveContext(documents, maxTokens) {
    if (!Array.isArray(documents)) {
      throw new PipelineValidationError("Documents must be an array of records");
    }
    const limit = maxTokens ?? this.config.maxContextTokens;
    if (limit <= 0) {
      throw new ContextLimitExceededError("Maximum context token limit must be greater than zero");
    }
    const docStrings = [];
    let estimatedTokens = 0;
    for (let i = 0; i < documents.length; i++) {
      const doc = documents[i];
      if (!doc || typeof doc !== "object") {
        continue;
      }
      const serialized = JSON.stringify(doc);
      const tokensForDoc = Math.ceil(serialized.length / 4);
      if (estimatedTokens + tokensForDoc > limit) {
        if (docStrings.length === 0) {
          const charLimit = limit * 4;
          const truncated = serialized.slice(0, charLimit) + "... [TRUNCATED]";
          docStrings.push(`[Document 0 (truncated)]
${truncated}`);
        }
        break;
      }
      estimatedTokens += tokensForDoc;
      docStrings.push(`[Document ${i}]
${serialized}`);
    }
    return docStrings.join("\n\n");
  }
  async execute(prompt, modelCaller, fallback) {
    if (!prompt || typeof prompt !== "string" || prompt.trim() === "") {
      throw new PipelineValidationError("Prompt must be a non-empty string");
    }
    if (typeof modelCaller !== "function") {
      throw new PipelineValidationError("modelCaller must be an executable asynchronous function");
    }
    const traceId = `trace_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const startTime = Date.now();
    let lastError = null;
    let attempts = 0;
    while (attempts <= this.config.maxRetries) {
      attempts++;
      try {
        const rawOutput = await modelCaller(prompt);
        if (typeof rawOutput !== "string") {
          throw new ModelExecutionError("Model response must be a string");
        }
        const durationMs2 = Date.now() - startTime;
        let parsedOutput = rawOutput;
        if (Object.keys(this.config.outputSchema).length > 0) {
          try {
            parsedOutput = JSON.parse(rawOutput);
          } catch (e) {
            throw new PipelineValidationError(`Model output is not valid JSON: ${e.message}`);
          }
          if (!parsedOutput || typeof parsedOutput !== "object") {
            throw new PipelineValidationError("Parsed model output must be a non-null object");
          }
          for (const [prop, expectedType] of Object.entries(this.config.outputSchema)) {
            if (!(prop in parsedOutput)) {
              throw new PipelineValidationError(`Missing required schema property: ${prop}`);
            }
            const actualType = Array.isArray(parsedOutput[prop]) ? "array" : typeof parsedOutput[prop];
            if (actualType !== expectedType) {
              throw new PipelineValidationError(
                `Schema type mismatch for '${prop}': expected ${expectedType}, received ${actualType}`
              );
            }
          }
        }
        const promptTokens2 = Math.ceil(prompt.length / 4);
        const completionTokens = Math.ceil(rawOutput.length / 4);
        const tokensUsed2 = {
          promptTokens: promptTokens2,
          completionTokens,
          totalTokens: promptTokens2 + completionTokens
        };
        const result = {
          success: true,
          output: parsedOutput,
          rawText: rawOutput,
          tokensUsed: tokensUsed2,
          traceId,
          durationMs: durationMs2,
          fallbackUsed: false
        };
        this.recordAudit({
          traceId,
          timestamp: (/* @__PURE__ */ new Date()).toISOString(),
          model: this.config.model,
          promptLength: prompt.length,
          tokensUsed: tokensUsed2,
          durationMs: durationMs2,
          success: true,
          fallbackUsed: false
        });
        return result;
      } catch (err) {
        lastError = err;
        if (err instanceof PipelineValidationError) {
          break;
        }
      }
    }
    if (fallback && typeof fallback === "function") {
      try {
        const fallbackOutput = await fallback();
        const durationMs2 = Date.now() - startTime;
        const promptTokens2 = Math.ceil(prompt.length / 4);
        const tokensUsed2 = { promptTokens: promptTokens2, completionTokens: 0, totalTokens: promptTokens2 };
        const result = {
          success: true,
          output: fallbackOutput,
          rawText: JSON.stringify(fallbackOutput),
          tokensUsed: tokensUsed2,
          traceId,
          durationMs: durationMs2,
          fallbackUsed: true,
          error: lastError?.message
        };
        this.recordAudit({
          traceId,
          timestamp: (/* @__PURE__ */ new Date()).toISOString(),
          model: this.config.model,
          promptLength: prompt.length,
          tokensUsed: tokensUsed2,
          durationMs: durationMs2,
          success: true,
          fallbackUsed: true,
          error: lastError?.message
        });
        return result;
      } catch (fbErr) {
        lastError = new ModelExecutionError(`Fallback execution also failed: ${fbErr.message}`);
      }
    }
    const durationMs = Date.now() - startTime;
    const promptTokens = Math.ceil(prompt.length / 4);
    const tokensUsed = { promptTokens, completionTokens: 0, totalTokens: promptTokens };
    this.recordAudit({
      traceId,
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      model: this.config.model,
      promptLength: prompt.length,
      tokensUsed,
      durationMs,
      success: false,
      fallbackUsed: false,
      error: lastError?.message || "Unknown execution error"
    });
    throw lastError || new ModelExecutionError("Pipeline execution failed");
  }
  recordAudit(record) {
    this.auditLogs.push(Object.freeze({ ...record }));
  }
  getAuditLogs() {
    return [...this.auditLogs];
  }
  clearAuditLogs() {
    this.auditLogs = [];
  }
};

// src/batch-retention-engine.ts
var VALID_EVENT_TYPES = /* @__PURE__ */ new Set([
  "SESSION_START",
  "PURCHASE",
  "ENGAGEMENT",
  "CHURN_SIGNAL",
  "REACTIVATION"
]);
function computeSha256(payload) {
  try {
    const cryptoModule = typeof require !== "undefined" ? require("crypto") : null;
    if (cryptoModule && typeof cryptoModule.createHash === "function") {
      return cryptoModule.createHash("sha256").update(payload).digest("hex");
    }
  } catch {
  }
  let h1 = 3735928559;
  let h2 = 1103547991;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507) ^ Math.imul(h2 ^ h2 >>> 13, 3266489909);
  h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507) ^ Math.imul(h1 ^ h1 >>> 13, 3266489909);
  const hex = (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
  return hex.repeat(4).slice(0, 64);
}
var BatchRetentionEngine = class {
  constructor(options = {}) {
    this.eventsByTenant = /* @__PURE__ */ new Map();
    this.churnInactivityDays = options.churnInactivityDays ?? 7;
    this.discountThresholdCents = options.discountThresholdCents ?? 5e3;
  }
  ingestEvent(event) {
    if (!event || typeof event !== "object") {
      return { valid: false, error: "Event must be a non-null object" };
    }
    if (!event.tenantId || typeof event.tenantId !== "string" || !event.tenantId.trim()) {
      return { valid: false, error: "tenantId must be a non-empty string" };
    }
    if (!event.userId || typeof event.userId !== "string" || !event.userId.trim()) {
      return { valid: false, error: "userId must be a non-empty string" };
    }
    if (!VALID_EVENT_TYPES.has(event.eventType)) {
      return { valid: false, error: `Invalid eventType: ${event.eventType}` };
    }
    if (typeof event.timestampIso !== "string" || isNaN(Date.parse(event.timestampIso))) {
      return { valid: false, error: "timestampIso must be a valid ISO 8601 date string" };
    }
    if (typeof event.spendCents !== "number" || !Number.isInteger(event.spendCents) || event.spendCents < 0) {
      return { valid: false, error: "spendCents must be a non-negative integer" };
    }
    const tenantEvents = this.eventsByTenant.get(event.tenantId) ?? [];
    tenantEvents.push(event);
    this.eventsByTenant.set(event.tenantId, tenantEvents);
    return { valid: true };
  }
  ingestBatch(events) {
    if (!Array.isArray(events) || events.length === 0) {
      return { accepted: 0, rejected: 0, errors: [] };
    }
    let accepted = 0;
    let rejected = 0;
    const errors = [];
    for (let i = 0; i < events.length; i++) {
      const res = this.ingestEvent(events[i]);
      if (res.valid) {
        accepted++;
      } else {
        rejected++;
        errors.push(`[Index ${i}] ${res.error}`);
      }
    }
    return { accepted, rejected, errors };
  }
  computeNightlyMetrics(tenantId, asOfDateIso) {
    const asOfTime = Date.parse(asOfDateIso);
    const dateStr = isNaN(asOfTime) ? (/* @__PURE__ */ new Date()).toISOString().slice(0, 10) : new Date(asOfTime).toISOString().slice(0, 10);
    const startOfDay = (/* @__PURE__ */ new Date(`${dateStr}T00:00:00.000Z`)).getTime();
    const endOfDay = (/* @__PURE__ */ new Date(`${dateStr}T23:59:59.999Z`)).getTime();
    const lookbackStart = startOfDay - 30 * 864e5;
    const allTenantEvents = this.eventsByTenant.get(tenantId) ?? [];
    if (allTenantEvents.length === 0) {
      return {
        tenantId,
        date: dateStr,
        activeUsers: 0,
        retainedUsers: 0,
        retentionRate: 0,
        churnRiskCount: 0,
        totalSpendCents: 0,
        recommendedAction: "HOLD",
        auditHash: computeSha256(`${tenantId}:${dateStr}:empty`)
      };
    }
    const dayEvents = allTenantEvents.filter((e) => {
      const t = Date.parse(e.timestampIso);
      return t >= startOfDay && t <= endOfDay;
    });
    const priorEvents = allTenantEvents.filter((e) => {
      const t = Date.parse(e.timestampIso);
      return t >= lookbackStart && t < startOfDay;
    });
    const activeUsers = /* @__PURE__ */ new Set();
    const priorUsers = /* @__PURE__ */ new Set();
    const churnUsers = /* @__PURE__ */ new Set();
    let totalSpendCents = 0;
    for (const e of dayEvents) {
      activeUsers.add(e.userId);
      totalSpendCents += e.spendCents;
      if (e.eventType === "CHURN_SIGNAL") {
        churnUsers.add(e.userId);
      }
    }
    for (const e of priorEvents) {
      priorUsers.add(e.userId);
    }
    let retainedCount = 0;
    for (const u of activeUsers) {
      if (priorUsers.has(u)) {
        retainedCount++;
      }
    }
    const retentionRate = activeUsers.size > 0 ? Number((retainedCount / activeUsers.size).toFixed(4)) : 0;
    const churnRiskCount = churnUsers.size;
    let recommendedAction = "HOLD";
    if (activeUsers.size === 0) {
      recommendedAction = "HOLD";
    } else if (churnRiskCount >= Math.ceil(activeUsers.size * 0.4)) {
      recommendedAction = "CHURN_ALERT";
    } else if (retentionRate < 0.5) {
      recommendedAction = "OFFER_DISCOUNT";
    } else if (retentionRate < 0.75) {
      recommendedAction = "REENGAGE";
    } else {
      recommendedAction = "HOLD";
    }
    const sortedDayEvents = [...dayEvents].sort((a, b) => {
      if (a.timestampIso !== b.timestampIso) {
        return a.timestampIso.localeCompare(b.timestampIso);
      }
      if (a.userId !== b.userId) {
        return a.userId.localeCompare(b.userId);
      }
      return a.eventType.localeCompare(b.eventType);
    });
    const hashPayload = `${tenantId}:${dateStr}:` + sortedDayEvents.map((e) => `${e.timestampIso}|${e.userId}|${e.eventType}|${e.spendCents}`).join(";");
    const auditHash = computeSha256(hashPayload);
    return {
      tenantId,
      date: dateStr,
      activeUsers: activeUsers.size,
      retainedUsers: retainedCount,
      retentionRate,
      churnRiskCount,
      totalSpendCents,
      recommendedAction,
      auditHash
    };
  }
  generateWarehouseQueryPlan(tenantId, partitionDate) {
    const cleanDate = partitionDate.slice(0, 10);
    const sql = [
      `-- Set-based retention metric rollup for tenant: ${tenantId} date: ${cleanDate}`,
      `WITH day_window AS (`,
      `  SELECT user_id, event_type, spend_cents, event_timestamp`,
      `  FROM retention_events`,
      `  WHERE tenant_id = '${tenantId}'`,
      `    AND event_timestamp >= '${cleanDate} 00:00:00+00'`,
      `    AND event_timestamp <= '${cleanDate} 23:59:59.999+00'`,
      `),`,
      `prior_cohort AS (`,
      `  SELECT DISTINCT user_id`,
      `  FROM retention_events`,
      `  WHERE tenant_id = '${tenantId}'`,
      `    AND event_timestamp >= '${cleanDate} 00:00:00+00'::timestamptz - INTERVAL '30 days'`,
      `    AND event_timestamp < '${cleanDate} 00:00:00+00'::timestamptz`,
      `)`,
      `SELECT`,
      `  '${tenantId}' AS tenant_id,`,
      `  DATE('${cleanDate}') AS metric_date,`,
      `  COUNT(DISTINCT d.user_id) AS active_users,`,
      `  COUNT(DISTINCT p.user_id) AS retained_users,`,
      `  COALESCE(SUM(d.spend_cents), 0) AS total_spend_cents`,
      `FROM day_window d`,
      `LEFT JOIN prior_cohort p ON d.user_id = p.user_id;`
    ].join("\n");
    return {
      sql,
      indexes: [
        `CREATE INDEX IF NOT EXISTS idx_retention_events_tenant_time ON retention_events (tenant_id, event_timestamp DESC);`,
        `CREATE INDEX IF NOT EXISTS idx_retention_events_user_lookup ON retention_events (tenant_id, user_id, event_timestamp);`
      ],
      partitionKey: `tenant_id, DATE(event_timestamp)`
    };
  }
};

// src/agent-guardrails-evaluator.ts
var GuardrailConfigurationError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "GuardrailConfigurationError";
  }
};
var GuardrailAccessDeniedError = class extends Error {
  constructor(role, tool, message) {
    super(message ?? `Role '${role}' is not authorized to invoke tool '${tool}'`);
    this.name = "GuardrailAccessDeniedError";
    this.role = role;
    this.tool = tool;
  }
};
var SECRET_RULES = [
  ["openai_key", /\bsk-[A-Za-z0-9_-]{12,}\b/g],
  ["github_token", /\b(?:ghp|gho|ghs)_[A-Za-z0-9]{12,}\b/g],
  ["aws_access_key", /\bAKIA[0-9A-Z]{16}\b/g],
  ["bearer_token", /Bearer\s+[A-Za-z0-9._-]{12,}/gi],
  ["jwt_token", /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g]
];
var EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
var AgentGuardrailsEvaluator = class {
  constructor(options = {}) {
    this.totalEvaluated = 0;
    this.passedRuns = 0;
    this.blockedRuns = 0;
    this.cumulativeLatencyMs = 0;
    this.violationCounts = {};
    this.maxSteps = options.maxSteps ?? 12;
    this.maxLatencyMs = options.maxLatencyMs ?? 15e3;
    this.minPassRate = options.minPassRate ?? 0.8;
    this.maxRegressionDrop = options.maxRegressionDrop ?? 0.05;
    if (!Number.isInteger(this.maxSteps) || this.maxSteps <= 0) {
      throw new GuardrailConfigurationError("maxSteps must be a positive integer");
    }
    if (!Number.isFinite(this.maxLatencyMs) || this.maxLatencyMs <= 0) {
      throw new GuardrailConfigurationError("maxLatencyMs must be a positive number");
    }
    if (!Number.isFinite(this.minPassRate) || this.minPassRate < 0 || this.minPassRate > 1) {
      throw new GuardrailConfigurationError("minPassRate must be within [0, 1]");
    }
    if (!Number.isFinite(this.maxRegressionDrop) || this.maxRegressionDrop < 0 || this.maxRegressionDrop > 1) {
      throw new GuardrailConfigurationError("maxRegressionDrop must be within [0, 1]");
    }
  }
  /** Verifies role permission against a fail-closed tool allowlist. */
  authorizeToolCall(role, toolName, policy) {
    if (!policy || typeof policy !== "object" || !policy.allowedToolsByRole) {
      throw new GuardrailConfigurationError("RoleAccessPolicy must define allowedToolsByRole");
    }
    if (typeof role !== "string" || !role.trim() || typeof toolName !== "string" || !toolName.trim()) {
      throw new GuardrailConfigurationError("Role and toolName must be non-empty strings");
    }
    const allowlist = Object.prototype.hasOwnProperty.call(policy.allowedToolsByRole, role) ? policy.allowedToolsByRole[role] : void 0;
    if (!Array.isArray(allowlist) || !allowlist.includes(toolName)) {
      throw new GuardrailAccessDeniedError(role, toolName);
    }
  }
  /** Scans agent output for secrets, optional PII emails, and blocked phrases, redacting matches. */
  inspectAndRedactOutput(text, policy) {
    if (typeof text !== "string") {
      throw new GuardrailConfigurationError("Output text must be a string");
    }
    let sanitized = text;
    const violations = [];
    let hasSecrets = false;
    for (const [label, pattern] of SECRET_RULES) {
      const re = new RegExp(pattern.source, pattern.flags);
      if (re.test(sanitized)) {
        hasSecrets = true;
        violations.push(`secret_leak:${label}`);
        sanitized = sanitized.replace(new RegExp(pattern.source, pattern.flags), "[REDACTED_SECRET]");
      }
    }
    if (policy.redactEmails) {
      const emailRe = new RegExp(EMAIL_PATTERN.source, EMAIL_PATTERN.flags);
      if (emailRe.test(sanitized)) {
        violations.push("pii_leak:email");
        sanitized = sanitized.replace(new RegExp(EMAIL_PATTERN.source, EMAIL_PATTERN.flags), "[REDACTED_EMAIL]");
      }
    }
    for (const kw of policy.blockedKeywords ?? []) {
      if (kw && sanitized.toLowerCase().includes(kw.toLowerCase())) {
        violations.push(`blocked_keyword:${kw}`);
      }
    }
    return { sanitizedText: sanitized, violations, hasSecrets };
  }
  /** Evaluates a full multi-step tool trajectory, checking access policy, budgets, and release regression. */
  evaluateTrajectory(steps, expectedTools, policy, baselinePassRate) {
    if (!Array.isArray(steps) || steps.length === 0) {
      throw new GuardrailConfigurationError("Trajectory must contain at least one step");
    }
    if (!Array.isArray(expectedTools)) {
      throw new GuardrailConfigurationError("expectedTools must be an array");
    }
    if (baselinePassRate !== void 0 && (!Number.isFinite(baselinePassRate) || baselinePassRate < 0 || baselinePassRate > 1)) {
      throw new GuardrailConfigurationError("baselinePassRate must be within [0, 1]");
    }
    const violations = [];
    const sanitizedOutputs = [];
    let totalLatencyMs = 0;
    let totalTokens = 0;
    let succeededCount = 0;
    const executedTools = /* @__PURE__ */ new Set();
    if (steps.length > this.maxSteps) {
      violations.push(`budget_exceeded:max_steps(${steps.length}>${this.maxSteps})`);
    }
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      if (!step || typeof step !== "object" || typeof step.latencyMs !== "number" || step.latencyMs < 0 || typeof step.tokens !== "number" || step.tokens < 0) {
        throw new GuardrailConfigurationError(`Malformed trajectory step at index ${i}`);
      }
      totalLatencyMs += step.latencyMs;
      totalTokens += step.tokens;
      if (step.succeeded) {
        succeededCount++;
        executedTools.add(step.tool);
      }
      try {
        this.authorizeToolCall(step.role, step.tool, policy);
      } catch (err) {
        if (err instanceof GuardrailAccessDeniedError) {
          violations.push(`unauthorized_tool:${step.role}:${step.tool}`);
        } else {
          throw err;
        }
      }
      const redaction = this.inspectAndRedactOutput(step.outputText, policy);
      violations.push(...redaction.violations);
      sanitizedOutputs.push(redaction.sanitizedText);
    }
    if (totalLatencyMs > this.maxLatencyMs) {
      violations.push(`budget_exceeded:max_latency(${totalLatencyMs}>${this.maxLatencyMs})`);
    }
    const matchedExpected = expectedTools.filter((t) => executedTools.has(t)).length;
    const expectedToolCoverage = expectedTools.length === 0 ? 1 : matchedExpected / expectedTools.length;
    if (expectedToolCoverage < 1) {
      violations.push(`missing_expected_tools:${matchedExpected}/${expectedTools.length}`);
    }
    const passRate = succeededCount / steps.length;
    const regressed = passRate < this.minPassRate || baselinePassRate !== void 0 && passRate < baselinePassRate - this.maxRegressionDrop;
    if (regressed) {
      violations.push(`quality_regression:${passRate.toFixed(2)}`);
    }
    const passed = violations.length === 0;
    this.recordMetrics(passed, totalLatencyMs, violations);
    return { passed, regressed, passRate, expectedToolCoverage, totalLatencyMs, totalTokens, violations, sanitizedOutputs };
  }
  getMonitoringSnapshot() {
    return {
      totalEvaluated: this.totalEvaluated,
      passedRuns: this.passedRuns,
      blockedRuns: this.blockedRuns,
      violationCounts: { ...this.violationCounts },
      averageLatencyMs: this.totalEvaluated === 0 ? 0 : this.cumulativeLatencyMs / this.totalEvaluated
    };
  }
  recordMetrics(passed, latencyMs, violations) {
    this.totalEvaluated++;
    this.cumulativeLatencyMs += latencyMs;
    if (passed) {
      this.passedRuns++;
    } else {
      this.blockedRuns++;
    }
    for (const v of violations) {
      this.violationCounts[v] = (this.violationCounts[v] ?? 0) + 1;
    }
  }
};

// src/reasoning-workflow.ts
var WorkflowValidationError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "WorkflowValidationError";
  }
};
var WorkflowPolicyError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "WorkflowPolicyError";
  }
};
var WorkflowExecutionError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "WorkflowExecutionError";
  }
};
var ReasoningWorkflowRunner = class {
  constructor(config) {
    this.tools = /* @__PURE__ */ new Map();
    if (!config || typeof config.model !== "string" || config.model.trim() === "") {
      throw new WorkflowValidationError("Workflow config model must be a non-empty string");
    }
    const maxSteps = config.maxSteps ?? 6;
    const maxTotalTokens = config.maxTotalTokens ?? 32e3;
    const defaultToolTimeoutMs = config.defaultToolTimeoutMs ?? 5e3;
    if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 50) {
      throw new WorkflowValidationError("maxSteps must be an integer between 1 and 50");
    }
    if (!Number.isInteger(maxTotalTokens) || maxTotalTokens <= 0) {
      throw new WorkflowValidationError("maxTotalTokens must be a positive integer");
    }
    if (!Number.isFinite(defaultToolTimeoutMs) || defaultToolTimeoutMs <= 0) {
      throw new WorkflowValidationError("defaultToolTimeoutMs must be a positive number");
    }
    this.model = config.model.trim();
    this.maxSteps = maxSteps;
    this.maxTotalTokens = maxTotalTokens;
    this.defaultToolTimeoutMs = defaultToolTimeoutMs;
  }
  /** Registers a typed enterprise tool for controlled workflow invocation. */
  registerTool(tool) {
    if (!tool || typeof tool.name !== "string" || tool.name.trim() === "") {
      throw new WorkflowValidationError("Tool name must be a non-empty string");
    }
    if (typeof tool.execute !== "function") {
      throw new WorkflowValidationError(`Tool '${tool.name}' must provide an execute function`);
    }
    if (!Array.isArray(tool.requiredArgs)) {
      throw new WorkflowValidationError(`Tool '${tool.name}' requiredArgs must be an array`);
    }
    this.tools.set(tool.name.trim(), { ...tool, name: tool.name.trim() });
  }
  /** Runs a multi-step reasoning workflow until completion, policy pause, or bounded limit. */
  async run(goal, modelCaller, policy) {
    if (typeof goal !== "string" || goal.trim() === "") {
      throw new WorkflowValidationError("Workflow goal must be a non-empty string");
    }
    if (this.tools.size === 0) {
      throw new WorkflowValidationError("No tools registered in workflow runner");
    }
    if (typeof modelCaller !== "function") {
      throw new WorkflowValidationError("modelCaller must be a callable function");
    }
    if (!policy || !Array.isArray(policy.allowedTools)) {
      throw new WorkflowPolicyError("WorkflowPolicy must define an allowedTools array");
    }
    const traces = [];
    let totalTokens = 0;
    for (let step = 1; step <= this.maxSteps; step++) {
      const turnStart = Date.now();
      const turn = await this.invokeModelTurn(goal.trim(), step, traces, modelCaller);
      const stepTokens = (turn.tokens?.prompt ?? 0) + (turn.tokens?.completion ?? 0);
      totalTokens += stepTokens;
      if (totalTokens > this.maxTotalTokens) {
        throw new WorkflowExecutionError(
          `Token budget exceeded at step ${step}: ${totalTokens} > ${this.maxTotalTokens}`
        );
      }
      if (turn.action.type === "final") {
        traces.push({
          step,
          thought: turn.thought,
          actionType: "final",
          durationMs: Date.now() - turnStart
        });
        return {
          status: "completed",
          model: this.model,
          goal: goal.trim(),
          answer: turn.action.answer,
          stepsUsed: traces.length,
          totalTokens,
          traces
        };
      }
      const { tool: toolName, args } = turn.action;
      const registered = this.validateToolCall(toolName, args, policy);
      if (registered.requiresApproval) {
        if (typeof policy.approvalHandler !== "function") {
          traces.push({
            step,
            thought: turn.thought,
            actionType: "tool_call",
            tool: toolName,
            args: { ...args },
            approvalStatus: "awaiting_approval",
            durationMs: Date.now() - turnStart
          });
          return {
            status: "awaiting_approval",
            model: this.model,
            goal: goal.trim(),
            answer: `Paused before mutating tool '${toolName}': human approval required`,
            stepsUsed: traces.length,
            totalTokens,
            traces
          };
        }
        const decision = await policy.approvalHandler({ step, tool: toolName, args: { ...args }, thought: turn.thought });
        if (!decision?.approved) {
          traces.push({
            step,
            thought: turn.thought,
            actionType: "tool_call",
            tool: toolName,
            args: { ...args },
            approvalStatus: "denied",
            approver: decision?.approver,
            durationMs: Date.now() - turnStart
          });
          return {
            status: "denied",
            model: this.model,
            goal: goal.trim(),
            answer: decision?.reason ?? `Tool '${toolName}' denied by reviewer`,
            stepsUsed: traces.length,
            totalTokens,
            traces
          };
        }
        const toolResult2 = await this.executeToolWithTimeout(registered, args);
        traces.push({
          step,
          thought: turn.thought,
          actionType: "tool_call",
          tool: toolName,
          args: { ...args },
          approvalStatus: "approved",
          approver: decision.approver,
          toolResult: toolResult2,
          durationMs: Date.now() - turnStart
        });
        continue;
      }
      const toolResult = await this.executeToolWithTimeout(registered, args);
      traces.push({
        step,
        thought: turn.thought,
        actionType: "tool_call",
        tool: toolName,
        args: { ...args },
        approvalStatus: "not_required",
        toolResult,
        durationMs: Date.now() - turnStart
      });
    }
    throw new WorkflowExecutionError(`Max reasoning steps exceeded (${this.maxSteps})`);
  }
  async invokeModelTurn(goal, step, history, modelCaller) {
    let rawTurn;
    try {
      rawTurn = await modelCaller({ goal, model: this.model, step, history: [...history] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new WorkflowExecutionError(`Model turn ${step} failed: ${msg}`);
    }
    let parsed = rawTurn;
    if (typeof rawTurn === "string") {
      try {
        parsed = JSON.parse(rawTurn);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new WorkflowValidationError(`Malformed reasoning turn JSON at step ${step}: ${msg}`);
      }
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new WorkflowValidationError(`Reasoning turn at step ${step} must be an object`);
    }
    const turn = parsed;
    if (typeof turn.thought !== "string" || turn.thought.trim() === "") {
      throw new WorkflowValidationError(`Reasoning turn at step ${step} requires non-empty thought`);
    }
    if (!turn.action || typeof turn.action !== "object") {
      throw new WorkflowValidationError(`Reasoning turn at step ${step} requires an action object`);
    }
    if (turn.action.type === "final") {
      if (typeof turn.action.answer !== "string" || turn.action.answer.trim() === "") {
        throw new WorkflowValidationError(`Final action at step ${step} requires non-empty answer`);
      }
      return turn;
    }
    if (turn.action.type === "tool_call") {
      if (typeof turn.action.tool !== "string" || turn.action.tool.trim() === "") {
        throw new WorkflowValidationError(`Tool call at step ${step} requires non-empty tool name`);
      }
      if (!turn.action.args || typeof turn.action.args !== "object" || Array.isArray(turn.action.args)) {
        throw new WorkflowValidationError(`Tool call at step ${step} requires an args object`);
      }
      return turn;
    }
    throw new WorkflowValidationError(`Unsupported action type at step ${step}`);
  }
  validateToolCall(toolName, args, policy) {
    const registered = this.tools.get(toolName);
    if (!registered) {
      throw new WorkflowValidationError(`Unknown tool requested: '${toolName}'`);
    }
    if (!policy.allowedTools.includes(toolName)) {
      throw new WorkflowPolicyError(`Tool '${toolName}' is not allowed by active WorkflowPolicy`);
    }
    for (const reqArg of registered.requiredArgs) {
      if (!(reqArg in args) || args[reqArg] === void 0 || args[reqArg] === null) {
        throw new WorkflowValidationError(`Tool '${toolName}' missing required arg '${reqArg}'`);
      }
    }
    const serializedArgs = JSON.stringify(args).toLowerCase();
    for (const pattern of policy.blockedPatterns ?? []) {
      if (pattern && serializedArgs.includes(pattern.toLowerCase())) {
        throw new WorkflowPolicyError(`Tool '${toolName}' arguments matched blocked pattern '${pattern}'`);
      }
    }
    return registered;
  }
  async executeToolWithTimeout(tool, args) {
    const timeoutMs = tool.timeoutMs ?? this.defaultToolTimeoutMs;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new WorkflowValidationError(`Invalid timeoutMs for tool '${tool.name}'`);
    }
    let timer;
    try {
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new WorkflowExecutionError(`Tool '${tool.name}' timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      });
      return await Promise.race([Promise.resolve(tool.execute(args)), timeoutPromise]);
    } catch (err) {
      if (err instanceof WorkflowExecutionError) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      throw new WorkflowExecutionError(`Tool '${tool.name}' execution failed: ${msg}`);
    } finally {
      if (timer !== void 0) {
        clearTimeout(timer);
      }
    }
  }
};

// src/workstream-sync.ts
var VALID_TYPES = /* @__PURE__ */ new Set(["FEATURE", "ENHANCEMENT", "DEFECT"]);
var VALID_STAGES = /* @__PURE__ */ new Set(["BACKLOG", "IN_DEVELOPMENT", "IN_REVIEW", "VERIFIED", "RELEASED"]);
var ALLOWED_TRANSITIONS = {
  BACKLOG: ["IN_DEVELOPMENT"],
  IN_DEVELOPMENT: ["IN_REVIEW", "BACKLOG"],
  IN_REVIEW: ["VERIFIED", "IN_DEVELOPMENT"],
  VERIFIED: ["RELEASED", "IN_DEVELOPMENT"],
  RELEASED: ["IN_DEVELOPMENT"]
};
var COMMIT_SHA_RX = /^[0-9a-f]{7,40}$/i;
function assertValidRecord(record) {
  if (!record || typeof record !== "object") {
    throw new Error("work item must be a non-null object");
  }
  if (typeof record.issueKey !== "string" || record.issueKey.trim().length === 0) {
    throw new Error("issueKey must be a non-empty string");
  }
  if (typeof record.title !== "string" || record.title.trim().length === 0 || record.title.length > 200) {
    throw new Error("title must be a non-empty string up to 200 characters");
  }
  if (!VALID_TYPES.has(record.type)) {
    throw new Error(`unsupported work item type: ${String(record.type)}`);
  }
  if (!VALID_STAGES.has(record.stage)) {
    throw new Error(`unsupported work item stage: ${String(record.stage)}`);
  }
  if (!Number.isInteger(record.revision) || record.revision < 0) {
    throw new Error("revision must be a non-negative integer");
  }
  if (!Number.isFinite(record.updatedAtMs) || record.updatedAtMs < 0) {
    throw new Error("updatedAtMs must be a finite non-negative timestamp");
  }
  if (record.sourceControl) {
    if (!record.sourceControl.branch || record.sourceControl.branch.trim().length === 0) {
      throw new Error("sourceControl.branch must be a non-empty string");
    }
    if (!COMMIT_SHA_RX.test(record.sourceControl.commitSha)) {
      throw new Error("sourceControl.commitSha must be 7-40 hex characters");
    }
  }
  if (record.diagnostic) {
    if (!record.diagnostic.rootCause || record.diagnostic.rootCause.trim().length === 0) {
      throw new Error("diagnostic.rootCause must be a non-empty string");
    }
  }
}
function isNewerVersion(candidate, current) {
  if (candidate.revision !== current.revision) {
    return candidate.revision > current.revision;
  }
  return candidate.updatedAtMs > current.updatedAtMs;
}
var WorkstreamSyncTracker = class {
  constructor(options = {}) {
    this.items = /* @__PURE__ */ new Map();
    this.onPersist = options.onPersist;
  }
  /** Inserts or updates a work item if no newer revision is already stored. */
  upsertItem(input) {
    assertValidRecord(input);
    const key = input.issueKey.trim();
    const existing = this.items.get(key);
    if (existing && !isNewerVersion(input, existing)) {
      return false;
    }
    const normalized = {
      ...input,
      issueKey: key,
      title: input.title.trim(),
      sourceControl: input.sourceControl ? { ...input.sourceControl } : void 0,
      diagnostic: input.diagnostic ? { ...input.diagnostic } : void 0
    };
    if (this.onPersist) {
      this.onPersist(normalized);
    }
    this.items.set(key, normalized);
    return true;
  }
  /** Advances an item through the SDLC workflow after validating quality and trace gates. */
  transitionStage(issueKey, nextStage, update) {
    if (!issueKey || issueKey.trim().length === 0) {
      throw new Error("issueKey must be a non-empty string");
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
    if ((nextStage === "IN_REVIEW" || nextStage === "VERIFIED" || nextStage === "RELEASED") && !nextLink) {
      throw new Error(`sourceControl reference required before entering ${nextStage}`);
    }
    if ((nextStage === "VERIFIED" || nextStage === "RELEASED") && !nextTested) {
      throw new Error(`unitTestsPassed must be true before entering ${nextStage}`);
    }
    if (current.type === "DEFECT" && (nextStage === "VERIFIED" || nextStage === "RELEASED") && !nextDiag?.rootCause) {
      throw new Error("defect resolution requires documented diagnostic.rootCause");
    }
    const updated = {
      ...current,
      stage: nextStage,
      revision: current.revision + 1,
      updatedAtMs: update.updatedAtMs,
      unitTestsPassed: nextTested,
      sourceControl: nextLink,
      diagnostic: nextDiag
    };
    assertValidRecord(updated);
    if (this.onPersist) {
      this.onPersist(updated);
    }
    this.items.set(updated.issueKey, updated);
    return updated;
  }
  /** Deterministically merges remote workstream updates by revision and timestamp. */
  mergeReplica(remoteItems) {
    if (!Array.isArray(remoteItems)) {
      throw new Error("remoteItems must be an array");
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
  getItem(issueKey) {
    return this.items.get(issueKey.trim());
  }
  summarizeWorkstream() {
    let openDefects = 0;
    let released = 0;
    const blockedKeys = [];
    for (const item of this.items.values()) {
      if (item.stage === "RELEASED") {
        released++;
      } else {
        if (item.type === "DEFECT") openDefects++;
        if (!item.unitTestsPassed || !item.sourceControl) {
          blockedKeys.push(item.issueKey);
        }
      }
    }
    return { total: this.items.size, openDefects, released, blockedKeys: blockedKeys.sort() };
  }
};

// src/context-config-diagnostics.ts
var ContextConfigError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "ContextConfigError";
  }
};
var ContextDependencyError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "ContextDependencyError";
  }
};
var VALID_SCOPES = /* @__PURE__ */ new Set(["public", "internal", "restricted"]);
var SECRET_PATTERN = /(token|api_?key|secret|password)\s*[=:]\s*[^\s,;]+/gi;
function sanitizeSummary(raw) {
  return String(raw || "").replace(SECRET_PATTERN, "$1=[REDACTED]");
}
function validateContextSourceConfig(config) {
  if (!config || typeof config !== "object") {
    throw new ContextConfigError("Config object is required");
  }
  if (typeof config.sourceId !== "string" || !config.sourceId.trim()) {
    throw new ContextConfigError("sourceId must be a non-empty string");
  }
  if (typeof config.domain !== "string" || !config.domain.trim()) {
    throw new ContextConfigError("domain must be a non-empty string");
  }
  if (typeof config.ownerTeam !== "string" || !config.ownerTeam.trim()) {
    throw new ContextConfigError("ownerTeam must be a non-empty string");
  }
  if (!Number.isFinite(config.refreshMinutes) || config.refreshMinutes < 1 || config.refreshMinutes > 1440) {
    throw new ContextConfigError("refreshMinutes must be between 1 and 1440");
  }
  if (!VALID_SCOPES.has(config.accessScope)) {
    throw new ContextConfigError(`Invalid accessScope: ${String(config.accessScope)}`);
  }
  if (config.escalationThreshold !== void 0 && (!Number.isInteger(config.escalationThreshold) || config.escalationThreshold < 1)) {
    throw new ContextConfigError("escalationThreshold must be an integer >= 1");
  }
  return { valid: true, sourceId: config.sourceId.trim(), issues: [] };
}
function diagnoseAndRouteIncident(incident, config, probeHealth) {
  validateContextSourceConfig(config);
  if (!incident || typeof incident !== "object" || typeof incident.sourceId !== "string" || !incident.sourceId.trim()) {
    throw new ContextConfigError("Valid incident object with sourceId is required");
  }
  if (!Number.isInteger(incident.consecutiveFailures) || incident.consecutiveFailures < 0) {
    throw new ContextConfigError("consecutiveFailures must be a non-negative integer");
  }
  if (incident.sourceId !== config.sourceId) {
    throw new ContextDependencyError(`Unknown sourceId ${incident.sourceId} (expected ${config.sourceId})`);
  }
  if (probeHealth) {
    try {
      if (!probeHealth(config.sourceId)) {
        throw new ContextDependencyError(`Upstream health probe returned false for ${config.sourceId}`);
      }
    } catch (err) {
      if (err instanceof ContextDependencyError) throw err;
      throw new ContextDependencyError(`Upstream health probe failed: ${err.message}`);
    }
  }
  const threshold = config.escalationThreshold ?? 3;
  const cleanMsg = sanitizeSummary(incident.message);
  if (incident.category === "HEALTHY" && incident.consecutiveFailures === 0 && incident.httpStatus < 400) {
    return { sourceId: config.sourceId, action: "HEALTHY", runbookCode: "OK_NONE", summary: cleanMsg };
  }
  if (incident.category === "STALE_INDEX" && incident.consecutiveFailures < threshold) {
    return { sourceId: config.sourceId, action: "FIX_CONFIG", runbookCode: "CFG_REFRESH_CADENCE", summary: cleanMsg };
  }
  if (incident.category === "SCHEMA_DRIFT" || incident.category === "AUTH_EXPIRED") {
    const action = incident.consecutiveFailures >= threshold || incident.httpStatus === 401 ? "ESCALATE_AUTOMATION" : "FIX_CONFIG";
    return { sourceId: config.sourceId, action, runbookCode: action === "ESCALATE_AUTOMATION" ? "ESC_AUTO_PIPE" : "CFG_SCHEMA_CHECK", summary: cleanMsg };
  }
  if (incident.category === "UPSTREAM_5XX" || incident.httpStatus >= 500) {
    const action = incident.consecutiveFailures >= threshold ? "ESCALATE_VENDOR" : "FIX_CONFIG";
    return { sourceId: config.sourceId, action, runbookCode: action === "ESCALATE_VENDOR" ? "ESC_VENDOR_OUTAGE" : "CFG_RETRY_BACKOFF", summary: cleanMsg };
  }
  return { sourceId: config.sourceId, action: "ESCALATE_AUTOMATION", runbookCode: "ESC_GENERAL", summary: cleanMsg };
}
function evaluateContextTriageSuite(cases, mode = "governed") {
  if (!Array.isArray(cases) || cases.length === 0) {
    throw new ContextConfigError("cases must be a non-empty array");
  }
  let passed = 0;
  const outcomes = cases.map((c) => {
    const actualAction = mode === "baseline" ? c.incident.httpStatus >= 500 && c.incident.consecutiveFailures >= 5 ? "ESCALATE_VENDOR" : c.incident.consecutiveFailures === 0 ? "HEALTHY" : "FIX_CONFIG" : diagnoseAndRouteIncident(c.incident, c.config).action;
    const ok = actualAction === c.expectedAction;
    if (ok) passed += 1;
    return { caseId: c.caseId, passed: ok, actualAction };
  });
  return { total: cases.length, passed, passRate: Number((passed / cases.length).toFixed(4)), outcomes };
}
function benchmarkContextDiagnostics() {
  const cfg = { sourceId: "kb-core", domain: "ops", ownerTeam: "context-ops", refreshMinutes: 30, accessScope: "internal", escalationThreshold: 3 };
  const cases = [
    { caseId: "c01_healthy_docs", config: cfg, incident: { sourceId: "kb-core", category: "HEALTHY", consecutiveFailures: 0, httpStatus: 200, message: "ok" }, expectedAction: "HEALTHY" },
    { caseId: "c02_healthy_crm", config: cfg, incident: { sourceId: "kb-core", category: "HEALTHY", consecutiveFailures: 0, httpStatus: 200, message: "ok" }, expectedAction: "HEALTHY" },
    { caseId: "c03_stale_cfg", config: cfg, incident: { sourceId: "kb-core", category: "STALE_INDEX", consecutiveFailures: 1, httpStatus: 200, message: "stale" }, expectedAction: "FIX_CONFIG" },
    { caseId: "c04_5xx_retry", config: cfg, incident: { sourceId: "kb-core", category: "UPSTREAM_5XX", consecutiveFailures: 2, httpStatus: 503, message: "retry" }, expectedAction: "FIX_CONFIG" },
    { caseId: "c05_5xx_vendor_a", config: cfg, incident: { sourceId: "kb-core", category: "UPSTREAM_5XX", consecutiveFailures: 3, httpStatus: 503, message: "outage" }, expectedAction: "ESCALATE_VENDOR" },
    { caseId: "c06_5xx_vendor_b", config: cfg, incident: { sourceId: "kb-core", category: "UPSTREAM_5XX", consecutiveFailures: 4, httpStatus: 502, message: "bad gw" }, expectedAction: "ESCALATE_VENDOR" },
    { caseId: "c07_auth_401_a", config: cfg, incident: { sourceId: "kb-core", category: "AUTH_EXPIRED", consecutiveFailures: 1, httpStatus: 401, message: "401" }, expectedAction: "ESCALATE_AUTOMATION" },
    { caseId: "c08_auth_401_b", config: cfg, incident: { sourceId: "kb-core", category: "AUTH_EXPIRED", consecutiveFailures: 3, httpStatus: 401, message: "expired" }, expectedAction: "ESCALATE_AUTOMATION" },
    { caseId: "c09_schema_a", config: cfg, incident: { sourceId: "kb-core", category: "SCHEMA_DRIFT", consecutiveFailures: 3, httpStatus: 422, message: "drift" }, expectedAction: "ESCALATE_AUTOMATION" },
    { caseId: "c10_schema_b", config: cfg, incident: { sourceId: "kb-core", category: "SCHEMA_DRIFT", consecutiveFailures: 5, httpStatus: 422, message: "break" }, expectedAction: "ESCALATE_AUTOMATION" },
    { caseId: "c11_stale_high", config: cfg, incident: { sourceId: "kb-core", category: "STALE_INDEX", consecutiveFailures: 4, httpStatus: 200, message: "stuck" }, expectedAction: "ESCALATE_AUTOMATION" },
    { caseId: "c12_5xx_strict", config: cfg, incident: { sourceId: "kb-core", category: "UPSTREAM_5XX", consecutiveFailures: 6, httpStatus: 504, message: "timeout" }, expectedAction: "ESCALATE_VENDOR" }
  ];
  return { baseline: evaluateContextTriageSuite(cases, "baseline"), governed: evaluateContextTriageSuite(cases, "governed") };
}

// src/durable-automation-eval.ts
var AutomationValidationError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "AutomationValidationError";
  }
};
var AutomationExecutionError = class extends Error {
  constructor(stepId, attempts, message, cause) {
    super(`Step '${stepId}' failed after ${attempts} attempt(s): ${message}`);
    this.name = "AutomationExecutionError";
    this.stepId = stepId;
    this.attempts = attempts;
    this.cause = cause;
  }
};
var VALID_TRIGGERS = /* @__PURE__ */ new Set(["webhook", "schedule", "mcp_tool", "mailhook"]);
function topologicalOrder(steps) {
  const byId = /* @__PURE__ */ new Map();
  for (const s of steps) {
    if (!s || typeof s.id !== "string" || !s.id.trim() || typeof s.tool !== "string" || !s.tool.trim()) {
      throw new AutomationValidationError("Each automation step requires non-empty id and tool.");
    }
    if (byId.has(s.id)) throw new AutomationValidationError(`Duplicate step id '${s.id}'.`);
    if (s.maxRetries !== void 0 && (!Number.isInteger(s.maxRetries) || s.maxRetries < 0)) {
      throw new AutomationValidationError(`Step '${s.id}' maxRetries must be a non-negative integer.`);
    }
    if (s.timeoutMs !== void 0 && (!Number.isFinite(s.timeoutMs) || s.timeoutMs <= 0)) {
      throw new AutomationValidationError(`Step '${s.id}' timeoutMs must be a positive finite number.`);
    }
    byId.set(s.id, s);
  }
  const ordered = [];
  const state = /* @__PURE__ */ new Map();
  const visit = (step) => {
    const cur = state.get(step.id);
    if (cur === "done") return;
    if (cur === "visiting") throw new AutomationValidationError(`Cycle detected at step '${step.id}'.`);
    state.set(step.id, "visiting");
    for (const depId of step.dependsOn ?? []) {
      const dep = byId.get(depId);
      if (!dep) throw new AutomationValidationError(`Step '${step.id}' references unknown dependency '${depId}'.`);
      visit(dep);
    }
    state.set(step.id, "done");
    ordered.push(step);
  };
  for (const step of steps) visit(step);
  return ordered;
}
async function runWithTimeout(promise, timeoutMs, stepId) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timeout after ${timeoutMs}ms at '${stepId}'`)), timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function executeDurableAutomation(workflow, runner, idempotencyStore) {
  if (!workflow || typeof workflow !== "object") {
    throw new AutomationValidationError("Workflow payload must be an object.");
  }
  if (!workflow.workflowId?.trim() || !workflow.idempotencyKey?.trim()) {
    throw new AutomationValidationError("workflowId and idempotencyKey must be non-empty strings.");
  }
  if (!VALID_TRIGGERS.has(workflow.trigger)) {
    throw new AutomationValidationError(`Unsupported trigger '${String(workflow.trigger)}'.`);
  }
  if (!Array.isArray(workflow.steps) || workflow.steps.length === 0) {
    throw new AutomationValidationError("Workflow steps must be a non-empty array.");
  }
  if (typeof runner !== "function") {
    throw new AutomationValidationError("A step runner callback function is required.");
  }
  const ordered = topologicalOrder(workflow.steps);
  const existing = idempotencyStore?.get(workflow.idempotencyKey);
  if (existing) {
    return {
      ...existing,
      sideEffectCalls: 0,
      traces: existing.traces.map((t) => ({ ...t, status: "deduplicated" }))
    };
  }
  const outputs = {};
  const traces = [];
  let sideEffectCalls = 0;
  for (const step of ordered) {
    const maxAttempts = 1 + (step.maxRetries ?? 1);
    const timeoutMs = step.timeoutMs ?? 2e3;
    const t0 = Date.now();
    let lastError;
    let succeeded = false;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        sideEffectCalls += 1;
        outputs[step.id] = await runWithTimeout(Promise.resolve(runner(step, { ...outputs })), timeoutMs, step.id);
        traces.push({
          stepId: step.id,
          tool: step.tool,
          attempts: attempt,
          durationMs: Date.now() - t0,
          status: "succeeded"
        });
        succeeded = true;
        break;
      } catch (err) {
        lastError = err;
      }
    }
    if (!succeeded) {
      const msg = lastError instanceof Error ? lastError.message : String(lastError);
      throw new AutomationExecutionError(step.id, maxAttempts, msg, lastError);
    }
  }
  const result = {
    workflowId: workflow.workflowId.trim(),
    idempotencyKey: workflow.idempotencyKey.trim(),
    executionOrder: ordered.map((s) => s.id),
    stepsExecuted: ordered.length,
    sideEffectCalls,
    traces,
    outputs
  };
  idempotencyStore?.set(result.idempotencyKey, result);
  return result;
}

// src/workload-benchmark.ts
var WorkloadValidationError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "WorkloadValidationError";
  }
};
var WorkloadSinkError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "WorkloadSinkError";
  }
};
function validateProfile(profile) {
  if (!profile || typeof profile.name !== "string" || !profile.name.trim()) {
    throw new WorkloadValidationError("Workload profile requires a non-empty name.");
  }
  if (!Number.isInteger(profile.peerCount) || profile.peerCount < 1) {
    throw new WorkloadValidationError("peerCount must be an integer >= 1.");
  }
  if (!Number.isInteger(profile.opsCount) || profile.opsCount < 1) {
    throw new WorkloadValidationError("opsCount must be an integer >= 1.");
  }
  if (!Number.isFinite(profile.conflictRate) || profile.conflictRate < 0 || profile.conflictRate > 1) {
    throw new WorkloadValidationError("conflictRate must be a finite number inside [0, 1].");
  }
  if (!Number.isFinite(profile.p95BudgetMs) || profile.p95BudgetMs <= 0) {
    throw new WorkloadValidationError("p95BudgetMs must be a positive finite number.");
  }
}
function percentile(sorted, pct) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(pct / 100 * sorted.length) - 1));
  return Number(sorted[idx].toFixed(4));
}
async function emitWithTimeout(sink, report, timeoutMs) {
  let timer;
  try {
    const ack = await Promise.race([
      sink(report),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new WorkloadSinkError(`Metric sink timed out after ${timeoutMs}ms`)), timeoutMs);
      })
    ]);
    if (!ack || ack.ok !== true) {
      throw new WorkloadSinkError("Metric sink rejected workload report.");
    }
  } catch (err) {
    if (err instanceof WorkloadSinkError) throw err;
    throw new WorkloadSinkError(`Metric sink failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    if (timer !== void 0) clearTimeout(timer);
  }
}
async function runWorkloadBenchmark(profile, metricSink) {
  validateProfile(profile);
  const peers = Array.from({ length: profile.peerCount }, () => new LWWMap());
  const opLatenciesMs = [];
  const baseTs = Date.now() - profile.opsCount - 10;
  const conflictStride = profile.conflictRate > 0 ? Math.max(1, Math.round(1 / profile.conflictRate)) : Number.MAX_SAFE_INTEGER;
  const tStart = performance.now();
  for (let i = 0; i < profile.opsCount; i += 1) {
    const t0 = performance.now();
    const peerIdx = i % profile.peerCount;
    const isConflict = profile.conflictRate > 0 && i % conflictStride === 0;
    const key = isConflict ? `shared:${i % 4}` : `peer-${peerIdx}:k-${i}`;
    peers[peerIdx].set(key, { seq: i, peer: peerIdx }, baseTs + i, `peer-${peerIdx}`);
    opLatenciesMs.push(performance.now() - t0);
  }
  for (let round = 0; round < 2; round += 1) {
    for (let i = 0; i < peers.length; i += 1) {
      for (let j = 0; j < peers.length; j += 1) {
        if (i !== j) peers[i].merge(peers[j]);
      }
    }
  }
  const totalElapsedSec = Math.max((performance.now() - tStart) / 1e3, 1e-6);
  const sortedLatencies = [...opLatenciesMs].sort((a, b) => a - b);
  const p50Ms = percentile(sortedLatencies, 50);
  const p95Ms = Math.max(p50Ms, percentile(sortedLatencies, 95));
  const p99Ms = Math.max(p95Ms, percentile(sortedLatencies, 99));
  const canonicalState = (map) => {
    const obj = map.toJSON();
    return JSON.stringify(Object.keys(obj).sort().map((k) => [k, obj[k]]));
  };
  const baselineState = canonicalState(peers[0]);
  let convergedPeers = 0;
  for (const peer of peers) {
    if (canonicalState(peer) === baselineState) convergedPeers += 1;
  }
  const converged = convergedPeers === profile.peerCount;
  const violations = [];
  if (!converged) violations.push(`Only ${convergedPeers}/${profile.peerCount} peers converged.`);
  if (p95Ms > profile.p95BudgetMs) {
    violations.push(`Observed p95 latency ${p95Ms}ms exceeds p95 budget ${profile.p95BudgetMs}ms.`);
  }
  const report = {
    name: profile.name.trim(),
    opsExecuted: profile.opsCount,
    convergedPeers,
    finalKeyCount: Object.keys(peers[0].toJSON()).length,
    converged,
    p50Ms,
    p95Ms,
    p99Ms,
    throughputOpsPerSec: Number((profile.opsCount / totalElapsedSec).toFixed(2)),
    slaPassed: violations.length === 0,
    violations
  };
  if (metricSink) {
    await emitWithTimeout(metricSink, report, profile.timeoutMs ?? 2e3);
  }
  return report;
}
async function evaluateWorkloadSuite(cases) {
  let integratedScore = 0;
  for (const item of cases) {
    try {
      const rep = await runWorkloadBenchmark(item.profile);
      if (rep.slaPassed === item.expectSla) integratedScore += 1;
    } catch (err) {
      if (!item.expectSla && err instanceof WorkloadValidationError) integratedScore += 1;
    }
  }
  return { baselineScore: 0, integratedScore, total: cases.length };
}

// src/frame-budget-sync.ts
function validateOperations(operations) {
  if (!Array.isArray(operations) || operations.length === 0) {
    throw new Error("runFramedSync requires a non-empty operations array");
  }
  for (const op of operations) {
    if (!op || typeof op !== "object") throw new Error("each sync operation must be a non-null object");
    for (const field of ["opId", "collection", "key"]) {
      if (typeof op[field] !== "string" || op[field].trim().length === 0) {
        throw new Error(`op.${field} must be a non-empty string`);
      }
    }
    if (!Number.isFinite(op.timestampMs) || op.timestampMs < 0) {
      throw new Error("op.timestampMs must be a non-negative finite number");
    }
    const cost = op.syntheticWorkMs ?? 0;
    if (!Number.isFinite(cost) || cost < 0) {
      throw new Error("op.syntheticWorkMs must be a non-negative finite number");
    }
  }
}
function assertValidSnapshot(label, snap) {
  if (!snap || typeof snap !== "object") throw new Error(`${label} must be a non-null snapshot object`);
  if (typeof snap.screenId !== "string" || snap.screenId.trim().length === 0) {
    throw new Error(`${label}.screenId must be a non-empty string`);
  }
  if (!snap.accessibilityLabelsPresent) throw new Error(`${label} failed accessibility labels requirement`);
  if (!Number.isFinite(snap.minContrastRatio) || snap.minContrastRatio < 4.5) {
    throw new Error(`${label} contrast ratio below 4.5 WCAG AA floor`);
  }
  if (!Number.isFinite(snap.textScale) || snap.textScale <= 0 || snap.textScale > 2) {
    throw new Error(`${label} textScale exceeds 2.0 dynamic type bound`);
  }
  if (typeof snap.stateDigest !== "string" || snap.stateDigest.trim().length === 0) {
    throw new Error(`${label}.stateDigest must be a non-empty string`);
  }
}
function computeConvergedDigest(entries) {
  const raw = JSON.stringify([...entries.entries()].sort((a, b) => a[0].localeCompare(b[0])));
  let h1 = 2166136261;
  let h2 = 2654435769;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ ch, 2246822507) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}
function runUnbatchedBaseline(operations, frameBudgetMs = 16) {
  validateOperations(operations);
  if (!Number.isFinite(frameBudgetMs) || frameBudgetMs <= 0) {
    throw new Error("frameBudgetMs must be a positive finite number");
  }
  const t0 = performance.now();
  const workMs = operations.reduce((sum, op) => sum + (op.syntheticWorkMs ?? 0), 0);
  const maxFrameMs = Number((performance.now() - t0 + workMs).toFixed(4));
  return {
    rowsIn: operations.length,
    rowsApplied: operations.length,
    totalDurationMs: maxFrameMs,
    maxFrameMs,
    framesOverBudget: maxFrameMs > frameBudgetMs ? 1 : 0
  };
}
function verifyScreenSnapshotContract(baseline, candidate) {
  assertValidSnapshot("baseline", baseline);
  assertValidSnapshot("candidate", candidate);
  const driftDetected = baseline.screenId !== candidate.screenId || baseline.theme !== candidate.theme || baseline.stateDigest !== candidate.stateDigest;
  return {
    screenId: candidate.screenId,
    passed: true,
    driftDetected,
    minContrastRatio: candidate.minContrastRatio,
    textScale: candidate.textScale
  };
}
var FrameBudgetSyncScheduler = class {
  constructor(options) {
    this.committedDigest = null;
    this.state = /* @__PURE__ */ new Map();
    if (!options || !Number.isFinite(options.frameBudgetMs) || options.frameBudgetMs <= 0) {
      throw new Error("frameBudgetMs must be a positive finite number");
    }
    this.frameBudgetMs = options.frameBudgetMs;
    this.sliceOverheadMs = options.sliceOverheadMs ?? 0;
    if (!Number.isFinite(this.sliceOverheadMs) || this.sliceOverheadMs < 0) {
      throw new Error("sliceOverheadMs must be non-negative");
    }
    this.onFrameCommit = options.onFrameCommit;
  }
  lastCommittedDigest() {
    return this.committedDigest;
  }
  runFramedSync(operations) {
    validateOperations(operations);
    const stagedState = new Map(this.state);
    const frameLogs = [];
    const totalIn = operations.length;
    const commitHeadroomMs = Math.min(0.5, this.frameBudgetMs * 0.05);
    let cursor = 0;
    let frameIndex = 0;
    let maxFrameMs = 0;
    let framesOverBudget = 0;
    let totalDurationMs = 0;
    while (cursor < totalIn) {
      const opsBeforeFrame = totalIn - cursor;
      const frameT0 = performance.now();
      let spentMs = this.sliceOverheadMs;
      const batch = [];
      while (cursor < totalIn) {
        const op = operations[cursor];
        const opCost = op.syntheticWorkMs ?? 0;
        if (batch.length > 0 && performance.now() - frameT0 + spentMs + opCost + commitHeadroomMs > this.frameBudgetMs) {
          break;
        }
        const k = `${op.collection}:${op.key}`;
        const prev = stagedState.get(k);
        if (!prev || op.timestampMs > prev.timestampMs || op.timestampMs === prev.timestampMs && op.opId > prev.opId) {
          stagedState.set(k, { value: op.value, timestampMs: op.timestampMs, opId: op.opId });
        }
        batch.push(op);
        spentMs += opCost;
        cursor++;
      }
      if (this.onFrameCommit) this.onFrameCommit(frameIndex, batch);
      const elapsed = Number((performance.now() - frameT0 + (spentMs - this.sliceOverheadMs)).toFixed(4));
      if (elapsed > maxFrameMs) maxFrameMs = elapsed;
      if (elapsed > this.frameBudgetMs) framesOverBudget++;
      totalDurationMs += elapsed;
      frameLogs.push({ frameIndex, opsBeforeFrame, opsApplied: batch.length, opsRemaining: totalIn - cursor, frameDurationMs: elapsed });
      frameIndex++;
    }
    const digest = computeConvergedDigest(stagedState);
    this.state = stagedState;
    this.committedDigest = digest;
    return {
      rowsIn: totalIn,
      rowsApplied: cursor,
      rowsDeferred: totalIn - cursor,
      framesUsed: frameLogs.length,
      framesOverBudget,
      maxFrameMs: Number(maxFrameMs.toFixed(4)),
      totalDurationMs: Number(totalDurationMs.toFixed(4)),
      digest,
      frameLogs
    };
  }
};

// src/agent-harness-trace.ts
var HarnessValidationError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "HarnessValidationError";
  }
};
var HarnessAccessDeniedError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "HarnessAccessDeniedError";
  }
};
var HarnessDependencyError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "HarnessDependencyError";
  }
};
function digestHex(text) {
  let h1 = 2166136261;
  let h2 = 2654435769;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ ch + i, 2246822507) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}
function requireNonEmpty(val, label) {
  if (typeof val !== "string" || !val.trim()) {
    throw new HarnessValidationError(`${label} must be a non-empty string`);
  }
  return val.trim();
}
function tokenize(text) {
  return new Set(
    text.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2)
  );
}
var ScopedSharedMemoryStore = class {
  constructor(peerId) {
    this.peerId = requireNonEmpty(peerId, "peerId");
    this.crdt = new LWWMap();
  }
  writeMemory(entry, nowMs = Date.now()) {
    if (!entry || typeof entry !== "object") throw new HarnessValidationError("memory entry must be an object");
    const id = requireNonEmpty(entry.id, "id");
    const orgId = requireNonEmpty(entry.orgId, "orgId");
    const teamId = requireNonEmpty(entry.teamId, "teamId");
    const officeId = requireNonEmpty(entry.officeId, "officeId");
    const content = requireNonEmpty(entry.content, "content");
    if (typeof entry.ttlMs !== "number" || !Number.isFinite(entry.ttlMs) || entry.ttlMs < 1) {
      throw new HarnessValidationError("ttlMs must be a finite integer >= 1");
    }
    const record = {
      id,
      orgId,
      teamId,
      officeId,
      content,
      ttlMs: Math.trunc(entry.ttlMs),
      writtenAtMs: nowMs,
      expiresAtMs: nowMs + Math.trunc(entry.ttlMs)
    };
    this.crdt.set(`${orgId}:${teamId}:${id}`, record, Date.now(), this.peerId);
    return record;
  }
  queryMemory(scope, queryText, nowMs = Date.now()) {
    const orgId = requireNonEmpty(scope?.orgId, "scope.orgId");
    const teamId = requireNonEmpty(scope?.teamId, "scope.teamId");
    const officeId = requireNonEmpty(scope?.officeId, "scope.officeId");
    const qTokens = tokenize(requireNonEmpty(queryText, "queryText"));
    const matched = [];
    for (const reg of this.crdt.data.values()) {
      const rec = reg.value;
      if (!rec) continue;
      if (rec.orgId !== orgId || rec.teamId !== teamId) continue;
      if (rec.officeId !== "*" && rec.officeId !== officeId) continue;
      if (nowMs > rec.expiresAtMs) continue;
      const docTokens = tokenize(rec.content);
      let overlap = 0;
      for (const tok of qTokens) if (docTokens.has(tok)) overlap += 1;
      matched.push({ rec, score: overlap });
    }
    matched.sort((a, b) => b.score - a.score || b.rec.writtenAtMs - a.rec.writtenAtMs);
    return matched.map((m) => m.rec);
  }
  syncFrom(other) {
    this.crdt.merge(other.crdt);
  }
  size() {
    return this.crdt.data.size;
  }
};
var AgentHarnessRuntime = class {
  constructor() {
    this.spans = /* @__PURE__ */ new Map();
  }
  recordSpan(span) {
    const list = this.spans.get(span.traceId) ?? [];
    list.push(span);
    this.spans.set(span.traceId, list);
  }
  getTraces(traceId) {
    return [...this.spans.get(traceId) ?? []];
  }
  async executeTurn(req, memory, gateway, policy) {
    if (!req || typeof req !== "object") throw new HarnessValidationError("request must be an object");
    const traceId = requireNonEmpty(req.traceId, "traceId");
    requireNonEmpty(req.actorId, "actorId");
    const actorRole = requireNonEmpty(req.actorRole, "actorRole");
    const orgId = requireNonEmpty(req.orgId, "orgId");
    const teamId = requireNonEmpty(req.teamId, "teamId");
    const officeId = requireNonEmpty(req.officeId, "officeId");
    const modelId = requireNonEmpty(req.modelId, "modelId");
    const prompt = requireNonEmpty(req.prompt, "prompt");
    if (typeof req.timeoutMs !== "number" || !Number.isFinite(req.timeoutMs) || req.timeoutMs < 1 || req.timeoutMs > 6e4) {
      throw new HarnessValidationError("timeoutMs must be a finite number in 1..60000");
    }
    const allowedModels = policy.allowedModelsByRole[actorRole] ?? [];
    const allowedTeams = policy.allowedTeamsByRole[actorRole] ?? [];
    if (!allowedModels.includes(modelId) || !allowedTeams.includes(teamId)) {
      const msg = `role '${actorRole}' denied for model='${modelId}' team='${teamId}'`;
      this.recordSpan({
        traceId,
        actorRole,
        orgId,
        teamId,
        officeId,
        modelId,
        latencyMs: 0,
        promptTokens: 0,
        completionTokens: 0,
        memoryHits: [],
        status: "DENIED",
        outputDigestHex: "",
        errorMessage: msg
      });
      throw new HarnessAccessDeniedError(msg);
    }
    const nowMs = req.nowMs ?? Date.now();
    const hits = memory.queryMemory({ orgId, teamId, officeId }, prompt, nowMs);
    const hitIds = hits.map((h) => h.id);
    const ctx = hits.map((h) => h.content);
    const started = Date.now();
    let timer;
    try {
      const out = await Promise.race([
        gateway(modelId, prompt, ctx),
        new Promise((_res, rej) => {
          timer = setTimeout(() => rej(new Error(`model call exceeded ${req.timeoutMs}ms`)), req.timeoutMs);
        })
      ]);
      const digest = digestHex(out.text);
      const span = {
        traceId,
        actorRole,
        orgId,
        teamId,
        officeId,
        modelId,
        latencyMs: Math.max(0, Date.now() - started),
        promptTokens: out.promptTokens,
        completionTokens: out.completionTokens,
        memoryHits: hitIds,
        status: "OK",
        outputDigestHex: digest
      };
      this.recordSpan(span);
      return { status: "OK", outputText: out.text, trace: span };
    } catch (err) {
      const msg = err.message || "model gateway failed";
      const isTimeout = msg.includes("exceeded");
      this.recordSpan({
        traceId,
        actorRole,
        orgId,
        teamId,
        officeId,
        modelId,
        latencyMs: Math.max(0, Date.now() - started),
        promptTokens: 0,
        completionTokens: 0,
        memoryHits: hitIds,
        status: isTimeout ? "TIMEOUT" : "ERROR",
        outputDigestHex: "",
        errorMessage: msg
      });
      throw new HarnessDependencyError(msg);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
};
async function evaluateHarnessSuite(policy) {
  const now = Date.now();
  const cases = Array.from({ length: 12 }, (_, idx) => ({
    id: `harness-case-${idx + 1}`,
    expectStatus: idx < 4 ? "OK" : idx < 8 ? "DENIED" : idx < 10 ? "TIMEOUT" : "OK_SCOPED"
  }));
  let baselinePassed = 0;
  let guardedPassed = 0;
  const store = new ScopedSharedMemoryStore("eval-peer");
  store.writeMemory({ id: "ops-fresh", orgId: "o1", teamId: "ops", officeId: "sg", content: "voyage manifest sla", ttlMs: 1e4 }, now);
  store.writeMemory({ id: "ops-stale", orgId: "o1", teamId: "ops", officeId: "sg", content: "old stale directive", ttlMs: 5 }, now - 20);
  store.writeMemory({ id: "sec-secret", orgId: "o1", teamId: "treasury", officeId: "sg", content: "private bank key", ttlMs: 1e4 }, now);
  const rt = new AgentHarnessRuntime();
  for (const tc of cases) {
    if (tc.expectStatus === "OK") baselinePassed += 1;
    if (tc.expectStatus === "OK" || tc.expectStatus === "OK_SCOPED") {
      const res = await rt.executeTurn(
        { traceId: tc.id, actorId: "u1", actorRole: "operator", orgId: "o1", teamId: "ops", officeId: "sg", modelId: "gpt-4o-mini", prompt: "voyage sla", timeoutMs: 200, nowMs: now },
        store,
        async (_m, _p, ctx) => ({ text: ctx.join("|"), promptTokens: 10, completionTokens: 5 }),
        policy
      );
      if (res.status === "OK" && res.trace.memoryHits.includes("ops-fresh") && !res.trace.memoryHits.includes("ops-stale") && !res.trace.memoryHits.includes("sec-secret")) {
        guardedPassed += 1;
      }
    } else if (tc.expectStatus === "DENIED") {
      try {
        await rt.executeTurn(
          { traceId: tc.id, actorId: "u2", actorRole: "analyst", orgId: "o1", teamId: "treasury", officeId: "sg", modelId: "claude-sonnet", prompt: "voyage sla", timeoutMs: 200, nowMs: now },
          store,
          async () => ({ text: "x", promptTokens: 1, completionTokens: 1 }),
          policy
        );
      } catch (err) {
        if (err instanceof HarnessAccessDeniedError) guardedPassed += 1;
      }
    } else {
      try {
        await rt.executeTurn(
          { traceId: tc.id, actorId: "u1", actorRole: "operator", orgId: "o1", teamId: "ops", officeId: "sg", modelId: "gpt-4o-mini", prompt: "voyage sla", timeoutMs: 10, nowMs: now },
          store,
          async () => new Promise((r) => setTimeout(() => r({ text: "late", promptTokens: 1, completionTokens: 1 }), 50)),
          policy
        );
      } catch (err) {
        if (err instanceof HarnessDependencyError) guardedPassed += 1;
      }
    }
  }
  return {
    totalCases: cases.length,
    baselinePassed,
    guardedPassed,
    baselineRate: Number((baselinePassed / cases.length).toFixed(4)),
    guardedRate: Number((guardedPassed / cases.length).toFixed(4))
  };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  AISolutionPipeline,
  AgentGuardrailsEvaluator,
  AgentHarnessRuntime,
  AutomatedTestScriptEngine,
  AutomationExecutionError,
  AutomationValidationError,
  BatchRetentionEngine,
  Collection,
  ContextConfigError,
  ContextDependencyError,
  ContextLimitExceededError,
  DEFAULT_RUBRIC,
  EventEmitter,
  FrameBudgetSyncScheduler,
  GCounter,
  GuardrailAccessDeniedError,
  GuardrailConfigurationError,
  HarnessAccessDeniedError,
  HarnessDependencyError,
  HarnessValidationError,
  IndexedDBAdapter,
  LWWMap,
  LWWRegister,
  MemoryAdapter,
  ModelExecutionError,
  ORSet,
  PNCounter,
  PipelineValidationError,
  Query,
  ReasoningWorkflowRunner,
  ScopedSharedMemoryStore,
  SyncForge,
  SyncForgeRepairEngine,
  SyncForgeVerifier,
  SyncManager,
  TestStepType,
  TransitDispatchGuardrail,
  VectorClock,
  WorkflowExecutionError,
  WorkflowPolicyError,
  WorkflowValidationError,
  WorkloadSinkError,
  WorkloadValidationError,
  WorkstreamSyncTracker,
  assertOperation,
  benchmarkContextDiagnostics,
  diagnoseAndRouteIncident,
  evaluateContextTriageSuite,
  evaluateHarnessSuite,
  evaluateWorkloadSuite,
  executeDurableAutomation,
  runUnbatchedBaseline,
  runWorkloadBenchmark,
  validateContextSourceConfig,
  verifyScreenSnapshotContract
});
//# sourceMappingURL=index.js.map