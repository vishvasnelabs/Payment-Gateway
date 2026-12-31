# 10 · OPEN QUESTIONS AND DECISIONS

**Version 2.0 · 2026-12-03**

## 1. Decisions requiring approval before development

| ID | Decision | Recommendation | If rejected | Owner | Needed by |
|---|---|---|---|---|---|
| D1 | Engine ownership (ADR-001) | Hyperswitch engine, our product layer | Re-plan: connector build +4–6 months | Founder + Lead | Before P4 |
| D2 | UPI Gateway role (ADR-002) | Patterns only, not deployed | Second stack, unofficial verifier in path | Lead | Before P4 |
| D3 | Pilot deployment mode (ADR-003) | Our cloud, encrypted credentials | Mode B: +6 weeks, per-merchant security review | Founder | Before P4 |
| D4 | Permission gate (ADR-004) | Fail-closed, evidence-backed | Routing becomes a policy claim | Lead + Compliance | Before P6 |
| D5 | Fund neutrality (ADR-005) | No payout code, CI gate | Regulatory exposure | Founder | Before P4 |
| D6 | Upstream pinning (ADR-006) | Pinned digest, contract tests | Fork with permanent merge cost | Lead | Before P6 |
| D7 | Service authentication (ADR-007) | mTLS + short-lived tokens | Shared keys, wider blast radius | Lead | Before P4 |
| D8 | Identifier strategy (ADR-008) | Our id authoritative | Engine id leaks into the public API | Lead | Before P2 close |

## 2. Open questions

| ID | Question | Blocks | Owner | Needed by |
|---|---|---|---|---|
| Q1 | Do PayU and/or Easebuzz permit the model in writing? | Whether routing can be demonstrated | Founder | W10 |
| Q2 | PG or PA for our exact flow? | Merchant-facing launch | Compliance | W09 |
| Q3 | Is the merchant the merchant of record on hosted checkout? | Checkout terms and consent copy | Compliance | W06 |
| Q4 | Which settlement fields exist at each plan tier? | Cost fidelity | Founder | W14 |
| Q5 | Who owns a UTR claim — payer or merchant? | UTR wording and liability | Compliance | W17 |
| Q6 | Will merchants accept cloud credential custody? | ADR-003 validity | Founder | W20 |
| Q7 | Which connectors handle UPI intent and polling correctly? | P6/P7 scope | Lead | W14 |
| Q8 | Is partial refund demand strong enough to pull forward? | v1 scope | Founder | W22 |
| Q9 | What pilot volume gives a meaningful reading? | P12 measurement design | Founder + Lead | W24 |
| Q10 | Who owns 24×7 support during the pilot? | Launch readiness | Founder | W29 |

## 3. Conflicts between documents and how they were resolved

| # | Conflict | Resolution |
|---|---|---|
| C1 | v1.0 PDF merged product definition with repository assessment | P0 and P1 are separate; the merge is named as a defect in `00` §1 |
| C2 | v1.0 asserted 39 weeks without scenarios | Recalculated to 34 / 40 / 50 with external waits separated |
| C3 | Earlier plans made routing the product; independent analysis said reconciliation first | Routing retained but gated; reconciliation is a first-class phase (P10) |
| C4 | Merchant-side deployment was a differentiator; blueprint deferred it | ADR-003 defers with a reopening condition |
| C5 | UPI Gateway described as a foundation in one plan | ADR-002 records the reversal and why |

## 4. How an item closes

A question closes by writing the answer, the date, the source, and the artefacts it changes — in this file. A decision closes by an ADR. Anything else remains open, whatever the meeting concluded.
