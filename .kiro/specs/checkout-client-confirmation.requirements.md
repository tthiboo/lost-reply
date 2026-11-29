# Requirements Document

## Introduction

`deriveClientState` in `apps/checkout/app.js` reads the replay trace to build the
client-side display state. It recognises only one confirmation message pattern
(`'Client received confirmation: order-X'`), which is emitted on the retry path.
It never matches `'Client received ack: order-X'`, the message emitted when the
first reply arrives on time (`ackMode='deliver'`, `ackDelay <= retryDeadline`).

Consequently, when the first ack arrives on or before the deadline, the client
panel shows `status='waiting'` and `confirmed='none'` even though the trace records
a received ack. A secondary ordering defect causes a late ack (arriving after a
retry confirmation) to overwrite the already-set confirmed order.

## Requirements

### Bug Condition

`deriveClientState` in `apps/checkout/app.js` does not recognise the on-time ack
trace message `'Client received ack: order-X'`. It only matches
`'Client received confirmation: order-X'` (the retry path). When `ackMode='deliver'`
and `ackDelay <= retryDeadline`, the client panel shows `status='waiting'` and
`confirmed='none'` despite the trace recording a received ack.

### Bug Analysis

#### Current Behavior (Defect)

1.1 WHEN `ackMode='deliver'` and `ackDelay <= retryDeadline` THEN the system shows
`status='waiting'` and `confirmed='none'` even though the trace contains a `received`
entry with detail starting `'Client received ack:'`.

1.2 WHEN `ackMode='deliver'` and `ackDelay > retryDeadline` (late ack — both a retry
confirmation and a delayed ack appear in the trace) THEN the system overwrites the
already-confirmed order with the late ack order ID, losing the first confirmed value.

#### Expected Behavior (Correct)

2.1 WHEN a trace entry has `type === 'received'` and its detail starts with
`'Client received ack:'` THEN the system SHALL set `status = 'confirmed'` and extract
the order ID after the colon as `confirmed`.

2.2 WHEN a trace entry has `type === 'received'` and its detail starts with
`'Client received confirmation:'` THEN the system SHALL set `status = 'confirmed'`
and extract the order ID after the colon as `confirmed`.

2.3 WHEN a confirmation or ack entry is encountered and `confirmed` is already set to
a value other than `'none'` THEN the system SHALL retain the existing `confirmed`
value (first one wins).

#### Unchanged Behavior (Regression Prevention)

3.1 WHEN `ackMode='drop'` and `retryDeadline` is any supported value THEN the system
SHALL CONTINUE TO set `status = 'confirmed'` and `confirmed = 'order-A'` (via the
retry-confirmation path), unchanged from current behavior.

3.2 WHEN a trace entry has `type === 'sent'` THEN the system SHALL CONTINUE TO
increment `attempts` and set `status = 'waiting'`.

3.3 WHEN a trace entry has `type === 'timeout'` THEN the system SHALL CONTINUE TO
set `status = 'timed out — retrying'`.

3.4 WHEN a trace entry has `type === 'sent'` and contains an idempotency key in its
detail THEN the system SHALL CONTINUE TO extract and display that key.

3.5 WHEN no confirmation or ack entry is present in the trace THEN the system SHALL
CONTINUE TO return `confirmed = 'none'`.

3.6 WHEN `deriveServerState` processes any trace THEN the system SHALL CONTINUE TO
behave exactly as before — this function is not affected by the fix.

3.7 WHEN the adapter runs any simulation THEN the system SHALL CONTINUE TO emit
identical trace entries — no adapter code may change.

3.8 WHEN the existing tests in `tests/checkout.test.js` and `tests/autosave.test.js`
are executed THEN they SHALL CONTINUE TO pass without modification.

3.9 WHEN `scanAll` is run against the checkout adapter THEN the system SHALL CONTINUE
TO report 66 total combinations, 33 broken failures, and 0 fixed failures.

### Additional Requirements

- **R-1** `deriveClientState` must set `status = 'confirmed'` and `confirmed = <orderId>`
  when a `received` entry with detail starting `'Client received ack:'` is present.
- **R-2** `deriveClientState` must set `status = 'confirmed'` and `confirmed = <orderId>`
  when a `received` entry with detail starting `'Client received confirmation:'` is present.
- **R-3** The first confirmation seen (by trace order) must be retained; subsequent
  confirmation or ack messages must not overwrite `confirmed`.
- **R-4** The function must be extracted to `apps/checkout/client-state.js` as a named
  export so it can be imported by both `app.js` and the test file.
- **R-5** `app.js` must import `deriveClientState` from `./client-state.js`.
- **R-6** No adapter trace output may change. All existing test assertions must pass.
- **R-7** New tests must cover: on-time delivery (all 21 ackDelay × 3 retryDeadline × 2
  modes = 126 cases), the dropped-reply default, and the late-ack preservation case.
