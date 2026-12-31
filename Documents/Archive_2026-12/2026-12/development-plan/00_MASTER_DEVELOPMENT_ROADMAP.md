# 00 · MASTER DEVELOPMENT ROADMAP

**Version 1.0 · 2026-12-03 · Status: for approval**
**Basis:** Product Proposal (Final), Development Blueprint v1.0, and a direct inspection of both source repositories on 2026-12-03.

---

## 1. What we are building, in one paragraph

A merchant-side payment platform for Indian businesses: one API and one dashboard across multiple payment providers, with UPI handled properly, an honest payment state model, and cost and settlement intelligence derived from the merchant's own data. It does not hold, pool or settle merchant funds. It routes only to providers that have given written permission, and it verifies an uncertain payment before it ever retries one.

## 2. The architecture recommendation (summary)

**Hybrid, Option B.** Hyperswitch runs unmodified as the payment engine — it supplies 332 connectors, the payment state machine, routing rules and webhook delivery. Our platform owns the product layer: merchant identity, provider permission, the decision ledger, reconciliation, cost attribution, UPI operations and every screen a merchant sees. UPI Gateway is **not deployed**; four of its behaviours are re-implemented in our platform because they are sound, and its stack (PHP/Laravel, single-tenant, one unofficial verifier) is not something we should operate.

Full reasoning and the rejected alternatives: `05_ARCHITECTURE_DECISIONS/ADR-001` and `ADR-002`.

## 3. Phase roadmap

| Phase | Title | Weeks | Duration | Gate to pass |
|---|---|---|---|---|
| P0 | Project initiation and product definition | W01 | 1 | Charter, scope and exclusions signed |
| P1 | Repository assessment and technical discovery | W02–W03 | 1.5 | Reuse / adapt / build / reject decided per capability |
| P2 | Product requirements and system architecture | W03–W06 | 3 | Requirements and API contracts approved |
| P3 | Legal, compliance and provider feasibility | W02–W09 | 8 (parallel) | Written permission and legal opinion, or a scoped fallback |
| P4 | Environment and infrastructure foundation | W06–W07 | 2 | Clean machine to running stack; CI enforcing gates |
| P5 | Core platform foundation | W08–W11 | 4 | Mock-provider payment lifecycle proven, including duplicates and unknown states |
| P6 | Hyperswitch integration | W12–W15 | 4 | Real payment through a real provider, reconciled to the engine's state |
| P7 | UPI Gateway capability integration | W16–W18 | 3 | UPI intent/QR/pending flows behave to spec on one provider |
| P8 | Merchant and customer experience | W18–W22 | 5 | Merchant self-service and checkout live in staging |
| P9 | Reconciliation, analytics and intelligence | W23–W26 | 4 | Settlement matched and cost attributed within tolerance |
| P10 | Internal admin and operations | W26–W28 | 3 | Every routine internal task without database access |
| P11 | Testing, security and performance | W29–W31 | 3 | Zero duplicate charges; no open critical findings |
| P12 | Pilot, production readiness and launch | W32–W39 | 8 | Three merchants live, thirty days, gates signed |

**Sequential total: 41.5 weeks. With the parallel work shown: 39 weeks elapsed.**

## 4. Timeline assumptions

- T0 is the Monday after approval. All weeks are relative until then.
- Team: 1 architect/lead, 2 backend engineers, 1 frontend engineer, 0.5 DevOps, 0.5 founder, external counsel on milestone terms.
- Phase 3 runs in parallel with P2, P4 and P5 because provider and legal approvals are calendar-bound, not effort-bound.
- A 10 % buffer is held at phase level, not inside tasks.
- These are estimates, not commitments. They assume provider sandbox access inside two weeks of asking and a legal opinion inside eight.

## 5. Critical path

```
P0 → P1 → P2 → P4 → P5 → P6 → P7 → P8 → P9 → P11 → P12
                     ↑                   ↑
                P3 (approval)      P10 (parallel with P9)
```

Three items sit on the path that engineering cannot shorten: written provider permission (P3), the legal opinion (P3), and three signed pilot merchants (P12). Each has a task with an owner and a date, and each has a documented fallback.

## 6. Top risks

| # | Risk | Where it bites | Signal |
|---|---|---|---|
| R1 | No provider grants written permission for orchestration | P3, P6 | No written intent by W10 |
| R2 | Legal opinion classifies the model as PA activity | P3, P12 | Opinion narrows the model to advisory-only |
| R3 | Hyperswitch connector coverage for UPI edge cases is thinner than assumed | P6, P7 | More than three unmapped statuses per provider |
| R4 | Settlement reports unavailable at the merchant's plan tier | P9 | No report access by W14 |
| R5 | Fewer than three pilot merchants | P12 | Fewer than three signed by W24 |

Full register: `07_RISK_REGISTER.md`.

## 7. Decisions requiring approval before development begins

| # | Decision | Default if approved | Owner |
|---|---|---|---|
| D1 | Hybrid architecture (ADR-001) | Hyperswitch engine, our product layer | Founder + Lead |
| D2 | UPI Gateway not deployed; behaviours re-implemented (ADR-002) | Source of patterns, not a service | Lead |
| D3 | Pilot deployment mode: our cloud with encrypted credentials (ADR-003) | Merchant-side agent deferred | Founder |
| D4 | Provider permission as a technical gate (ADR-004) | Fail-closed selection | Lead + Compliance |
| D5 | Fund neutrality enforced by absence (ADR-005) | CI gate, no payout code | Founder |
| D6 | Delivery model for the engine: unmodified upstream image (ADR-006) | Fork only if a hook is missing | Lead |

Full text: `05_ARCHITECTURE_DECISIONS/`. Open items: `10_OPEN_QUESTIONS_AND_DECISIONS.md`.

## 8. What "ready for production" means here

Not "code complete". Three merchants live for thirty days, zero duplicate charges, zero unknown outcomes reported as failures, reconciliation at threshold, cost within tolerance, written permission and legal opinion on file, monitoring and restore exercised, rollback timed. The full twelve-point definition is in `06_PHASES/PHASE_12_PILOT_AND_LAUNCH.md`.

## 9. Document index

| File | Purpose |
|---|---|
| `01_PROJECT_CHARTER.md` | Why the project exists, who decides, what is excluded |
| `02_PRODUCT_REQUIREMENTS.md` | Functional and non-functional requirements with IDs |
| `03_ARCHITECTURE_OVERVIEW.md` | Components, data flow, ownership boundaries |
| `04_REPOSITORY_ASSESSMENT/` | Five documents on what the repositories actually contain |
| `05_ARCHITECTURE_DECISIONS/` | Six ADRs with rejected alternatives |
| `06_PHASES/` | Thirteen phase plans, twenty-one sections each |
| `07_RISK_REGISTER.md` | Twelve risks with signals and owners |
| `08_DEPENDENCY_AND_MILESTONE_PLAN.md` | Critical path, parallel work, milestones |
| `09_TESTING_AND_QUALITY_STRATEGY.md` | Layers, gates, data rules |
| `10_OPEN_QUESTIONS_AND_DECISIONS.md` | Everything still unresolved, with owners |
