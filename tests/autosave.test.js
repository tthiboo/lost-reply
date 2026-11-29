/**
 * tests/autosave.test.js
 * Node --test coverage for the Autosave scenario.
 *
 * Run:  node --test tests/autosave.test.js
 *       node --test tests/           (all tests)
 */

import { test } from 'node:test';
import assert   from 'node:assert/strict';

import { runAutosave } from '../apps/autosave/scenario.js';
import { T }           from '../core/trace.js';

// ---------------------------------------------------------------------------
// Broken mode
// ---------------------------------------------------------------------------
test('autosave broken — final content is stale "Hello"', () => {
  const { outcome } = runAutosave('broken');
  assert.equal(outcome.content, 'Hello',
    'broken mode must overwrite with the stale write');
});

test('autosave broken — final revision is 1 (stale)', () => {
  const { outcome } = runAutosave('broken');
  assert.equal(outcome.revision, 1,
    'broken mode ends on revision 1 after the stale write');
});

test('autosave broken — two COMMITTED entries', () => {
  const { trace } = runAutosave('broken');
  const committed = trace.entries.filter(e => e.type === T.COMMITTED);
  assert.equal(committed.length, 2,
    'both writes are applied in broken mode');
});

test('autosave broken — no REJECTED entries', () => {
  const { trace } = runAutosave('broken');
  const rejected = trace.entries.filter(e => e.type === T.REJECTED);
  assert.equal(rejected.length, 0, 'broken mode never rejects stale writes');
});

test('autosave broken — rev-2 is committed before rev-1', () => {
  const { trace } = runAutosave('broken');
  const committed = trace.entries.filter(e => e.type === T.COMMITTED);
  assert.ok(committed[0].detail.includes('rev-2'), 'first commit is rev-2');
  assert.ok(committed[1].detail.includes('rev-1'), 'second commit is stale rev-1');
});

// ---------------------------------------------------------------------------
// Fixed mode
// ---------------------------------------------------------------------------
test('autosave fixed — final content is "Hello World"', () => {
  const { outcome } = runAutosave('fixed');
  assert.equal(outcome.content, 'Hello World',
    'fixed mode must preserve the latest write');
});

test('autosave fixed — final revision is 2', () => {
  const { outcome } = runAutosave('fixed');
  assert.equal(outcome.revision, 2,
    'fixed mode must end on revision 2');
});

test('autosave fixed — exactly one COMMITTED entry', () => {
  const { trace } = runAutosave('fixed');
  const committed = trace.entries.filter(e => e.type === T.COMMITTED);
  assert.equal(committed.length, 1, 'only rev-2 should be committed');
  assert.ok(committed[0].detail.includes('rev-2'), 'the committed write is rev-2');
});

test('autosave fixed — stale write is REJECTED', () => {
  const { trace } = runAutosave('fixed');
  const rejected = trace.entries.filter(e => e.type === T.REJECTED);
  assert.ok(rejected.length >= 1, 'stale rev-1 must be rejected');
  assert.ok(
    rejected.some(e => e.detail.includes('rev-1')),
    'rejection message must reference rev-1'
  );
});

// ---------------------------------------------------------------------------
// Replay timing parity
// ---------------------------------------------------------------------------
test('autosave — broken and fixed share the same tick schedule', () => {
  const broken = runAutosave('broken');
  const fixed  = runAutosave('fixed');

  const brokenSet = [...new Set(broken.trace.entries.map(e => e.tick))].sort((a, b) => a - b);
  const fixedSet  = [...new Set(fixed.trace.entries.map(e => e.tick))].sort((a, b) => a - b);

  assert.deepEqual(brokenSet, fixedSet,
    'replay must use the identical virtual-time schedule');
});

test('autosave — determinism: two broken runs produce identical traces', () => {
  const run1 = runAutosave('broken');
  const run2 = runAutosave('broken');
  assert.deepEqual(run1.trace.entries, run2.trace.entries);
});

test('autosave — determinism: two fixed runs produce identical traces', () => {
  const run1 = runAutosave('fixed');
  const run2 = runAutosave('fixed');
  assert.deepEqual(run1.trace.entries, run2.trace.entries);
});

// ---------------------------------------------------------------------------
// Tick ordering sanity
// ---------------------------------------------------------------------------
test('autosave — rev-2 arrives at t=10, stale rev-1 arrives at t=25', () => {
  const { trace } = runAutosave('broken');
  const received = trace.entries.filter(e => e.type === T.RECEIVED);

  const rev2 = received.find(e => e.detail.includes('rev-2'));
  const rev1 = received.find(e => e.detail.includes('rev-1'));

  assert.ok(rev2, 'rev-2 received entry must exist');
  assert.ok(rev1, 'rev-1 received entry must exist');
  assert.ok(rev2.tick < rev1.tick,
    `rev-2 (t=${rev2.tick}) must arrive before rev-1 (t=${rev1.tick})`);
});
