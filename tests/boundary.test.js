import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findBoundary } from '../core/explorer.js';
import { adapter as checkout } from '../apps/checkout/adapter.js';
import { adapter as autosave } from '../apps/autosave/adapter.js';

for (const [name, adapter, axis, divergenceTick] of [
  ['checkout', checkout, 'ackDelay', 10],
  ['autosave', autosave, 'olderDelay', 5],
]) {
  test(`${name}: opposite outcomes one tick apart, repaired on both sides`, () => {
    const { passing, failing, firstDifference } = findBoundary(adapter);
    assert.deepEqual(
      Object.keys(adapter.axes).filter(key => passing.params[key] !== failing.params[key]),
      [axis],
    );
    assert.equal(failing.params[axis] - passing.params[axis], 1);
    assert.equal(adapter.invariant(passing.run.outcome), true);
    assert.equal(adapter.invariant(failing.run.outcome), false);
    assert.equal(passing.fixedPasses && failing.fixedPasses, true);
    assert.equal(firstDifference[0].tick, divergenceTick);
    assert.deepEqual(findBoundary(adapter), findBoundary(adapter));
  });
}
