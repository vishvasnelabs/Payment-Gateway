# PHASE 09 · INTERNAL ADMIN AND OPERATIONS

| | |
|---|---|
| **Duration** | 3 weeks · W22–W24 (overlaps P8/P10) |
| **Owner** | Backend lead |
| **Gate** | M9 — operations without database access |
| **Status** | Not started · Actual completion: pending |

## 1 · Objective
Give the internal team the controls to run the product: onboarding, permissions, health, investigation, support actions and audit — with no impersonation and no SQL.

## 2 · Business outcome
Support scales without engineering, and incidents are diagnosed from a screen rather than a shell.

## 3 · Technical outcome
An admin application with role-split access, permission management, decision replay, exception queues, support actions and a searchable audit trail.

## 4 · Scope
Merchant lifecycle, permission management, provider health, decision replay, settlement exceptions, support actions, audit search, admin access policy.

## 5 · Exclusions
Merchant-facing features; data exports beyond evidence packs; any write path into the engine.

## 6 · Prerequisites
P6 decision ledger; P7 queues; P8 component library; P10 exception schema.

## 7 · Dependencies
P6, P7, P8. Runs in parallel with P10.

## 8 · Repositories and modules
`platform-web` (admin app), admin API namespace, `permission_registry`, `decisions`, `audit`.

## 9 · Frontend tasks
Eight screens: merchants, permissions, health, replay, exceptions, audit, support actions, access.

## 10 · Backend tasks
Admin namespace with stricter sessions; support actions (idempotent, rate-limited); evidence-pack export; role split.

## 11 · Database tasks
No new domains; queries and indexes over existing tables; admin action audit.

## 12 · Integration tasks
Engine health surfaced read-only; no admin write path into the engine; permission changes propagate to selection immediately.

## 13 · Security tasks
MFA mandatory; shorter sessions than merchant; role split (support, operations, engineering); no impersonation; full audit.

## 14 · Testing and QA
Every action audited; role boundaries; double-submit idempotency; access review signed; evidence pack reproducible.

## 15 · Tools and technologies
Existing stack; shared component library; no new runtime.

## 16 · Step-by-step activities
1. Merchant list, detail and lifecycle actions (P9-T01).
2. Permission management with evidence and expiry (P9-T02).
3. Connector health and failure detail (P9-T03).
4. Decision replay and evidence export (P9-T04).
5. Settlement exception queue (P9-T05).
6. Support actions with idempotency and limits (P9-T06).
7. Audit search and export (P9-T07).
8. Admin access policy and impersonation review (P9-T08).

## 17 · Deliverables
Admin console · permission management · health · replay · exception queue · support actions · audit search · access review.

## 18 · Acceptance criteria
No internal task needs a database client; every action audited; admin sessions MFA-only and short; zero impersonation routes; support actions idempotent and rate-limited.

## 19 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Admin becomes a bypass for business rules | No write path the merchant API cannot also take |
| Support actions cause duplicates | Idempotency keys and rate limits |
| Over-broad access | Role split, reviewed quarterly |

## 20 · Responsible roles
Backend lead (accountable) · backend engineer (responsible) · frontend (screens) · compliance (access review).

## 21 · Estimated duration
15 working days.

## 22 · Completion and approval gate
**M9** — compliance signs the access review; a support engineer resolves a stuck webhook end to end without engineering.

## Task breakdown

| ID | Task | Module / repo | Pri | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|---|
| P9-T01 | Merchant administration | platform-web/admin | Critical | P8 | Backend A | 3 | Create/suspend/reinstate with reason and audit |
| P9-T02 | Permission management | permission_registry | Critical | P6 | Backend B | 3 | Evidence required; expiry countdown; revoke immediate |
| P9-T03 | Connector health | reporting | High | P6 | Backend A | 2 | Success rate, latency, error mix, last failure |
| P9-T04 | Decision replay and export | decisions | High | P6 | Backend B | 2 | Replay reproduces outcome; pack exportable |
| P9-T05 | Exception queue | settlement_ingest | High | P10 | Backend A | 2 | Assignment, notes, ageing buckets |
| P9-T06 | Support actions | platform-api/admin | Critical | P6 | Backend B | 2 | Resend/re-verify/refresh, idempotent, audited |
| P9-T07 | Audit search | audit | High | P5 | Backend A | 2 | Filter by actor, action, target, date; export |
| P9-T08 | Access policy and review | platform-api | Critical | T01–T07 | Compliance | 1 | MFA, short sessions, no impersonation, signed review |
