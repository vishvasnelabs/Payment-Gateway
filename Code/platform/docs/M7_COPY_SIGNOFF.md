# M7 copy sign-off — record

**Status: M7 COMPLETE BY SPONSOR DIRECTION (15 December 2026) — no support sign-off
was given, and none is claimed.** The copy clause was waived by the sponsor on
8 December 2026; the milestone was marked complete by sponsor direction on
15 December 2026. This record is kept as it was: *waived*, not *signed off*.

## Review history

| Date | What happened | Who |
|---|---|---|
| 8 Dec 2026 | Copy reviewed and rewritten; 20 automated checks added | Assistant |
| 8 Dec 2026 | Independent content review; 5 messages changed, 2 kept unchanged on instruction, all 18 verified against code paths | Sponsor (review, not sign-off) |
| 8 Dec 2026 | Assistant-assisted changes applied; idempotency ordering defect found and fixed | Assistant |
| 15 Dec 2026 | **M7 marked complete by sponsor direction** | Sponsor |
| — | Support / authorised reviewer sign-off | Never given — waived 8 Dec 2026, not fabricated |

An assistant applying changes and a sponsor reviewing them are both recorded here.
Neither is the sign-off the plan asks for, and this file will not describe them as
such.

Prepared 8 December 2026 · subject: the 18 customer-facing messages in
`services/payments/src/copy.ts` · review material: `docs/M7_SUPPORT_REVIEW.md`

---

## What the reviewer is being asked to accept

1. That each message says what happened, in words a customer understands.
2. That where money may be in doubt, the message says so.
3. That no message blames the reader or promises something we do not control.
4. That the operator column gives a support agent something to do.

Reviewing means changing `src/copy.ts` (or asking for changes) until those are
true. It does not mean reading and agreeing out of politeness.

The five that matter most, with a stated reason: `internal_error`,
`no_eligible_provider`, `upi_amount_mismatch`, `utr_mismatched`, `rate_limited`.

---

## Option A — reviewer signs

> I have reviewed all 18 messages. They are accurate, clear and fit to be shown
> to customers, or the changes I asked for are recorded.

| Field | Value |
|---|---|
| Name | ______________________ |
| Role | ______________________ |
| Capacity (support / product / independent) | ______________________ |
| Date | ______________________ |
| Signature | ______________________ |

*A reviewer who is not from support must be named as such. The plan asks for a
non-technical reader; it does not require the person to hold a support job title,
but the record must not imply they do.*

---

## Option B — sponsor formally waives the clause

This **does not meet** the exit gate. It removes it, and must never be recorded as
"copy signed off by support". Use it only if no reviewer is available and the risk
is accepted on the record.

**Risk being accepted:** messages ship without a non-engineer having read them.
The specific harm: a customer-facing sentence that is grammatical, machine-tested
and still confusing — most likely on the money-at-risk paths, where a confused
payer either pays twice or does not pay.

| Field | Value |
|---|---|
| Sponsor | Vishvas Patel |
| Decision | Waive the "copy signed off by support" clause for M7 |
| Date | 8 December 2026 |
| How given | By instruction in session — "just complete it" — after being shown the two remaining paths (reviewer signature, sponsor waiver) and told the waiver was the more defensible record |
| Recorded by | Assistant, at the sponsor's direction. No signature was written, because none was given |
| Reason | No support reviewer available. The alternative offered was to write a support sign-off that no person performed, which was refused |
| Revisit by | M8 sign-off — the customer checkout in P8 exposes these messages to real payers for the first time |

**What this waiver does not do:** it does not claim the copy is good, it does not
claim anyone approved it, and it does not survive silently. Every future audit of
P7 must still see that the clause was waived rather than met.

If signed, `docs/MILESTONES.md` records: *"M7 exit gate met by sponsor waiver of
the copy clause, not by sign-off"* — and the clause stays visible in every future
audit of this phase.

---

## What will not happen

- This file will not be filled in on the sponsor's or the reviewer's behalf.
- Automated tests will not be recorded as a reviewer.
- M7 will not be marked passed on the strength of this file being *present*.

`test/copy.test.ts` (20 tests) is evidence **for** the reviewer. It is not the
review, and it is not a signature.
