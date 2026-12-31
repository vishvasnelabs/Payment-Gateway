# PHASE 12 · PILOT, PRODUCTION READINESS AND LAUNCH

| | |
|---|---|
| **Duration** | 8 weeks · W32–W39 (2 weeks readiness, 4 weeks baseline, 2 weeks measurement and review) |
| **Owner** | Founder (commercial), Head of Engineering (technical) |
| **Gate** | Three merchants live for thirty days, every approval on file, rollback proven |
| **Status** | Not started · Actual completion: pending |

## 1 · Phase objective
Prove the product on real merchants, then put it into production with controls that have been exercised rather than described.

## 2 · Business outcome
Either evidence that merchants get measurable value, or an early, honest finding that they do not — both are outcomes worth having.

## 3 · Technical outcome
Production infrastructure, alerts that fire, a restore that works, a rollback that has been timed, and a pilot dataset complete enough to decide on.

## 4 · Scope and exclusions
In scope: production provisioning, monitoring, DR, pilot onboarding, baseline, measurement, reporting, gradual onboarding. Excluded: new features beyond pilot fixes; Mode B; third provider.

## 5 · Prerequisites
P11 signed; three merchants signed; provider production approvals; legal opinion on file.

## 6 · Dependencies on earlier phases
P11 (release), P3 (permissions and legal), P9 (reconciliation for the metrics).

## 7 · Repositories and modules involved
All, plus `platform-infra` for production.

## 8 · Frontend tasks
Pilot dashboard, merchant feedback capture, production polish and legal pages.

## 9 · Backend tasks
Production configuration, rollout flags, instrumentation for the seven pilot metrics.

## 10 · Database tasks
Production schema, backup schedule, restore rehearsal.

## 11 · Integration tasks
Live provider credentials inside a change window; production webhook endpoints.

## 12 · Security tasks
Final remediation verification, access review, published privacy and DPA documents.

## 13 · Testing and QA tasks
Smoke suite in production, canary merchant, rollback rehearsal, DR restore.

## 14 · Tools and technologies
Infrastructure as code, monitoring stack, status page, on-call tooling.

## 15 · Step-by-step implementation activities
1. Provision production in an India region via IaC (P12-T01).
2. Configure monitoring and prove every alert fires on simulation (P12-T02).
3. Rehearse the production migration and a rollback (P12-T03).
4. Onboard three merchants with agreements and DPAs (P12-T04).
5. Run the four-week baseline with routing disabled (P12-T05).
6. Freeze and sign the baseline (P12-T06).
7. Enable routing per merchant with rollback switches (P12-T07).
8. Run thirty days, operating the queues daily (P12-T08).
9. Produce the pilot report and go/no-go decision (P12-T09).
10. Ramp one merchant per week after launch, each gated by review (P12-T10).

## 16 · Expected deliverables
Production environment · monitoring and alerts · DR evidence · pilot dataset · pilot report · go/no-go memo · launch report.

## 17 · Acceptance criteria — definition of delivery-ready
1. Three merchants live for thirty consecutive days. 2. Zero duplicate charges in that period. 3. Zero unknown outcomes reported as failures. 4. Every live provider has written permission with an evidence reference. 5. Legal opinion on file and matched to the live model. 6. Reconciliation at or above threshold. 7. Cost attribution within tolerance. 8. Monitoring, alerting and restore exercised in production. 9. Rollback timed in production. 10. Runbooks current and used by someone else. 11. All P00–P12 gates completed with actual dates. 12. No open severity-1 or 2 defects.

## 18 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Merchant churns mid-pilot | Recruit a reserve in P10 |
| Routing yields no measurable gain | Report as a finding; the cost product still stands |
| Launch pressure erodes the permission gate | The gate is technical; disabling needs a Class 1 change |
| First incident damages trust | War room for 48 hours; rollback proven; comms template ready |

## 19 · Responsible roles
Founder (accountable for commercial) · Head of Engineering (accountable for technical) · all engineers · compliance (final sign-off).

## 20 · Estimated duration
8 weeks elapsed: 2 readiness, 4 baseline, 2 measurement and review. Operations continue after launch on a one-merchant-per-week ramp.

## 21 · Completion and approval gate
All twelve definition-of-ready criteria evidenced; founder, Head of Engineering and Compliance sign the launch closed.

## Task breakdown

| ID | Task | Priority | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|
| P12-T01 | Production provisioning | Critical | P11 | DevOps | 3 | IaC only; inventory with owners |
| P12-T02 | Monitoring and alert proof | Critical | T01 | DevOps | 3 | Every alert fires and reaches on-call |
| P12-T03 | Migration and rollback rehearsal | Critical | T01 | DevOps | 2 | Timed; rollback verified |
| P12-T04 | Merchant onboarding | Critical | P3, P11 | Founder | 3 | Three signed merchants with working integrations |
| P12-T05 | Baseline period | Critical | T04 | Lead | 20 | 28 days of data with no gaps |
| P12-T06 | Baseline freeze and signature | Critical | T05 | Founder | 1 | Signed baseline per merchant |
| P12-T07 | Routing enablement | Critical | T06 | Lead | 2 | Per-merchant switch; gate verified live |
| P12-T08 | Measurement period | Critical | T07 | Lead | 18 | 30 days captured; incidents closed or explained |
| P12-T09 | Pilot report and go/no-go | Critical | T08 | Founder | 4 | Report accepted; decision recorded |
| P12-T10 | Gradual onboarding | High | T09 | Founder | 5 | One merchant per week, each gated |
