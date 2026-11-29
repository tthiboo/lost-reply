# Implementation Plan

## Overview

Extract `deriveClientState` to a testable module, add the missing
`'Client received ack:'` recognition pattern, enforce first-confirmation-wins,
and add property tests that cover all 126 on-time-delivery combinations, the
dropped-reply default, and the late-ack ordering case.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2"] },
    { "id": 1, "tasks": ["3.1"] },
    { "id": 2, "tasks": ["3.2", "3.3"] },
    { "id": 3, "tasks": ["3.4", "3.5"] },
    { "id": 4, "tasks": ["4"] }
  ]
}
```

## Tasks

- [ ] 1. Write bug condition exploration test
  - **Property 1: Bug Condition** - On-Time Ack Recognition
  - **CRITICAL**: This test MUST FAIL on unfixed code — failure confirms the bug exists
  - **DO NOT attempt to fix the test or the code when it fails**
  - **NOTE**: This test encodes the expected behavior — it will validate the fix when it passes after implementation
  - **GOAL**: Surface counterexamples that demonstrate the bug exists
  - **Scoped PBT Approach**: Scope the property to on-time delivery — `ackMode='deliver'` and `ackDelay <= retryDeadline`
  - Create `tests/checkout-client-state.test.js` and import `deriveClientState` directly from `apps/checkout/app.js` (inline, before extraction)
  - For each of the 21 `ackDelay` values (0–20) × 3 `retryDeadline` values (5, 10, 15) × 2 modes (broken/fixed): simulate the scenario with `ackMode='deliver'` and `ackDelay <= retryDeadline`, pass `trace.entries` to `deriveClientState`, and assert `result.status === 'confirmed'` and `result.confirmed !== 'none'` (from Bug Condition in design — Property 1)
  - Run test on UNFIXED code
  - **EXPECTED OUTCOME**: Test FAILS (counterexample: `deriveClientState` returns `{ status: 'waiting', confirmed: 'none' }` for any trace containing only `'Client received ack: ...'`)
  - Document counterexamples found to understand root cause
  - Mark task complete when test is written, run, and failure is documented
  - _Requirements: 1.1_

- [ ] 2. Write preservation property tests (BEFORE implementing fix)
  - **Property 2: Preservation** - Retry-Confirmation and Non-Ack Path Behavior
  - **IMPORTANT**: Follow observation-first methodology
  - **GOAL**: Confirm baseline behavior that must not regress after the fix
  - Observe: with `ackMode='drop'` and `retryDeadline=10` (broken mode), `deriveClientState` returns `{ status: 'confirmed', confirmed: 'order-A' }` on unfixed code
  - Observe: with `ackMode='drop'` and `retryDeadline=10` (fixed mode), `deriveClientState` returns `{ status: 'confirmed', confirmed: 'order-A' }` on unfixed code
  - Write test: dropped-reply default (both modes) asserts `status === 'confirmed'` and `confirmed === 'order-A'` — capturing the retry-confirmation path that already works (from Preservation Requirements in design — Property 2)
  - Write test: for all trace entry sets that do NOT contain a `'Client received ack:'` entry, assert F and F′ produce identical `{ status, attempts, key, confirmed }` output
  - Run tests on UNFIXED code
  - **EXPECTED OUTCOME**: Tests PASS (this confirms baseline behavior to preserve)
  - Mark task complete when tests are written, run, and passing on unfixed code
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

- [ ] 3. Fix deriveClientState and extract to client-state.js

  - [ ] 3.1 Create `apps/checkout/client-state.js`
    - Export a pure function `deriveClientState(entries)` returning `{ status, attempts, key, confirmed }`
    - Increment `attempts` and set `status = 'waiting'` for each `sent` entry; extract key when present
    - Set `status = 'timed out — retrying'` for each `timeout` entry
    - For each `received` entry, only act when `confirmed === 'none'` (first-confirmation-wins guard):
      - If `detail.startsWith('Client received ack:')` → extract order ID after the colon, set `confirmed` and `status = 'confirmed'`
      - If `detail.startsWith('Client received confirmation:')` → extract order ID after the colon, set `confirmed` and `status = 'confirmed'`
    - _Bug_Condition: isBugCondition(entries) — entries contain a `received` entry starting with `'Client received ack:'` and no `'Client received confirmation:'` entry_
    - _Expected_Behavior: result.status === 'confirmed' and result.confirmed !== 'none' for any such entries_
    - _Preservation: entries with no `'Client received ack:'` must produce the same result as before_
    - _Requirements: 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.4, 3.5_

  - [ ] 3.2 Update `apps/checkout/app.js` to import `deriveClientState` from `./client-state.js`
    - Add `import { deriveClientState } from './client-state.js';` at the top of the import block
    - Remove the inline `deriveClientState` function definition from `app.js`
    - All call-sites remain unchanged — the function signature is identical
    - _Requirements: 2.1, 2.2, 2.3_

  - [ ] 3.3 Add late-ack ordering test to `tests/checkout-client-state.test.js`
    - Simulate with `ackMode='deliver'` and `ackDelay > retryDeadline` (e.g. `ackDelay=15`, `retryDeadline=10`)
    - Assert that `confirmed` equals the order ID from the retry-confirmation message (first seen), not from the late-ack message
    - _Bug_Condition secondary: late ack overwrites first-confirmed order_
    - _Requirements: 2.3_

  - [ ] 3.4 Verify bug condition exploration test now passes
    - **Property 1: Expected Behavior** - On-Time Ack Recognition
    - **IMPORTANT**: Re-run the SAME test from task 1 — do NOT write a new test
    - The test from task 1 encodes the expected behavior
    - When this test passes, it confirms `deriveClientState` now recognises `'Client received ack:'` entries
    - Run bug condition exploration test from step 1
    - **EXPECTED OUTCOME**: Test PASSES (confirms bug is fixed)
    - _Requirements: 2.1, 2.2, 2.3_

  - [ ] 3.5 Verify preservation tests still pass
    - **Property 2: Preservation** - Retry-Confirmation and Non-Ack Path Behavior
    - **IMPORTANT**: Re-run the SAME tests from task 2 — do NOT write new tests
    - Run preservation property tests from step 2
    - **EXPECTED OUTCOME**: Tests PASS (confirms no regressions)
    - Confirm all tests still pass after fix

- [ ] 4. Checkpoint — Ensure all tests pass
  - Run `node --test tests/` and confirm all tests pass, including `checkout.test.js`, `autosave.test.js`, and the new `checkout-client-state.test.js`
  - Ensure the existing scan totals (66 total / 33 broken failures / 0 fixed failures) are unchanged
  - Ask the user if any questions arise

## Notes

- Run exploration tests (task 1) on **unfixed** code first — the expected outcome is FAIL.
- Run preservation tests (task 2) on **unfixed** code first — the expected outcome is PASS.
- Do not modify `adapter.js`, `scenario.js`, any `core/` module, or the existing test files.
- Use `node --test tests/checkout-client-state.test.js` for single-file runs; use `node --test tests/` for the full suite.
