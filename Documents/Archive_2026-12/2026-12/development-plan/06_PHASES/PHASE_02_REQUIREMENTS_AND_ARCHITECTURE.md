# PHASE 02 · PRODUCT REQUIREMENTS AND SYSTEM ARCHITECTURE

| | |
|---|---|
| **Duration** | 3 weeks · W03–W06 |
| **Owner** | Head of Engineering |
| **Gate** | Requirements, lifecycle and API contracts approved |
| **Status** | Not started · Actual completion: pending |

## 1 · Phase objective
Convert the assessed capabilities into precise requirements and a fixed contract: state machine, API surface, data ownership, event vocabulary. This is the last phase where a change is cheap.

## 2 · Business outcome
A build team that cannot disagree about what "payment succeeded" means, and a merchant integration document that exists before the first merchant asks.

## 3 · Technical outcome
A PRD, an SRS, the payment lifecycle specification, the API specification, the data model, and the ADRs that fix the boundaries.

## 4 · Scope and exclusions
In scope: functional and non-functional requirements, roles, workflows, lifecycle, API and event contracts, data ownership, security and deployment architecture. Excluded: implementation, UI design detail, provider contracts.

## 5 · Prerequisites
P1 matrix signed; P0 exclusions available.

## 6 · Dependencies on earlier phases
P0 (boundaries) and P1 (capability truth). P3 informs but does not block it — requirements are written to survive a permission refusal.

## 7 · Repositories and modules involved
No repository changes. Engine API surface is referenced; our module map (`tenancy`, `payments_api`, `engine_client`, `permission_registry`, `decisions`, `settlement_ingest`, `cost_engine`, `webhooks_out`, `upi_ops`) is fixed here.

## 8 · Frontend tasks
Screen inventory finalised with states per screen (empty, loading, partial, error, denied); navigation model for merchant and admin; checkout state map.

## 9 · Backend tasks
Service boundaries, module responsibilities, the state machine table, error taxonomy, idempotency rules, webhook event vocabulary.

## 10 · Database tasks
Logical data model: entities, ownership per entity, tenancy column rule, retention. No physical schema or migration yet.

## 11 · Integration tasks
Engine contract (endpoints, payloads, error mapping); provider webhook flow; settlement ingestion contract; merchant webhook contract.

## 12 · Security tasks
Threat model (STRIDE-lite), credential handling rules, tenancy enforcement rule, PII minimisation, audit requirements.

## 13 · Testing and QA tasks
Define acceptance-test style for every requirement; define the duplicate-charge and unknown-state drill as mandatory gates.

## 14 · Tools and technologies
Markdown specifications, OpenAPI 3.1, an ER diagram tool, ADR templates, a review checklist.

## 15 · Step-by-step implementation activities
1. Turn the matrix into functional requirements with IDs (P2-T01).
2. Write non-functional requirements with numbers (P2-T02).
3. Specify the seven-status lifecycle and every legal transition (P2-T03).
4. Draft the OpenAPI spec for `/v1/payments`, `/v1/refunds`, `/v1/settlements`, `/v1/costs`, `/v1/webhooks` (P2-T04).
5. Define event vocabulary and delivery semantics for merchant webhooks (P2-T05).
6. Fix data ownership per entity and the tenancy rule (P2-T06).
7. Produce ER diagrams per domain (P2-T07).
8. Write the threat model and the mitigation list (P2-T08).
9. Review with engineering, then freeze v1.0 of the contracts (P2-T09).

## 16 · Expected deliverables
PRD · SRS · system architecture document · API specification · data model and ER diagrams · payment lifecycle specification · ADRs · technical design documents.

## 17 · Acceptance criteria
Every requirement has an ID, a priority and an acceptance test; the state machine has no undefined transition; the OpenAPI spec lints and covers every v1 endpoint; every entity names its owner.

## 18 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Requirements written for a permission we may not get | Every routing requirement carries a "single-provider fallback" clause |
| Contract churn after coding starts | Freeze at P2 close; changes become Class 1 with ADR |
| Spec drifts from implementation | Contract tests generated from the spec in P5 |

## 19 · Responsible roles
Head of Engineering (accountable) · backend and frontend engineers (responsible) · compliance (consulted on data rules).

## 20 · Estimated duration
15 working days, including two review cycles.

## 21 · Completion and approval gate
Technical authority approves the frozen contracts. Implementation may start in P4 (infrastructure) before this closes; product code may not.

## Task breakdown

| ID | Task | Priority | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|
| P2-T01 | Functional requirements | Critical | P1 | Lead | 3 | FRs with IDs, priority, acceptance test |
| P2-T02 | Non-functional requirements | Critical | P1 | Lead | 1 | Numbers for latency, availability, RTO/RPO, residency |
| P2-T03 | Lifecycle and state machine | Critical | T01 | Backend | 2 | Seven statuses, transition table, illegal transitions defined |
| P2-T04 | OpenAPI specification | Critical | T01, T03 | Backend | 4 | Spec lints; every v1 endpoint and error shape present |
| P2-T05 | Event vocabulary | High | T03 | Backend | 1 | Event names, payloads, ordering and retry semantics |
| P2-T06 | Data ownership model | Critical | P1 | Lead | 2 | Entity-to-owner table; tenancy rule stated once |
| P2-T07 | ER diagrams | High | T06 | Backend | 1.5 | Domain diagrams matching the entity table |
| P2-T08 | Threat model | Critical | T06 | Lead + Compliance | 1.5 | Threats, mitigations, residual risks |
| P2-T09 | Contract review and freeze | Critical | T04–T08 | All | 1 | Signed v1.0 contracts; change log opened |
