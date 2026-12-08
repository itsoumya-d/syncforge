type Document = Record<string, any>;
interface SyncForgeOptions {
    dbName: string;
    peerId?: string;
}

declare class Query {
    private _where;
    private _orderBy?;
    private _limit?;
    private collection;
    constructor(collection: Collection);
    where(field: string, op: '==' | '!=' | '>' | '<' | '>=' | '<=', value: any): Query;
    orderBy(field: string, direction?: 'asc' | 'desc'): Query;
    limit(n: number): Query;
    execute(docs: Document[]): Document[];
    get(): Promise<Document[]>;
    subscribe(callback: (docs: Document[]) => void): () => void;
}

declare class EventEmitter {
    private listeners;
    on(event: string, callback: Function): void;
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
    emit(event: string, ...args: any[]): void;
    off(event: string, callback: Function): void;
}

type OperationType = 'set' | 'delete' | 'inc' | 'dec' | 'add' | 'remove';
interface Operation {
    id: string;
    type: OperationType;
    collection: string;
    docId: string;
    field: string;
    value: any;
    timestamp: number;
    peerId: string;
}
/** Validate snapshot/wire operation records before applying them. */
declare function assertOperation(value: unknown): asserts value is Operation;

interface StorageAdapter {
    get(collection: string, id: string): Promise<any>;
    set(collection: string, id: string, data: any): Promise<void>;
    delete(collection: string, id: string): Promise<void>;
    getAll(collection: string): Promise<any[]>;
    saveOperation(op: Operation): Promise<void>;
    getOperations(): Promise<Operation[]>;
    /** Optional atomic document, CRDT metadata and operation-log commit. */
    commitOperation?(collection: string, id: string, metadata: any, document: any | null, op: Operation): Promise<void>;
    hasOperation?(id: string): Promise<boolean>;
}

declare class VectorClock {
    private clocks;
    private localPeerId;
    constructor(localPeerId: string);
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
    increment(): number;
    /** Restore a persisted high-water mark without trusting peer names as keys. */
    restore(timestamp: number): void;
    update(remoteClock: Record<string, number>): void;
    getClock(): Record<string, number>;
    getTimestamp(): number;
}

declare class SyncManager extends EventEmitter {
    private ensureCollection?;
    private peerId;
    private vectorClock;
    private connected;
    private transport;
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
    private appliedOps;
    private appliedOrder;
    private static readonly MAX_APPLIED_OPS;
    private pendingOps;
    private operationHandlers;
    constructor(peerId: string, ensureCollection?: ((name: string) => void) | undefined);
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
    connect(signalingUrl: string, roomId?: string): void;
    /** True only when at least one peer data channel is open. */
    isConnected(): boolean;
    disconnect(): void;
    /**
     * Encode and fan out an operation.
     *
     * Returns the number of peers it reached. 0 means the operation exists only
     * locally: there is no outbox, so it will NOT be retried or replayed when a
     * peer later connects. Callers that need guaranteed propagation must track
     * this themselves (see `exportData()` / `importData()`).
     */
    broadcast(operation: Operation): number;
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
    private handleRemoteData;
    onRemoteOperation(callback: (op: Operation) => void): void;
    /**
     * Apply an operation received from a peer (or replayed from a snapshot).
     *
     * Duplicates are dropped by operation id so that at-least-once delivery is
     * safe for the non-idempotent `inc`/`dec` operations.
     */
    receive(operation: Operation): Promise<void>;
    /** @internal Register an awaitable storage handler, separate from observers. */
    registerOperationHandler(collection: string, handler: (op: Operation) => Promise<void>): void;
    /** Record a locally generated operation id so an echo of it is ignored. */
    markApplied(operationId: string): void;
    getVectorClock(): VectorClock;
}

declare class Collection extends EventEmitter {
    private prepareWrite;
    private name;
    private db;
    private storage;
    private sync;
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
    private applyQueues;
    constructor(name: string, db: SyncForge, storage: StorageAdapter, sync: SyncManager, prepareWrite?: () => Promise<void>);
    set(id: string, data: object): Promise<void>;
    get(id: string): Promise<Document | null>;
    delete(id: string): Promise<void>;
    getAll(): Promise<Document[]>;
    where(field: string, op: '==' | '!=' | '>' | '<' | '>=' | '<=', value: any): Query;
    orderBy(field: string, direction?: 'asc' | 'desc'): Query;
    limit(n: number): Query;
    subscribe(callback: (docs: Document[]) => void): () => void;
    subscribeDoc(id: string, callback: (doc: Document | null) => void): () => void;
    increment(id: string, field: string, amount?: number): Promise<void>;
    decrement(id: string, field: string, amount?: number): Promise<void>;
    /**
     * Queue `op` behind any in-flight operation for the same document, so the
     * read-modify-write below can never interleave with itself.
     */
    private applyOperationLocally;
    private static assertSerialisable;
    private applyOperationUnsafe;
}

declare class SyncForge extends EventEmitter {
    peerId: string;
    private dbName;
    private collections;
    private syncManager;
    private storage;
    private clockReady?;
    constructor(options: SyncForgeOptions);
    /** True only when at least one peer data channel is open. */
    isOnline(): boolean;
    collection(name: string): Collection;
    /** Restore the logical clock before allocating any new operation identity. */
    private prepareLocalWrite;
    connectPeer(signalingUrl: string): void;
    disconnect(): void;
    exportData(): Promise<string>;
    /**
     * Replay an operation log produced by `exportData()`.
     *
     * Operations already applied are skipped by operation id, so importing the
     * same snapshot twice is now a no-op. Previously every `inc`/`dec` in the
     * snapshot was applied again, so `importData(await exportData())` silently
     * doubled every counter in the database.
     */
    importData(json: string): Promise<void>;
}

declare class LWWRegister<T> {
    value: T | null;
    timestamp: number;
    peerId: string;
    constructor(value?: T | null, timestamp?: number, peerId?: string);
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
    set(value: T, timestamp: number, peerId: string): void;
    private wins;
    /** Stable, order-independent key used only as the final tie-break. */
    private static rank;
    merge(other: LWWRegister<T>): void;
}

declare class GCounter {
    counts: Record<string, number>;
    constructor(counts?: Record<string, number>);
    increment(peerId: string, amount?: number): void;
    get value(): number;
    merge(other: GCounter): void;
}

declare class PNCounter {
    positives: GCounter;
    negatives: GCounter;
    constructor(positives?: Record<string, number>, negatives?: Record<string, number>);
    increment(peerId: string, amount?: number): void;
    decrement(peerId: string, amount?: number): void;
    get value(): number;
    merge(other: PNCounter): void;
}

declare class ORSet<T> {
    added: Map<string, T>;
    removed: Set<string>;
    constructor();
    add(id: string, value: T): void;
    remove(id: string): void;
    get values(): T[];
    has(value: T): boolean;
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
    merge(other: ORSet<T>): void;
    /** Stable, order-independent key used only to break tag-collision ties. */
    private static rank;
}

declare class LWWMap {
    data: Map<string, LWWRegister<any>>;
    private static readonly MAX_KEYS;
    private static readonly MAX_FUTURE_DRIFT_MS;
    constructor();
    private isTimestampValid;
    private sanitizeKey;
    set(key: string, value: any, timestamp: number, peerId: string): void;
    get(key: string): any;
    delete(key: string, timestamp: number, peerId: string): void;
    toJSON(): Record<string, any>;
    merge(other: LWWMap): void;
    toBuffer(): ArrayBuffer;
    static fromBuffer(buffer: ArrayBuffer): LWWMap;
    delta(sinceTimestamp: number): LWWMap;
}

declare class IndexedDBAdapter implements StorageAdapter {
    private dbName;
    private db;
    private ready;
    constructor(dbName: string);
    private init;
    get(collection: string, id: string): Promise<any>;
    set(collection: string, id: string, data: any): Promise<void>;
    delete(collection: string, id: string): Promise<void>;
    getAll(collection: string): Promise<any[]>;
    saveOperation(op: Operation): Promise<void>;
    hasOperation(id: string): Promise<boolean>;
    commitOperation(collection: string, id: string, metadata: any, document: any | null, op: Operation): Promise<void>;
    getOperations(): Promise<Operation[]>;
}

declare class MemoryAdapter implements StorageAdapter {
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
    private collections;
    private operations;
    get(collection: string, id: string): Promise<any>;
    set(collection: string, id: string, data: any): Promise<void>;
    delete(collection: string, id: string): Promise<void>;
    getAll(collection: string): Promise<any[]>;
    saveOperation(op: Operation): Promise<void>;
    hasOperation(id: string): Promise<boolean>;
    commitOperation(collection: string, id: string, metadata: any, document: any | null, op: Operation): Promise<void>;
    getOperations(): Promise<Operation[]>;
}

declare enum TestStepType {
    SET = "SET",
    DELETE = "DELETE",
    INCREMENT = "INCREMENT",
    ASSERT_EQUALS = "ASSERT_EQUALS",
    ASSERT_EXISTS = "ASSERT_EXISTS",
    ASSERT_NOT_EXISTS = "ASSERT_NOT_EXISTS",
    ASSERT_COUNT = "ASSERT_COUNT",
    WAIT = "WAIT"
}
interface TestStep {
    id: string;
    type: TestStepType;
    collection: string;
    docId?: string;
    field?: string;
    payload?: any;
    expected?: any;
    timeoutMs?: number;
    description?: string;
}
interface TestStepResult {
    stepId: string;
    type: TestStepType;
    passed: boolean;
    durationMs: number;
    error?: string;
    actual?: any;
    expected?: any;
    description?: string;
}
interface TestSuite {
    suiteId: string;
    name: string;
    steps: TestStep[];
    description?: string;
}
interface TestSuiteReport {
    suiteId: string;
    name: string;
    totalSteps: number;
    passedSteps: number;
    failedSteps: number;
    passRatePercent: number;
    durationMs: number;
    status: 'PASSED' | 'FAILED';
    stepResults: TestStepResult[];
}
declare class AutomatedTestScriptEngine {
    /**
     * Execute an individual declarative test step against a SyncForge instance.
     */
    executeStep(db: SyncForge, step: TestStep): Promise<TestStepResult>;
    /**
     * Run a full test suite sequentially and produce a structured execution report.
     */
    runSuite(db: SyncForge, suite: TestSuite): Promise<TestSuiteReport>;
    /**
     * Verify CRDT convergence between two distinct SyncForge instances for a given collection.
     */
    verifyConvergence(dbA: SyncForge, dbB: SyncForge, collectionName: string): Promise<{
        converged: boolean;
        diffs: string[];
    }>;
}

type DispatchSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
type DispatchActionType = 'RIDER_NOTIFICATION' | 'SCHEDULE_ADJUSTMENT' | 'ROUTE_DIVERSION' | 'SERVICE_SUSPENSION';
type AuthorityRole = 'OPERATOR' | 'SUPERVISOR' | 'SYSTEM_ADMIN';
type DispatchValidationStatus = 'APPROVED' | 'ESCALATED_TO_SUPERVISOR' | 'REJECTED';
interface GeoCoordinate {
    lat: number;
    lon: number;
}
interface TransitDispatchEvent {
    eventId: string;
    agencyId: string;
    routeId: string;
    severity: DispatchSeverity;
    actionType: DispatchActionType;
    confidenceScore: number;
    coordinates?: GeoCoordinate;
    timestampIso: string;
    expiresAtIso: string;
    authorityRole: AuthorityRole;
    message: string;
}
interface DispatchValidationResult {
    eventId: string;
    status: DispatchValidationStatus;
    autoDispatched: boolean;
    errors: string[];
    auditFingerprint: string;
    evaluatedAt: string;
}
interface GuardrailOptions {
    minAutoDispatchConfidence?: number;
    maxEventAgeMs?: number;
}
declare class TransitDispatchGuardrail {
    private readonly minConfidence;
    private readonly maxEventAgeMs;
    constructor(options?: GuardrailOptions);
    validateEvent(event: TransitDispatchEvent, nowIso?: string): DispatchValidationResult;
    validateBatch(events: TransitDispatchEvent[], nowIso?: string): DispatchValidationResult[];
}

interface RubricCheck {
    id: string;
    weight: number;
    category: string;
    faultType: 'mechanical' | 'non_mechanical' | 'hybrid';
    description: string;
}
interface RubricConfig {
    name: string;
    version: string;
    minPassingScore: number;
    checks: RubricCheck[];
}
interface FaultDetail {
    checkId: string;
    isMechanical: boolean;
    field: string;
    message: string;
    actionProposed?: string;
}
interface VerificationReport {
    score: number;
    minPassingScore: number;
    passed: boolean;
    faults: FaultDetail[];
    summary: string;
}
interface LedgerEntry {
    round: number;
    timestamp: string;
    scoreBefore: number;
    scoreAfter: number;
    passed: boolean;
    fixesApplied: string[];
    reportedIssues: string[];
}
interface RepairLoopResult {
    envelope: any;
    rounds: number;
    passed: boolean;
    initialScore: number;
    finalScore: number;
    ledger: LedgerEntry[];
    reportedIssues: string[];
}
declare const DEFAULT_RUBRIC: RubricConfig;
/**
 * SyncForgeVerifier evaluates operation envelopes against a declarative rubric
 * returning a score (0 - 100), pass status, and categorized faults.
 */
declare class SyncForgeVerifier {
    private rubric;
    constructor(rubric?: RubricConfig);
    getRubric(): RubricConfig;
    verify(envelope: unknown): VerificationReport;
}
/**
 * SyncForgeRepairEngine executes up to 3 iterative repair rounds on mechanical faults,
 * leaving non-mechanical faults untouched for human review and recording every round
 * to a JSONL audit ledger.
 */
declare class SyncForgeRepairEngine {
    private verifier;
    constructor(verifier?: SyncForgeVerifier);
    repair(envelope: unknown, ledgerPath?: string, maxRounds?: number): RepairLoopResult;
}

declare class PipelineValidationError extends Error {
    constructor(message: string);
}
declare class ContextLimitExceededError extends Error {
    constructor(message: string);
}
declare class ModelExecutionError extends Error {
    constructor(message: string);
}
interface PromptTemplate {
    name: string;
    template: string;
    requiredVariables: string[];
}
interface PipelineConfig {
    model: string;
    maxContextTokens?: number;
    maxRetries?: number;
    outputSchema?: Record<string, 'string' | 'number' | 'boolean' | 'object' | 'array'>;
}
interface ExecutionResult<T = any> {
    success: boolean;
    output: T;
    rawText: string;
    tokensUsed: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
    };
    traceId: string;
    durationMs: number;
    fallbackUsed: boolean;
    error?: string;
}
interface AuditRecord {
    traceId: string;
    timestamp: string;
    model: string;
    promptLength: number;
    tokensUsed: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
    };
    durationMs: number;
    success: boolean;
    fallbackUsed: boolean;
    error?: string;
}
declare class AISolutionPipeline {
    private config;
    private auditLogs;
    constructor(config: PipelineConfig);
    formatPrompt(template: PromptTemplate, variables: Record<string, any>): string;
    resolveContext(documents: Array<Record<string, any>>, maxTokens?: number): string;
    execute<T = any>(prompt: string, modelCaller: (p: string) => Promise<string>, fallback?: () => Promise<T>): Promise<ExecutionResult<T>>;
    private recordAudit;
    getAuditLogs(): ReadonlyArray<AuditRecord>;
    clearAuditLogs(): void;
}

type RetentionEventType = 'SESSION_START' | 'PURCHASE' | 'ENGAGEMENT' | 'CHURN_SIGNAL' | 'REACTIVATION';
type RetentionDecisionAction = 'REENGAGE' | 'OFFER_DISCOUNT' | 'HOLD' | 'CHURN_ALERT';
interface RetentionEvent {
    tenantId: string;
    userId: string;
    eventType: RetentionEventType;
    timestampIso: string;
    spendCents: number;
    properties?: Record<string, unknown>;
}
interface RetentionMetricsResult {
    tenantId: string;
    date: string;
    activeUsers: number;
    retainedUsers: number;
    retentionRate: number;
    churnRiskCount: number;
    totalSpendCents: number;
    recommendedAction: RetentionDecisionAction;
    auditHash: string;
}
interface QueryPlanSpec {
    sql: string;
    indexes: string[];
    partitionKey: string;
}
interface BatchIngestResult {
    accepted: number;
    rejected: number;
    errors: string[];
}
interface BatchRetentionEngineOptions {
    churnInactivityDays?: number;
    discountThresholdCents?: number;
}
declare class BatchRetentionEngine {
    private readonly churnInactivityDays;
    private readonly discountThresholdCents;
    private eventsByTenant;
    constructor(options?: BatchRetentionEngineOptions);
    ingestEvent(event: RetentionEvent): {
        valid: boolean;
        error?: string;
    };
    ingestBatch(events: RetentionEvent[]): BatchIngestResult;
    computeNightlyMetrics(tenantId: string, asOfDateIso: string): RetentionMetricsResult;
    generateWarehouseQueryPlan(tenantId: string, partitionDate: string): QueryPlanSpec;
}

/** Raised when guardrail configuration or input arguments are malformed or empty. */
declare class GuardrailConfigurationError extends Error {
    constructor(message: string);
}
/** Raised when a caller role lacks permission to invoke a requested tool. */
declare class GuardrailAccessDeniedError extends Error {
    readonly role: string;
    readonly tool: string;
    constructor(role: string, tool: string, message?: string);
}
interface RoleAccessPolicy {
    allowedToolsByRole: Record<string, string[]>;
    blockedKeywords?: string[];
    redactEmails?: boolean;
}
interface TrajectoryStep {
    tool: string;
    role: string;
    outputText: string;
    latencyMs: number;
    tokens: number;
    succeeded: boolean;
}
interface EvaluatorOptions {
    maxSteps?: number;
    maxLatencyMs?: number;
    minPassRate?: number;
    maxRegressionDrop?: number;
}
interface RedactionReport {
    sanitizedText: string;
    violations: string[];
    hasSecrets: boolean;
}
interface TrajectoryEvaluationResult {
    passed: boolean;
    regressed: boolean;
    passRate: number;
    expectedToolCoverage: number;
    totalLatencyMs: number;
    totalTokens: number;
    violations: string[];
    sanitizedOutputs: string[];
}
interface MonitoringSnapshot {
    totalEvaluated: number;
    passedRuns: number;
    blockedRuns: number;
    violationCounts: Record<string, number>;
    averageLatencyMs: number;
}
/** Evaluates multi-step agent trajectories with role access controls, secret redaction, and regression gating. */
declare class AgentGuardrailsEvaluator {
    private readonly maxSteps;
    private readonly maxLatencyMs;
    private readonly minPassRate;
    private readonly maxRegressionDrop;
    private totalEvaluated;
    private passedRuns;
    private blockedRuns;
    private cumulativeLatencyMs;
    private readonly violationCounts;
    constructor(options?: EvaluatorOptions);
    /** Verifies role permission against a fail-closed tool allowlist. */
    authorizeToolCall(role: string, toolName: string, policy: RoleAccessPolicy): void;
    /** Scans agent output for secrets, optional PII emails, and blocked phrases, redacting matches. */
    inspectAndRedactOutput(text: string, policy: RoleAccessPolicy): RedactionReport;
    /** Evaluates a full multi-step tool trajectory, checking access policy, budgets, and release regression. */
    evaluateTrajectory(steps: TrajectoryStep[], expectedTools: string[], policy: RoleAccessPolicy, baselinePassRate?: number): TrajectoryEvaluationResult;
    getMonitoringSnapshot(): MonitoringSnapshot;
    private recordMetrics;
}

/** Raised when workflow configuration, registered tools, or turn payloads are invalid. */
declare class WorkflowValidationError extends Error {
    constructor(message: string);
}
/** Raised when a tool invocation violates the allowlist, blocked pattern, or approval policy. */
declare class WorkflowPolicyError extends Error {
    constructor(message: string);
}
/** Raised when an upstream model call, tool execution, or budget bound fails at runtime. */
declare class WorkflowExecutionError extends Error {
    constructor(message: string);
}
type ReasoningAction = {
    type: 'tool_call';
    tool: string;
    args: Record<string, unknown>;
    reason?: string;
} | {
    type: 'final';
    answer: string;
    confidence?: number;
};
interface ReasoningTurn {
    thought: string;
    action: ReasoningAction;
    tokens?: {
        prompt: number;
        completion: number;
    };
}
interface WorkflowTool {
    name: string;
    description: string;
    requiredArgs: string[];
    requiresApproval?: boolean;
    timeoutMs?: number;
    execute: (args: Record<string, unknown>) => Promise<unknown> | unknown;
}
interface ApprovalRequest {
    step: number;
    tool: string;
    args: Record<string, unknown>;
    thought: string;
}
interface ApprovalDecision {
    approved: boolean;
    approver?: string;
    reason?: string;
}
interface WorkflowPolicy {
    allowedTools: string[];
    blockedPatterns?: string[];
    approvalHandler?: (request: ApprovalRequest) => Promise<ApprovalDecision> | ApprovalDecision;
}
interface WorkflowConfig {
    model: string;
    maxSteps?: number;
    maxTotalTokens?: number;
    defaultToolTimeoutMs?: number;
}
interface WorkflowStepTrace {
    step: number;
    thought: string;
    actionType: 'tool_call' | 'final';
    tool?: string;
    args?: Record<string, unknown>;
    approvalStatus?: 'not_required' | 'approved' | 'denied' | 'awaiting_approval';
    approver?: string;
    toolResult?: unknown;
    durationMs: number;
}
interface WorkflowRunResult {
    status: 'completed' | 'awaiting_approval' | 'denied';
    model: string;
    goal: string;
    answer: string;
    stepsUsed: number;
    totalTokens: number;
    traces: WorkflowStepTrace[];
}
type ReasoningModelCaller = (input: {
    goal: string;
    model: string;
    step: number;
    history: ReadonlyArray<WorkflowStepTrace>;
}) => Promise<ReasoningTurn | string> | ReasoningTurn | string;
/** Orchestrates bounded reasoning-model workflows with typed tool calls and approval policies. */
declare class ReasoningWorkflowRunner {
    private readonly model;
    private readonly maxSteps;
    private readonly maxTotalTokens;
    private readonly defaultToolTimeoutMs;
    private readonly tools;
    constructor(config: WorkflowConfig);
    /** Registers a typed enterprise tool for controlled workflow invocation. */
    registerTool(tool: WorkflowTool): void;
    /** Runs a multi-step reasoning workflow until completion, policy pause, or bounded limit. */
    run(goal: string, modelCaller: ReasoningModelCaller, policy: WorkflowPolicy): Promise<WorkflowRunResult>;
    private invokeModelTurn;
    private validateToolCall;
    private executeToolWithTimeout;
}

/** Category of engineering change tracked across distributed replicas. */
type WorkItemType = 'FEATURE' | 'ENHANCEMENT' | 'DEFECT';
/** Supported SDLC workflow states for product development and defect resolution. */
type WorkItemStage = 'BACKLOG' | 'IN_DEVELOPMENT' | 'IN_REVIEW' | 'VERIFIED' | 'RELEASED';
/** Linked source control update and issue-tracking metadata for auditability. */
interface SourceControlLink {
    branch: string;
    commitSha: string;
    prNumber?: number;
}
/** Diagnostic entry recorded while troubleshooting defects or regressions. */
interface DiagnosticEntry {
    symptom: string;
    rootCause: string;
    recordedAtMs: number;
}
/** Replicated engineering work item synchronized across agile team nodes. */
interface WorkItemRecord {
    issueKey: string;
    title: string;
    type: WorkItemType;
    stage: WorkItemStage;
    revision: number;
    updatedAtMs: number;
    unitTestsPassed: boolean;
    sourceControl?: SourceControlLink;
    diagnostic?: DiagnosticEntry;
}
interface TransitionUpdate {
    updatedAtMs: number;
    unitTestsPassed?: boolean;
    sourceControl?: SourceControlLink;
    diagnostic?: DiagnosticEntry;
}
interface ReplicaMergeReport {
    applied: number;
    skippedStale: number;
}
interface WorkstreamSummary {
    total: number;
    openDefects: number;
    released: number;
    blockedKeys: string[];
}
interface WorkstreamTrackerOptions {
    /** Optional persistence hook invoked before committing state changes. */
    onPersist?: (record: WorkItemRecord) => void;
}
/**
 * Coordinates documented feature enhancements, defect diagnostics, and SDLC
 * verification gates across distributed SyncForge replicas.
 */
declare class WorkstreamSyncTracker {
    private readonly items;
    private readonly onPersist?;
    constructor(options?: WorkstreamTrackerOptions);
    /** Inserts or updates a work item if no newer revision is already stored. */
    upsertItem(input: WorkItemRecord): boolean;
    /** Advances an item through the SDLC workflow after validating quality and trace gates. */
    transitionStage(issueKey: string, nextStage: WorkItemStage, update: TransitionUpdate): WorkItemRecord;
    /** Deterministically merges remote workstream updates by revision and timestamp. */
    mergeReplica(remoteItems: WorkItemRecord[]): ReplicaMergeReport;
    getItem(issueKey: string): WorkItemRecord | undefined;
    summarizeWorkstream(): WorkstreamSummary;
}

/**
 * Shared context infrastructure configuration validation, troubleshooting diagnostics,
 * escalation routing, and fixed 12-case reliability evaluation.
 */
declare class ContextConfigError extends Error {
    constructor(message: string);
}
declare class ContextDependencyError extends Error {
    constructor(message: string);
}
type AccessScope = 'public' | 'internal' | 'restricted';
type IncidentCategory = 'HEALTHY' | 'STALE_INDEX' | 'SCHEMA_DRIFT' | 'AUTH_EXPIRED' | 'UPSTREAM_5XX';
type TriageAction = 'HEALTHY' | 'FIX_CONFIG' | 'ESCALATE_AUTOMATION' | 'ESCALATE_VENDOR';
interface ContextSourceConfig {
    sourceId: string;
    domain: string;
    ownerTeam: string;
    refreshMinutes: number;
    accessScope: AccessScope;
    escalationThreshold?: number;
}
interface ContextConfigDiagnostic {
    valid: boolean;
    sourceId: string;
    issues: string[];
}
interface ContextIncident {
    sourceId: string;
    category: IncidentCategory;
    consecutiveFailures: number;
    httpStatus: number;
    message: string;
}
interface TriageDecision {
    sourceId: string;
    action: TriageAction;
    runbookCode: string;
    summary: string;
}
interface ContextEvalCase {
    caseId: string;
    incident: ContextIncident;
    config: ContextSourceConfig;
    expectedAction: TriageAction;
}
interface ContextEvalSummary {
    total: number;
    passed: number;
    passRate: number;
    outcomes: Array<{
        caseId: string;
        passed: boolean;
        actualAction: TriageAction;
    }>;
}
declare function validateContextSourceConfig(config: ContextSourceConfig): ContextConfigDiagnostic;
declare function diagnoseAndRouteIncident(incident: ContextIncident, config: ContextSourceConfig, probeHealth?: (sourceId: string) => boolean): TriageDecision;
declare function evaluateContextTriageSuite(cases: readonly ContextEvalCase[], mode?: 'baseline' | 'governed'): ContextEvalSummary;
declare function benchmarkContextDiagnostics(): {
    baseline: ContextEvalSummary;
    governed: ContextEvalSummary;
};

type AutomationTriggerKind = 'webhook' | 'schedule' | 'mcp_tool' | 'mailhook';
interface AutomationStep {
    id: string;
    tool: string;
    dependsOn?: string[];
    maxRetries?: number;
    timeoutMs?: number;
}
interface AutomationWorkflow {
    workflowId: string;
    idempotencyKey: string;
    trigger: AutomationTriggerKind;
    steps: AutomationStep[];
}
interface StepTrace {
    stepId: string;
    tool: string;
    attempts: number;
    durationMs: number;
    status: 'succeeded' | 'deduplicated';
}
interface AutomationRunResult {
    workflowId: string;
    idempotencyKey: string;
    executionOrder: string[];
    stepsExecuted: number;
    sideEffectCalls: number;
    traces: StepTrace[];
    outputs: Record<string, unknown>;
}
type StepRunner = (step: AutomationStep, priorOutputs: Record<string, unknown>) => Promise<unknown>;
/** Raised when an automation workflow definition or idempotency key is empty, cyclic, or invalid. */
declare class AutomationValidationError extends Error {
    constructor(message: string);
}
/** Raised when a downstream tool step exceeds its timeout or retry budget during durable execution. */
declare class AutomationExecutionError extends Error {
    readonly stepId: string;
    readonly attempts: number;
    readonly cause?: unknown;
    constructor(stepId: string, attempts: number, message: string, cause?: unknown);
}
/**
 * Executes an automation workflow DAG in dependency order with bounded retries,
 * per-step timeout bounds, and optional idempotent deduplication across replays.
 */
declare function executeDurableAutomation(workflow: AutomationWorkflow, runner: StepRunner, idempotencyStore?: Map<string, AutomationRunResult>): Promise<AutomationRunResult>;

interface WorkloadProfile {
    name: string;
    peerCount: number;
    opsCount: number;
    conflictRate: number;
    p95BudgetMs: number;
    timeoutMs?: number;
}
interface WorkloadReport {
    name: string;
    opsExecuted: number;
    convergedPeers: number;
    finalKeyCount: number;
    converged: boolean;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
    throughputOpsPerSec: number;
    slaPassed: boolean;
    violations: string[];
}
interface WorkloadEvalCase {
    id: string;
    expectSla: boolean;
    profile: WorkloadProfile;
}
type MetricSink = (report: WorkloadReport) => Promise<{
    ok: boolean;
}>;
/** Raised when a workload profile specifies invalid peer counts, ops, or SLA rates. */
declare class WorkloadValidationError extends Error {
    constructor(message: string);
}
/** Raised when an external metric sink times out or returns a rejected acknowledgement. */
declare class WorkloadSinkError extends Error {
    constructor(message: string);
}
declare function runWorkloadBenchmark(profile: WorkloadProfile, metricSink?: MetricSink): Promise<WorkloadReport>;
declare function evaluateWorkloadSuite(cases: WorkloadEvalCase[]): Promise<{
    baselineScore: number;
    integratedScore: number;
    total: number;
}>;

interface SyncOperation {
    opId: string;
    collection: string;
    key: string;
    value: unknown;
    timestampMs: number;
    syntheticWorkMs?: number;
}
interface FrameHopLog {
    frameIndex: number;
    opsBeforeFrame: number;
    opsApplied: number;
    opsRemaining: number;
    frameDurationMs: number;
}
interface UnbatchedBaselineReport {
    rowsIn: number;
    rowsApplied: number;
    totalDurationMs: number;
    maxFrameMs: number;
    framesOverBudget: number;
}
interface FramedSyncReport {
    rowsIn: number;
    rowsApplied: number;
    rowsDeferred: number;
    framesUsed: number;
    framesOverBudget: number;
    maxFrameMs: number;
    totalDurationMs: number;
    digest: string;
    frameLogs: FrameHopLog[];
}
interface FrameBudgetSchedulerOptions {
    frameBudgetMs: number;
    sliceOverheadMs?: number;
    onFrameCommit?: (frameIndex: number, batch: SyncOperation[]) => void;
}
interface ScreenSnapshotSpec {
    screenId: string;
    theme: 'light' | 'dark';
    textScale: number;
    minContrastRatio: number;
    accessibilityLabelsPresent: boolean;
    stateDigest: string;
}
interface SnapshotVerificationResult {
    screenId: string;
    passed: boolean;
    driftDetected: boolean;
    minContrastRatio: number;
    textScale: number;
}
/** Flush all operations on a single frame without slicing, measuring raw stall duration. */
declare function runUnbatchedBaseline(operations: SyncOperation[], frameBudgetMs?: number): UnbatchedBaselineReport;
/** Verify visual state digest and accessibility bounds for UI screen snapshots. */
declare function verifyScreenSnapshotContract(baseline: ScreenSnapshotSpec, candidate: ScreenSnapshotSpec): SnapshotVerificationResult;
/**
 * Slices high-frequency CRDT operations across bounded frame windows to prevent UI thread
 * stalls while maintaining strict row conservation and order-independent LWW convergence.
 */
declare class FrameBudgetSyncScheduler {
    private readonly frameBudgetMs;
    private readonly sliceOverheadMs;
    private readonly onFrameCommit?;
    private committedDigest;
    private state;
    constructor(options: FrameBudgetSchedulerOptions);
    lastCommittedDigest(): string | null;
    runFramedSync(operations: SyncOperation[]): FramedSyncReport;
}

declare class HarnessValidationError extends Error {
    constructor(message: string);
}
declare class HarnessAccessDeniedError extends Error {
    constructor(message: string);
}
declare class HarnessDependencyError extends Error {
    constructor(message: string);
}
interface MemoryWriteInput {
    id: string;
    orgId: string;
    teamId: string;
    officeId: string;
    content: string;
    ttlMs: number;
}
interface StoredMemoryRecord extends MemoryWriteInput {
    writtenAtMs: number;
    expiresAtMs: number;
}
interface MemoryScopeQuery {
    orgId: string;
    teamId: string;
    officeId: string;
}
interface HarnessAccessPolicy {
    allowedModelsByRole: Record<string, string[]>;
    allowedTeamsByRole: Record<string, string[]>;
}
interface HarnessTurnRequest {
    traceId: string;
    actorId: string;
    actorRole: string;
    orgId: string;
    teamId: string;
    officeId: string;
    modelId: string;
    prompt: string;
    timeoutMs: number;
    nowMs?: number;
}
interface ModelGatewayResponse {
    text: string;
    promptTokens: number;
    completionTokens: number;
}
type ModelGateway = (modelId: string, prompt: string, scopedContext: string[]) => Promise<ModelGatewayResponse>;
interface AgentCallSpan {
    traceId: string;
    actorRole: string;
    orgId: string;
    teamId: string;
    officeId: string;
    modelId: string;
    latencyMs: number;
    promptTokens: number;
    completionTokens: number;
    memoryHits: string[];
    status: 'OK' | 'DENIED' | 'TIMEOUT' | 'ERROR';
    outputDigestHex: string;
    errorMessage?: string;
}
interface HarnessTurnResult {
    status: 'OK';
    outputText: string;
    trace: AgentCallSpan;
}
/** CRDT-backed organisational shared memory store with org/team/office scoping and TTL expiry. */
declare class ScopedSharedMemoryStore {
    readonly peerId: string;
    private readonly crdt;
    constructor(peerId: string);
    writeMemory(entry: MemoryWriteInput, nowMs?: number): StoredMemoryRecord;
    queryMemory(scope: MemoryScopeQuery, queryText: string, nowMs?: number): StoredMemoryRecord[];
    syncFrom(other: ScopedSharedMemoryStore): void;
    size(): number;
}
/** Core agent runtime with IAM scope gating, call timeout containment, and structured call tracing. */
declare class AgentHarnessRuntime {
    private readonly spans;
    private recordSpan;
    getTraces(traceId: string): AgentCallSpan[];
    executeTurn(req: HarnessTurnRequest, memory: ScopedSharedMemoryStore, gateway: ModelGateway, policy: HarnessAccessPolicy): Promise<HarnessTurnResult>;
}
declare function evaluateHarnessSuite(policy: HarnessAccessPolicy): Promise<{
    totalCases: number;
    baselinePassed: number;
    guardedPassed: number;
    baselineRate: number;
    guardedRate: number;
}>;

export { AISolutionPipeline, type AccessScope, type AgentCallSpan, AgentGuardrailsEvaluator, AgentHarnessRuntime, type ApprovalDecision, type ApprovalRequest, type AuditRecord, type AuthorityRole, AutomatedTestScriptEngine, AutomationExecutionError, type AutomationRunResult, type AutomationStep, type AutomationTriggerKind, AutomationValidationError, type AutomationWorkflow, type BatchIngestResult, BatchRetentionEngine, type BatchRetentionEngineOptions, Collection, type ContextConfigDiagnostic, ContextConfigError, ContextDependencyError, type ContextEvalCase, type ContextEvalSummary, type ContextIncident, ContextLimitExceededError, type ContextSourceConfig, DEFAULT_RUBRIC, type DiagnosticEntry, type DispatchActionType, type DispatchSeverity, type DispatchValidationResult, type DispatchValidationStatus, type Document, type EvaluatorOptions, EventEmitter, type ExecutionResult, type FaultDetail, type FrameBudgetSchedulerOptions, FrameBudgetSyncScheduler, type FrameHopLog, type FramedSyncReport, GCounter, type GeoCoordinate, GuardrailAccessDeniedError, GuardrailConfigurationError, type GuardrailOptions, HarnessAccessDeniedError, type HarnessAccessPolicy, HarnessDependencyError, type HarnessTurnRequest, type HarnessTurnResult, HarnessValidationError, type IncidentCategory, IndexedDBAdapter, LWWMap, LWWRegister, type LedgerEntry, MemoryAdapter, type MemoryScopeQuery, type MemoryWriteInput, type MetricSink, ModelExecutionError, type ModelGateway, type ModelGatewayResponse, type MonitoringSnapshot, ORSet, type Operation, type OperationType, PNCounter, type PipelineConfig, PipelineValidationError, type PromptTemplate, Query, type QueryPlanSpec, type ReasoningAction, type ReasoningModelCaller, type ReasoningTurn, ReasoningWorkflowRunner, type RedactionReport, type RepairLoopResult, type ReplicaMergeReport, type RetentionDecisionAction, type RetentionEvent, type RetentionEventType, type RetentionMetricsResult, type RoleAccessPolicy, type RubricCheck, type RubricConfig, ScopedSharedMemoryStore, type ScreenSnapshotSpec, type SnapshotVerificationResult, type SourceControlLink, type StepRunner, type StepTrace, type StorageAdapter, type StoredMemoryRecord, SyncForge, type SyncForgeOptions, SyncForgeRepairEngine, SyncForgeVerifier, SyncManager, type SyncOperation, type TestStep, type TestStepResult, TestStepType, type TestSuite, type TestSuiteReport, type TrajectoryEvaluationResult, type TrajectoryStep, type TransitDispatchEvent, TransitDispatchGuardrail, type TransitionUpdate, type TriageAction, type TriageDecision, type UnbatchedBaselineReport, VectorClock, type VerificationReport, type WorkItemRecord, type WorkItemStage, type WorkItemType, type WorkflowConfig, WorkflowExecutionError, type WorkflowPolicy, WorkflowPolicyError, type WorkflowRunResult, type WorkflowStepTrace, type WorkflowTool, WorkflowValidationError, type WorkloadEvalCase, type WorkloadProfile, type WorkloadReport, WorkloadSinkError, WorkloadValidationError, type WorkstreamSummary, WorkstreamSyncTracker, type WorkstreamTrackerOptions, assertOperation, benchmarkContextDiagnostics, diagnoseAndRouteIncident, evaluateContextTriageSuite, evaluateHarnessSuite, evaluateWorkloadSuite, executeDurableAutomation, runUnbatchedBaseline, runWorkloadBenchmark, validateContextSourceConfig, verifyScreenSnapshotContract };
