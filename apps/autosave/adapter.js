/**
 * apps/autosave/adapter.js
 * Fault-explorer adapter for the Autosave scenario.
 *
 * Parameters
 * ----------
 * olderDelay   0–25  (transit ticks for rev-1, sent at t=0; arrives at t=olderDelay)
 * newerDelay   0–25  (transit ticks for rev-2, sent at t=5; arrives at t=5+newerDelay)
 *
 * When both writes arrive at the same tick, rev-1 is applied first then rev-2
 * (deterministic tie-breaking by revision number, oldest first). This means a
 * tie never causes a failure in fixed mode (rev-2 always wins the last commit)
 * and also never causes a failure in broken mode either — rev-2 overwrites rev-1.
 *
 * A broken failure (stale overwrite) occurs when rev-1 arrives STRICTLY AFTER rev-2:
 *   olderDelay > 5 + newerDelay
 *
 * Invariant: final revision = 2 (newest write survives).
 *
 * Scan totals
 * -----------
 * olderDelay: 0–25 → 26 values
 * newerDelay: 0–25 → 26 values
 * Total: 676 pairs
 *
 * Broken failures: cases where olderDelay > 5 + newerDelay
 *   For each newerDelay n (0–25), olderDelay must be > 5+n AND ≤ 25.
 *   newerDelay=0:  olderDelay 6–25 → 20 failures
 *   newerDelay=1:  olderDelay 7–25 → 19
 *   newerDelay=2:  olderDelay 8–25 → 18
 *   newerDelay=3:  olderDelay 9–25 → 17
 *   newerDelay=4:  olderDelay 10–25 → 16
 *   newerDelay=5:  olderDelay 11–25 → 15
 *   newerDelay=6:  olderDelay 12–25 → 14
 *   newerDelay=7:  olderDelay 13–25 → 13
 *   newerDelay=8:  olderDelay 14–25 → 12
 *   newerDelay=9:  olderDelay 15–25 → 11
 *   newerDelay=10: olderDelay 16–25 → 10
 *   newerDelay=11: olderDelay 17–25 → 9
 *   newerDelay=12: olderDelay 18–25 → 8
 *   newerDelay=13: olderDelay 19–25 → 7
 *   newerDelay=14: olderDelay 20–25 → 6
 *   newerDelay=15: olderDelay 21–25 → 5
 *   newerDelay=16: olderDelay 22–25 → 4
 *   newerDelay=17: olderDelay 23–25 → 3
 *   newerDelay=18: olderDelay 24–25 → 2
 *   newerDelay=19: olderDelay 25    → 1
 *   newerDelay=20–25: 0 (5+n ≥ 25, no olderDelay > 25 in range)
 *   Sum: 20+19+…+1+0×6 = 210
 *
 * Fixed failures: 0 (revision guard prevents any stale overwrite).
 */

import { runScenario } from '../../core/scenario.js';
import { T } from '../../core/trace.js';

const DELAYS = Array.from({ length: 26 }, (_, i) => i); // 0..25

export const adapter = {
  defaults: {
    olderDelay: 25,
    newerDelay: 5,
  },

  axes: {
    olderDelay: DELAYS,
    newerDelay: DELAYS,
  },

  /**
   * @param {{ olderDelay: number, newerDelay: number }} params
   * @param {'broken'|'fixed'} mode
   */
  simulate(params, mode) {
    const { olderDelay, newerDelay } = params;

    return runScenario((scheduler, trace) => {
      const doc = { content: '', revision: 0 };

      function serverWrite(tick, revision, content) {
        if (mode === 'fixed' && revision <= doc.revision) {
          trace.append(tick, T.REJECTED,
            `Server rejected rev-${revision} "${content}" (current rev is ${doc.revision})`);
          return;
        }
        doc.revision = revision;
        doc.content = content;
        trace.append(tick, T.COMMITTED, `Server committed rev-${revision}: "${content}"`);
      }

      // t=0: client sends rev-1 "Hello", delayed olderDelay ticks
      scheduler.schedule(0, (tick) => {
        trace.append(tick, T.SENT,
          `Client → Server: save rev-1 "Hello" (delay ${olderDelay} ticks)`);
        scheduler.schedule(olderDelay, (tick2) => {
          trace.append(tick2, T.RECEIVED, 'Server received rev-1 "Hello"');
          serverWrite(tick2, 1, 'Hello');
        });
      });

      // t=5: client sends rev-2 "Hello World", delayed newerDelay ticks
      scheduler.schedule(5, (tick) => {
        trace.append(tick, T.SENT,
          `Client → Server: save rev-2 "Hello World" (delay ${newerDelay} ticks)`);
        scheduler.schedule(newerDelay, (tick2) => {
          trace.append(tick2, T.RECEIVED, 'Server received rev-2 "Hello World"');
          serverWrite(tick2, 2, 'Hello World');
        });
      });

      // Tie-breaking: the scheduler drains in tick order. When olderDelay === 5+newerDelay,
      // rev-1 and rev-2 arrive at the same tick. The scheduler preserves insertion order
      // for equal ticks — rev-1 is scheduled first (from t=0) so it fires first. Rev-2
      // then overwrites it. This is correct for both modes: broken ends on rev-2 (fine),
      // fixed ends on rev-2 (fine). No failure at equal arrival.

      return () => ({
        content: doc.content,
        revision: doc.revision,
      });
    });
  },

  /** Newest revision (2) must survive. */
  invariant(outcome) {
    return outcome.revision === 2;
  },

  label(params) {
    return `older=${params.olderDelay} · newer=${params.newerDelay}`;
  },
};

// ---------------------------------------------------------------------------
// Legacy named exports for existing tests
// ---------------------------------------------------------------------------

/**
 * runAutosave(mode) — default params (olderDelay=25, newerDelay=5).
 * Preserves the original scenario exactly.
 */
export function runAutosave(mode) {
  return adapter.simulate(adapter.defaults, mode);
}
