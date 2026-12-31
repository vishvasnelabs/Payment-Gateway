# PHASE 06 · HYPERSWITCH INTEGRATION

| | |
|---|---|
| **Duration** | 4 weeks · W12–W16 |
| **Owner** | Head of Engineering |
| **Gate** | M6 — real payment, permission-gated, decision recorded |
| **Status** | Not started · Actual completion: pending |

## 1 · Objective
Replace the mock with the engine and the first real provider, and prove the platform survives contact with a system we do not control. This is where the product stops being a specification and where permission becomes a technical control.

## 2 · Business outcome
A real payment through a real provider — the first day the product can be demonstrated instead of described.

## 3 · Technical outcome
Engine merchant and connector mapped to ours; credentials encrypted and rotatable; statuses and errors mapped without silent gaps; permission enforced; decisions recorded; refunds working; contract tests in CI.

## 4 · Scope
Engine client, provisioning, first provider, status/error mapping, webhook ingestion, refunds, permission registry, eligibility, routing v1, decision ledger, health metrics, upgrade procedure.

## 5 · Exclusions
UPI-specific flows (P7), dashboards (P8/P9), reconciliation (P10), second provider (post-pilot unless required).

## 6 · Prerequisites
P5 complete; sandbox credentials; a permission position from P3 (any state, recorded).

## 7 · Dependencies
P5 (contract and mock), P4 (engine stack), P3 (permission record).

## 8 · Repositories and modules
`engine_client`, `provider_accounts`, `permission_registry`, `decisions`, `payments_api` (real implementation), `platform-infra` (engine pinning).

## 9 · Frontend tasks
Provider card in the internal console: connect, status, last successful call, credential rotation.

## 10 · Backend tasks
Typed client with timeouts and circuit breaking; provisioning script; status mapper as data; error normalisation; permission-filtered selection; decision writes; refund path; contract tests.

## 11 · Database tasks
`provider_account`, `provider_permission`, `provider_capability`, `routing_decision`; credential versioning; indexes for eligibility queries.

## 12 · Integration tasks
Engine merchant and connector accounts; provider webhook registration; signature verification; sandbox payment and refund; settlement-timing observation recorded.

## 13 · Security tasks
Credentials sealed with per-tenant keys; decryption only in-call; rotation rehearsed under traffic; engine API key rotated; no secret in logs.

## 14 · Testing and QA
Contract tests against the pinned engine; sandbox payment, decline, refund; tampered signature; permission revocation; failover on confirmed failure only; zero failover on unknown.

## 15 · Tools and technologies
Engine API, provider sandbox, the mock retained as fault injector, recorded fixtures.

## 16 · Step-by-step activities
1. Provision engine merchant and connector; store credentials encrypted (P6-T01).
2. Implement the client and contract tests (P6-T02).
3. Map every observed status; unknowns explicit (P6-T03).
4. Build the permission gate; seed the first record from P3 (P6-T04).
5. Eligibility and routing v1 with recorded exclusions (P6-T05).
6. Decision ledger and explanation string (P6-T06).
7. Refunds against the provider (P6-T07).
8. Webhook ingestion, dedupe, ordering (P6-T08).
9. Failover and revocation drills; write the upgrade runbook (P6-T09).

## 17 · Deliverables
Real payment journey · capability matrix · status map · permission gate · decision ledger · refunds · integration runbook · upgrade procedure.

## 18 · Acceptance criteria
A sandbox payment completes and both systems agree on state; a revoked permission blocks the next payment; an unknown outcome triggers verification and zero retries; refund idempotency proven; engine upgrade rehearsed on staging.

## 19 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Connector lacks a needed behaviour | Record the gap; decide extend-versus-accept; no engine patch without an ADR |
| Sandbox differs from production | Capture behaviour as fixtures; confirm with provider before P12 |
| Permission absent at gate time | Gate passes on single-provider evidence, routing recorded as untested |

## 20 · Responsible roles
Head of Engineering (accountable) · two backend engineers (responsible) · frontend (console card) · compliance (permission record).

## 21 · Estimated duration
20 working days, of which up to 4 are provider-dependent and may block.

## 22 · Completion and approval gate
**M6** — demonstrated: a payment, a refund, a revoked permission blocking traffic, and a replayed decision. No provider is enabled without an active permission record.

## Task breakdown

| ID | Task | Module / repo | Pri | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|---|
| P6-T01 | Engine and connector provisioning | engine_client | Critical | P4 | Backend A | 3 | Reproducible by script; credentials sealed and versioned |
| P6-T02 | Engine client and contract tests | engine_client | Critical | T01 | Backend A | 4 | Typed, timed out, circuit-broken; contracts green in CI |
| P6-T03 | Status and error mapping | payments_api | Critical | T01 | Backend B | 3 | Every observed status mapped; unknowns explicit and alerted |
| P6-T04 | Permission gate | permission_registry | Critical | P3 | Backend B | 3 | Unpermitted provider unselectable; revocation immediate |
| P6-T05 | Eligibility and routing v1 | decisions | Critical | T04 | Backend A | 3 | Deterministic; every exclusion carries a reason |
| P6-T06 | Decision ledger and replay | decisions | High | T05 | Backend B | 2 | Any decision replayable from stored inputs |
| P6-T07 | Refunds | payments_api | Critical | T03 | Backend A | 2 | Full refund idempotent; status visible |
| P6-T08 | Webhook verification and dedupe | webhooks_out | Critical | T01 | Backend B | 2 | Duplicate and out-of-order handled; tamper rejected |
| P6-T09 | Failover, revocation drills, upgrade runbook | decisions / infra | Critical | T05 | Lead | 2 | Failover only on confirmed failure; upgrade rehearsed |
