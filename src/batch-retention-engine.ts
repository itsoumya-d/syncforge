// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
declare const require: any;

export type RetentionEventType =
  | 'SESSION_START'
  | 'PURCHASE'
  | 'ENGAGEMENT'
  | 'CHURN_SIGNAL'
  | 'REACTIVATION';

export type RetentionDecisionAction =
  | 'REENGAGE'
  | 'OFFER_DISCOUNT'
  | 'HOLD'
  | 'CHURN_ALERT';

export interface RetentionEvent {
  tenantId: string;
  userId: string;
  eventType: RetentionEventType;
  timestampIso: string;
  spendCents: number;
  properties?: Record<string, unknown>;
}

export interface RetentionMetricsResult {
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

export interface QueryPlanSpec {
  sql: string;
  indexes: string[];
  partitionKey: string;
}

export interface BatchIngestResult {
  accepted: number;
  rejected: number;
  errors: string[];
}

export interface BatchRetentionEngineOptions {
  churnInactivityDays?: number;
  discountThresholdCents?: number;
}

const VALID_EVENT_TYPES = new Set<string>([
  'SESSION_START',
  'PURCHASE',
  'ENGAGEMENT',
  'CHURN_SIGNAL',
  'REACTIVATION',
]);

function computeSha256(payload: string): string {
  try {
    const cryptoModule = typeof require !== 'undefined' ? require('crypto') : null;
    if (cryptoModule && typeof cryptoModule.createHash === 'function') {
      return cryptoModule.createHash('sha256').update(payload).digest('hex');
    }
  } catch {
    // fallback for environments without node crypto
  }

  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex = (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  return hex.repeat(4).slice(0, 64);
}

export class BatchRetentionEngine {
  private readonly churnInactivityDays: number;
  private readonly discountThresholdCents: number;
  private eventsByTenant: Map<string, RetentionEvent[]> = new Map();

  constructor(options: BatchRetentionEngineOptions = {}) {
    this.churnInactivityDays = options.churnInactivityDays ?? 7;
    this.discountThresholdCents = options.discountThresholdCents ?? 5000;
  }

  public ingestEvent(event: RetentionEvent): { valid: boolean; error?: string } {
    if (!event || typeof event !== 'object') {
      return { valid: false, error: 'Event must be a non-null object' };
    }
    if (!event.tenantId || typeof event.tenantId !== 'string' || !event.tenantId.trim()) {
      return { valid: false, error: 'tenantId must be a non-empty string' };
    }
    if (!event.userId || typeof event.userId !== 'string' || !event.userId.trim()) {
      return { valid: false, error: 'userId must be a non-empty string' };
    }
    if (!VALID_EVENT_TYPES.has(event.eventType)) {
      return { valid: false, error: `Invalid eventType: ${event.eventType}` };
    }
    if (typeof event.timestampIso !== 'string' || isNaN(Date.parse(event.timestampIso))) {
      return { valid: false, error: 'timestampIso must be a valid ISO 8601 date string' };
    }
    if (
      typeof event.spendCents !== 'number' ||
      !Number.isInteger(event.spendCents) ||
      event.spendCents < 0
    ) {
      return { valid: false, error: 'spendCents must be a non-negative integer' };
    }

    const tenantEvents = this.eventsByTenant.get(event.tenantId) ?? [];
    tenantEvents.push(event);
    this.eventsByTenant.set(event.tenantId, tenantEvents);

    return { valid: true };
  }

  public ingestBatch(events: RetentionEvent[]): BatchIngestResult {
    if (!Array.isArray(events) || events.length === 0) {
      return { accepted: 0, rejected: 0, errors: [] };
    }

    let accepted = 0;
    let rejected = 0;
    const errors: string[] = [];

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

  public computeNightlyMetrics(tenantId: string, asOfDateIso: string): RetentionMetricsResult {
    const asOfTime = Date.parse(asOfDateIso);
    const dateStr = isNaN(asOfTime)
      ? new Date().toISOString().slice(0, 10)
      : new Date(asOfTime).toISOString().slice(0, 10);

    const startOfDay = new Date(`${dateStr}T00:00:00.000Z`).getTime();
    const endOfDay = new Date(`${dateStr}T23:59:59.999Z`).getTime();
    const lookbackStart = startOfDay - 30 * 86_400_000;

    const allTenantEvents = this.eventsByTenant.get(tenantId) ?? [];
    if (allTenantEvents.length === 0) {
      return {
        tenantId,
        date: dateStr,
        activeUsers: 0,
        retainedUsers: 0,
        retentionRate: 0.0,
        churnRiskCount: 0,
        totalSpendCents: 0,
        recommendedAction: 'HOLD',
        auditHash: computeSha256(`${tenantId}:${dateStr}:empty`),
      };
    }

    const dayEvents = allTenantEvents.filter(e => {
      const t = Date.parse(e.timestampIso);
      return t >= startOfDay && t <= endOfDay;
    });

    const priorEvents = allTenantEvents.filter(e => {
      const t = Date.parse(e.timestampIso);
      return t >= lookbackStart && t < startOfDay;
    });

    const activeUsers = new Set<string>();
    const priorUsers = new Set<string>();
    const churnUsers = new Set<string>();
    let totalSpendCents = 0;

    for (const e of dayEvents) {
      activeUsers.add(e.userId);
      totalSpendCents += e.spendCents;
      if (e.eventType === 'CHURN_SIGNAL') {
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

    const retentionRate =
      activeUsers.size > 0 ? Number((retainedCount / activeUsers.size).toFixed(4)) : 0.0;

    const churnRiskCount = churnUsers.size;

    let recommendedAction: RetentionDecisionAction = 'HOLD';
    if (activeUsers.size === 0) {
      recommendedAction = 'HOLD';
    } else if (churnRiskCount >= Math.ceil(activeUsers.size * 0.4)) {
      recommendedAction = 'CHURN_ALERT';
    } else if (retentionRate < 0.5) {
      recommendedAction = 'OFFER_DISCOUNT';
    } else if (retentionRate < 0.75) {
      recommendedAction = 'REENGAGE';
    } else {
      recommendedAction = 'HOLD';
    }

    // Deterministic audit hash of all day events sorted by timestamp, userId, and eventType
    const sortedDayEvents = [...dayEvents].sort((a, b) => {
      if (a.timestampIso !== b.timestampIso) {
        return a.timestampIso.localeCompare(b.timestampIso);
      }
      if (a.userId !== b.userId) {
        return a.userId.localeCompare(b.userId);
      }
      return a.eventType.localeCompare(b.eventType);
    });

    const hashPayload = `${tenantId}:${dateStr}:` +
      sortedDayEvents
        .map(e => `${e.timestampIso}|${e.userId}|${e.eventType}|${e.spendCents}`)
        .join(';');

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
      auditHash,
    };
  }

  public generateWarehouseQueryPlan(tenantId: string, partitionDate: string): QueryPlanSpec {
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
      `LEFT JOIN prior_cohort p ON d.user_id = p.user_id;`,
    ].join('\n');

    return {
      sql,
      indexes: [
        `CREATE INDEX IF NOT EXISTS idx_retention_events_tenant_time ON retention_events (tenant_id, event_timestamp DESC);`,
        `CREATE INDEX IF NOT EXISTS idx_retention_events_user_lookup ON retention_events (tenant_id, user_id, event_timestamp);`,
      ],
      partitionKey: `tenant_id, DATE(event_timestamp)`,
    };
  }
}
