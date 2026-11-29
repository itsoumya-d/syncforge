declare const require: any;

export type DispatchSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type DispatchActionType =
  | 'RIDER_NOTIFICATION'
  | 'SCHEDULE_ADJUSTMENT'
  | 'ROUTE_DIVERSION'
  | 'SERVICE_SUSPENSION';
export type AuthorityRole = 'OPERATOR' | 'SUPERVISOR' | 'SYSTEM_ADMIN';
export type DispatchValidationStatus = 'APPROVED' | 'ESCALATED_TO_SUPERVISOR' | 'REJECTED';

export interface GeoCoordinate {
  lat: number;
  lon: number;
}

export interface TransitDispatchEvent {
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

export interface DispatchValidationResult {
  eventId: string;
  status: DispatchValidationStatus;
  autoDispatched: boolean;
  errors: string[];
  auditFingerprint: string;
  evaluatedAt: string;
}

export interface GuardrailOptions {
  minAutoDispatchConfidence?: number;
  maxEventAgeMs?: number;
}

function computeAuditFingerprint(payload: string): string {
  try {
    const cryptoModule = typeof require !== 'undefined' ? require('crypto') : null;
    if (cryptoModule && typeof cryptoModule.createHash === 'function') {
      return cryptoModule.createHash('sha256').update(payload).digest('hex');
    }
  } catch {
    // browser or sandboxed fallback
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

export class TransitDispatchGuardrail {
  private readonly minConfidence: number;
  private readonly maxEventAgeMs: number;

  constructor(options: GuardrailOptions = {}) {
    this.minConfidence = options.minAutoDispatchConfidence ?? 0.85;
    this.maxEventAgeMs = options.maxEventAgeMs ?? 300_000; // 5 minutes default
  }

  public validateEvent(event: TransitDispatchEvent, nowIso?: string): DispatchValidationResult {
    const errors: string[] = [];
    const nowMs = nowIso ? new Date(nowIso).getTime() : Date.now();

    // 1. Structural & Identity Validation
    if (!event.eventId || typeof event.eventId !== 'string' || !event.eventId.trim()) {
      errors.push('Event ID is required');
    }
    if (!event.agencyId || typeof event.agencyId !== 'string' || !event.agencyId.trim()) {
      errors.push('Agency ID is required');
    }
    if (!event.routeId || typeof event.routeId !== 'string' || !event.routeId.trim()) {
      errors.push('Route ID is required');
    }
    if (!event.message || typeof event.message !== 'string' || !event.message.trim()) {
      errors.push('Message payload is required');
    }

    // 2. Score bounds validation
    if (
      typeof event.confidenceScore !== 'number' ||
      isNaN(event.confidenceScore) ||
      event.confidenceScore < 0.0 ||
      event.confidenceScore > 1.0
    ) {
      errors.push(`Confidence score must be a number between 0.0 and 1.0; received: ${event.confidenceScore}`);
    }

    // 3. Coordinate validation if provided
    if (event.coordinates) {
      const { lat, lon } = event.coordinates;
      if (typeof lat !== 'number' || isNaN(lat) || lat < -90 || lat > 90) {
        errors.push(`Latitude out of range [-90, 90]: ${lat}`);
      }
      if (typeof lon !== 'number' || isNaN(lon) || lon < -180 || lon > 180) {
        errors.push(`Longitude out of range [-180, 180]: ${lon}`);
      }
    }

    // 4. Temporal validations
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

    // 5. Role-based authorization matrix
    if (event.actionType === 'SERVICE_SUSPENSION' && event.authorityRole === 'OPERATOR') {
      errors.push('Role OPERATOR is not authorized to execute SERVICE_SUSPENSION; requires SUPERVISOR or SYSTEM_ADMIN');
    }
    if (event.actionType === 'ROUTE_DIVERSION' && event.authorityRole === 'OPERATOR') {
      errors.push('Role OPERATOR is not authorized to execute ROUTE_DIVERSION; requires SUPERVISOR or SYSTEM_ADMIN');
    }

    // 6. Compute deterministic audit fingerprint
    const fingerprintPayload = JSON.stringify({
      id: event.eventId,
      agency: event.agencyId,
      route: event.routeId,
      action: event.actionType,
      ts: event.timestampIso,
    });
    const auditFingerprint = computeAuditFingerprint(fingerprintPayload);

    if (errors.length > 0) {
      return {
        eventId: event.eventId || 'UNKNOWN',
        status: 'REJECTED',
        autoDispatched: false,
        errors,
        auditFingerprint,
        evaluatedAt: new Date(nowMs).toISOString(),
      };
    }

    // 7. Confidence & Severity Escalation Policy
    const isCritical = event.severity === 'CRITICAL' || event.severity === 'HIGH';
    const isBelowConfidence = event.confidenceScore < this.minConfidence;
    const isHighImpactAction = event.actionType === 'SERVICE_SUSPENSION' || event.actionType === 'ROUTE_DIVERSION';

    if (isCritical || isBelowConfidence || isHighImpactAction) {
      return {
        eventId: event.eventId,
        status: 'ESCALATED_TO_SUPERVISOR',
        autoDispatched: false,
        errors: [],
        auditFingerprint,
        evaluatedAt: new Date(nowMs).toISOString(),
      };
    }

    return {
      eventId: event.eventId,
      status: 'APPROVED',
      autoDispatched: true,
      errors: [],
      auditFingerprint,
      evaluatedAt: new Date(nowMs).toISOString(),
    };
  }

  public validateBatch(events: TransitDispatchEvent[], nowIso?: string): DispatchValidationResult[] {
    if (!Array.isArray(events) || events.length === 0) {
      return [];
    }
    return events.map(e => this.validateEvent(e, nowIso));
  }
}
