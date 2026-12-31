# PHASE 07 · UPI GATEWAY CAPABILITY INTEGRATION

| | |
|---|---|
| **Duration** | 3 weeks · W16–W18 |
| **Owner** | Backend lead |
| **Gate** | UPI intent, QR and pending flows behave correctly on one provider, including the unknown state |
| **Status** | Not started · Actual completion: pending |

## 1 · Phase objective
Make UPI behave properly — not merely work. Intent and QR as the provider issues them, pending states that resolve themselves, and an uncertainty model that never guesses.

## 2 · Business outcome
The segment the product is built for can pay, and the merchant is not woken at night by payments stuck in limbo.

## 3 · Technical outcome
Intent handoff and QR rendering, a verification scheduler with backoff and leases, a UTR review queue, and a UPI error taxonomy with customer-safe copy.

## 4 · Scope and exclusions
In scope: UPI method support, intent, QR display, pending verification, UTR workflow, error mapping, ageing reports. Excluded: QR issuance (never), account rotation, auto-verification by scraping.

## 5 · Prerequisites
P6 payment path; provider UPI capability confirmed in the matrix.

## 6 · Dependencies on earlier phases
P6 (provider and gate), P2 (lifecycle).

## 7 · Repositories and modules involved
`upi_ops`, `payments_api`, `webhooks_out`. UPI Gateway is a design reference only — no code is copied, no service is deployed.

## 8 · Frontend tasks
Pending queue UI, UTR submission and review panel, UPI error copy, status timeline additions.

## 9 · Backend tasks
Verification scheduler with backoff and lease, `upi_task` state machine, UTR endpoints, taxonomy and mapping, ageing report job.

## 10 · Database tasks
`upi_task`, `upi_error_code`, indexes on due date and merchant, retention for resolved tasks.

## 11 · Integration tasks
Provider status API polling; webhook-driven transitions; UTR as evidence only.

## 12 · Security tasks
UTR treated as PII; access logged; no auto-approval path; verification cannot create an authorisation.

## 13 · Testing and QA tasks
Scheduler resolves a simulated pending payment; lease prevents double checks; UTR alone cannot mark success; error copy reviewed by a non-technical reader.

## 14 · Tools and technologies
Existing stack; a fake provider scenario set for pending-then-success and pending-then-failure.

## 15 · Step-by-step implementation activities
1. Confirm UPI capability per provider and per flow (P7-T01).
2. Implement intent handoff and QR rendering from provider data (P7-T02).
3. Build the verification scheduler with backoff, cap and lease (P7-T03).
4. Build the pending queue and ageing (P7-T04).
5. Implement UTR submission and review, evidence-only (P7-T05).
6. Map UPI error codes and write customer copy (P7-T06).
7. Add the daily unresolved report (P7-T07).
8. Run the adversarial UTR and double-verification tests (P7-T08).

## 16 · Expected deliverables
UPI payment journey · pending queue · scheduler · UTR workflow · error taxonomy · daily report · regression suites.

## 17 · Acceptance criteria
A pending payment resolves without human action; exhaustion escalates; a UTR never produces a success; no verification path creates a second authorisation; queue is empty or explained daily.

## 18 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Provider status API lags badly | Cap cycles, escalate to review |
| Temptation to "just verify" via scraping | Explicitly rejected in ADR-002 and by test |
| UPI app behaviour varies | Test four apps; document fallbacks |

## 19 · Responsible roles
Backend lead (accountable) · backend engineer (responsible) · frontend (queue).

## 20 · Estimated duration
15 working days.

## 21 · Completion and approval gate
Technical authority observes a real pending payment resolving automatically, and the adversarial UTR test failing a wrong implementation.

## Task breakdown

| ID | Task | Priority | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|
| P7-T01 | UPI capability confirmation | Critical | P6 | Backend A | 2 | Per-flow capability matrix with evidence |
| P7-T02 | Intent and QR rendering | Critical | T01 | Backend B | 3 | Provider-issued data only; fallback when no app |
| P7-T03 | Verification scheduler | Critical | T01 | Backend A | 4 | Backoff, cap, lease; no double checks |
| P7-T04 | Pending queue and ageing | High | T03 | Backend B | 2 | Every pending payment visible once with age |
| P7-T05 | UTR submission and review | Critical | T04 | Backend B | 3 | Evidence-not-proof enforced by test |
| P7-T06 | Error taxonomy and copy | High | T01 | Backend A + UX | 2 | Every code has customer text and operator action |
| P7-T07 | Daily unresolved report | Medium | T04 | Backend B | 1 | Correct totals, delivered each morning |
| P7-T08 | Adversarial and lease tests | Critical | T03–T05 | QA | 2 | UTR cannot succeed; lease prevents duplication |
