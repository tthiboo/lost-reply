import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adapter } from '../apps/checkout/adapter.js';
import { deriveClientState } from '../apps/checkout/client-state.js';

for (const mode of ['broken', 'fixed']) {
  test(`${mode}: all 33 on-time replies confirm the original order`, () => {
    for (const retryDeadline of adapter.axes.retryDeadline) {
      for (const ackDelay of adapter.axes.ackDelay.filter(delay => delay <= retryDeadline)) {
        const { trace } = adapter.simulate({ ackMode: 'deliver', ackDelay, retryDeadline }, mode);
        assert.deepEqual(deriveClientState(trace.entries), {
          status: 'confirmed',
          attempts: 1,
          key: mode === 'fixed' ? 'order-key-abc123' : '—',
          confirmed: 'order-A',
        });
      }
    }
  });
}

test('Checkout preserves the first confirmed order when the old reply arrives late', () => {
  const { trace } = adapter.simulate({ ackMode: 'deliver', ackDelay: 20, retryDeadline: 5 }, 'broken');
  assert.equal(deriveClientState(trace.entries).confirmed, 'order-B');
});

test('Checkout still confirms after a dropped original reply', () => {
  const { trace } = adapter.simulate(adapter.defaults, 'fixed');
  assert.equal(deriveClientState(trace.entries).confirmed, 'order-A');
  assert.equal(deriveClientState(trace.entries).attempts, 2);
});
