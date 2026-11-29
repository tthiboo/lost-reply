/**
 * tests/explorer.test.js
 * Tests for the fault explorer, adapter scan results, timing edge cases,
 * fixture round-trips, and URL input validation.
 *
 * Run:  node --test tests/explorer.test.js
 *       node --test tests/           (all)
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { scanAll, findReproducer } from '../core/explorer.js';
import { toFixture, fromFixture, encodeURL, decodeURL, FIXTURE_VERSION } from '../core/fixture.js';
import { adapter as checkoutAdapter } from '../apps/checkout/adapter.js';
import { adapter as autosaveAdapter } from '../apps/autosave/adapter.js';
import { T } from '../core/trace.js';

// ---------------------------------------------------------------------------
// Checkout scan
// ---------------------------------------------------------------------------

describe('checkout scan', () => {
  // Run once; reuse results.
  let scanResult;
  test('scan completes without error', (t) => {
    scanResult = scanAll(checkoutAdapter);
  });

  test('scans exactly 66 unique combinations', () => {
    const r = scanAll(checkoutAdapter);
    assert.equal(r.total, 66,
      `Expected 66 unique combos (63 delivered + 3 dropped), got ${r.total}`);
  });

  test('broken mode produces exactly 33 failures', () => {
    const r = scanAll(checkoutAdapter);
    assert.equal(r.brokenFailures, 33,
      `Expected 33 broken failures, got ${r.brokenFailures}`);
  });

  test('fixed mode produces 0 failures', () => {
    const r = scanAll(checkoutAdapter);
    assert.equal(r.fixedFailures, 0,
      `Fixed mode must pass invariant for all 66 combinations, got ${r.fixedFailures} failures`);
  });

  test('firstReproducer is non-null', () => {
    const r = scanAll(checkoutAdapter);
    assert.ok(r.firstReproducer !== null, 'At least one reproducer must be found');
  });

  test('firstReproducer broken outcome has orderCount > 1', () => {
    const r = scanAll(checkoutAdapter);
    assert.ok(r.firstReproducer.brokenOutcome.orderCount > 1,
      'Reproducer broken outcome must violate the invariant');
  });

  test('firstReproducer fixed outcome has orderCount === 1', () => {
    const r = scanAll(checkoutAdapter);
    assert.equal(r.firstReproducer.fixedOutcome.orderCount, 1,
      'Reproducer fixed outcome must satisfy the invariant');
  });
});

// ---------------------------------------------------------------------------
// Checkout timing edge: ack arrives exactly at deadline (ack wins, no retry)
// ---------------------------------------------------------------------------

describe('checkout timing edge', () => {
  // ackMode='deliver', ackDelay=10, retryDeadline=10 → ack arrives at t=15, deadline at t=15
  // Ack wins → no retry → one order → invariant holds in broken mode too.
  const edgeParams = { ackMode: 'deliver', ackDelay: 10, retryDeadline: 10 };

  test('ack at deadline=10 produces one order in broken mode', () => {
    const result = checkoutAdapter.simulate(edgeParams, 'broken');
    assert.equal(result.outcome.orderCount, 1,
      'When ack arrives on the deadline tick, no retry; one order');
  });

  test('ack at deadline=10 — no TIMEOUT entry', () => {
    const result = checkoutAdapter.simulate(edgeParams, 'broken');
    const timeouts = result.trace.entries.filter(e => e.type === T.TIMEOUT);
    assert.equal(timeouts.length, 0, 'No timeout when ack wins the tie');
  });

  test('ack one tick late (delay=11, deadline=10) triggers retry in broken mode', () => {
    const result = checkoutAdapter.simulate(
      { ackMode: 'deliver', ackDelay: 11, retryDeadline: 10 }, 'broken'
    );
    assert.equal(result.outcome.orderCount, 2, 'Late ack → retry → two orders');
  });

  test('ack one tick early (delay=9, deadline=10) — no retry', () => {
    const result = checkoutAdapter.simulate(
      { ackMode: 'deliver', ackDelay: 9, retryDeadline: 10 }, 'broken'
    );
    assert.equal(result.outcome.orderCount, 1, 'Early ack → no retry → one order');
  });
});

// ---------------------------------------------------------------------------
// Checkout: late reply trace (ack arrives after retry already committed)
// ---------------------------------------------------------------------------

describe('checkout late reply trace', () => {
  // ackMode='deliver', ackDelay=20, retryDeadline=5
  // Ack arrives at t=25; deadline at t=10; retry commits at t=15.
  // Client receives retry confirmation at t=15 AND late ack at t=25.
  const params = { ackMode: 'deliver', ackDelay: 20, retryDeadline: 5 };

  test('late reply still arrives in trace', () => {
    const result = checkoutAdapter.simulate(params, 'broken');
    const received = result.trace.entries.filter(e => e.type === T.RECEIVED);
    // Should contain ack at t=25 and retry confirmation at t=15
    const lateAck = received.find(e => e.tick === 25 && e.detail.includes('ack'));
    assert.ok(lateAck, 'Late ack entry must appear in trace at t=25');
  });

  test('retry confirmation arrives before late ack', () => {
    const result = checkoutAdapter.simulate(params, 'broken');
    const received = result.trace.entries.filter(e => e.type === T.RECEIVED);
    const confirmation = received.find(e => e.detail.includes('confirmation'));
    const lateAck = received.find(e => e.detail.includes('ack: order-A'));
    assert.ok(confirmation, 'retry confirmation must exist');
    assert.ok(lateAck, 'late ack must exist');
    assert.ok(confirmation.tick < lateAck.tick,
      `confirmation (t=${confirmation.tick}) must precede late ack (t=${lateAck.tick})`);
  });

  test('broken mode has two orders despite late ack', () => {
    const result = checkoutAdapter.simulate(params, 'broken');
    assert.equal(result.outcome.orderCount, 2);
  });

  test('fixed mode has one order despite late ack', () => {
    const result = checkoutAdapter.simulate(params, 'fixed');
    assert.equal(result.outcome.orderCount, 1);
  });
});

// ---------------------------------------------------------------------------
// Autosave scan
// ---------------------------------------------------------------------------

describe('autosave scan', () => {
  test('scans exactly 676 combinations', () => {
    const r = scanAll(autosaveAdapter);
    assert.equal(r.total, 676, `Expected 676 (26×26), got ${r.total}`);
  });

  test('broken mode produces exactly 210 failures', () => {
    const r = scanAll(autosaveAdapter);
    assert.equal(r.brokenFailures, 210, `Expected 210 broken failures, got ${r.brokenFailures}`);
  });

  test('fixed mode produces 0 failures', () => {
    const r = scanAll(autosaveAdapter);
    assert.equal(r.fixedFailures, 0, `Expected 0 fixed failures, got ${r.fixedFailures}`);
  });

  test('firstReproducer broken outcome has revision < 2', () => {
    const r = scanAll(autosaveAdapter);
    assert.ok(r.firstReproducer.brokenOutcome.revision < 2);
  });

  test('firstReproducer fixed outcome has revision === 2', () => {
    const r = scanAll(autosaveAdapter);
    assert.equal(r.firstReproducer.fixedOutcome.revision, 2);
  });
});

// ---------------------------------------------------------------------------
// Autosave timing edge: rev-1 and rev-2 arrive at the same tick
// ---------------------------------------------------------------------------

describe('autosave tie-breaking', () => {
  // olderDelay=10, newerDelay=5 → rev-1 arrives at t=10, rev-2 at t=5+5=10. Tie.
  const tieParams = { olderDelay: 10, newerDelay: 5 };

  test('tied arrivals: rev-2 ends up committed (oldest first, newest last)', () => {
    const result = autosaveAdapter.simulate(tieParams, 'broken');
    assert.equal(result.outcome.revision, 2, 'Rev-2 must win when arrivals tie');
    assert.equal(result.outcome.content, 'Hello World');
  });

  test('tied arrivals: invariant holds in broken mode', () => {
    const result = autosaveAdapter.simulate(tieParams, 'broken');
    assert.ok(autosaveAdapter.invariant(result.outcome),
      'Tie is not a failure — rev-2 wins');
  });

  test('stale arrives one tick late — broken mode fails', () => {
    // olderDelay=11, newerDelay=5 → rev-1 at t=11, rev-2 at t=10. Rev-1 is LATER.
    const result = autosaveAdapter.simulate({ olderDelay: 11, newerDelay: 5 }, 'broken');
    assert.equal(result.outcome.revision, 1, 'Rev-1 overwrites in broken mode');
    assert.ok(!autosaveAdapter.invariant(result.outcome));
  });

  test('stale arrives one tick late — fixed mode holds', () => {
    const result = autosaveAdapter.simulate({ olderDelay: 11, newerDelay: 5 }, 'fixed');
    assert.equal(result.outcome.revision, 2);
    assert.ok(autosaveAdapter.invariant(result.outcome));
  });
});

// ---------------------------------------------------------------------------
// Fixture serialisation round-trip
// ---------------------------------------------------------------------------

describe('fixture round-trip', () => {
  test('toFixture / fromFixture preserves all fields', () => {
    const result = checkoutAdapter.simulate(checkoutAdapter.defaults, 'broken');
    const fixture = toFixture(
      'checkout',
      checkoutAdapter.defaults,
      'broken',
      result.outcome,
      result.trace
    );
    const parsed = fromFixture(fixture);
    assert.equal(parsed.version, FIXTURE_VERSION);
    assert.equal(parsed.app, 'checkout');
    assert.deepEqual(parsed.params, checkoutAdapter.defaults);
    assert.equal(parsed.mode, 'broken');
    assert.deepEqual(parsed.trace, result.trace.entries);
  });

  test('fromFixture rejects wrong version', () => {
    assert.throws(
      () => fromFixture({ version: 99, app: 'checkout', params: {}, trace: [] }),
      /Unknown fixture version/
    );
  });

  test('fromFixture rejects non-object', () => {
    assert.throws(() => fromFixture(null), /object/);
    assert.throws(() => fromFixture('string'), /object/);
  });

  test('fromFixture rejects missing trace', () => {
    assert.throws(
      () => fromFixture({ version: 1, app: 'checkout', params: {}, outcome: {} }),
      /trace/
    );
  });

  test('JSON serialise + parse round-trip is lossless', () => {
    const result = autosaveAdapter.simulate({ olderDelay: 25, newerDelay: 5 }, 'fixed');
    const fixture = toFixture('autosave', { olderDelay: 25, newerDelay: 5 }, 'fixed',
      result.outcome, result.trace);
    const json = JSON.stringify(fixture);
    const parsed = fromFixture(JSON.parse(json));
    assert.deepEqual(parsed.outcome, result.outcome);
    assert.deepEqual(parsed.trace, result.trace.entries);
  });
});

// ---------------------------------------------------------------------------
// URL encode / decode
// ---------------------------------------------------------------------------

describe('URL encode/decode', () => {
  const axes = checkoutAdapter.axes;
  const defaults = checkoutAdapter.defaults;

  test('encodeURL produces parseable query string', () => {
    const qs = encodeURL(defaults);
    const sp = new URLSearchParams(qs);
    assert.equal(sp.get('ackMode'), 'drop');
    assert.equal(sp.get('ackDelay'), '5');
    assert.equal(sp.get('retryDeadline'), '10');
  });

  test('decodeURL exact values round-trips cleanly', () => {
    const qs = encodeURL(defaults);
    const { params, warnings } = decodeURL('?' + qs, axes, defaults);
    assert.deepEqual(params, defaults);
    assert.deepEqual(warnings, []);
  });

  test('decodeURL clamps out-of-range numeric value to nearest axis member', () => {
    const { params, warnings } = decodeURL('?ackDelay=999', axes, defaults);
    assert.equal(params.ackDelay, 20, 'Should clamp to 20 (max)');
    assert.ok(warnings.some(w => w.includes('clamped')), 'Should warn about clamping');
  });

  test('decodeURL clamps negative value to nearest (0)', () => {
    const { params, warnings } = decodeURL('?ackDelay=-5', axes, defaults);
    assert.equal(params.ackDelay, 0);
    assert.ok(warnings.length > 0);
  });

  test('decodeURL ignores unknown keys', () => {
    const { params, warnings } = decodeURL('?unknownParam=xyz', axes, defaults);
    assert.deepEqual(params, defaults);
    assert.deepEqual(warnings, []);
  });

  test('decodeURL warns on invalid string enum', () => {
    const { params, warnings } = decodeURL('?ackMode=invalid', axes, defaults);
    assert.ok(warnings.length > 0);
    assert.ok(axes.ackMode.includes(params.ackMode),
      'Should fall back to a valid axis member');
  });

  test('decodeURL warns on non-numeric value for numeric axis', () => {
    const { params, warnings } = decodeURL('?ackDelay=abc', axes, defaults);
    assert.equal(params.ackDelay, defaults.ackDelay, 'Falls back to default');
    assert.ok(warnings.length > 0);
  });

  test('decodeURL retryDeadline clamped to nearest of [5,10,15]', () => {
    const { params } = decodeURL('?retryDeadline=12', axes, defaults);
    // 12 is equidistant from 10 and 15 — nearest is 10 (Math.abs(10-12)=2, Math.abs(15-12)=3)
    assert.equal(params.retryDeadline, 10);
  });

  test('autosave axes round-trip', () => {
    const asAxes = autosaveAdapter.axes;
    const asDefaults = autosaveAdapter.defaults;
    const qs = encodeURL(asDefaults);
    const { params, warnings } = decodeURL('?' + qs, asAxes, asDefaults);
    assert.deepEqual(params, asDefaults);
    assert.deepEqual(warnings, []);
  });
});

// ---------------------------------------------------------------------------
// findReproducer convenience wrapper
// ---------------------------------------------------------------------------

describe('findReproducer', () => {
  test('returns non-null for checkout', () => {
    const r = findReproducer(checkoutAdapter);
    assert.ok(r !== null);
  });

  test('returns non-null for autosave', () => {
    const r = findReproducer(autosaveAdapter);
    assert.ok(r !== null);
  });

  test('reproducer params are within adapter axes', () => {
    const r = findReproducer(checkoutAdapter);
    for (const [key, value] of Object.entries(r.params)) {
      if (checkoutAdapter.axes[key]) {
        assert.ok(
          checkoutAdapter.axes[key].includes(value),
          `${key}=${value} must be in axis`
        );
      }
    }
  });
});
