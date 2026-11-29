/**
 * tests/checkout.test.js
 * Node --test coverage for the Checkout scenario.
 *
 * Run:  node --test tests/checkout.test.js
 *       node --test tests/           (all tests)
 */

import { test } from 'node:test';
import assert   from 'node:assert/strict';

import { runCheckout }  from '../apps/checkout/scenario.js';
import { T }            from '../core/trace.js';

// ---------------------------------------------------------------------------
// Broken mode
// ---------------------------------------------------------------------------
test('checkout broken — produces two orders', () => {
  const { outcome } = runCheckout('broken');
  assert.equal(outcome.orderCount, 2,
    'broken mode must create exactly two orders (one per request)');
});

test('checkout broken — trace contains a DROPPED entry', () => {
  const { trace } = runCheckout('broken');
  const dropped = trace.entries.filter(e => e.type === T.DROPPED);
  assert.ok(dropped.length >= 1, 'at least one reply must be dropped');
});

test('checkout broken — trace contains a TIMEOUT entry', () => {
  const { trace } = runCheckout('broken');
  const timeouts = trace.entries.filter(e => e.type === T.TIMEOUT);
  assert.ok(timeouts.length >= 1, 'client must time out');
});

test('checkout broken — two COMMITTED entries (order-A and order-B)', () => {
  const { trace } = runCheckout('broken');
  const committed = trace.entries.filter(e => e.type === T.COMMITTED);
  assert.equal(committed.length, 2,
    'both requests commit independently in broken mode');
  assert.ok(committed[0].detail.includes('order-A'), 'first commit is order-A');
  assert.ok(committed[1].detail.includes('order-B'), 'second commit is order-B');
});

test('checkout broken — no REJECTED entries', () => {
  const { trace } = runCheckout('broken');
  const rejected = trace.entries.filter(e => e.type === T.REJECTED);
  assert.equal(rejected.length, 0, 'broken mode never rejects via idempotency');
});

// ---------------------------------------------------------------------------
// Fixed mode
// ---------------------------------------------------------------------------
test('checkout fixed — produces exactly one order', () => {
  const { outcome } = runCheckout('fixed');
  assert.equal(outcome.orderCount, 1,
    'fixed mode must deduplicate; only one order created');
});

test('checkout fixed — trace contains exactly one COMMITTED entry', () => {
  const { trace } = runCheckout('fixed');
  const committed = trace.entries.filter(e => e.type === T.COMMITTED);
  assert.equal(committed.length, 1, 'server commits only once');
});

test('checkout fixed — trace contains a REJECTED entry for the duplicate', () => {
  const { trace } = runCheckout('fixed');
  const rejected = trace.entries.filter(e => e.type === T.REJECTED);
  assert.ok(rejected.length >= 1, 'retry must be rejected via idempotency key');
  assert.ok(
    rejected.some(e => e.detail.toLowerCase().includes('duplicate')),
    'rejection message must mention duplicate'
  );
});

test('checkout fixed — DROPPED and TIMEOUT still present (same schedule)', () => {
  const { trace } = runCheckout('fixed');
  assert.ok(trace.entries.some(e => e.type === T.DROPPED),
    'drop still happens in fixed mode');
  assert.ok(trace.entries.some(e => e.type === T.TIMEOUT),
    'timeout still happens in fixed mode');
});

// ---------------------------------------------------------------------------
// Replay timing parity
// ---------------------------------------------------------------------------
test('checkout — broken and fixed share the same tick schedule', () => {
  const broken = runCheckout('broken');
  const fixed  = runCheckout('fixed');

  const brokenTicks = broken.trace.entries.map(e => e.tick);
  const fixedTicks  = fixed.trace.entries.map(e => e.tick);

  // The set of distinct ticks used must be identical.
  const brokenSet = [...new Set(brokenTicks)].sort((a, b) => a - b);
  const fixedSet  = [...new Set(fixedTicks)].sort((a, b) => a - b);

  assert.deepEqual(brokenSet, fixedSet,
    'replay must use the identical virtual-time schedule');
});

test('checkout — determinism: two broken runs produce identical traces', () => {
  const run1 = runCheckout('broken');
  const run2 = runCheckout('broken');
  assert.deepEqual(run1.trace.entries, run2.trace.entries);
});

test('checkout — determinism: two fixed runs produce identical traces', () => {
  const run1 = runCheckout('fixed');
  const run2 = runCheckout('fixed');
  assert.deepEqual(run1.trace.entries, run2.trace.entries);
});
