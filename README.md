# Lost Reply

A deterministic fault explorer for distributed-systems bugs. Two interactive browser apps; no dependencies, no build step.

## What it does

Each app simulates a classic failure across a finite parameter space. You can vary the parameters, scan all combinations to find failures, load a reproducer, run broken, replay fixed with identical timing, and export the trace as a JSON fixture or share it via URL.

### Checkout — dropped reply + idempotency key

The server commits an order. Its reply may be dropped or arrive late. The client waits until a deadline, then retries.

**Parameters:**
- **First ack** — `deliver` or `drop`
- **Ack delay** — 0–20 ticks after the server commits (only relevant when delivering)
- **Retry deadline** — 5, 10, or 15 ticks after the first commit

**Invariant:** exactly one order in the database.

Scanning all 66 unique combinations (63 delivered + 3 dropped) finds **33 broken failures** and **0 fixed failures**. The idempotency key eliminates every failure.

### Autosave — stale write + revision guard

Two saves are issued in quick succession. Each has an independent network delay.

**Parameters:**
- **Older write delay** — 0–25 ticks (rev-1, sent at t=0)
- **Newer write delay** — 0–25 ticks (rev-2, sent at t=5)

**Invariant:** final revision = 2.

Scanning all 676 pairs finds **210 broken failures** and **0 fixed failures**. A monotonic revision check eliminates every failure.

Tie-breaking when both writes arrive on the same tick: rev-1 is applied first, then rev-2 — so ties do not cause a failure in either mode.

> These counts reflect the scanned parameter ranges. They do not bound behaviour outside those ranges.

## Running

No build step. Serve the repository root over HTTP:

```sh
python3 -m http.server 8080 --bind 127.0.0.1
# then open http://127.0.0.1:8080
```

Each app:
1. Adjust parameters with the sliders / selectors (or load from URL).
2. Press **Find a failure** (or `F`) to scan all combinations.
3. Press **Use this ↓** to load the first reproducer.
4. Press **Run broken** (or `Space`) — watch the failure.
5. Press **Replay fixed** (or `Space`) — same schedule, same params, the fix applied.
6. Press **Share / Export** to download a JSON fixture. Copy the browser URL to share the selected parameters.
7. Press **Reset** (or `R`) to start over. `Escape` stops a running playback.

## Tests

Requires Node ≥ 22 (uses `node:test`; no packages needed).

```sh
node --test tests/*.test.js
```

Run an exported case without a browser:

```sh
node tools/replay-fixture.js path/to/fixture.json
```

The command reports both outcomes and verifies the saved trace. It exits with
a failure if the saved behavior changed or if the fixed run violates its invariant.

The suite covers:

| File | What it tests |
|---|---|
| `checkout.test.js` | Default-params broken/fixed outcomes, timing parity, determinism |
| `autosave.test.js` | Default-params broken/fixed outcomes, timing parity, determinism |
| `explorer.test.js` | Scan counts (66/33, 676/210), timing edge cases, late-reply trace, fixture round-trip, URL encode/decode and clamping |

## Structure

```
index.html
apps/
  checkout/
    index.html
    app.js            Explorer UI: params, scan, run, compare, share
    adapter.js        Checkout adapter + runCheckout() legacy export
    scenario.js       Re-export shim for tests
  autosave/
    index.html
    app.js            Explorer UI
    adapter.js        Autosave adapter + runAutosave() legacy export
    scenario.js       Re-export shim for tests
core/
  scheduler.js        Virtual-clock event queue
  trace.js            Append-only event log
  scenario.js         runScenario(configure) runner
  explorer.js         scanAll(adapter), findReproducer(adapter)
  fixture.js          toFixture, fromFixture, encodeURL, decodeURL
  replay-ui.js        Shared timeline rendering and playback controls
  styles.css          Dark design system
tests/
  checkout.test.js
  autosave.test.js
  explorer.test.js
tools/
  replay-fixture.js   Runs a downloaded fixture in Node
.kiro/
  specs/lost-reply.md
  steering/project.md
  hooks/run-tests.json
```

## How to add an adapter

1. Create `apps/<name>/adapter.js` exporting an `adapter` object with:
   - `defaults` — `{ param: defaultValue, … }`
   - `axes` — `{ param: [value, …], … }` (finite ordered sets)
   - `simulate(params, mode)` — returns `{ trace, outcome }`; must be pure and deterministic
   - `invariant(outcome)` — returns `true` when the outcome is correct
   - `label(params)` — returns a short human-readable string
   - `dedupe(params)` — optional; returns a canonical key to collapse equivalent combinations
2. Import `scanAll` from `core/explorer.js` and `wireReplay` from `core/replay-ui.js`.
3. Connect the adapter and UI following the checkout or autosave app as a template.
4. Add an HTML file and link it from `index.html`.

The explorer makes no assumptions about domain logic. It calls `simulate` and `invariant`; everything else is in the adapter.

## What is bounded

The scan exhausts the declared parameter axes. The claim that "fixed mode has 0 failures" holds for the combinations listed above. It does not cover parameter values outside those ranges, or timing assumptions other than the ones encoded in `simulate`.

## Find the breaking point

The first action in each demo finds two adjacent input configurations that
lead to opposite outcomes. The pair holds every other declared input
constant and shows the first observable difference in the trace. Both
configurations are replayed with the repair. Open either case to step
through its complete timeline and export a regression JSON.

## Kiro workflow

Kiro IDE created the first two applications and their shared simulator,
then designed and generated the initial finite-parameter explorer, its
fixtures, and regression suite. For the final pass we ran Kiro's native
Bug Fix workflow against a gap in the Checkout client state. With a timely
initial reply, the simulation recorded a successful receipt but the
client display kept waiting. Kiro analysed the cause and produced the
requirements, design and test plan in
[`.kiro/specs/`](.kiro/specs/). The final implementation and execution
were verified locally against all 33 on-time parameter pairs in each mode,
with preservation tests for dropped and late replies. The project includes
a Kiro test hook and a separate spec for the adjacent-case search.
