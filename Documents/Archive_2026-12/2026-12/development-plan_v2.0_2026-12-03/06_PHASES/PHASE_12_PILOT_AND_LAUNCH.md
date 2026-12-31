# PHASE 12 · PILOT, PRODUCTION READINESS AND LAUNCH

| | |
|---|---|
| **Duration** | 9 weeks · W31–W40 |
| **Owner** | Founder (commercial), Head of Engineering (technical) |
| **Gate** | M12 — three merchants live, thirty days, all approvals on file |
| **Status** | Not started · Actual completion: pending |

## 1 · Objective
Prove the product on real merchants against a frozen baseline, then put it into production with controls that have been exercised rather than described.

## 2 · Business outcome
Either evidence that merchants get measurable value, or an early, honest finding that they do not — both are outcomes worth having.

## 3 · Technical outcome
Production infrastructure, alerts that fire, a restore that works, a rollback that has been timed, and a pilot dataset complete enough to decide on.

## 4 · Scope
Production provisioning, monitoring, DR, pilot onboarding, baseline, measurement, reporting, gradual onboarding, handover, support month.

## 5 · Exclusions
New features beyond pilot fixes; Mode B; third provider; partial refunds.

## 6 · Prerequisites
P11 signed; three merchants signed; provider production approvals; legal opinion on file.

## 7 · Dependencies
P11 (release), P3 (permissions and legal), P10 (reconciliation for the metrics).

## 8 · Repositories and modules
All, plus `platform-infra` for production; `pilot_metric_daily` for instrumentation.

## 9 · Frontend tasks
Pilot dashboard, merchant feedback capture, production polish, legal and status pages.

## 10 · Backend tasks
Production configuration, rollout flags per merchant, instrumentation for the seven pilot metrics.

## 11 · Database tasks
Production schema, backup schedule, restore rehearsal, retention verification.

## 12 · Integration tasks
Live provider credentials inside a change window; production webhook endpoints; permission records updated to live state.

## 13 · Security tasks
Final remediation verification, production access review, published privacy and DPA documents, incident runbook.

## 14 · Testing and QA
Smoke suite in production; canary merchant; rollback rehearsal; DR restore; daily completeness checks on pilot data.

## 15 · Tools and technologies
Infrastructure as code, monitoring stack, status page, on-call tooling.

## 16 · Step-by-step activities
1. Provision production in an India region via IaC (P12-T01).
2. Monitoring and alert proofs (P12-T02).
3. Migration and rollback rehearsal (P12-T03).
4. Onboard three merchants with agreements and data terms (P12-T04).
5. Four-week baseline with routing disabled (P12-T05).
6. Freeze and sign the baseline (P12-T06).
7. Enable routing per merchant with rollback switches (P12-T07).
8. Thirty days of measurement and daily operations (P12-T08).
9. Pilot report and go/no-go (P12-T09).
10. Gradual onboarding, handover and support month (P12-T10).

## 17 · Deliverables
Production environment · monitoring and alerts · DR evidence · pilot dataset · pilot report · go/no-go memo · launch report · runbooks · handover pack.

## 18 · Acceptance criteria — definition of delivery-ready
1. Three merchants live thirty consecutive days. 2. Zero duplicate charges. 3. Zero unknown outcomes reported as failures. 4. Written permission for every live provider, with evidence. 5. Legal opinion matching the live model. 6. Reconciliation at threshold. 7. Cost within tolerance. 8. Monitoring, alerting and restore exercised in production. 9. Rollback timed. 10. Runbooks used by someone other than the author. 11. Every gate closed with a date. 12. No open severity-1 or 2 defect.

## 19 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Merchant churns mid-pilot | Recruit a reserve in P10 |
| Routing yields no measurable gain | Report as a finding; the cost product still stands |
| Launch pressure erodes the permission gate | The gate is technical; disabling needs a Class 1 change |
| First incident damages trust | War room for 48 hours; rollback proven; comms template ready |

## 20 · Responsible roles
Founder (accountable, commercial) · Head of Engineering (accountable, technical) · all engineers · compliance (final sign-off).

## 21 · Estimated duration
9 weeks: 2 readiness, 4 baseline, 3 measurement and launch. The support month follows, then handover.

## 22 · Completion and approval gate
**M12** — all twelve criteria evidenced; founder, Head of Engineering and Compliance sign the launch closed.

## Task breakdown

| ID | Task | Module / repo | Pri | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|---|
| P12-T01 | Production provisioning | platform-infra | Critical | P11 | DevOps | 3 | IaC only; inventory with owners |
| P12-T02 | Monitoring and alert proofs | platform-infra | Critical | T01 | DevOps | 3 | Every alert fires and reaches on-call |
| P12-T03 | Migration and rollback rehearsal | platform-infra | Critical | T01 | DevOps | 2 | Timed; rollback verified |
| P12-T04 | Merchant onboarding | docs | Critical | P3, P11 | Founder | 3 | Three signed merchants with working integrations |
| P12-T05 | Baseline period | pilot_metric_daily | Critical | T04 | Lead | 20 | 28 days of data, no gaps |
| P12-T06 | Baseline freeze and signature | docs | Critical | T05 | Founder | 1 | Signed baseline per merchant |
| P12-T07 | Routing enablement | decisions | Critical | T06 | Lead | 2 | Per-merchant switch; gate verified live |
| P12-T08 | Measurement period | pilot_metric_daily | Critical | T07 | Lead | 15 | 30 days captured; incidents closed or explained |
| P12-T09 | Pilot report and go/no-go | docs | Critical | T08 | Founder | 4 | Report accepted; decision recorded |
| P12-T10 | Gradual onboarding and handover | docs | High | T09 | Founder + Lead | 5 | One merchant per week, each gated; runbooks handed over |
