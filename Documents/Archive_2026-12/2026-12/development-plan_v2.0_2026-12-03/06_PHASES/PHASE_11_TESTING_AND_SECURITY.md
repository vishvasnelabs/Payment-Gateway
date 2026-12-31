# PHASE 11 · END-TO-END TESTING, SECURITY AND PERFORMANCE

| | |
|---|---|
| **Duration** | 3 weeks · W28–W30 |
| **Owner** | Release manager / QA with Head of Engineering |
| **Gate** | M11 — zero duplicates, no open criticals, restore proven |
| **Status** | Not started · Actual completion: pending |

## 1 · Objective
Prove the system is safe to put in front of real money, and that its failure modes produce neither duplicate charges nor false statements about status.

## 2 · Business outcome
The company can defend its controls to a merchant, a provider and an auditor with evidence rather than confidence.

## 3 · Technical outcome
A complete suite, a fault-injection harness, a penetration test, performance numbers, and a restore that has been executed.

## 4 · Scope
All test layers, security assessment, load and soak, recovery, operational readiness. Feature freeze at the start.

## 5 · Exclusions
New features. A fix is permitted; an idea is a change request with a cost.

## 6 · Prerequisites
P5–P10 complete; staging mirrors production; penetration test booked.

## 7 · Dependencies
Everything from P5 onwards; P3 for the compliance evidence pack.

## 8 · Repositories and modules
All; no new modules. Test harness lives in `platform-api/testing` and `platform-infra`.

## 9 · Frontend tasks
Regression and accessibility only; no new screens.

## 10 · Backend tasks
Fixes only; close instrumentation gaps; tune indexes; verify backup/restore.

## 11 · Database tasks
Index and query review; restore validation; migration rollback rehearsal.

## 12 · Integration tasks
Both providers under fault injection; webhook chaos; settlement replay.

## 13 · Security tasks
Isolation fuzz, secret scan, dependency audit, penetration test, remediation of severities 1 and 2.

## 14 · Testing and QA
This phase is the test: unit, integration, contract, E2E, UPI, webhook, idempotency, failure, duplicate, load, soak, DR.

## 15 · Tools and technologies
Playwright, contract fixtures, fault injector, k6, dependency scanners, external tester.

## 16 · Step-by-step activities
1. Declare feature freeze and baseline the suite (P11-T01).
2. Complete end-to-end journeys across both providers (P11-T02).
3. Run 200 fault scenarios and count charges (P11-T03).
4. Execute the duplicate drill and publish evidence (P11-T04).
5. Webhook chaos: drops, duplicates, reordering, tampering (P11-T05).
6. Security assessment and penetration test (P11-T06).
7. Load and soak at pilot volume with headroom (P11-T07).
8. Restore into a clean environment and verify (P11-T08).
9. Sign the release to pilot with residual risks (P11-T09).

## 17 · Deliverables
Test report · defect list and fixes · residual-risk register · penetration test report · performance report · restore evidence · release sign-off.

## 18 · Acceptance criteria
Zero duplicate charges across all scenarios; zero unknown outcomes reported as failed; no severity-1 or 2 findings open; restore inside RTO; p95 within target.

## 19 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Pen test findings arrive late | Booked in W28; W30 reserved for remediation |
| Freeze violated for "one small thing" | Change control: Class 1 only, sponsor approval |
| Environment drift hides a defect | Staging mirrors production configuration |

## 20 · Responsible roles
QA/release manager (accountable) · all engineers (responsible) · external tester (pen test) · compliance (sign-off).

## 21 · Estimated duration
15 working days.

## 22 · Completion and approval gate
**M11** — release sign-off by Head of Engineering and Compliance. A single duplicate charge discovered at any point reopens the phase.

## Task breakdown

| ID | Task | Module / repo | Pri | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|---|
| P11-T01 | Freeze and baseline | all | Critical | P10 | Lead | 1 | Freeze notice; suite baseline recorded |
| P11-T02 | End-to-end journeys | platform-web + API | Critical | P6–P8 | QA | 4 | All journeys green twice consecutively |
| P11-T03 | Fault injection at scale | platform-api/testing | Critical | T02 | Backend | 3 | 200 scenarios; duplicates counted and zero |
| P11-T04 | Duplicate-charge drill | platform-api | Critical | T03 | Lead | 2 | Evidence pack: zero duplicates across all cases |
| P11-T05 | Webhook chaos | webhooks_out | Critical | T02 | Backend | 2 | Drops, duplicates, reorder, tamper handled |
| P11-T06 | Security assessment and pen test | all | Critical | T02 | Backend + external | 4 | Findings triaged; criticals closed |
| P11-T07 | Load and soak | platform-infra | High | T02 | DevOps | 2 | p95 recorded; headroom demonstrated |
| P11-T08 | Restore drill | platform-infra | Critical | T02 | DevOps | 1 | Restore verified; RTO measured |
| P11-T09 | Release sign-off | docs | Critical | T03–T08 | Lead + Compliance | 1 | Signed release with residual risks listed |
