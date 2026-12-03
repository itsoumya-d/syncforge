/**
 * Shared context infrastructure configuration validation, troubleshooting diagnostics,
 * escalation routing, and fixed 12-case reliability evaluation.
 */

export class ContextConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContextConfigError';
  }
}

export class ContextDependencyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContextDependencyError';
  }
}

export type AccessScope = 'public' | 'internal' | 'restricted';
export type IncidentCategory = 'HEALTHY' | 'STALE_INDEX' | 'SCHEMA_DRIFT' | 'AUTH_EXPIRED' | 'UPSTREAM_5XX';
export type TriageAction = 'HEALTHY' | 'FIX_CONFIG' | 'ESCALATE_AUTOMATION' | 'ESCALATE_VENDOR';

export interface ContextSourceConfig {
  sourceId: string;
  domain: string;
  ownerTeam: string;
  refreshMinutes: number;
  accessScope: AccessScope;
  escalationThreshold?: number;
}

export interface ContextConfigDiagnostic {
  valid: boolean;
  sourceId: string;
  issues: string[];
}

export interface ContextIncident {
  sourceId: string;
  category: IncidentCategory;
  consecutiveFailures: number;
  httpStatus: number;
  message: string;
}

export interface TriageDecision {
  sourceId: string;
  action: TriageAction;
  runbookCode: string;
  summary: string;
}

export interface ContextEvalCase {
  caseId: string;
  incident: ContextIncident;
  config: ContextSourceConfig;
  expectedAction: TriageAction;
}

export interface ContextEvalSummary {
  total: number;
  passed: number;
  passRate: number;
  outcomes: Array<{ caseId: string; passed: boolean; actualAction: TriageAction }>;
}

const VALID_SCOPES = new Set<AccessScope>(['public', 'internal', 'restricted']);
const SECRET_PATTERN = /(token|api_?key|secret|password)\s*[=:]\s*[^\s,;]+/gi;

function sanitizeSummary(raw: string): string {
  return String(raw || '').replace(SECRET_PATTERN, '$1=[REDACTED]');
}

export function validateContextSourceConfig(config: ContextSourceConfig): ContextConfigDiagnostic {
  if (!config || typeof config !== 'object') {
    throw new ContextConfigError('Config object is required');
  }
  if (typeof config.sourceId !== 'string' || !config.sourceId.trim()) {
    throw new ContextConfigError('sourceId must be a non-empty string');
  }
  if (typeof config.domain !== 'string' || !config.domain.trim()) {
    throw new ContextConfigError('domain must be a non-empty string');
  }
  if (typeof config.ownerTeam !== 'string' || !config.ownerTeam.trim()) {
    throw new ContextConfigError('ownerTeam must be a non-empty string');
  }
  if (!Number.isFinite(config.refreshMinutes) || config.refreshMinutes < 1 || config.refreshMinutes > 1440) {
    throw new ContextConfigError('refreshMinutes must be between 1 and 1440');
  }
  if (!VALID_SCOPES.has(config.accessScope)) {
    throw new ContextConfigError(`Invalid accessScope: ${String(config.accessScope)}`);
  }
  if (config.escalationThreshold !== undefined && (!Number.isInteger(config.escalationThreshold) || config.escalationThreshold < 1)) {
    throw new ContextConfigError('escalationThreshold must be an integer >= 1');
  }
  return { valid: true, sourceId: config.sourceId.trim(), issues: [] };
}

export function diagnoseAndRouteIncident(
  incident: ContextIncident,
  config: ContextSourceConfig,
  probeHealth?: (sourceId: string) => boolean
): TriageDecision {
  validateContextSourceConfig(config);
  if (!incident || typeof incident !== 'object' || typeof incident.sourceId !== 'string' || !incident.sourceId.trim()) {
    throw new ContextConfigError('Valid incident object with sourceId is required');
  }
  if (!Number.isInteger(incident.consecutiveFailures) || incident.consecutiveFailures < 0) {
    throw new ContextConfigError('consecutiveFailures must be a non-negative integer');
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
      throw new ContextDependencyError(`Upstream health probe failed: ${(err as Error).message}`);
    }
  }

  const threshold = config.escalationThreshold ?? 3;
  const cleanMsg = sanitizeSummary(incident.message);

  if (incident.category === 'HEALTHY' && incident.consecutiveFailures === 0 && incident.httpStatus < 400) {
    return { sourceId: config.sourceId, action: 'HEALTHY', runbookCode: 'OK_NONE', summary: cleanMsg };
  }
  if (incident.category === 'STALE_INDEX' && incident.consecutiveFailures < threshold) {
    return { sourceId: config.sourceId, action: 'FIX_CONFIG', runbookCode: 'CFG_REFRESH_CADENCE', summary: cleanMsg };
  }
  if (incident.category === 'SCHEMA_DRIFT' || incident.category === 'AUTH_EXPIRED') {
    const action: TriageAction = incident.consecutiveFailures >= threshold || incident.httpStatus === 401 ? 'ESCALATE_AUTOMATION' : 'FIX_CONFIG';
    return { sourceId: config.sourceId, action, runbookCode: action === 'ESCALATE_AUTOMATION' ? 'ESC_AUTO_PIPE' : 'CFG_SCHEMA_CHECK', summary: cleanMsg };
  }
  if (incident.category === 'UPSTREAM_5XX' || incident.httpStatus >= 500) {
    const action: TriageAction = incident.consecutiveFailures >= threshold ? 'ESCALATE_VENDOR' : 'FIX_CONFIG';
    return { sourceId: config.sourceId, action, runbookCode: action === 'ESCALATE_VENDOR' ? 'ESC_VENDOR_OUTAGE' : 'CFG_RETRY_BACKOFF', summary: cleanMsg };
  }
  return { sourceId: config.sourceId, action: 'ESCALATE_AUTOMATION', runbookCode: 'ESC_GENERAL', summary: cleanMsg };
}

export function evaluateContextTriageSuite(
  cases: readonly ContextEvalCase[],
  mode: 'baseline' | 'governed' = 'governed'
): ContextEvalSummary {
  if (!Array.isArray(cases) || cases.length === 0) {
    throw new ContextConfigError('cases must be a non-empty array');
  }
  let passed = 0;
  const outcomes = cases.map((c) => {
    const actualAction: TriageAction =
      mode === 'baseline'
        ? c.incident.httpStatus >= 500 && c.incident.consecutiveFailures >= 5
          ? 'ESCALATE_VENDOR'
          : c.incident.consecutiveFailures === 0
            ? 'HEALTHY'
            : 'FIX_CONFIG'
        : diagnoseAndRouteIncident(c.incident, c.config).action;
    const ok = actualAction === c.expectedAction;
    if (ok) passed += 1;
    return { caseId: c.caseId, passed: ok, actualAction };
  });
  return { total: cases.length, passed, passRate: Number((passed / cases.length).toFixed(4)), outcomes };
}

export function benchmarkContextDiagnostics(): { baseline: ContextEvalSummary; governed: ContextEvalSummary } {
  const cfg: ContextSourceConfig = { sourceId: 'kb-core', domain: 'ops', ownerTeam: 'context-ops', refreshMinutes: 30, accessScope: 'internal', escalationThreshold: 3 };
  const cases: ContextEvalCase[] = [
    { caseId: 'c01_healthy_docs', config: cfg, incident: { sourceId: 'kb-core', category: 'HEALTHY', consecutiveFailures: 0, httpStatus: 200, message: 'ok' }, expectedAction: 'HEALTHY' },
    { caseId: 'c02_healthy_crm', config: cfg, incident: { sourceId: 'kb-core', category: 'HEALTHY', consecutiveFailures: 0, httpStatus: 200, message: 'ok' }, expectedAction: 'HEALTHY' },
    { caseId: 'c03_stale_cfg', config: cfg, incident: { sourceId: 'kb-core', category: 'STALE_INDEX', consecutiveFailures: 1, httpStatus: 200, message: 'stale' }, expectedAction: 'FIX_CONFIG' },
    { caseId: 'c04_5xx_retry', config: cfg, incident: { sourceId: 'kb-core', category: 'UPSTREAM_5XX', consecutiveFailures: 2, httpStatus: 503, message: 'retry' }, expectedAction: 'FIX_CONFIG' },
    { caseId: 'c05_5xx_vendor_a', config: cfg, incident: { sourceId: 'kb-core', category: 'UPSTREAM_5XX', consecutiveFailures: 3, httpStatus: 503, message: 'outage' }, expectedAction: 'ESCALATE_VENDOR' },
    { caseId: 'c06_5xx_vendor_b', config: cfg, incident: { sourceId: 'kb-core', category: 'UPSTREAM_5XX', consecutiveFailures: 4, httpStatus: 502, message: 'bad gw' }, expectedAction: 'ESCALATE_VENDOR' },
    { caseId: 'c07_auth_401_a', config: cfg, incident: { sourceId: 'kb-core', category: 'AUTH_EXPIRED', consecutiveFailures: 1, httpStatus: 401, message: '401' }, expectedAction: 'ESCALATE_AUTOMATION' },
    { caseId: 'c08_auth_401_b', config: cfg, incident: { sourceId: 'kb-core', category: 'AUTH_EXPIRED', consecutiveFailures: 3, httpStatus: 401, message: 'expired' }, expectedAction: 'ESCALATE_AUTOMATION' },
    { caseId: 'c09_schema_a', config: cfg, incident: { sourceId: 'kb-core', category: 'SCHEMA_DRIFT', consecutiveFailures: 3, httpStatus: 422, message: 'drift' }, expectedAction: 'ESCALATE_AUTOMATION' },
    { caseId: 'c10_schema_b', config: cfg, incident: { sourceId: 'kb-core', category: 'SCHEMA_DRIFT', consecutiveFailures: 5, httpStatus: 422, message: 'break' }, expectedAction: 'ESCALATE_AUTOMATION' },
    { caseId: 'c11_stale_high', config: cfg, incident: { sourceId: 'kb-core', category: 'STALE_INDEX', consecutiveFailures: 4, httpStatus: 200, message: 'stuck' }, expectedAction: 'ESCALATE_AUTOMATION' },
    { caseId: 'c12_5xx_strict', config: cfg, incident: { sourceId: 'kb-core', category: 'UPSTREAM_5XX', consecutiveFailures: 6, httpStatus: 504, message: 'timeout' }, expectedAction: 'ESCALATE_VENDOR' },
  ];
  return { baseline: evaluateContextTriageSuite(cases, 'baseline'), governed: evaluateContextTriageSuite(cases, 'governed') };
}
