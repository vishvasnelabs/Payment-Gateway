# 00 · MASTER DEVELOPMENT ROADMAP — v2.0

**Version 2.0 · 2026-12-03 · Status: for approval**
**Supersedes:** Implementation Plan v1.0 (33-page client document) and Development Plan v1.0 (document set).
**Basis:** direct inspection of `~/hyperswitch` (commit `6eaaaa2`, 2026-11-24, tag `2026.11.11.1-hotfix12`) and `~/Desktop/UPI_Gateway_2026-12/Code/upi-gateway` (commit `0983140`, tag `latest-main`), plus our own project directory (`0` source files).

---

## 1. What changed from v1.0 — and why

v1.0 was a good client document with a weak engineering spine. Its nine phases began at "Discovery & Foundation", which silently merged product definition with technical discovery, and it asserted repository facts without showing the audit behind them. The corrections:

| v1.0 weakness | v2.0 correction |
|---|---|
| No separate Phase 0 | **P0** is project initiation only: charter, scope, exclusions, governance. No technical work permitted |
| Phase 1 assessment incomplete | **P1** is a two-week audit producing eight artefacts, each with the observation behind it |
| Hyperswitch integration thin | **P6** now covers contract testing, status mapping, connector validation, refunds, credential lifecycle and upgrade policy |
| UPI Gateway integration thin | **P7** now separates what is ported (four behaviours), what is rebuilt (verification scheduler, UTR queue), and what is rejected (the scraper, QR issuance) |
| No integration architecture | **§3 and ADR-001…003** compare Options A/B/C and fix service boundaries, ID mapping and ownership |
| No service contracts or data ownership | **§3.4–3.7** and **11_TECHNICAL_DESIGNS** define contracts, identity mapping, database ownership and failure recovery |
| Security and operations light | **§11** adds credential rotation, tenancy enforcement, tracing, backup/DR and incident management as designed artifacts |
| Timeline asserted | **§8** gives optimistic, expected and conservative scenarios, and separates engineering weeks from provider/legal waiting time |
| No ADRs | **05_ARCHITECTURE_DECISIONS** — eight decisions, each with the rejected alternative and a reopening condition |

Nothing from v1.0 was discarded for being wrong: the lifecycle rules, the permission register, mock-provider testing, reconciliation and cost attribution, the merchant/customer/admin separation, and the milestone-gate discipline all carry forward intact.

---

## 2. The architecture recommendation

**Option B — Hybrid.** Hyperswitch runs unmodified as the payment engine. Our platform owns merchant identity, provider permission, decision explainability, UPI operations, reconciliation, cost and every screen. UPI Gateway is **not deployed**; four of its behaviours are re-implemented in our layer.

**VERIFIED** facts driving that choice: 332 connectors and 38 crates in the engine, 32 compose services, ~980 test attributes, Apache 2.0; UPI Gateway is single-tenant by schema with 3 API endpoints against 62 web routes, one unofficial Paytm verifier, MIT, Laravel 12.

Full comparison of A/B/C and the nine criteria: `04_REPOSITORY_ASSESSMENT/INTEGRATION_FEASIBILITY.md`.

---

## 3. Phase roadmap

| Phase | Title | Weeks | Duration | Gate |
|---|---|---|---|---|
| P0 | Project initiation and product definition | W01 | 1 | Charter and exclusions signed |
| P1 | Repository assessment and technical discovery | W02–W03 | 2 | Six-verdict matrix, integration option chosen |
| P2 | Product requirements and system architecture | W03–W06 | 3 | Contracts and lifecycle frozen |
| P3 | Legal, compliance and provider feasibility | W01–W09 | 8 (parallel) | Written permission and legal opinion, or scoped fallback |
| P4 | Development environment and infrastructure | W06–W08 | 2 | Clean machine to running stack; gates enforced in CI |
| P5 | Core platform foundation | W08–W12 | 4 | Mock-provider lifecycle proven, duplicates and unknown states included |
| P6 | Hyperswitch integration | W12–W16 | 4 | Real payment through a real provider, permission-gated |
| P7 | UPI capability integration | W16–W19 | 3 | Intent, QR, pending verification and UTR behaving to spec |
| P8 | Merchant and customer experience | W19–W23 | 5 | Merchant self-service and checkout live in staging |
| P9 | Internal admin and operations | W22–W24 | 3 (overlap) | Operations without database access |
| P10 | Reconciliation, analytics and intelligence | W24–W27 | 4 | Money truth within tolerance |
| P11 | End-to-end testing, security and performance | W28–W30 | 3 | Zero duplicates, no open criticals |
| P12 | Pilot, production readiness and launch | W31–W40 | 9 | Three merchants live, thirty days, gates signed |

**Engineering effort:** 43 person-weeks of sequenced work. **Elapsed (expected): 40 weeks.** See §8 for the three scenarios and the external-wait separation.

---

## 4. Critical path

```
P0 → P1 → P2 → P4 → P5 → P6 → P7 → P8 → P10 → P11 → P12
                              ↑      (P9 overlaps P8/P10)
                        P3 (approvals, parallel from W01)
```

Three items are outside engineering control and each has a fallback: written provider permission (R1), the legal opinion (R2), and three signed pilot merchants (R5). None of them stops the build; they stop routing, launch, or the pilot respectively.

---

## 5. What must be true at the end

Not "code complete". Twelve evidenced criteria in `06_PHASES/PHASE_12_PILOT_AND_LAUNCH.md`: three merchants live for thirty days, zero duplicate charges, zero unknown outcomes reported as failures, written permission for every live provider, legal opinion matching the live model, reconciliation at threshold, cost within tolerance, monitoring and restore exercised, rollback timed, runbooks used by someone else, every gate closed with a date, no open severity-1 or 2 defect.

---

## 6. Top risks

| # | Risk | Signal | Fallback |
|---|---|---|---|
| R1 | No written provider permission | No written intent by W10 | Advisory-only product; ~30 weeks to first revenue |
| R2 | Legal opinion classifies us as a PA | Opinion narrows the model | Reconciliation and cost only; no merchant-facing launch |
| R3 | Connector gaps for UPI | >3 unmapped statuses per provider | Custom adapter; +3–4 weeks |
| R4 | Settlement access limited by plan tier | No report by W14 | File-first ingest with manual upload |
| R5 | Fewer than three pilot merchants | <3 signed by W24 | Two-merchant pilot, wider intervals |

Full register: `07_RISK_REGISTER.md`.

---

## 7. Decisions requiring approval

| # | Decision | Recommendation |
|---|---|---|
| D1 | Engine ownership (ADR-001) | Hyperswitch engine, our product layer |
| D2 | UPI Gateway role (ADR-002) | Patterns only; not deployed |
| D3 | Deployment mode for pilot (ADR-003) | Our cloud, encrypted credentials; Mode B after pilot |
| D4 | Permission gate (ADR-004) | Enforced in selection, fail-closed |
| D5 | Fund neutrality (ADR-005) | Enforced by absence plus CI gate |
| D6 | Upstream pinning (ADR-006) | Pinned digest, contract tests, no fork |
| D7 | Service authentication (ADR-007) | mTLS between platform and engine, JWT at the edge |
| D8 | Identifier strategy (ADR-008) | Our public id is authoritative; engine id stored, never exposed |

Open items with owners: `10_OPEN_QUESTIONS_AND_DECISIONS.md`.

---

## 8. Timeline, honestly

| Scenario | Weeks | Assumptions |
|---|---|---|
| Optimistic | 34 | Connectors behave, permission written by W8, no staffing change, pilot merchants signed by W22 |
| **Expected** | **40** | One connector needs light extension; permission by W12; three merchants by W26 |
| Conservative | 50 | Custom UPI adapter (+4), one engineer unavailable for a month (+4), pilot extended (+4), admin work re-sequenced (+2) |

**External waiting, tracked separately:** provider response 4–8 weeks, legal opinion 6–10 weeks, production credentials 2–4 weeks. All three start in W01, so they overlap the build rather than extend it — unless they fail, in which case the fallback above applies.

---

## 9. Recommended first milestone

**M1 — end of P1, week 3.** Not a working payment: a defensible answer to "what are we building on". Six-capability verdicts with evidence, the integration option chosen, and the gap list costed in weeks. If that milestone is wrong, every week after it is spent on the wrong foundation — which is precisely the mistake v1.0 made by folding it into discovery.

---

## 10. Document index

| File | Purpose |
|---|---|
| `01_PROJECT_CHARTER.md` | Why, for whom, what is excluded, who decides |
| `02_PRODUCT_REQUIREMENTS.md` | Functional and non-functional requirements with IDs |
| `03_SYSTEM_ARCHITECTURE.md` | Components, contracts, ID mapping, sequences, failure recovery |
| `04_REPOSITORY_ASSESSMENT/` | Five documents: three audits, reusability matrix, feasibility |
| `05_ARCHITECTURE_DECISIONS/` | Eight ADRs |
| `06_PHASES/` | Thirteen phase plans, twenty-two sections each |
| `07_RISK_REGISTER.md` | Twelve risks with signals and owners |
| `08_DEPENDENCY_AND_MILESTONE_PLAN.md` | Critical path, scenarios, milestones |
| `09_TESTING_AND_QUALITY_STRATEGY.md` | Layers, gates, data rules |
| `10_OPEN_QUESTIONS_AND_DECISIONS.md` | Everything unresolved |
| `11_TECHNICAL_DESIGNS.md` | Lifecycle, idempotency, webhooks, refunds, credentials, DR |
