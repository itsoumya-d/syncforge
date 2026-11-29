// Copyright (c) 2024-2026 Soumya Debnath. All Rights Reserved.
// Licensed under the Business Source License 1.1 (BSL 1.1).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const {
  TransitDispatchGuardrail,
} = await import(join(__dirname, '../dist/index.mjs'));

describe('TransitDispatchGuardrail', () => {
  const baseTime = '2026-11-29T10:00:00.000Z';
  const validExpiry = '2026-11-29T10:30:00.000Z';

  test('1. Normal case: valid transit alert passes all checks and auto-dispatches', () => {
    const guardrail = new TransitDispatchGuardrail({ minAutoDispatchConfidence: 0.85 });

    const event = {
      eventId: 'evt-001',
      agencyId: 'agency-metro-hub',
      routeId: 'route-blue-line',
      severity: 'LOW',
      actionType: 'RIDER_NOTIFICATION',
      confidenceScore: 0.95,
      coordinates: { lat: 40.7128, lon: -74.006 },
      timestampIso: baseTime,
      expiresAtIso: validExpiry,
      authorityRole: 'OPERATOR',
      message: 'Elevator maintenance at Central Station completed; normal service resumed.',
    };

    const result = guardrail.validateEvent(event, baseTime);

    assert.equal(result.status, 'APPROVED');
    assert.equal(result.autoDispatched, true);
    assert.equal(result.errors.length, 0);
    assert.ok(result.auditFingerprint.length === 64, 'SHA-256 fingerprint generated');
  });

  test('2. Empty input: empty batch returns empty array and missing fields trigger validation errors', () => {
    const guardrail = new TransitDispatchGuardrail();

    const batchResult = guardrail.validateBatch([]);
    assert.deepEqual(batchResult, []);

    const emptyEvent = {
      eventId: '',
      agencyId: '',
      routeId: '',
      severity: 'LOW',
      actionType: 'RIDER_NOTIFICATION',
      confidenceScore: 0.9,
      timestampIso: baseTime,
      expiresAtIso: validExpiry,
      authorityRole: 'OPERATOR',
      message: '',
    };

    const result = guardrail.validateEvent(emptyEvent, baseTime);
    assert.equal(result.status, 'REJECTED');
    assert.equal(result.autoDispatched, false);
    assert.ok(result.errors.includes('Event ID is required'));
    assert.ok(result.errors.includes('Agency ID is required'));
    assert.ok(result.errors.includes('Route ID is required'));
    assert.ok(result.errors.includes('Message payload is required'));
  });

  test('3. Malformed input: invalid coordinates, timestamps, and negative confidence scores are rejected', () => {
    const guardrail = new TransitDispatchGuardrail();

    const malformedEvent = {
      eventId: 'evt-malformed-01',
      agencyId: 'agency-metro',
      routeId: 'route-7',
      severity: 'LOW',
      actionType: 'RIDER_NOTIFICATION',
      confidenceScore: -0.25,
      coordinates: { lat: 95.0, lon: -200.0 }, // Out of bounds
      timestampIso: 'not-a-timestamp',
      expiresAtIso: 'invalid-expiry',
      authorityRole: 'OPERATOR',
      message: 'Platform update test',
    };

    const result = guardrail.validateEvent(malformedEvent, baseTime);
    assert.equal(result.status, 'REJECTED');
    assert.equal(result.autoDispatched, false);
    assert.ok(result.errors.some(e => e.includes('Confidence score must be a number')));
    assert.ok(result.errors.some(e => e.includes('Latitude out of range')));
    assert.ok(result.errors.some(e => e.includes('Longitude out of range')));
    assert.ok(result.errors.some(e => e.includes('Invalid timestampIso')));
  });

  test('4. Boundary values: confidence exactly at 0.85 threshold and freshness window limits', () => {
    const guardrail = new TransitDispatchGuardrail({ minAutoDispatchConfidence: 0.85, maxEventAgeMs: 60_000 });

    // Exactly at threshold (0.85) -> should be approved for low severity
    const boundaryEvent = {
      eventId: 'evt-boundary-01',
      agencyId: 'agency-metro',
      routeId: 'route-1',
      severity: 'LOW',
      actionType: 'RIDER_NOTIFICATION',
      confidenceScore: 0.85,
      timestampIso: baseTime,
      expiresAtIso: validExpiry,
      authorityRole: 'OPERATOR',
      message: 'Bus arrival delayed 3 minutes.',
    };
    const resThreshold = guardrail.validateEvent(boundaryEvent, baseTime);
    assert.equal(resThreshold.status, 'APPROVED');
    assert.equal(resThreshold.autoDispatched, true);

    // Stale timestamp exceeding 60,000ms max age
    const staleTime = '2026-11-29T10:05:00.000Z';
    const staleEvent = { ...boundaryEvent, eventId: 'evt-stale-01' };
    const resStale = guardrail.validateEvent(staleEvent, staleTime);
    assert.equal(resStale.status, 'REJECTED');
    assert.ok(resStale.errors.some(e => e.includes('freshness age')));
  });

  test('5. Dependency / Authority failure: OPERATOR unauthorized to execute SERVICE_SUSPENSION', () => {
    const guardrail = new TransitDispatchGuardrail();

    const unauthorizedEvent = {
      eventId: 'evt-unauth-01',
      agencyId: 'agency-metro',
      routeId: 'route-express',
      severity: 'HIGH',
      actionType: 'SERVICE_SUSPENSION',
      confidenceScore: 0.95,
      timestampIso: baseTime,
      expiresAtIso: validExpiry,
      authorityRole: 'OPERATOR', // Operators cannot suspend routes directly
      message: 'Track obstruction detected; suspending Express service.',
    };

    const result = guardrail.validateEvent(unauthorizedEvent, baseTime);
    assert.equal(result.status, 'REJECTED');
    assert.equal(result.autoDispatched, false);
    assert.ok(result.errors.some(e => e.includes('Role OPERATOR is not authorized to execute SERVICE_SUSPENSION')));
  });

  test('6. Invariance property: critical severity or low confidence ALWAYS escalates to supervisor (never auto-dispatched)', () => {
    const guardrail = new TransitDispatchGuardrail({ minAutoDispatchConfidence: 0.85 });

    const criticalEvent = {
      eventId: 'evt-crit-01',
      agencyId: 'agency-metro',
      routeId: 'route-1',
      severity: 'CRITICAL',
      actionType: 'SCHEDULE_ADJUSTMENT',
      confidenceScore: 0.99, // Even with high confidence, CRITICAL must escalate
      timestampIso: baseTime,
      expiresAtIso: validExpiry,
      authorityRole: 'SUPERVISOR',
      message: 'Major electrical fault on North corridor.',
    };

    const resCrit = guardrail.validateEvent(criticalEvent, baseTime);
    assert.equal(resCrit.status, 'ESCALATED_TO_SUPERVISOR');
    assert.equal(resCrit.autoDispatched, false, 'Critical severity must never auto-dispatch');

    const lowConfidenceEvent = {
      ...criticalEvent,
      eventId: 'evt-low-conf-01',
      severity: 'LOW',
      confidenceScore: 0.70, // Below 0.85 threshold
    };

    const resLowConf = guardrail.validateEvent(lowConfidenceEvent, baseTime);
    assert.equal(resLowConf.status, 'ESCALATED_TO_SUPERVISOR');
    assert.equal(resLowConf.autoDispatched, false, 'Low confidence must never auto-dispatch');
  });
});
