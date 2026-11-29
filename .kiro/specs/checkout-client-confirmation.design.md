# Checkout Client Confirmation Bugfix Design

## Overview

`deriveClientState` in `apps/checkout/app.js` builds the client-side display
state by scanning replay trace entries. The function currently recognises only
the message `'Client received confirmation: order-X'`, which is emitted on the
retry path. It misses `'Client received ack: order-X'`, which is emitted when
the first reply arrives on time. The fix adds the missing pattern and enforces a
"first-confirmation-wins" rule so that a late ack cannot overwrite an earlier
confirmed order.

The function is also extracted from `app.js` into a new module,
`apps/checkout/client-state.js`, so it can be unit-tested in isolation.

## Glossary

- **Bug_Condition (C)**: The condition that triggers the display bug — a trace
  that contains a `received` entry whose detail starts with
  `'Client received ack:'` but no entry whose detail starts with
  `'Client received confirmation:'`.
- **Property (P)**: The desired behavior — after scanning all trace entries,
  `status === 'confirmed'` and `confirmed !== 'none'` whenever any ack or
  confirmation entry is present.
- **Preservation**: All behaviors of `deriveClientState` that are correct today
  (sent/timeout handling, key extraction, server-state derivation, adapter
  trace output, scan counts) must remain byte-for-byte identical.
- **F**: The original inline `deriveClientState` as it exists in `app.js` before
  this fix.
- **F′**: The extracted, corrected `deriveClientState` exported from
  `client-state.js`.
- **ackMode**: Adapter parameter — `'deliver'` or `'drop'`.
- **ackDelay**: Adapter parameter — ticks after the server commits at t=5 until
  the ack arrives (0–20); only meaningful when `ackMode='deliver'`.
- **retryDeadline**: Adapter parameter — ticks after first commit before the
  client retries (5, 10, or 15).
- **On-time ack**: `ackMode='deliver'` and `ackDelay <= retryDeadline` — the ack
  arrives before or at the deadline; no retry is issued.
- **Late ack**: `ackMode='deliver'` and `ackDelay > retryDeadline` — the ack
  arrives after the retry; both a retry confirmation and a late ack appear in
  the trace.

## Bug Details

### Bug Condition

The bug manifests when a trace contains a `received` entry whose detail starts
with `'Client received ack:'` and `deriveClientState` reaches that entry without
having previously set `confirmed`. Because the function only tests for
`detail.startsWith('Client received confirmation')`, the ack entry is silently
skipped, leaving `status = 'waiting'` and `confirmed = 'none'`.

The secondary defect manifests in the late-ack case: when both a retry
confirmation (`'Client received confirmation: order-A'`) and a late ack
(`'Client received ack: order-A'` or a second order) appear, the loop processes
entries in order and would overwrite the first confirmed value with the second.

**Formal Specification:**

```
FUNCTION isBugCondition(entries)
  INPUT:  entries — array of { type, detail, tick } trace objects
  OUTPUT: boolean

  hasAck     ← EXISTS e IN entries WHERE
                 e.type = 'received'
                 AND e.detail STARTS_WITH 'Client received ack:'
  hasConfirm ← EXISTS e IN entries WHERE
                 e.type = 'received'
                 AND e.detail STARTS_WITH 'Client received confirmation:'

  RETURN hasAck AND NOT hasConfirm
END FUNCTION
```

### Examples

| Params | Trace messages (received entries) | F result | F′ result |
|---|---|---|---|
| deliver · delay=0 · deadline=5 | `'Client received ack: order-A'` | `status='waiting'`, `confirmed='none'` | `status='confirmed'`, `confirmed='order-A'` |
| deliver · delay=5 · deadline=10 | `'Client received ack: order-A'` | `status='waiting'`, `confirmed='none'` | `status='confirmed'`, `confirmed='order-A'` |
| drop · deadline=10 | `'Client received confirmation: order-A'` | `status='confirmed'`, `confirmed='order-A'` | `status='confirmed'`, `confirmed='order-A'` (unchanged) |
| deliver · delay=15 · deadline=10 | `'Client received confirmation: order-A'`, then `'Client received ack: order-A'` | late ack overwrites | F′ retains first: `confirmed='order-A'` |

## Expected Behavior

### Preservation Requirements

**Unchanged behaviors:**

- For every `sent` entry: `attempts` increments and `status` becomes `'waiting'`.
- For every `timeout` entry: `status` becomes `'timed out — retrying'`.
- For every `sent` entry containing `key: <value>`: `key` is extracted.
- When no ack or confirmation entry is present: `confirmed` remains `'none'`.
- `deriveServerState` is completely unmodified.
- `adapter.js` trace output is completely unmodified.
- Scan totals remain 66 total / 33 broken failures / 0 fixed failures.
- All assertions in `tests/checkout.test.js` and `tests/autosave.test.js` pass.

**Scope:**

All behavior that does not involve recognising `'Client received ack:'` entries
or enforcing first-confirmation-wins is outside the scope of this fix and must
not change.

## Hypothesized Root Cause

1. **Missing pattern branch**: The condition `detail.startsWith('Client received confirmation')` does not cover the on-time-ack message `'Client received ack: order-X'`. Adding a second `startsWith` check for `'Client received ack:'` resolves the primary defect.

2. **Unconditional overwrite**: The existing code sets `confirmed` on every matching entry without checking whether it was already set. Adding a guard `if (confirmed === 'none')` before writing `confirmed` and `status` enforces first-confirmation-wins and resolves the secondary defect.

3. **Untestable inline placement**: Because `deriveClientState` is defined inside the browser module `app.js`, it cannot be imported from Node.js test files. Extracting it to `client-state.js` enables direct unit testing.

## Correctness Properties

Property 1: Bug Condition — On-Time Ack Recognition

_For any_ set of trace entries where `isBugCondition` returns true (i.e., a
`received` entry with detail starting `'Client received ack:'` is present and no
`'Client received confirmation:'` entry exists), the fixed function F′ SHALL
return `status === 'confirmed'` and `confirmed !== 'none'`.

**Validates: Requirements 2.1, 2.2, 2.3**

Property 2: Preservation — Non-Buggy Input Behavior

_For any_ set of trace entries where `isBugCondition` returns false (no
`'Client received ack:'` entry, or a `'Client received confirmation:'` entry is
also present), the fixed function F′ SHALL produce the same `{ status, attempts,
key, confirmed }` as the original function F, preserving all existing display
behavior for `sent`, `timeout`, key extraction, and the retry-confirmation path.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5**

## Fix Implementation

### Module: `apps/checkout/client-state.js` (new file)

```
EXPORT FUNCTION deriveClientState(entries)
  INPUT:  entries — array of { type, detail } trace objects
  OUTPUT: { status, attempts, key, confirmed }

  status    ← 'idle'
  attempts  ← 0
  key       ← '—'
  confirmed ← 'none'

  FOR EACH { type, detail } IN entries DO

    IF type = 'sent' THEN
      attempts ← attempts + 1
      status   ← 'waiting'
      m ← MATCH detail AGAINST /key: ([^\]]+)/
      IF m THEN key ← m[1]
    END IF

    IF type = 'timeout' THEN
      status ← 'timed out — retrying'
    END IF

    IF type = 'received' AND confirmed = 'none' THEN
      IF detail STARTS_WITH 'Client received ack:' THEN
        m ← MATCH detail AGAINST /:\s+(\S+)$/
        IF m THEN
          confirmed ← m[1]
          status    ← 'confirmed'
        END IF
      ELSE IF detail STARTS_WITH 'Client received confirmation:' THEN
        m ← MATCH detail AGAINST /:\s+(\S+)$/
        IF m THEN
          confirmed ← m[1]
          status    ← 'confirmed'
        END IF
      END IF
    END IF

  END FOR

  RETURN { status, attempts, key, confirmed }
END FUNCTION
```

The guard `confirmed = 'none'` before the inner block is what enforces
first-confirmation-wins (Property 2 / R-3).

### Changes to `apps/checkout/app.js`

- Add import: `import { deriveClientState } from './client-state.js';`
- Remove the inline `deriveClientState` function definition (lines containing
  the function keyword through its closing brace).
- All call-sites remain unchanged — the function signature is identical.

### What is NOT changed

- `apps/checkout/adapter.js` — no modifications.
- `apps/checkout/scenario.js` — no modifications.
- `core/` modules — no modifications.
- `tests/checkout.test.js` — no modifications.
- `tests/autosave.test.js` — no modifications.
- `deriveServerState` in `app.js` — no modifications.

## Testing Strategy

### Validation Approach

The testing strategy follows the exploratory bug-condition workflow:

1. Write a test that asserts `status === 'confirmed'` for on-time-ack traces and
   run it on the **unfixed** inline function to confirm failure.
2. Write a preservation test for the retry-confirmation path and run it on
   **unfixed** code to confirm it passes (baseline).
3. Extract `deriveClientState` to `client-state.js` and apply the fix.
4. Re-run both tests; both must now pass.

### Exploratory Bug Condition Checking

**Goal**: Surface counterexamples demonstrating the bug before the fix.

**Test Cases**:

1. **On-time ack (all 126 combinations)**: For each of 21 `ackDelay` values ×
   3 `retryDeadline` values × 2 modes (broken/fixed), simulate the scenario with
   `ackMode='deliver'` and `ackDelay <= retryDeadline`, pass the trace entries
   to `deriveClientState`, and assert `status === 'confirmed'`. Will FAIL on
   unfixed code.

2. **Dropped-reply default**: Simulate with adapter defaults
   (`ackMode='drop'`, `retryDeadline=10`), assert `confirmed === 'order-A'` in
   both broken and fixed modes. Must PASS on unfixed code (regression baseline).

3. **Late-ack preservation**: Simulate with `ackMode='deliver'`,
   `ackDelay > retryDeadline`, assert `confirmed` equals the retry-confirmation
   order and not the late-ack order. Will FAIL on unfixed code (secondary defect).

**Expected counterexamples on unfixed code**:

- `deriveClientState` returns `{ status: 'waiting', confirmed: 'none' }` for
  any trace containing only `'Client received ack: ...'`.
- For the late-ack case, `confirmed` reflects the last entry processed rather
  than the first.

### Fix Checking

```
FOR ALL entries WHERE isBugCondition(entries) DO
  result ← deriveClientState′(entries)
  ASSERT result.status = 'confirmed'
  ASSERT result.confirmed ≠ 'none'
END FOR
```

### Preservation Checking

```
FOR ALL entries WHERE NOT isBugCondition(entries) DO
  ASSERT deriveClientState(entries) = deriveClientState′(entries)
END FOR
```

Property-based testing is used here because preservation is a universal
statement over all non-buggy inputs. Generating many trace combinations catches
edge cases that hand-written examples would miss.

### Unit Tests (in `tests/checkout-client-state.test.js`)

- Sweep all 21 × 3 × 2 = 126 on-time-delivery cases: assert `status ===
  'confirmed'` and `confirmed !== 'none'`.
- Dropped-reply default (broken and fixed modes): assert `status === 'confirmed'`
  and `confirmed === 'order-A'`.
- Late-ack ordering: assert `confirmed` equals the retry-confirmation order
  (first seen), not the late-ack order.

### Property-Based Tests

- For all non-buggy inputs (no `'Client received ack:'` entry), assert that F
  and F′ produce identical output.

### Integration Tests

- After extracting to `client-state.js`, re-run `tests/checkout.test.js` to
  confirm all existing assertions still pass.
- Run `scanAll` and assert totals remain 66 / 33 / 0.
