# PHASE 06 · HYPERSWITCH INTEGRATION

| | |
|---|---|
| **Duration** | 4 weeks · W12–W15 |
| **Owner** | Head of Engineering |
| **Gate** | A real payment through a real provider, with the engine's state and ours reconciling |
| **Status** | Not started · Actual completion: pending |

## 1 · Phase objective
Replace the mock with the engine and the first real provider, and prove that our state machine survives contact with a system we do not control.

## 2 · Business outcome
A working payment path to a real provider — the moment the product stops being a specification.

## 3 · Technical outcome
Engine merchant accounts mapped to ours, connector configured with encrypted credentials, webhook ingestion verified, error mapping complete, routing gated by permission.

## 4 · Scope and exclusions
In scope: engine client, merchant/connector provisioning, provider sandbox, status and error mapping, webhook flow, refunds, permission gate, decision ledger, health metrics. Excluded: UPI-specific flows (P7), dashboards (P8), reconciliation (P9).

## 5 · Prerequisites
P5 complete; provider sandbox credentials; P3 permission position recorded (any state).

## 6 · Dependencies on earlier phases
P5 for the contract and the mock, P4 for the engine stack, P3 for the permission record.

## 7 · Repositories and modules involved
`engine_client`, `provider_accounts`, `permission_registry`, `decisions`, `payments_api` (real implementation).

## 8 · Frontend tasks
Provider card in the internal console: connect, status, last successful call, credential rotation.

## 9 · Backend tasks
Typed engine client with timeouts and circuit breaking; provisioning script; status mapper as data; error normalisation; permission-filtered selection; decision ledger writes; refund path.

## 10 · Database tasks
`provider_account`, `provider_permission`, `provider_capability`, `routing_decision`; credential versioning.

## 11 · Integration tasks
Engine merchant and connector accounts; provider webhook registration; signature verification; sandbox payment and refund.

## 12 · Security tasks
Credentials sealed with per-tenant data keys; decryption only inside the connector call; rotation rehearsed; no secret in logs.

## 13 · Testing and QA tasks
Contract tests against the pinned engine; sandbox payment, decline, refund; tampered signature; permission revocation; failover with a confirmed failure; zero failover on unknown.

## 14 · Tools and technologies
Engine API, provider sandbox, the mock retained as a fault injector, contract fixtures.

## 15 · Step-by-step implementation activities
1. Provision the engine merchant account and connector; store credentials encrypted (P6-T01).
2. Implement the engine client and contract tests (P6-T02).
3. Map every observed status; route unknowns to `PENDING_VERIFICATION` (P6-T03).
4. Build the permission gate and seed the first record from P3 evidence (P6-T04).
5. Implement eligibility and routing v1 with recorded exclusions (P6-T05).
6. Wire the decision ledger and the explanation string (P6-T06).
7. Implement refunds against the provider (P6-T07).
8. Verify webhook ingestion, dedupe and ordering (P6-T08).
9. Run the failover and revocation drills (P6-T09).

## 16 · Expected deliverables
Real payment journey · provider capability matrix · status map · permission gate · decision ledger · refunds · integration runbook.

## 17 · Acceptance criteria
A sandbox payment completes and both systems agree on state; a revoked permission blocks the next payment; an unknown outcome triggers verification and zero retries; refund idempotency proven.

## 18 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Connector lacks a needed behaviour | Record the gap; decide extend-vs-accept; do not patch the engine without an ADR |
| Provider sandbox differs from production | Capture behaviour as fixtures; confirm before P12 |
| Permission absent at gate time | Gate passes on single-provider evidence; routing story documented as untested |

## 19 · Responsible roles
Head of Engineering (accountable) · two backend engineers (responsible) · frontend (console card) · compliance (permission record).

## 20 · Estimated duration
20 working days, of which up to 4 are provider-dependent and may block.

## 21 · Completion and approval gate
A live demonstration of a sandbox payment, a refund, and a revoked permission blocking traffic. Permission record must exist before any provider is enabled.

## Task breakdown

| ID | Task | Priority | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|
| P6-T01 | Engine and connector provisioning | Critical | P4 | Backend A | 3 | Reproducible by script; credentials encrypted and versioned |
| P6-T02 | Engine client and contract tests | Critical | T01 | Backend A | 4 | Typed, timed out, circuit-broken; contracts pass in CI |
| P6-T03 | Status and error mapping | Critical | T01 | Backend B | 3 | Every observed status mapped; unknowns explicit |
| P6-T04 | Permission gate | Critical | P3 | Backend B | 3 | Unpermitted provider unselectable; revocation immediate |
| P6-T05 | Eligibility and routing v1 | Critical | T04 | Backend A | 3 | Deterministic; exclusions recorded with reasons |
| P6-T06 | Decision ledger | High | T05 | Backend B | 2 | Every attempt replayable from stored inputs |
| P6-T07 | Refunds | Critical | T03 | Backend A | 2 | Full refund idempotent; status visible |
| P6-T08 | Webhook verification and dedupe | Critical | T01 | Backend B | 2 | Duplicate and out-of-order handled; tamper rejected |
| P6-T09 | Failover and revocation drills | Critical | T05 | Lead | 2 | Failover on confirmed failure only; zero duplicates |
