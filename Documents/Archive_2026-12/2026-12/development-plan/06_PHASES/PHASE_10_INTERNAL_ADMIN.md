# PHASE 10 · INTERNAL ADMIN AND OPERATIONAL MANAGEMENT

| | |
|---|---|
| **Duration** | 3 weeks · W26–W28 |
| **Owner** | Backend lead |
| **Gate** | Every routine internal task is possible without database access |
| **Status** | Not started · Actual completion: pending |

## 1 · Phase objective
Give the team the controls to run the product: onboarding, permissions, health, investigation, support actions, audit — with no impersonation and no SQL.

## 2 · Business outcome
Support scales without engineering; incidents are diagnosed from a screen, not a shell.

## 3 · Technical outcome
An admin application with role-split access, permission management, decision replay, exception queues, support actions and a searchable audit trail.

## 4 · Scope and exclusions
In scope: merchant lifecycle, permissions, health, replay, exceptions, support actions, audit, admin access policy. Excluded: merchant-facing features, data exports beyond evidence packs.

## 5 · Prerequisites
P6 decision ledger; P7 queues; P8 component library.

## 6 · Dependencies on earlier phases
P6, P7, P8. Runs in parallel with P9.

## 7 · Repositories and modules involved
`platform-web` (admin app), admin API namespace, `permission_registry`, `decisions`, `audit`.

## 8 · Frontend tasks
Eight screens: merchants, permissions, health, replay, exceptions, audit, support actions, access.

## 9 · Backend tasks
Admin namespace with stricter sessions, support action endpoints (idempotent, rate-limited), evidence-pack export.

## 10 · Database tasks
No new domains; queries and indexes over existing tables; admin action audit.

## 11 · Integration tasks
Engine health data surfaced read-only; no admin write path into the engine.

## 12 · Security tasks
MFA mandatory, shorter sessions, role split (support/operations/engineering), no impersonation, full audit of actions.

## 13 · Testing and QA tasks
Every action audited; role boundaries; double-submit idempotency; access review signed.

## 14 · Tools and technologies
Existing stack; the shared component library; no new runtime.

## 15 · Step-by-step implementation activities
1. Build merchant list and detail with lifecycle actions (P10-T01).
2. Build permission management with evidence upload and expiry (P10-T02).
3. Build connector health and provider failure detail (P10-T03).
4. Build decision replay and evidence export (P10-T04).
5. Build the settlement exception queue (P10-T05).
6. Build support actions with idempotency and limits (P10-T06).
7. Build audit search and export (P10-T07).
8. Apply the admin access policy and review for impersonation (P10-T08).

## 16 · Expected deliverables
Admin console · permission management · health · replay · exception queue · support actions · audit search · access review.

## 17 · Acceptance criteria
No internal task needs a database client; every action audited; admin sessions MFA-only and short; zero impersonation routes; support actions idempotent.

## 18 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Admin becomes a bypass of business rules | No write path the merchant API cannot also take |
| Support actions cause duplicates | Idempotency keys and rate limits |
| Over-broad access | Role split; quarterly review |

## 19 · Responsible roles
Backend lead (accountable) · backend engineer (responsible) · frontend (screens) · compliance (access review).

## 20 · Estimated duration
15 working days.

## 21 · Completion and approval gate
Access review signed by compliance; a support engineer resolves a stuck webhook end to end without engineering.

## Task breakdown

| ID | Task | Priority | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|
| P10-T01 | Merchant administration | Critical | P8 | Backend A | 3 | Create/suspend/reinstate with reason and audit |
| P10-T02 | Permission management UI | Critical | P6 | Backend B | 3 | Evidence required; expiry countdown; revoke immediate |
| P10-T03 | Connector health | High | P6 | Backend A | 2 | Success rate, latency, error mix, last failure |
| P10-T04 | Decision replay and export | High | P6 | Backend B | 2 | Replay reproduces outcome; pack exportable |
| P10-T05 | Exception queue | High | P9 | Backend A | 2 | Assignment, notes, ageing buckets |
| P10-T06 | Support actions | Critical | P6 | Backend B | 2 | Resend/re-verify/refresh, idempotent and audited |
| P10-T07 | Audit search | High | P5 | Backend A | 2 | Filter by actor, action, target, date; export |
| P10-T08 | Access policy and review | Critical | T01–T07 | Compliance | 1 | MFA, short sessions, no impersonation, signed review |
