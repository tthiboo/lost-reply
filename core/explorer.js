/**
 * core/explorer.js
 * Parameter-space scanner for fault-explorer adapters.
 *
 * Adapter interface:
 *   defaults  — { param: defaultValue, … }
 *   axes      — { param: [value, …], … }   finite ordered sets
 *   simulate(params, mode)                  returns { trace, outcome }
 *   invariant(outcome)                      returns boolean
 *   label(params)                           returns short string
 *
 * The scanner is domain-agnostic. It knows nothing about checkouts or autosaves.
 */

/**
 * Enumerate every combination of axis values in insertion order.
 * @param {Record<string, any[]>} axes
 * @returns {Generator<Record<string, any>>}
 */
function* combinations(axes) {
  const keys = Object.keys(axes);
  if (keys.length === 0) { yield {}; return; }

  const [first, ...rest] = keys;
  const sub = Object.fromEntries(rest.map(k => [k, axes[k]]));

  for (const val of axes[first]) {
    for (const combo of combinations(sub)) {
      yield { [first]: val, ...combo };
    }
  }
}

/**
 * Scan every combination in both modes.
 *
 * Returns:
 *   total            — number of distinct parameter combinations scanned
 *   brokenFailures   — combinations where broken mode violates the invariant
 *   fixedFailures    — combinations where fixed mode violates the invariant (should be 0)
 *   firstReproducer  — { params, brokenOutcome, fixedOutcome } for the first broken failure,
 *                      or null if none found
 *
 * The adapter may optionally export `dedupe(params)` returning a canonical key;
 * if present, combinations that map to the same key are only scanned once.
 *
 * @param {object} adapter
 * @returns {{ total: number, brokenFailures: number, fixedFailures: number,
 *             firstReproducer: object|null }}
 */
export function scanAll(adapter) {
  const { axes, simulate, invariant, dedupe } = adapter;

  let total = 0;
  let brokenFailures = 0;
  let fixedFailures = 0;
  let firstReproducer = null;

  const seen = new Set();

  for (const params of combinations(axes)) {
    // Optional deduplication for axes that don't affect the schedule in some modes.
    if (dedupe) {
      const key = dedupe(params);
      if (seen.has(key)) continue;
      seen.add(key);
    }

    total++;
    const brokenResult = simulate(params, 'broken');
    const fixedResult  = simulate(params, 'fixed');

    const brokenOk = invariant(brokenResult.outcome);
    const fixedOk  = invariant(fixedResult.outcome);

    if (!brokenOk) {
      brokenFailures++;
      if (!firstReproducer) {
        firstReproducer = {
          params: { ...params },
          brokenOutcome: brokenResult.outcome,
          fixedOutcome:  fixedResult.outcome,
          brokenTrace:   brokenResult.trace.entries,
          fixedTrace:    fixedResult.trace.entries,
        };
      }
    }
    if (!fixedOk) fixedFailures++;
  }

  return { total, brokenFailures, fixedFailures, firstReproducer };
}

/**
 * Run the scan and return the first reproducer, or null if the invariant
 * holds for all combinations. Convenience wrapper around scanAll.
 *
 * @param {object} adapter
 * @returns {object|null}
 */
export function findReproducer(adapter) {
  return scanAll(adapter).firstReproducer;
}

/**
 * Find two adjacent configurations with opposite results. Prefer the
 * smallest numeric change; use an adjacent categorical value if necessary.
 * Adjacency is defined by the values in the adapter's declared axes.
 */
export function findBoundary(adapter) {
  const { axes, simulate, invariant, dedupe, label } = adapter;
  const fields = Object.entries(axes);
  const cache = new Map();

  function run(params) {
    const key = dedupe ? dedupe(params) : JSON.stringify(params);
    if (!cache.has(key)) cache.set(key, simulate(params, 'broken'));
    return cache.get(key);
  }

  let best = null;
  let bestDistance = Infinity;
  for (const params of combinations(axes)) {
    const baseline = run(params);
    for (const [axis, values] of fields) {
      const first = params[axis];
      const second = values[values.indexOf(first) + 1];
      if (second === undefined) continue;
      const distance = typeof first === 'number' && typeof second === 'number'
        ? Math.abs(second - first)
        : Number.MAX_VALUE;
      if (distance >= bestDistance) continue;
      const neighbor = { ...params, [axis]: second };
      const comparison = run(neighbor);
      const baselinePasses = invariant(baseline.outcome);
      if (baselinePasses === invariant(comparison.outcome)) continue;

      bestDistance = distance;
      best = {
        axis,
        passing: { params: baselinePasses ? params : neighbor, run: baselinePasses ? baseline : comparison },
        failing: { params: baselinePasses ? neighbor : params, run: baselinePasses ? comparison : baseline },
      };
    }
  }
  if (!best) return null;

  for (const side of [best.passing, best.failing]) {
    side.label = label(side.params);
    side.fixed = simulate(side.params, 'fixed');
    side.fixedPasses = invariant(side.fixed.outcome);
  }
  const left = best.passing.run.trace.entries;
  const right = best.failing.run.trace.entries;
  const commonLength = Math.min(left.length, right.length);
  let firstDifference = 0;
  while (firstDifference < commonLength) {
    const a = left[firstDifference];
    const b = right[firstDifference];
    if (a.tick !== b.tick || a.type !== b.type || (a.type !== 'sent' && a.detail !== b.detail)) break;
    firstDifference++;
  }
  best.firstDifference = [left[firstDifference] ?? null, right[firstDifference] ?? null];
  return best;
}
