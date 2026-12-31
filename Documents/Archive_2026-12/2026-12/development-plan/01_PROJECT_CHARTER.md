# 01 · PROJECT CHARTER

**Status:** for approval · **Version 1.0 · 2026-12-03**

## 1. Project name and scope

**Working name:** PAYORCH (placeholder; a commercial name is a Phase 0 deliverable).
**Scope of this charter:** the platform described in the approved Product Proposal, built on top of Hyperswitch as the payment engine, with UPI-specific behaviour re-implemented in our own layer.

## 2. The problem

Indian merchants with more than one payment provider cannot answer four questions with confidence: which provider actually works best for this method and amount, what a payment really cost after fees and tax, what settled versus what we expected, and what is still unresolved. They also carry a second problem the market has created: the two largest providers told merchants in January 2025 that they would stop supporting third-party routing from 30 April 2025, so the obvious integration is not automatically permitted.

## 3. What we will build

A merchant-side platform providing:

- One API for payments and refunds across providers, with idempotency and an honest state model.
- A merchant dashboard for credentials, providers, payments, refunds, settlements, cost and team.
- A hosted checkout for merchants without their own front end, including UPI intent and QR.
- Reconciliation from settlement reports, and cost attribution from actual fees, not published rates.
- Routing between providers that have given written permission, with a recorded reason for every decision.
- An internal console for onboarding, permissions, investigation and support.

## 4. What we will not build

| Excluded | Why |
|---|---|
| Fund custody, pooling, escrow or settlement execution | Fund neutrality; PA licensing exposure |
| Direct bank transfer, IMPS or NEFT product | Not our business; expands scope and regulation |
| Payouts, split settlements, merchant balances | Would make us a funds handler |
| Card data storage or a vault | PCI scope we do not need; hosted checkout or provider tokenisation only |
| A payment processor or acquiring relationship | We orchestrate; providers process |
| An unofficial UPI verification mechanism | Evidence-free; unacceptable risk on money |
| Partial refunds, disputes, multi-currency in v1 | Deferred by design, not by accident |

## 5. Objectives and success measures

| Objective | Measure | Target |
|---|---|---|
| One integration works end to end | A payment completes through one provider, in production | P6 gate |
| States tell the truth | Unknown outcomes reported as unknown, never failed | Zero violations in P11 drills |
| No duplicate charge | Repeated idempotent requests under load and failover | Zero across 200 injected scenarios |
| Cost is real | Attributed cost versus provider total, per batch | Within ₹1 |
| Reconciliation works | First-pass match on a real month | ≥ 90 % of value |
| Permissions are real | Live traffic on providers without written permission | Zero |
| Merchants adopt it | Pilot merchants active after thirty days | 3 of 3 |

## 6. Stakeholders and decision rights

| Role | Who | Decides | Consulted on |
|---|---|---|---|
| Project sponsor | Founder / CEO | Scope, budget, go/no-go, provider relationships | Everything |
| Technical authority | Head of Engineering | Architecture, technology, technical risk | Product scope |
| Compliance | Head of Compliance + external counsel | What may launch, PG/PA classification | Architecture that touches funds |
| Product | Founder + lead | Requirements, priorities, screens | Technical feasibility |
| Delivery | Engineering lead | Sequencing, estimates, quality gates | Scope change |

Escalation: technical disputes go to the technical authority and are recorded as ADRs; commercial and legal disputes go to the sponsor and are recorded in `10_OPEN_QUESTIONS_AND_DECISIONS.md`.

## 7. Assumptions

| # | Assumption | If false |
|---|---|---|
| A1 | At least one provider will permit limited third-party orchestration in writing | Routing is not demonstrated; product ships as reconciliation and cost intelligence |
| A2 | Settlement reports are obtainable at the merchant's plan tier | Cost intelligence relies on provider APIs, or is limited to fees visible in payment responses |
| A3 | Hyperswitch connectors for the chosen providers handle UPI adequately | We add our own adapter for the gaps, at an estimated 3–4 extra weeks in P6 |
| A4 | Merchants will share read-scoped credentials or settlement files | The product becomes advisory-only with manual data entry |
| A5 | Three merchants can be recruited by week 24 | Pilot shrinks to two, with wider confidence intervals |

## 8. Constraints

- Fund-neutral by construction, not by policy.
- Written provider permission precedes routing.
- Legal opinion precedes any merchant-facing launch.
- No credential in source; no PAN or CVV anywhere.
- Data residency in India.
- No modification of the two source repositories without an approved ADR.

## 9. Governance

| Artefact | Cadence | Owner |
|---|---|---|
| Weekly status, one page per phase | Friday | Engineering lead |
| Phase gate review | End of each phase | Technical authority + sponsor |
| Change board | As needed, class-based | Technical authority |
| Risk review | Monthly | Sponsor |
| Compliance check | At P3, P11, P12 | Compliance |

A phase cannot close with an open scope change. A gate may be passed with conditions, recorded with an owner and a date, but not silently.

## 10. Budget shape (not costed here)

Effort is estimated at 41.5 person-weeks of core team time across 39 elapsed weeks. Infrastructure during development is one application host plus one staging host; production adds a managed database, object storage and monitoring. No vendor pricing is asserted in this plan — it was not verified, and pricing belongs in the finance model, not the engineering plan.

## 11. Approval

| Approver | Decision | Date |
|---|---|---|
| Founder / CEO | Approve / Approve with changes / Reject | Pending |
| Head of Engineering | Approve / Approve with changes / Reject | Pending |
| Head of Compliance | Approve / Approve with changes / Reject | Pending |
