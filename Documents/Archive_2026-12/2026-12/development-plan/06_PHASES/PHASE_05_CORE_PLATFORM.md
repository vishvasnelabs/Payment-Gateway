# PHASE 05 · CORE PLATFORM FOUNDATION

| | |
|---|---|
| **Duration** | 4 weeks · W08–W11 |
| **Owner** | Backend lead |
| **Gate** | A mock provider completes the full lifecycle, including duplicates and unknown outcomes |
| **Status** | Not started · Actual completion: pending |

## 1 · Phase objective
Build the platform's own spine — identity, tenancy, payment API, state machine, idempotency, webhooks, audit — against a mock provider, so that no real provider problem is entangled with our own bugs.

## 2 · Business outcome
The product's core loop is demonstrable before commercial approvals exist, which de-risks the calendar.

## 3 · Technical outcome
A working API and worker set that implements the P2 contracts, plus a mock provider capable of every hostile behaviour we must survive.

## 4 · Scope and exclusions
In scope: merchant model, auth and roles, API keys, payment and refund API, state machine, idempotency, webhook emission, audit, error normalisation, mock provider. Excluded: real providers, routing, UPI specifics, dashboards.

## 5 · Prerequisites
P2 contracts; P4 environment; ADR-001 and ADR-005.

## 6 · Dependencies on earlier phases
P2 (contracts) and P4 (infrastructure). P3 informs permission fields but does not block.

## 7 · Repositories and modules involved
`platform-api`: `config`, `db`, `tenancy`, `payments_api`, `engine_client` (interface only), `webhooks_out`, `observability`.

## 8 · Frontend tasks
Minimal internal console to create a merchant and a payment — enough to test, not a product surface.

## 9 · Backend tasks
Auth with MFA, role matrix, tenant-scoped repositories, payment create/read/verify, refund, state machine, idempotency store, webhook outbox with signing and retries, audit writes.

## 10 · Database tasks
`merchant`, `app_user`, `api_key`, `payment_ref`, `payment_event`, `webhook_endpoint`, `webhook_delivery`, `audit_event`; append-only rules; indexes for lookup paths.

## 11 · Integration tasks
`engine_client` defined against the engine's real API but implemented by the mock; contract tests generated from OpenAPI.

## 12 · Security tasks
KMS envelope encryption for credentials (unused yet, proven), secret redaction, rate limits, cross-tenant suite, audit immutability.

## 13 · Testing and QA tasks
Concurrency (50 identical creates), conflict (409), timeout→`PENDING_VERIFICATION`, duplicate webhook, out-of-order event, illegal transition, tenant isolation.

## 14 · Tools and technologies
Node 24 + TypeScript, Fastify, Postgres 16, Redis, Zod or equivalent schema validation, Vitest, Testcontainers.

## 15 · Step-by-step implementation activities
1. Implement config validation and structured logging (P5-T01).
2. Build the schema and tenant-scoped repository layer (P5-T02).
3. Implement auth, MFA, roles and API keys (P5-T03).
4. Implement the payment state machine as data (P5-T04).
5. Build create/read/verify with idempotency and 409 conflict (P5-T05).
6. Build the webhook outbox with signing, retries and replay (P5-T06).
7. Build the mock provider with six hostile scenarios (P5-T07).
8. Write the concurrency, duplicate and unknown-state suites (P5-T08).
9. Wire audit and the cross-tenant suite (P5-T09).

## 16 · Expected deliverables
Working payment API · mock provider · state machine · idempotency · webhook pipeline · audit · test suites · internal test console.

## 17 · Acceptance criteria
50 concurrent identical creates produce one payment; conflicting key returns 409; timeout yields `PENDING_VERIFICATION` with zero retries; duplicate webhooks apply once; cross-tenant suite green; audit rejects updates.

## 18 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Building features the engine already provides | `engine_client` is an interface from day one; P6 replaces the mock only |
| Idempotency bypassed later | Shared middleware and a test asserting every write route uses it |
| Audit table edited in an incident | Database-level append-only rule |

## 19 · Responsible roles
Backend lead (accountable) · two backend engineers (responsible) · frontend (interface console).

## 20 · Estimated duration
20 working days.

## 21 · Completion and approval gate
Technical authority witnesses the four hostile tests passing in staging, and the contract tests matching the frozen OpenAPI.

## Task breakdown

| ID | Task | Priority | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|
| P5-T01 | Config, logging, error taxonomy | Critical | P4 | Backend A | 2 | Fails fast naming the key; every error is coded |
| P5-T02 | Schema and tenant repositories | Critical | T01 | Backend A | 4 | Query without tenant context throws; tests prove it |
| P5-T03 | Auth, MFA, roles, API keys | Critical | T02 | Backend B | 5 | Role matrix enforced server-side; key shown once |
| P5-T04 | Payment state machine | Critical | P2 | Backend A | 3 | Illegal transitions rejected; matrix test exhaustive |
| P5-T05 | Payment API with idempotency | Critical | T03, T04 | Backend A | 5 | Replay returns original; conflict returns 409 |
| P5-T06 | Webhook outbox | Critical | T05 | Backend B | 4 | Signed, retried, replayable; duplicates apply once |
| P5-T07 | Mock provider | Critical | T05 | Backend B | 3 | Six scenarios reproducible on demand |
| P5-T08 | Hostile-behaviour suites | Critical | T07 | Backend A | 3 | Concurrency, duplicate, unknown, ordering all green |
| P5-T09 | Audit and isolation suite | Critical | T03 | Backend B | 2 | Append-only proven; cross-tenant suite green |
