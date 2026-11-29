/**
 * apps/checkout/adapter.js
 * Fault-explorer adapter for the Checkout scenario.
 *
 * Parameters
 * ----------
 * ackMode        'deliver' | 'drop'
 *   Whether the server's first reply reaches the client.
 *
 * ackDelay       0 – 20  (ticks after server commits at t=5)
 *   Only meaningful when ackMode='deliver'. The ack arrives at t = 5 + ackDelay.
 *   When ackMode='drop', ackDelay has no effect on the schedule.
 *
 * retryDeadline  5 | 10 | 15  (ticks after first commit, i.e. absolute tick = 5 + retryDeadline)
 *   The client waits this long from first commit for a reply. If none arrives by
 *   this tick (inclusive), the client retries. If the ack arrives on exactly the
 *   same tick as the deadline, the ack wins and no retry is issued.
 *
 * Schedule (absolute ticks, first commit always at t=5)
 * -------------------------------------------------------
 *   t=0                  client sends request
 *   t=5                  server receives, commits order-A
 *   t = 5+ackDelay       server ack arrives (deliver) or is dropped
 *   t = 5+retryDeadline  deadline; timeout fires only if ack has not arrived yet
 *   t = deadline+5       server receives retry; commits order-B (broken) or deduplicates (fixed)
 *
 * Invariant: exactly one order in the database.
 *
 * Scan totals
 * -----------
 * Delivered combos:  21 (ackDelay 0–20) × 3 (retryDeadline 5/10/15) = 63
 * Dropped combos:    1 (ackDelay irrelevant) × 3 (retryDeadline 5/10/15) = 3
 * Total unique:      66
 *
 * Broken failures arise when a retry is sent (ack missed the deadline or was dropped).
 * These are cases where ackMode='drop' OR ackDelay > retryDeadline.
 *   Dropped:   3 failures
 *   Delivered, ackDelay > retryDeadline:
 *     retryDeadline=5:  ackDelay 6–20 → 15 cases
 *     retryDeadline=10: ackDelay 11–20 → 10 cases
 *     retryDeadline=15: ackDelay 16–20 → 5 cases
 *     Total: 30 delivered failures
 *   Grand total broken: 3 + 30 = 33
 */

import { runScenario } from '../../core/scenario.js';
import { T } from '../../core/trace.js';

// ---------------------------------------------------------------------------
// Axes
// ---------------------------------------------------------------------------

/** @type {string[]} */
const ACK_MODES = ['deliver', 'drop'];
/** @type {number[]} 0..20 */
const ACK_DELAYS = Array.from({ length: 21 }, (_, i) => i);
/** @type {number[]} */
const RETRY_DEADLINES = [5, 10, 15];

export const adapter = {
  defaults: {
    ackMode:       'drop',
    ackDelay:      5,
    retryDeadline: 10,
  },

  axes: {
    ackMode:       ACK_MODES,
    ackDelay:      ACK_DELAYS,
    retryDeadline: RETRY_DEADLINES,
  },

  /**
   * When ackMode='drop', ackDelay has no effect. Collapse those combinations
   * to a single scan per retryDeadline value.
   */
  dedupe(params) {
    if (params.ackMode === 'drop') return `drop|${params.retryDeadline}`;
    return `deliver|${params.ackDelay}|${params.retryDeadline}`;
  },

  /**
   * @param {{ ackMode: string, ackDelay: number, retryDeadline: number }} params
   * @param {'broken'|'fixed'} mode
   */
  simulate(params, mode) {
    const { ackMode, ackDelay, retryDeadline } = params;
    const idemKey = mode === 'fixed' ? 'order-key-abc123' : null;
    const keyNote = idemKey ? ` [key: ${idemKey}]` : ' [no key]';

    return runScenario((scheduler, trace) => {
      const idempotencyStore = new Map();
      const orders = [];

      function commit(tick) {
        const existing = idemKey ? idempotencyStore.get(idemKey) : undefined;
        if (existing !== undefined) {
          trace.append(tick, T.REJECTED,
            `Duplicate key — returning existing ${existing} (no new order created)`);
          return existing;
        }
        const id = `order-${String.fromCharCode(65 + orders.length)}`;
        orders.push(id);
        if (idemKey) idempotencyStore.set(idemKey, id);
        trace.append(tick, T.COMMITTED, `Server committed ${id}`);
        return id;
      }

      // t=0 — client sends initial request
      scheduler.schedule(0, (tick) => {
        trace.append(tick, T.SENT, `Client → Server: POST /checkout${keyNote}`);

        // t=5 — server receives, commits order-A
        scheduler.schedule(5, (tick2) => {
          trace.append(tick2, T.RECEIVED, 'Server received checkout request');
          const orderId = commit(tick2);

          if (ackMode === 'drop') {
            trace.append(tick2, T.DROPPED, `Server reply (${orderId}) lost in transit`);
          } else {
            // Schedule ack delivery at t = 5 + ackDelay (from t=0)
            // tick2 is already 5, so offset = ackDelay
            scheduler.schedule(ackDelay, (tick3) => {
              trace.append(tick3, T.RECEIVED, `Client received ack: ${orderId}`);
            });
          }
        });
      });

      // Deadline fires at absolute tick = 5 + retryDeadline.
      // We schedule it from t=0 with offset = 5 + retryDeadline.
      const deadlineTick = 5 + retryDeadline;

      // We track whether the ack arrived at or before the deadline using a closure flag.
      // The ack is scheduled inside the t=5 callback at offset ackDelay from tick2 (=5),
      // so its absolute tick = 5 + ackDelay.
      //
      // "First ack at same tick as deadline wins" means:
      //   if ackDelay <= retryDeadline AND ackMode='deliver' → ack wins, no retry.
      //   otherwise → timeout fires.
      //
      // We implement this purely from the absolute ticks: the ack event fires at
      // tick 5+ackDelay; the deadline event fires at tick 5+retryDeadline.
      // The scheduler drains in tick order; ties share the same tick.
      // We use a flag set by the ack event and read by the deadline event.
      let ackReceived = false;

      // Override the ack delivery to also set the flag.
      // We re-schedule both so they're enqueued in the right order.
      //
      // Actually — the simplest and most transparent approach is to record the
      // ack arrival tick and compare inside the deadline handler.
      const ackArrivalTick = ackMode === 'deliver' ? 5 + ackDelay : Infinity;

      scheduler.schedule(5 + retryDeadline, (deadlineTk) => {
        // Ack wins if it arrived at or before this tick.
        if (ackArrivalTick <= deadlineTk) {
          // No timeout — ack already noted in the trace by the ack handler above.
          return;
        }

        trace.append(deadlineTk, T.TIMEOUT,
          `Client: no reply by deadline (t=${deadlineTk}) — retrying`);
        trace.append(deadlineTk, T.SENT,
          `Client → Server: POST /checkout (retry)${keyNote}`);

        // Retry arrives at server 5 ticks later.
        scheduler.schedule(5, (retryTk) => {
          trace.append(retryTk, T.RECEIVED, 'Server received retry request');
          const orderId = commit(retryTk);
          trace.append(retryTk, T.RECEIVED, `Client received confirmation: ${orderId}`);
        });
      });

      return () => ({
        orders: orders.slice(),
        orderCount: orders.length,
        idempotent: Boolean(idemKey),
      });
    });
  },

  /** Exactly one order must exist. */
  invariant(outcome) {
    return outcome.orderCount === 1;
  },

  /** Short label for display. */
  label(params) {
    const { ackMode, ackDelay, retryDeadline } = params;
    if (ackMode === 'drop') return `drop · deadline=${retryDeadline}`;
    return `deliver · delay=${ackDelay} · deadline=${retryDeadline}`;
  },
};

// ---------------------------------------------------------------------------
// Legacy named exports for existing tests
// ---------------------------------------------------------------------------

/**
 * runCheckout(mode) — default params, used by existing regression tests.
 * Default: ackMode='drop', ackDelay=5 (irrelevant when dropped), retryDeadline=10.
 * This reproduces the original scenario exactly.
 */
export function runCheckout(mode) {
  return adapter.simulate(adapter.defaults, mode);
}
