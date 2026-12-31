# PHASE 05 · CORE PLATFORM FOUNDATION

| | |
|---|---|
| **Duration** | 4 weeks · W08–W12 |
| **Owner** | Backend lead |
| **Gate** | M5 — mock-provider lifecycle proven, duplicates included |
| **Status** | Not started · Actual completion: pending |

## 1 · Objective
Build the platform's own spine — identity, tenancy, payment API, state machine, idempotency, webhooks, audit — against a hostile mock provider, so our own defects are found by us rather than blamed on a bank.

## 2 · Business outcome
The core loop is demonstrable before commercial approvals exist, which de-risks the calendar.

## 3 · Technical outcome
A running API and worker set implementing the P2 contracts, plus a mock provider capable of every behaviour we must survive.

## 4 · Scope
Merchant model, auth and roles, API keys, payment and refund API, lifecycle, idempotency, webhook emission, audit, error normalisation, mock provider, tenancy enforcement.

## 5 · Exclusions
Real providers, routing, UPI specifics, dashboards beyond a test surface.

## 6 · Prerequisites
P2 contracts; P4 environment; ADR-001, ADR-005, ADR-008.

## 7 · Dependencies
P2 (contracts) and P4 (infrastructure); P3 informs permission fields but does not block.

## 8 · Repositories and modules
`platform-api`: `config`, `db`, `tenancy`, `payments_api`, `engine_client` (interface), `webhooks_out`, `observability`.

## 9 · Frontend tasks
A minimal internal console to create a merchant and a payment — a test surface, not a product.

## 10 · Backend tasks
Auth with MFA; role matrix; tenant-scoped repositories; create/read/verify; refund; transition table; idempotency store; webhook outbox with signing, retries and replay; audit writes.

## 11 · Database tasks
`merchant`, `app_user`, `api_key`, `payment_ref`, `payment_event`, `webhook_endpoint`, `webhook_delivery`, `audit_event`; append-only rules; indexes for lookup paths.

## 12 · Integration tasks
`engine_client` defined against the real engine API but implemented by the mock; contract tests generated from OpenAPI.

## 13 · Security tasks
Envelope encryption proven (unused yet); secret redaction; rate limits; cross-tenant suite; audit immutability; MFA for dashboard users.

## 14 · Testing and QA
Fifty concurrent identical creates; conflicting replay → 409; timeout → pending verification; duplicate webhook applied once; out-of-order event; illegal transition; tenant isolation.

## 15 · Tools and technologies
Node 24 + TypeScript, Fastify, Postgres 16, Redis, schema validation, Vitest, Testcontainers.

## 16 · Step-by-step activities
1. Config validation, logging, error taxonomy (P5-T01).
2. Schema and tenant-scoped repository layer (P5-T02).
3. Auth, MFA, roles, API keys (P5-T03).
4. State machine as data (P5-T04).
5. Create/read/verify with idempotency and conflict handling (P5-T05).
6. Webhook outbox with signing, retries, replay (P5-T06).
7. Hostile mock provider with six scenarios (P5-T07).
8. Concurrency, duplicate and unknown-state suites (P5-T08).
9. Audit and cross-tenant suite (P5-T09).

## 17 · Deliverables
Working payment API · mock provider · state machine · idempotency · webhook pipeline · audit · suites · internal test console.

## 18 · Acceptance criteria
Fifty concurrent identical creates produce one payment; conflicting key returns 409; timeout yields pending verification with zero retries; duplicate webhooks apply once; cross-tenant suite green; audit rejects updates.

## 19 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Rebuilding what the engine already does | `engine_client` is an interface from day one; P6 swaps the implementation |
| Idempotency bypassed later | Shared middleware plus a test asserting every write route uses it |
| Audit edited during an incident | Database-level append-only trigger |

## 20 · Responsible roles
Backend lead (accountable) · two backend engineers (responsible) · frontend (test console).

## 21 · Estimated duration
20 working days.

## 22 · Completion and approval gate
**M5** — technical authority witnesses the four hostile suites passing in staging and the contract tests matching the frozen spec.

## Task breakdown

| ID | Task | Module / repo | Pri | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|---|
| P5-T01 | Config, logging, error taxonomy | platform-api/config | Critical | P4 | Backend A | 2 | Fails fast naming the key; every error coded |
| P5-T02 | Schema and tenant repositories | platform-api/db | Critical | T01 | Backend A | 4 | Query without tenant context throws; tested |
| P5-T03 | Auth, MFA, roles, API keys | platform-api/tenancy | Critical | T02 | Backend B | 5 | Role matrix enforced server-side; key shown once |
| P5-T04 | Payment state machine | platform-api/payments | Critical | P2 | Backend A | 3 | Illegal transitions rejected; exhaustive test |
| P5-T05 | Payment API with idempotency | platform-api/payments | Critical | T03, T04 | Backend A | 5 | Replay returns original; conflict → 409 |
| P5-T06 | Webhook outbox | platform-api/webhooks_out | Critical | T05 | Backend B | 4 | Signed, retried, replayable; dedupe proven |
| P5-T07 | Hostile mock provider | platform-api/testing | Critical | T05 | Backend B | 3 | Six scenarios reproducible on demand |
| P5-T08 | Hostile-behaviour suites | platform-api | Critical | T07 | Backend A | 3 | Concurrency, duplicate, unknown, ordering green |
| P5-T09 | Audit and isolation suite | platform-api/audit | Critical | T03 | Backend B | 2 | Append-only proven; cross-tenant suite green |
