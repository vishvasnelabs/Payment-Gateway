# PHASE 02 · PRODUCT REQUIREMENTS AND SYSTEM ARCHITECTURE

| | |
|---|---|
| **Duration** | 3 weeks · W03–W06 |
| **Owner** | Head of Engineering |
| **Gate** | M2 — contracts, lifecycle and architecture frozen |
| **Status** | Not started · Actual completion: pending |

## 1 · Objective
Convert assessed capability into precise requirements and a fixed contract: state machine, API surface, data ownership, event vocabulary, service boundaries and security model. The last phase in which a change costs hours rather than weeks.

## 2 · Business outcome
A build team that cannot disagree about what "succeeded" means, and an integration document that exists before the first merchant asks for one.

## 3 · Technical outcome
Requirements with IDs and tests, a seven-state lifecycle, an OpenAPI specification, an entity/ownership model, sequence diagrams, ADRs and a threat model.

## 4 · Scope
Functional and non-functional requirements, roles, merchant/customer/admin workflows, lifecycle, API and event contracts, data ownership, service boundaries, security design, deployment shape.

## 5 · Exclusions
Implementation, visual design detail, provider contracts (P3), physical database schemas.

## 6 · Prerequisites
P1 matrix and chosen architecture; P0 exclusions.

## 7 · Dependencies
P0 and P1. P3 informs but does not block — requirements are written to survive a permission refusal.

## 8 · Repositories and modules
No repository changes. The module map is fixed here: `tenancy`, `payments_api`, `engine_client`, `permission_registry`, `decisions`, `webhooks_out`, `settlement_ingest`, `cost_engine`, `upi_ops`, `reporting`.

## 9 · Frontend tasks
Screen inventory finalised with five states each; navigation for merchant and admin; checkout state map; accessibility targets.

## 10 · Backend tasks
Service boundaries; module responsibilities; transition table; error taxonomy; idempotency rules; event vocabulary; service authentication design.

## 11 · Database tasks
Logical model per domain: entities, owners, tenancy column rule, retention. No physical schema, no migration.

## 12 · Integration tasks
Engine contract (endpoints, payloads, error mapping); provider webhook ingress; settlement ingestion contract; merchant webhook contract; identifier mapping.

## 13 · Security tasks
Threat model (STRIDE-lite): tenancy, credentials, webhook forgery, replay, insider access, service identity. Mitigations recorded, residual risks accepted.

## 14 · Testing and QA
Acceptance-test style per requirement; the duplicate-charge and unknown-state drills defined as mandatory gates.

## 15 · Tools and technologies
Markdown specifications, OpenAPI 3.1, ER and sequence diagrams, ADR template, review checklist.

## 16 · Step-by-step activities
1. Turn the matrix into functional requirements with IDs (P2-T01).
2. Write non-functional requirements with numbers (P2-T02).
3. Specify the lifecycle and every legal transition (P2-T03).
4. Draft OpenAPI for `/v1/payments`, `/v1/refunds`, `/v1/settlements`, `/v1/costs`, `/v1/webhooks` (P2-T04).
5. Define event vocabulary, ordering and retry semantics (P2-T05).
6. Fix data ownership and the tenancy rule (P2-T06).
7. Produce entity and sequence diagrams (P2-T07).
8. Write the threat model and service-auth design (P2-T08).
9. Review with engineering, then freeze v1.0 contracts (P2-T09).

## 17 · Deliverables
PRD · SRS · system architecture document · API specification · data model and diagrams · lifecycle specification · ADRs · technical design documents.

## 18 · Acceptance criteria
Every requirement has an ID, a priority and an acceptance test; no undefined transition exists; the spec lints and covers every v1 endpoint; every entity names its owner; every cross-service call names its authentication method.

## 19 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Requirements assume permission we may not get | Every routing requirement carries a single-provider fallback clause |
| Contract churn after coding begins | Frozen at P2 close; later changes are Class 1 with an ADR |
| Spec drifts from implementation | Contract tests generated from the spec in P5 |

## 20 · Responsible roles
Head of Engineering (accountable) · backend and frontend engineers (responsible) · compliance (consulted on data rules).

## 21 · Estimated duration
15 working days including two review cycles.

## 22 · Completion and approval gate
**M2** — technical authority approves the frozen contracts. Infrastructure work (P4) may begin; product code may not.

## Task breakdown

| ID | Task | Module / repo | Pri | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|---|
| P2-T01 | Functional requirements | docs | Critical | P1 | Lead | 3 | FRs with ID, priority, acceptance test |
| P2-T02 | Non-functional requirements | docs | Critical | P1 | Lead | 1 | Numeric latency, availability, RTO/RPO, residency |
| P2-T03 | Lifecycle and state machine | payments_api | Critical | T01 | Backend | 2 | Seven statuses; illegal transitions defined |
| P2-T04 | OpenAPI specification | platform-api | Critical | T01, T03 | Backend | 4 | Spec lints; all v1 endpoints and errors |
| P2-T05 | Event vocabulary | webhooks_out | High | T03 | Backend | 1 | Names, payloads, ordering, retry semantics |
| P2-T06 | Data ownership and tenancy | docs | Critical | P1 | Lead | 2 | Entity→owner table; one tenancy rule |
| P2-T07 | ER and sequence diagrams | docs | High | T06 | Backend | 1.5 | Diagrams match the entity table |
| P2-T08 | Threat model and service auth | docs | Critical | T06 | Lead + Compliance | 1.5 | Threats, mitigations, residual risks |
| P2-T09 | Contract review and freeze | docs | Critical | T04–T08 | All | 1 | Signed v1.0 contracts; change log opened |
