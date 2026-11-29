# Lost Reply — Project Steering

## Purpose
Lost Reply is a Kiroween Skeleton Crew entry demonstrating two classic distributed-systems bugs
through interactive browser simulations:

1. **Checkout** – a dropped server reply causes duplicate orders when the client retries without an idempotency key.
2. **Autosave** – a stale write arriving late overwrites a newer draft when the server ignores revision order.

## Stack constraints
- Vanilla HTML / CSS / ES modules — zero npm dependencies, zero build step.
- All simulation is deterministic and purely in-browser (no network, no server process).
- Tests run with the Node `--test` runner (Node ≥ 22); no test framework packages.

## Repository layout
```
apps/checkout/   — Checkout app and scenario definition
apps/autosave/   — Autosave app and scenario definition
core/            — Shared scheduler, trace, scenario runner and replay controls
tests/           — Node --test coverage
index.html       — Root landing page linking both apps
.kiro/           — Spec, steering, hooks
```

## Coding conventions
- ES modules throughout; no CommonJS.
- All time values are virtual ticks (integers), never `Date.now()`.
- Scenario functions are pure: given a fixed seed/schedule they always produce the same trace.
- CSS custom properties for theming; `prefers-reduced-motion` honoured.
- Keyboard shortcuts documented in each app's UI.

## Fault-explorer adapter interface
Each app exports an adapter object from `adapter.js` with:
```js
{
  defaults: { param: value, … },
  axes: { param: [value, …], … },   // finite ordered sets; order matters for scan
  simulate(params, mode),            // returns { trace, outcome }
  invariant(outcome),                // returns true if outcome is correct
  label(params),                     // returns a short human-readable string
}
```
- `scanAll(adapter)` in `core/explorer.js` iterates every combination of axis
  values, runs both modes, checks the invariant, and returns measured counts.
- Never hardcode expected failure counts in display copy — always use measured values.
- URL query params use axis keys; values are validated and clamped to axis members.

## Fixture format
Versioned JSON: `{ version: 1, app: string, params: {…}, trace: […], outcome: {…} }`.
Stored locally (download) and in URL (`?` prefix) for sharing.
