/**
 * core/fixture.js
 * Serialise / deserialise scenario snapshots for sharing and regression.
 *
 * Fixture format (version 1):
 * {
 *   version:  1,
 *   app:      string,          e.g. "checkout"
 *   params:   { … },
 *   mode:     "broken"|"fixed",
 *   outcome:  { … },
 *   trace:    [ { tick, type, detail }, … ],
 * }
 *
 * URL encoding: each axis key becomes a query param, e.g.
 *   ?ackMode=drop&ackDelay=5&retryDeadline=10
 * Values not present in the axis set are silently clamped to the nearest member.
 */

export const FIXTURE_VERSION = 1;

/**
 * Build a fixture object.
 *
 * @param {string} app
 * @param {object} params
 * @param {string} mode   'broken' | 'fixed'
 * @param {object} outcome
 * @param {import('./trace.js').Trace} trace
 * @returns {object}
 */
export function toFixture(app, params, mode, outcome, trace) {
  return {
    version: FIXTURE_VERSION,
    app,
    params: { ...params },
    mode,
    outcome: { ...outcome },
    trace: trace.entries,
  };
}

/**
 * Validate a fixture object.
 * Returns the fixture if valid, throws with a descriptive message otherwise.
 *
 * @param {unknown} raw
 * @returns {object}
 */
export function fromFixture(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Fixture must be an object');
  if (raw.version !== FIXTURE_VERSION) {
    throw new Error(`Unknown fixture version: ${raw.version} (expected ${FIXTURE_VERSION})`);
  }
  if (typeof raw.app !== 'string') throw new Error('Fixture missing app field');
  if (!raw.params || typeof raw.params !== 'object') throw new Error('Fixture missing params');
  if (!Array.isArray(raw.trace)) throw new Error('Fixture trace must be an array');
  return raw;
}

/**
 * Encode params as a URLSearchParams string.
 *
 * @param {object} params
 * @returns {string}  e.g. "ackMode=drop&ackDelay=5&retryDeadline=10"
 */
export function encodeURL(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    sp.set(k, String(v));
  }
  return sp.toString();
}

/**
 * Decode URL search string into params, clamping each value to the nearest
 * member of its axis set. Unknown keys are ignored.
 *
 * Returns { params, warnings } where warnings is an array of human-readable
 * strings describing any clamping that occurred.
 *
 * @param {string} search        e.g. location.search
 * @param {Record<string, any[]>} axes
 * @param {object} defaults
 * @returns {{ params: object, warnings: string[] }}
 */
export function decodeURL(search, axes, defaults) {
  const sp = new URLSearchParams(search);
  const params = { ...defaults };
  const warnings = [];

  for (const [key, axisValues] of Object.entries(axes)) {
    if (!sp.has(key)) continue;
    const raw = sp.get(key);

    // Try exact match first (works for strings and numbers stored as strings).
    const exact = axisValues.find(v => String(v) === raw);
    if (exact !== undefined) {
      params[key] = exact;
      continue;
    }

    // Try numeric clamping if all axis values are numbers.
    const allNumeric = axisValues.every(v => typeof v === 'number');
    if (allNumeric) {
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        warnings.push(`"${key}=${raw}" is not a number — using default (${defaults[key]})`);
        continue;
      }
      // Clamp to nearest axis value.
      const clamped = axisValues.reduce((best, v) =>
        Math.abs(v - n) < Math.abs(best - n) ? v : best
      );
      if (clamped !== n) {
        warnings.push(`"${key}=${raw}" clamped to ${clamped} (nearest valid value)`);
      }
      params[key] = clamped;
      continue;
    }

    // Unknown string value — use first axis member and warn.
    warnings.push(`"${key}=${raw}" is not a valid option — using ${axisValues[0]}`);
    params[key] = axisValues[0];
  }

  return { params, warnings };
}
