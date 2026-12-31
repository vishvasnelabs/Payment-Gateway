# Architecture Traceability Matrix

**Document:** NLBS/PAY/ORCH-SAD-01 v1.0 · **Baseline:** implementation plan v2.2

Maps every architectural component to its implementation phase, engineering tasks, gate, requirement class and diagram. A component without a phase would be architecture for its own sake; there are none.

## 1. Components → phases, tasks, gates, diagrams

| Component | Phase | Engineering tasks | Gate | Requirements | Diagrams | ADR |
|---|---|---|---|---|---|---|
| tenancy | P5 | P5-T02, P5-T03, P5-T09 | M5 | FR-X-04, NFR-08 | D18 | ADR-008 |
| payments_api | P5–P6 | P5-T04, P5-T05, P5-T08; P6-T03 | M5, M6 | FR-P-01…P-11 | D07, D08, D09, D10 | ADR-008 |
| engine_client | P5–P6 | P5-T07 (mock), P6-T02 | M6 | FR-P-05, NFR-01 | D05, D27 | ADR-001, ADR-006 |
| permission_registry | P6 | P6-T04 | M6 | FR-V-02…V-04 | D11, D14 | ADR-004 |
| decisions | P6 | P6-T05, P6-T06 | M6 | FR-P-06, FR-P-07 | D14 | ADR-004 |
| provider_accounts | P6 | P6-T01, P6-T07 | M6 | FR-V-01, FR-V-05 | D19, D20 | ADR-003 |
| vault | P6 | P6-T01 | M6 | FR-V-01 | D19, D20 | ADR-003 |
| webhooks_out | P6 | P6-T06, P6-T08 | M6 | FR-P-11 | D21, D23 | — |
| upi_ops | P7 | P7-T03…P7-T08 | M7 | FR-U-01…FR-U-05 | D15, D16 | ADR-002 |
| reporting | P8, P10 | P8-T02, P10-T09 | M8, M10 | FR-X-01 | D25 | — |
| settlement_ingest | P10 | P10-T01…P10-T05 | M10 | FR-R-01…FR-R-03 | D24 | — |
| cost_engine | P10 | P10-T06, P10-T07 | M10 | FR-R-04, FR-R-05 | D25 | — |
| admin | P9 | P9-T01…P9-T08 | M9 | FR-X-03, FR-X-05 | D26 | — |
| audit | P5 | P5-T09 | M5 | FR-X-04, NFR-10 | D28 | — |
| observability | P4, P11 | P4-T07, P11-T07 | M4, M11 | NFR-01, NFR-05 | D30 | — |

## 2. Diagrams → sections

| Diagram | Section | Purpose |
|---|---|---|
| D01 | §4 | System context and trust boundary |
| D02 | §5 | End-to-end architecture |
| D03 | §5 | Layered architecture |
| D04 | §6 | Platform components |
| D05 | §12.2 | Engine integration |
| D06 | §12.2 | Provider integration |
| D07 | §8 | Payment lifecycle |
| D08 | §7.1 | Normal payment |
| D09 | §7.2 | Timeout / unknown |
| D10 | §7.3 | Duplicate request |
| D11 | §7.4 | Permission revoked |
| D12 | §7.5 | No return from UPI app |
| D13 | §7.6 | Ambiguous refund |
| D14 | §11 | Routing decision |
| D15 | §12.3 | UPI intent and QR |
| D16 | §12.3 | UTR and escalation |
| D17 | §9 | Entity relationships |
| D18 | §9.2 | Tenant isolation |
| D19 | §12 | Credential vault |
| D20 | §12 | Rotation and revocation |
| D21 | §12.5 | Event fabric |
| D22 | §12.5 | Provider webhooks |
| D23 | §12.5 | Merchant webhooks |
| D24 | §12.4 | Settlement matching |
| D25 | §12.4 | Cost intelligence |
| D26 | §12.6 | Frontend |
| D27 | §12.2 | API communication |
| D28 | §13 | Trust boundaries |
| D29 | §14 | Deployment |
| D30 | §15 | Observability |
| D31 | §13.7 | Backup and recovery |
| D32 | §21 | Production overview |

## 3. Capabilities → architectural home

| Product capability (v2.2 scope) | Home | Phase |
|---|---|---|
| Unified payment API | `payments_api` | P5–P6 |
| Orchestration with eligible providers | `decisions` + `permission_registry` | P6 |
| UPI payment capabilities | `upi_ops` + checkout | P7 |
| Merchant management | `tenancy` + `admin` | P5, P9 |
| Customer checkout | `platform-web/checkout` | P8 |
| Unified status | `payments_api` (seven states) | P5–P6 |
| Refunds (full) | `payments_api` + `engine_client` | P6 |
| Reconciliation and settlement visibility | `settlement_ingest` + `reporting` | P10 |
| Cost intelligence and analytics | `cost_engine` | P10 |
| Internal admin and operations | `admin` | P9 |
| Security, audit, monitoring, reliability | `audit`, `vault`, `observability` | P4–P11 |

## 4. Requirements covered

| Requirement group | Count | Architectural coverage |
|---|---|---|
| Payments (FR-P-01…P-11) | 11 | `payments_api`, engine client, state machine |
| Provider and permission (FR-V-01…V-06) | 6 | `permission_registry`, `provider_accounts`, `vault` |
| UPI (FR-U-01…U-05) | 5 | `upi_ops`, checkout |
| Money (FR-R-01…R-05) | 5 | `settlement_ingest`, `cost_engine` |
| Experience (FR-X-01…X-05) | 5 | console, checkout, admin, audit |
| Non-functional (NFR-01…NFR-10) | 10 | §13–§15, §14.2 |

## 5. Gaps this matrix exposes

| Gap | Owner | Action |
|---|---|---|
| No component owns provider capability discovery | Lead | Folded into `provider_accounts` capability matrix (P6-T01) — recorded, not hidden |
| `payment_attempt` has no phase allocation | Head of Engineering | Proposed as P-01; if approved, lands in P5 |
| Event schema validation has no task | Head of Engineering | Proposed as P-04; lands in P6 |
