import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const mod = await import(join(__dirname, '../dist/index.mjs'));

const VALID_CFG = {
  sourceId: 'kb-handbook-core',
  domain: 'engineering',
  ownerTeam: 'context-ops',
  refreshMinutes: 60,
  accessScope: 'internal',
  escalationThreshold: 3,
};

describe('Context Config Diagnostics & Escalation Engine', () => {
  test('normal case: valid config passes and routes config fix vs automation escalation', () => {
    const diag = mod.validateContextSourceConfig(VALID_CFG);
    assert.equal(diag.valid, true);
    assert.equal(diag.issues.length, 0);

    const cfgFix = mod.diagnoseAndRouteIncident(
      { sourceId: 'kb-handbook-core', category: 'STALE_INDEX', consecutiveFailures: 1, httpStatus: 200, message: 'index lag 95m' },
      VALID_CFG
    );
    assert.equal(cfgFix.action, 'FIX_CONFIG');
    assert.equal(cfgFix.runbookCode, 'CFG_REFRESH_CADENCE');

    const escAuto = mod.diagnoseAndRouteIncident(
      { sourceId: 'kb-handbook-core', category: 'SCHEMA_DRIFT', consecutiveFailures: 3, httpStatus: 422, message: 'column type mismatch' },
      VALID_CFG
    );
    assert.equal(escAuto.action, 'ESCALATE_AUTOMATION');
  });

  test('empty input: rejects missing sourceId, empty ownerTeam, and empty eval suite', () => {
    assert.equal(typeof mod.ContextConfigError, 'function');
    assert.throws(() => mod.validateContextSourceConfig({ ...VALID_CFG, sourceId: '' }), mod.ContextConfigError);
    assert.throws(() => mod.validateContextSourceConfig({ ...VALID_CFG, ownerTeam: '  ' }), mod.ContextConfigError);
    assert.throws(() => mod.evaluateContextTriageSuite([]), mod.ContextConfigError);
  });

  test('malformed input: rejects non-finite refreshMinutes and invalid accessScope', () => {
    assert.throws(() => mod.validateContextSourceConfig({ ...VALID_CFG, refreshMinutes: Number.NaN }), mod.ContextConfigError);
    assert.throws(() => mod.validateContextSourceConfig({ ...VALID_CFG, accessScope: 'world-writable' }), mod.ContextConfigError);
    assert.throws(() => mod.diagnoseAndRouteIncident(null, VALID_CFG), mod.ContextConfigError);
  });

  test('boundary values: enforces 1..1440 refresh window and exact escalationThreshold cutoff', () => {
    assert.equal(mod.validateContextSourceConfig({ ...VALID_CFG, refreshMinutes: 1 }).valid, true);
    assert.equal(mod.validateContextSourceConfig({ ...VALID_CFG, refreshMinutes: 1440 }).valid, true);
    assert.throws(() => mod.validateContextSourceConfig({ ...VALID_CFG, refreshMinutes: 0 }), mod.ContextConfigError);
    assert.throws(() => mod.validateContextSourceConfig({ ...VALID_CFG, refreshMinutes: 1441 }), mod.ContextConfigError);

    const below = mod.diagnoseAndRouteIncident(
      { sourceId: 'kb-handbook-core', category: 'UPSTREAM_5XX', consecutiveFailures: 2, httpStatus: 503, message: 'transient 503' },
      VALID_CFG
    );
    assert.equal(below.action, 'FIX_CONFIG');

    const atCutoff = mod.diagnoseAndRouteIncident(
      { sourceId: 'kb-handbook-core', category: 'UPSTREAM_5XX', consecutiveFailures: 3, httpStatus: 503, message: 'persistent 503' },
      VALID_CFG
    );
    assert.equal(atCutoff.action, 'ESCALATE_VENDOR');
  });

  test('dependency failure: source mismatch and failing probe throw ContextDependencyError', () => {
    assert.equal(typeof mod.ContextDependencyError, 'function');
    assert.throws(
      () => mod.diagnoseAndRouteIncident({ sourceId: 'other-src', category: 'UPSTREAM_5XX', consecutiveFailures: 1, httpStatus: 502, message: 'bad gateway' }, VALID_CFG),
      mod.ContextDependencyError
    );
    assert.throws(
      () => mod.diagnoseAndRouteIncident(
        { sourceId: 'kb-handbook-core', category: 'UPSTREAM_5XX', consecutiveFailures: 1, httpStatus: 502, message: 'probe fail' },
        VALID_CFG,
        () => { throw new Error('connector socket closed'); }
      ),
      mod.ContextDependencyError
    );
  });

  test('invariant property: redacts secret tokens in summaries and maintains bounded passRate', () => {
    const decision = mod.diagnoseAndRouteIncident(
      { sourceId: 'kb-handbook-core', category: 'AUTH_EXPIRED', consecutiveFailures: 4, httpStatus: 401, message: 'token=sk_live_secret999 rejected' },
      VALID_CFG
    );
    assert.equal(decision.action, 'ESCALATE_AUTOMATION');
    assert.equal(decision.summary.includes('sk_live_secret999'), false);
    assert.equal(decision.summary.includes('[REDACTED]'), true);
  });

  test('eval benchmark: governed diagnostics lift fixed 12-case pass rate over baseline', () => {
    const { baseline, governed } = mod.benchmarkContextDiagnostics();
    assert.equal(baseline.total, 12);
    assert.equal(governed.total, 12);
    assert.ok(baseline.passRate >= 0 && baseline.passRate <= 1);
    assert.ok(governed.passRate > baseline.passRate);
    assert.equal(governed.passRate, 1);
  });
});
