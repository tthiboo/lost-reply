/**
 * core/scheduler.js
 * Virtual-clock deterministic event queue.
 * No external dependencies. All time values are integer ticks.
 */

export class Scheduler {
  constructor() {
    /** @type {Array<{tick: number, fn: function}>} */
    this._queue = [];
    this._currentTick = 0;
  }

  /** Enqueue fn to fire at (currentTick + tickOffset). */
  schedule(tickOffset, fn) {
    const tick = this._currentTick + tickOffset;
    this._queue.push({ tick, fn });
    // Keep sorted by tick so drain is O(n) with no extra sort passes.
    this._queue.sort((a, b) => a.tick - b.tick);
  }

  /**
   * Drain the queue in tick order.
   * Each fn may call schedule() to enqueue further events;
   * those are inserted in sorted order before the next iteration.
   * Returns the final tick reached.
   */
  run() {
    while (this._queue.length > 0) {
      const { tick, fn } = this._queue.shift();
      this._currentTick = tick;
      fn(tick);
      // Re-sort in case fn enqueued new events.
      this._queue.sort((a, b) => a.tick - b.tick);
    }
    return this._currentTick;
  }

  get currentTick() {
    return this._currentTick;
  }

  reset() {
    this._queue = [];
    this._currentTick = 0;
  }
}
