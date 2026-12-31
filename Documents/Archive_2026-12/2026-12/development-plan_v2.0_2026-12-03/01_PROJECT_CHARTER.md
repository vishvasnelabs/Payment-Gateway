# 01 · PROJECT CHARTER

**Version 2.0 · 2026-12-03 · for approval**

## 1. Project

**Working name:** PAYORCH (placeholder; naming is a Phase 0 deliverable).
**One line:** a merchant-side payment platform for India — one API, one dashboard, honest payment states, and cost truth from settlement data — built on Hyperswitch as the payment engine.

## 2. Problem

A merchant using two or three providers runs two or three integrations, three settlement reports and three fee schedules, reconciled by hand. When a payment stalls, nobody can say whether the bank took the money, so the merchant either waits or asks the customer to pay again — the origin of most duplicate-charge incidents.

A second, market-made constraint: in January 2025 the two largest providers told merchants they would stop supporting third-party routing from 30 April 2025. API access is not permission. Any plan that ignores this is a plan that stops at launch.

## 3. What we will build

- One API for payments and refunds across providers, idempotent by design.
- A merchant dashboard: payments, refunds, providers, keys, webhooks, settlements, cost, team, audit.
- A hosted checkout including UPI intent and QR, with an honest screen for every outcome.
- Reconciliation from settlement reports, and per-transaction cost attribution from actual fees.
- Routing only to providers with written permission, with a recorded reason for every decision.
- An internal console for onboarding, permissions, investigation and support.

## 4. What we will not build

| Excluded | Reason |
|---|---|
| Fund custody, pooling, escrow, settlement execution | Fund neutrality; PA licensing exposure |
| Direct bank transfer, IMPS, NEFT | Out of scope; expands regulation |
| Payouts, split settlement, merchant balances | Would make us a funds handler |
| Card storage or vault | PCI scope we do not need |
| Any unofficial UPI verification mechanism | Evidence-free; unacceptable in the money path |
| Partial refunds, disputes, multi-currency in v1 | Deferred deliberately |

## 5. Objectives and measures

| Objective | Measure | Target |
|---|---|---|
| One integration works end to end | Payment and refund through a real provider | M6 |
| States tell the truth | Unknown outcomes shown as unknown | Zero violations in P11 drills |
| No duplicate charge | 200 injected failure scenarios | Zero duplicates |
| Cost is real | Attributed vs provider total, per batch | Within ₹1 |
| Reconciliation works | First-pass value match, real month | ≥ 90 % |
| Permissions are real | Live traffic on unpermitted providers | Zero |
| Merchants adopt it | Pilot merchants active after thirty days | 3 of 3 |

## 6. Stakeholders and decision rights

| Role | Decides | Consulted on |
|---|---|---|
| Founder / sponsor | Scope, budget, provider relationships, go/no-go | Architecture |
| Head of Engineering | Architecture, technology, technical risk | Product scope |
| Head of Compliance + counsel | What may launch; PG/PA classification | Anything touching funds |
| Delivery lead | Sequencing, estimates, quality gates | Scope changes |

Technical disputes are recorded as ADRs; commercial and legal disputes in `10_OPEN_QUESTIONS_AND_DECISIONS.md`. Nothing is settled in a corridor.

## 7. Assumptions

| # | Assumption | If false |
|---|---|---|
| A1 | At least one provider permits limited orchestration in writing | Routing is not demonstrated; product ships as reconciliation and cost intelligence |
| A2 | Settlement reports are obtainable at the merchant's plan tier | Cost intelligence relies on provider APIs or becomes partial |
| A3 | Connectors handle UPI adequately for the chosen providers | We build an adapter: +3–4 weeks |
| A4 | Merchants accept encrypted credential custody | Mode B (merchant-side) is pulled forward: +6 weeks |
| A5 | Three pilot merchants can be signed by week 26 | Two-merchant pilot, wider confidence intervals |

## 8. Constraints

Fund-neutral by construction · written permission precedes routing · legal opinion precedes merchant-facing launch · no credentials in source · no PAN or CVV · India data residency · no modification of either source repository without an ADR.

## 9. Governance

| Artifact | Cadence | Owner |
|---|---|---|
| One-page status per phase in flight | Weekly | Delivery lead |
| Phase gate review with evidence | End of each phase | Head of Engineering |
| Change board (class-based) | As needed | Head of Engineering |
| Risk review | Monthly | Sponsor |
| Compliance check | P3, P11, P12 | Compliance |

A phase cannot close with an open scope change. A gate may pass with recorded conditions, never silently.

## 10. Budget shape

43 person-weeks of sequenced engineering across 40 elapsed weeks at 5.5 FTE peak. Infrastructure during development is two hosts; production adds a managed database, object storage and monitoring. No vendor pricing is asserted here — it was not verified.

## 11. Approval

| Approver | Decision | Date |
|---|---|---|
| Founder / CEO | Approve / Approve with changes / Reject | Pending |
| Head of Engineering | Approve / Approve with changes / Reject | Pending |
| Head of Compliance | Approve / Approve with changes / Reject | Pending |
