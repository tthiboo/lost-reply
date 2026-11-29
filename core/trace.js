/**
 * core/trace.js
 * Append-only simulation event log.
 *
 * Entry types (string constants exported for consumers):
 *   SENT       – client dispatched a message
 *   RECEIVED   – server received a message
 *   DROPPED    – reply was lost in transit
 *   COMMITTED  – server persisted a record
 *   REJECTED   – server refused a message (idempotency / stale revision)
 *   TIMEOUT    – client timed out waiting for a reply
 *   INFO       – narrative annotation
 */

export const T = {
  SENT:      'sent',
  RECEIVED:  'received',
  DROPPED:   'dropped',
  COMMITTED: 'committed',
  REJECTED:  'rejected',
  TIMEOUT:   'timeout',
  INFO:      'info',
};

export class Trace {
  constructor() {
    /** @type {Array<{tick: number, type: string, detail: string}>} */
    this._entries = [];
  }

  append(tick, type, detail) {
    this._entries.push({ tick, type, detail });
  }

  /** Readonly snapshot. */
  get entries() {
    return this._entries.slice();
  }

  reset() {
    this._entries = [];
  }
}
