# 10 · OPEN QUESTIONS AND DECISIONS

**Version 1.0 · 2026-12-03**

## 1. Decisions requiring approval before development begins

| ID | Decision | Recommendation | If approved | If rejected | Owner | Needed by |
|---|---|---|---|---|---|---|
| D1 | Engine and product split (ADR-001) | Hyperswitch engine, our product layer | Plan proceeds as written | Re-plan: connector build adds 4–6 months | Founder + Lead | Before P4 |
| D2 | UPI Gateway not deployed (ADR-002) | Patterns only, re-implemented | P7 as scoped (3 w) | Deploy adds a second stack and an unofficial verifier | Lead | Before P4 |
| D3 | Pilot deployment mode (ADR-003) | Our cloud, encrypted credentials | P4–P12 as scoped | Mode B adds ~6 weeks and a security review per merchant | Founder | Before P4 |
| D4 | Permission gate (ADR-004) | Fail-closed, evidence-backed | P6 includes the gate | Routing becomes a policy claim, not a control | Lead + Compliance | Before P6 |
| D5 | Fund neutrality (ADR-005) | No payout code, CI gate | Gate ships in P4 | Regulatory exposure; not recommended | Founder | Before P4 |
| D6 | Upstream pinning (ADR-006) | Unmodified, pinned, contract-tested | P6 as scoped | Fork adds permanent merge cost | Lead | Before P6 |
| D7 | Routing in v1 vs reconciliation-first | Routing stays, but gated and demonstrated only if permission exists | P6–P8 as scoped | Drop P6/P7 routing; timeline falls to ~30 weeks, product becomes advisory | Founder | Before P2 closes |

## 2. Open questions

| ID | Question | Why it blocks | Owner | Needed by |
|---|---|---|---|---|
| Q1 | Do PayU and/or Easebuzz permit the model in writing? | Determines whether routing can be demonstrated at all | Founder | W10 |
| Q2 | What is the PG/PA classification for our exact flow? | Merchant-facing launch | Compliance | W09 |
| Q3 | Is the merchant the merchant of record on the hosted checkout? | Checkout terms and consent copy | Compliance | W06 |
| Q4 | Which settlement fields exist at each provider's plan tier? | Cost intelligence fidelity | Founder | W14 |
| Q5 | Does the payer or the merchant own a UTR claim? | UTR workflow wording and liability | Compliance | W16 |
| Q6 | Will merchants accept cloud credential custody? | ADR-003 validity | Founder | W20 |
| Q7 | Which providers' UPI connectors handle intent and status polling correctly? | P6/P7 scope | Lead | W13 |
| Q8 | Is partial refund demand strong enough to pull forward? | v1 scope | Founder | W22 |
| Q9 | What is the pilot's minimum viable volume for significance? | P12 measurement design | Founder + Lead | W24 |
| Q10 | Who owns 24×7 support during the pilot? | Launch readiness | Founder | W30 |

## 3. Conflicts between documents, and how they were handled

| # | Conflict | Handling |
|---|---|---|
| C1 | Earlier plan started at execution; this brief requires a separate Phase 0 and Phase 1 | P0 and P1 are now distinct and precede requirements (this document set) |
| C2 | Earlier plans treated routing as the product; independent analysis recommended reconciliation first | D7: routing retained but gated; reconciliation is a first-class phase (P9) |
| C3 | Merchant-side deployment was a differentiator; blueprint deferred it | ADR-003 defers to post-pilot with a stated reopening condition |
| C4 | UPI Gateway described as a foundation in one plan; assessment shows it cannot be deployed | ADR-002 records the change with reasons |

No conflict was resolved silently. Each has a decision, an owner, or a reopening condition.

## 4. How to close an item

An open question closes by writing the answer, the date, the source, and the artefacts it changes — in this file. A decision closes by an ADR. Anything else is still open, whatever the meeting concluded.
