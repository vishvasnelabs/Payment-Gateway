# PHASE 07 · UPI CAPABILITY INTEGRATION

| | |
|---|---|
| **Duration** | 3 weeks · W16–W19 |
| **Owner** | Backend lead |
| **Gate** | M7 — intent, QR, pending verification and UTR to spec |
| **Status** | Not started · Actual completion: pending |

## 1 · Objective
Make UPI behave properly rather than merely work: intent and QR as the provider issues them, pending states that resolve themselves, and uncertainty handled without guessing.

## 2 · Business outcome
The segment the product exists for can actually pay, and merchants stop discovering stuck payments from their customers.

## 3 · Technical outcome
Intent handoff and QR display, a verification scheduler with backoff and leases, a UTR review queue, a UPI error taxonomy, and a daily unresolved report.

## 4 · Scope
UPI method support, intent, QR display, pending verification, UTR workflow, error mapping, ageing and reporting. Four behaviours ported from UPI Gateway as patterns.

## 5 · Exclusions
QR issuance (never), account rotation, scraping-based verification, refunds for UPI beyond the provider's supported path.

## 6 · Prerequisites
P6 payment path; provider UPI capability confirmed in the matrix.

## 7 · Dependencies
P6 (provider, gate, ledger), P2 (lifecycle).

## 8 · Repositories and modules
`upi_ops`, `payments_api`, `webhooks_out`. UPI Gateway is a design reference; no code is copied and no service is deployed.

## 9 · Frontend tasks
Pending queue, UTR submission and review, UPI error copy, status timeline additions.

## 10 · Backend tasks
Verification scheduler with backoff and lease; `upi_task` state machine; UTR endpoints; taxonomy and mapping; ageing report job.

## 11 · Database tasks
`upi_task`, `upi_error_code`, indexes on due date and merchant, retention for resolved tasks.

## 12 · Integration tasks
Provider status API polling; webhook-driven transitions; UTR treated as evidence only; capability confirmation per flow.

## 13 · Security tasks
UTR is PII: access logged, retention defined; no auto-approval path; verification cannot create an authorisation.

## 14 · Testing and QA
Scheduler resolves a simulated pending payment; lease prevents double checks; UTR alone cannot mark success; error copy reviewed by a non-technical reader; four UPI apps tested.

## 15 · Tools and technologies
Existing stack; fake-provider scenarios for pending-then-success and pending-then-failure.

## 16 · Step-by-step activities
1. Confirm UPI capability per provider and flow (P7-T01).
2. Implement intent handoff and QR rendering from provider data (P7-T02).
3. Build the scheduler with backoff, cap and lease (P7-T03).
4. Build the pending queue with ageing (P7-T04).
5. Implement UTR submission and review, evidence-only (P7-T05).
6. Map UPI error codes and write customer copy (P7-T06).
7. Add the daily unresolved report (P7-T07).
8. Run the adversarial UTR and double-verification tests (P7-T08).

## 17 · Deliverables
UPI journey · pending queue · scheduler · UTR workflow · error taxonomy · daily report · regression suites.

## 18 · Acceptance criteria
A pending payment resolves without human action; exhaustion escalates; a UTR never produces a success; no verification creates a second authorisation; the queue is empty or explained each day.

## 19 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Provider status API lags badly | Cap cycles, escalate to review |
| Temptation to "just verify" by scraping | Rejected in ADR-002 and enforced by test |
| UPI app behaviour varies | Test four apps; document fallbacks |

## 20 · Responsible roles
Backend lead (accountable) · backend engineer (responsible) · frontend (queue) · support (copy review).

## 21 · Estimated duration
15 working days.

## 22 · Completion and approval gate
**M7** — a real pending payment resolves automatically; the adversarial UTR test fails a wrong implementation; copy signed off by support.

## Task breakdown

| ID | Task | Module / repo | Pri | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|---|
| P7-T01 | UPI capability confirmation | provider_accounts | Critical | P6 | Backend A | 2 | Per-flow capability matrix with evidence |
| P7-T02 | Intent and QR rendering | platform-web/checkout | Critical | T01 | Backend B | 3 | Provider-issued data only; fallback when no app |
| P7-T03 | Verification scheduler | upi_ops | Critical | T01 | Backend A | 4 | Backoff, cap, lease; no double checks |
| P7-T04 | Pending queue and ageing | platform-web/admin | High | T03 | Backend B | 2 | Every pending payment visible once, with age |
| P7-T05 | UTR submission and review | upi_ops | Critical | T04 | Backend B | 3 | Evidence-not-proof enforced by test |
| P7-T06 | Error taxonomy and copy | upi_ops | High | T01 | Backend A + UX | 2 | Every code has customer text and operator action |
| P7-T07 | Daily unresolved report | reporting | Medium | T04 | Backend B | 1 | Correct totals; delivered each morning |
| P7-T08 | Adversarial and lease tests | platform-api | Critical | T03–T05 | QA | 2 | UTR cannot succeed; lease prevents duplication |
