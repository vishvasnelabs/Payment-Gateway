# Smoke payment investigation — pay_Ta-Moz3mmNDE

Read-only investigation. No event was deleted or modified; no payment data was changed.
Date: 2026-12-10.

## The subject

| Field | Value |
|---|---|
| Payment | `pay_Ta-Moz3mmNDE` |
| Merchant | `tnt_a` ("Local Tenant A", active) — the local development tenant |
| Amount | ₹25.00 INR, `upi_collect`, reference `SMOKE` |
| Provider | none recorded (the payment never reached one) |
| Created | 2026-12-08 08:14:49.321Z |
| Engine events | 0 |
| Refunds | 0 |
| Current row | `status = CREATED`, `state_version = 0`, `last_verified_at = NULL` |

This is smoke-test data, not real money and not a demo-fixture row (demo rows exist only
inside the console's generator). Nothing in this tenant was ever charged.

## The append-only history

| Event id | Transition | state_version | source | When |
|---|---|---|---|---|
| 1 | `'' → CREATED` | 0 | api | 2026-12-08 08:14:49.322Z (1 ms after the row) |
| 3 | `CREATED → PENDING_VERIFICATION` | 1 | verification | 2026-12-10 06:59:40.311Z |

Event id 2 belongs to the other payment in the tenant (`pay_rM7eNHqroJz6`, `'' → FAILED`);
ids are global, so there is no gap for this payment.

## Consistency

**The row and its latest event disagree.** The event log says the payment is at
`PENDING_VERIFICATION` / version 1. The row says `CREATED` / version 0.

Cause: event 3 was written by the old verify path during my first probe, before the P0-2 fix
was in place. That path treated "the engine did not answer" as an unknown outcome and
committed `PENDING_VERIFICATION` — the exact behaviour P0-2 removes. I then restored the row
to `CREATED` so the demo state was not polluted, but **an append-only log cannot be rewritten**,
and I did not append a compensating event.

The event itself is **accurate**: at 06:59:40 the payment really did move, because the code
at that moment said so. It is the row that is now out of step.

Ledger-wide check — every payment, comparing row against its events:

| Payment | Row | Row version | Latest event | Event version | Consistent |
|---|---|---|---|---|---|
| `pay_Ta-Moz3mmNDE` | CREATED | 0 | PENDING_VERIFICATION | 1 | **no** |
| `pay_rM7eNHqroJz6` | FAILED | 0 | FAILED | 0 | yes |

One inconsistency, in test data, with no financial effect: neither state counts as success,
neither can be refunded, and the total volume is unchanged.

## Two related observations

1. **`audit_event` is never written.** The table exists, but `src/audit.ts` keeps its chain
   in memory (`append()` pushes to an array). So there is no durable audit trail, and my
   probe — correctly — left no audit row, but neither would a real verification. That is a
   finding for the P1 list, not a defect of this payment.
2. **The pending-verification queue is in memory** (`src/pending.ts`). It was cleared by the
   restart, which is why `/v1/verification` reports `total 0`. No queue residue remains.

## Options (for your decision — I have not applied any)

| Option | Effect | Trade-off |
|---|---|---|
| **A. Append a correction event** `PENDING_VERIFICATION → CREATED`, source `correction`, version 2, and set the row to version 2 | Restores agreement between row and history without deleting anything; the correction is truthful — no provider answered, so the move was not justified | Writes one new append-only row (the intended mechanism for exactly this) |
| B. Leave as documented | No writes at all | The ledger carries a known mismatch; any future reconciler will flag it |
| C. Re-apply the event (row back to `PENDING_VERIFICATION` / 1) | Row matches history | Resurrects a state nothing substantiated, and the payment would sit in the queue for no reason |

Recommendation: **A**, and only because it is test data and the correction is factually
right. It requires your approval because it changes payment data.

---

## Applied — Option A, 2026-12-10 12:44 IST

Approved by the owner. Applied through `services/payments/scripts/append_correction.ts`
(dry run first, then `--apply`), inside one transaction with the row locked.

Preconditions the script enforced before writing anything:

- the last event said `PENDING_VERIFICATION` (matching the requested `--from`);
- the row said `CREATED` (matching the requested `--to`);
- the payment had no correction already;
- the next version was `last_event.version + 1` — no gaps, no re-use.

What was written (and nothing else):

| Event | Transition | Version | Source | Actor | Reason |
|---|---|---|---|---|---|
| 4 | PENDING_VERIFICATION → CREATED | 2 | `correction` | `agent:hermes (approved by vishvaspatel)` | Old verify path moved this payment to PENDING_VERIFICATION when no provider was connected, so no provider answered. The row was restored to CREATED; this correction makes the history say the same. |

Migration `010_payment_event_correction.sql` added `reason` and `actor` to `payment_event`
(additive, nullable) plus a constraint that a `correction` row cannot exist without both.
Proof: an insert with `source='correction'` and no reason is rejected —
`violates check constraint "payment_event_correction_explicit"`.

After applying:

| Payment | Row | Row version | Last event | Event version | Agree |
|---|---|---|---|---|---|
| `pay_Ta-Moz3mmNDE` | CREATED | 2 | CREATED | 2 | **yes** |
| `pay_rM7eNHqroJz6` | FAILED | 0 | FAILED | 0 | yes |

- API: `GET /v1/payments/pay_Ta-Moz3mmNDE` → `status CREATED`, `stateVersion 2`, `lastVerifiedAt null`.
- Ledger totals unchanged: 2 payments, ₹4,000 attempted; no other row touched.
- `POST /verify` still answers 409 `no_provider` and changes nothing.
- Previous events 1 and 3 are intact; nothing was deleted or rewritten.
