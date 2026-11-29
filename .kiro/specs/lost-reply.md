# Lost Reply — Spec

## Requirements

### Functional
1. **R-CHECKOUT-1** The checkout app simulates: client sends order → server commits → reply is dropped → client times out and retries.
2. **R-CHECKOUT-2** Broken mode: server creates a second order on retry (no idempotency key). Fixed mode: server deduplicates via idempotency key, returning the original order ID.
3. **R-AUTOSAVE-1** The autosave app simulates: two writes are issued; the older one is delayed and arrives after the newer one.
4. **R-AUTOSAVE-2** Broken mode: server applies both writes in arrival order, leaving stale content. Fixed mode: server rejects writes whose revision ≤ current, preserving the latest draft.
5. **R-SHARED-1** Both apps expose a "Run broken" and "Replay fixed" control. Replay uses the identical virtual-time schedule so the difference is solely the fix, not the timing.
6. **R-SHARED-2** Each app shows: (a) client panel, (b) server-state panel, (c) timestamped timeline.
7. **R-SHARED-3** Timeline entries are colour-coded: sent, received, dropped, committed, rejected.
8. **R-UI-1** Reveal the timeline step by step. Show the result immediately with reduced motion.
9. **R-UI-2** Keyboard shortcuts: Space = run/replay, R = reset, Escape = abort in-flight.
10. **R-UI-3** Outcome summary (BROKEN / FIXED badge) is immediately visible after simulation completes.

### Non-functional
- **NF-1** No external network requests, no real storage, no payment processing.
- **NF-2** All scenarios are deterministic: same schedule → same trace → same outcome on every run.
- **NF-3** Tests cover broken outcome, fixed outcome, and replay timing parity for both apps.

## Design

### core/scheduler.js
Pure virtual-clock event queue.
```
class Scheduler {
  constructor()
  schedule(tickOffset, fn)   // enqueue fn at current tick + tickOffset
  run()                      // drain queue in tick order
  reset()
}
```

### core/trace.js
Append-only log of simulation events.
```
class Trace {
  append(tick, type, detail)  // type: sent|received|dropped|committed|rejected
  entries                     // readonly array
  reset()
}
```

### core/scenario.js
The shared `runScenario(configure)` wires Scheduler and Trace and returns
`{ trace, outcome }`. Each app defines its scenario in its own folder.

### core/replay-ui.js
Shared timeline rendering and controls. Reveal each group of events at its original
relative tick. Reset cancels an unfinished playback.

### apps/checkout/app.js
Imports scenario runner. Renders timeline and server-state panel into the DOM.
Buttons: "Run broken", "Replay fixed", and "Reset".

### apps/autosave/app.js
Same pattern, different scenario.

### index.html
Minimal hub: title, brief description, links to both apps. Same dark theme.

## v2 additions — fault explorer

### New requirements

**R-EXPLORER-1** Each app exposes an **adapter** with five properties:
  `defaults`, `axes` (finite named sets of values), `simulate(params, mode)`,
  `invariant(outcome)`, and `label(params)`. The adapter is the only place
  domain logic lives; the shared explorer is agnostic to it.

**R-EXPLORER-2** `core/explorer.js` exports `scanAll(adapter)` which iterates
  every combination of axis values, runs both modes, checks the invariant, and
  returns `{ total, brokenFailures, fixedFailures, firstReproducer }`.
  Counts come from measured scan results, never from hardcoded numbers.

**R-EXPLORER-3** Each app shows editable parameter inputs above the panels.
  A **Find a failure** button scans all combinations and reports counts and
  the first reproducer. A **Use this** button loads the reproducer into the
  current parameters. Existing Run/Replay/Reset flow then operates on those
  parameters.

**R-EXPLORER-4** A **Share / Export** button serialises the current parameters
  plus the last run's trace and outcome into a small versioned JSON fixture and
  also updates the URL query string so the page can be reloaded with those
  parameters pre-filled. Invalid or out-of-range URL inputs are clamped to
  the axis bounds and an info notice is shown.

**R-EXPLORER-5** The side-by-side comparison table is retained after both
  broken and fixed runs complete: outcome, invariant pass/fail, order count
  or final revision.

### Checkout adapter axes
- `ackMode`: `'deliver'` | `'drop'`  
- `ackDelay`: 0–20 ticks (integer, step 1)  
- `retryDeadline`: `5` | `10` | `15` ticks after first commit  
- When `ackMode === 'drop'`, `ackDelay` does not affect the schedule; the
  scan treats it as a single case per `retryDeadline` value (3 combos).  
- Delivered combos: 21 × 3 = 63. Total unique schedules scanned: 66.  
- Invariant: exactly one order. Expected broken failures: 33; fixed: 0.

### Autosave adapter axes
- `olderDelay`: 0–25 ticks (integer, step 1) — transit delay for rev-1  
- `newerDelay`: 0–25 ticks (integer, step 1) — transit delay for rev-2  
  (rev-2 is sent at t=5; rev-1 is sent at t=0)  
- When arrivals tie, rev-1 is applied first then rev-2 (deterministic).  
- 26 × 26 = 676 pairs scanned.  
- Invariant: final revision equals 2. Expected broken failures: 210; fixed: 0.

### New files
- `core/explorer.js` — `scanAll(adapter)`, `findReproducer(adapter)`
- `core/fixture.js` — `toFixture(params, trace, outcome, appId)`,
  `fromFixture(json)`, `encodeURL(params, axes)`, `decodeURL(search, axes, defaults)`
- `apps/checkout/adapter.js` — checkout adapter
- `apps/autosave/adapter.js` — autosave adapter
- `tests/explorer.test.js` — scan counts, timing edge, fixture round-trip, invalid input

## Tasks

- [x] T-01 Write steering and spec
- [x] T-02 Implement core/scheduler.js
- [x] T-03 Implement core/trace.js
- [x] T-04 Implement the shared scenario runner and replay controls
- [x] T-05 Implement apps/checkout/
- [x] T-06 Implement apps/autosave/
- [x] T-07 Implement shared CSS
- [x] T-08 Implement root landing page
- [x] T-09 Test checkout
- [x] T-10 Test autosave
- [x] T-11 Write README
- [x] T-12 Add the Kiro test hook
- [x] T-13 Implement core/explorer.js
- [x] T-14 Implement core/fixture.js
- [x] T-15 Implement checkout and autosave adapters
- [x] T-16 Update app UIs with parameter inputs and explorer controls
- [x] T-17 Add explorer tests
