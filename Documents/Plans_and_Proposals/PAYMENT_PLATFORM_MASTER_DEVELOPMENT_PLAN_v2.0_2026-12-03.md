# PAYMENT PLATFORM — MASTER DEVELOPMENT PLAN

**Document ID:** PPD-MDP-001 · **Version:** 2.0 · **Status:** For approval — planning only, no implementation started
**Supersedes:** Complete Phase-Wise Development Plan v1.0 (same content, restructured to company delivery standard)
**Baseline documents:** India-First Payment Orchestration Product Proposal (Final) · Development Blueprint v1.0 · Hyperswitch and UPI Gateway repository research

---

## Document control

| Field | Value |
|---|---|
| Document owner | Product & Engineering leadership |
| Prepared by | Product team |
| Approvers | Founder / CEO · Head of Engineering · Head of Compliance |
| Distribution | Engineering, Product, Compliance, Finance, Management |
| Review cycle | Re-baselined at every phase gate; change log maintained in §6 |
| Classification | Internal — Confidential |

---

## 1. Purpose and scope

This document is the single execution reference for building the India-First Payment Orchestration Platform. It converts the approved product proposal and technical blueprint into a tracked hierarchy of phases, stages, milestones and tasks, each with an owner, a planned window, an acceptance test and a completion record.

It answers, for every piece of work: what is built, in what order, how it is verified, who is accountable, when it is expected, and how management sees progress without asking an engineer.

**In scope:** the platform as approved — merchant onboarding, payment API, checkout, provider connectors, UPI operations, orchestration with permission enforcement, reconciliation and cost intelligence, admin, pilot, production launch.

**Out of scope:** any feature the proposal excluded — no direct bank transfer, IMPS or NEFT product, no payout or settlement execution, no fund custody, no card vault, no partial refunds before launch, no merchant-side agent before the pilot report.

---

## 2. How this document is organised

```
Project  PAYMENT PLATFORM
 └── Phase 01 … 13        delivery periods (weeks W01–W34)
      └── Stage 01 … n   logical work packages inside a phase
           └── Milestone a measurable achievement, gated by acceptance criteria
                └── Task  a single implementable, verifiable action
```

Every phase carries a fixed eighteen-section structure: overview, expected outcome, entry conditions, stages, milestones, tasks, frontend, backend, database, integration, security and compliance, testing, dependencies and blockers, deliverables, acceptance criteria, completion tracking, risks, and approval conditions. The eighteen sections never change order, so any reader can compare phases directly.

---

## 3. Identification scheme

| Level | Format | Example | Notes |
|---|---|---|---|
| Phase | `P` + two digits | `P07` | 13 phases, fixed |
| Stage | phase + `-S` + two digits | `P07-S02` | Sequential within phase |
| Milestone | stage + `-M` + two digits | `P07-S02-M01` | Never renumbered once approved |
| Task | milestone + `-T` + two digits | `P07-S02-M01-T03` | Never reused, even if deleted |

Identifiers are permanent. If work is descoped, the identifier is marked `Cancelled` with a reason; it is never recycled, so tickets, commits and test reports remain traceable to this document.

---

## 4. Tracking field definitions

| Field | Definition | Rule |
|---|---|---|
| Planned start | Week in which work is scheduled to begin | Relative to T0 (§5) |
| Planned completion | Week by which the milestone must be accepted | Baseline dates; changes require change control (§6) |
| Actual start | Date work genuinely began | `Pending` until then — never pre-filled |
| Actual completion | Date the milestone passed its acceptance criteria and was signed off | `Pending` until accepted; not the date coding stopped |
| Status | `Not Started` / `In Progress` / `Blocked` / `Completed` | `Blocked` requires a named blocker and owner |
| Completion % | Declared progress toward acceptance | Milestone-weighted, not effort-weighted |
| Acceptance criteria | The test that decides completion | Written before the work starts |
| Completion timestamp | Planned vs actual completion | Both shown side by side at every level |

**Honesty rules.** No future item is marked completed. Percentages are only updated at a status meeting, not continuously. A milestone is `Completed` only when its acceptance criteria are evidenced by a test, a signed document or a working demonstration — never by a task being closed.

---

## 5. Scheduling convention

No official project start date has been approved, so all dates are **relative to T0** — the Monday following written approval of this plan. Every planned date is expressed as `T0 + N weeks` alongside its week number (W01–W34). On approval, T0 is fixed and a calendar version of the schedule is issued; no other change is required.

| Convention | Meaning |
|---|---|
| W01 … W34 | Elapsed project weeks |
| `T0+4w` | Planned completion at the end of week 5 |
| Overlap | Two phases may share weeks where §9 of the phase says so |
| Buffer | 10 % contingency is held at phase level, not inside individual tasks |

---

## 6. Change management and approval

| Change type | Example | Approval | Effect on baseline |
|---|---|---|---|
| Class 1 — scope | New feature, new provider, new market | CEO + Head of Engineering | New phase or stage; timeline re-baselined |
| Class 2 — schedule | Phase slips more than one week | Head of Engineering | Dates updated; milestone IDs unchanged |
| Class 3 — technical | Connector swapped, library replaced | Head of Engineering, noted in ADR | None, unless it changes an acceptance criterion |
| Class 4 — correction | Typo, missing task, clarified wording | Document owner | None |

Every change is recorded in the change log with date, class, decision and approver. A phase cannot be closed with open Class 1 changes.

---

## 7. Roles and responsibilities

| Role | Allocation | Accountable for |
|---|---|---|
| Founder / CEO | 0.5 FTE | Provider partnerships, legal engagement, pilot merchants, go/no-go |
| Head of Engineering (tech lead) | 1.0 FTE | Architecture, phase gates, code review, technical risk |
| Backend engineers ×2 | 2.0 FTE | API, connectors, reconciliation, security controls |
| Frontend engineer | 1.0 FTE | Dashboards, checkout, admin,design system |
| DevOps | 0.5 FTE | Environments, CI/CD, monitoring, DR |
| Compliance counsel (external) | Milestones | PG/PA opinion, DPA review, regulatory sign-off |
| QA / release manager | Shared with lead | Test strategy execution, release checklists, evidence packs |

---

## 8. Master timeline

| Phase | Title | Weeks | Duration | Gate milestone |
|---|---|---|---|---|
| P01 | Project preparation | W01 | 1 w | Environment reproducible |
| P02 | Foundation and architecture | W02–W04 | 3 w | Tenancy, auth, audit working |
| P03 | Payment core and unified API | W05–W07 | 3 w | Contract proven against fake provider |
| P04 | First provider integration | W08–W09 | 2 w | API-only payment journey |
| P05 | Customer checkout | W10–W11 | 2 w | First real customer payment |
| P06 | Merchant dashboard | W09–W11 | 3 w (overlap) | Merchant self-service operational |
| P07 | Second provider, permission gate, routing | W12–W14 | 3 w | Multi-provider routing with hard gate |
| P08 | UPI operations | W15–W16 | 2 w | Exceptions handled systematically |
| P09 | Internal admin | W17–W18 | 2 w | Operations without SQL |
| P10 | Reconciliation and cost intelligence | W17–W19 | 3 w (overlap) | Money truth demonstrable |
| P11 | Security and system testing | W20–W21 | 2 w | Test report and feature freeze |
| P12 | Merchant pilot | W22–W30 | 9 w | Pilot report with measured numbers |
| P13 | Production launch | W31–W34 | 4 w | Live with paying merchants |

**Overall:** 34 weeks elapsed, 5.0 FTE core team, 0.5 FTE founder, external counsel on milestone terms.

---

## 9. Testing and release strategy (project level)

| Gate | Applies at | Evidence required |
|---|---|---|
| Unit gate | Every commit | Coverage thresholds on cost, permission, status-mapping modules |
| Contract gate | Every provider, before enablement | Recorded sandbox fixtures replayed in CI |
| Integration gate | Every phase close | End-to-end path green in staging |
| Regression gate | Every release | Full suite plus the duplicate-charge and unknown-state drills |
| Security gate | P11 and every release after | Isolation, secret-scan, permission-boundary tests |
| Release gate | Staging → production | Release checklist signed by QA and Head of Engineering |

Release cadence: weekly to staging from W08, fortnightly to production from launch, hotfix path with a 24-hour regression window.

---

## 10. Overall project completion criteria

The project is complete when all of the following hold simultaneously:

1. Three paying merchants have completed thirty consecutive days with zero duplicate charges and zero incorrect status concessions.
2. Every provider in production holds documented written permission, recorded in the registry with an evidence reference.
3. The legal opinion on the operating model is on file and the live operating model matches it.
4. Reconciliation matches at or above the agreed threshold, and cost attribution is within tolerance of provider totals.
5. Monitoring, alerting, backup and restore have been exercised in production, not just documented.
6. All P01–P13 gates are `Completed`, with actual timestamps recorded and an evidence pack behind each.

---

# P01 — Project Preparation

| Tracking | Value |
|---|---|
| Phase ID | P01 |
| Planned window | W01 · T0 → T0+1w |
| Planned completion | T0+1w |
| Actual start | Pending |
| Actual completion | Pending |
| Status | Not Started |
| Completion % | 0 % |
| Owner | Head of Engineering |
| Dependencies | Approval of this plan and the Development Blueprint |
| Completion timestamp | Planned T0+1w · Actual Pending |

## 1. Phase overview and objective

Establish the conditions in which all later work is possible: agreed decisions, a repository and CI that enforce standards, isolated environments, and the two long-lead external engagements — provider sandbox access and the legal brief — started on day one because they cannot be compressed later.

## 2. Expected outcome

A new engineer can clone, run and test the stack from the runbook in under an hour; CI blocks forbidden fund-handling code; both external requests are formally lodged and tracked.

## 3. Entry conditions and prerequisites

- Blueprint v1.0 ADR-1 to ADR-5 approved in writing.
- Team staffed, roles accepted, and the founder available for provider outreach.
- Budget authority for counsel engagement.

## 4. Stages

| Stage | Title | Window | Owner | Milestones |
|---|---|---|---|---|
| P01-S01 | Decisions and governance | W01 | Head of Eng. | 2 |
| P01-S02 | Repository and standards | W01 | Head of Eng. | 2 |
| P01-S03 | CI/CD and environments | W01 | DevOps | 3 |
| P01-S04 | External engagements | W01 | Founder | 2 |

## 5. Stages, milestones and tasks

### P01-S01 — Decisions and governance

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P01-S01-M01 | Architecture decisions ratified | ADR-1…ADR-5 committed to the ADR folder, each with context, decision and consequence | T0+2d | Not Started |
| P01-S01-M02 | Delivery governance agreed | This plan approved; change classes (§6) accepted; weekly status meeting scheduled | T0+5d | Not Started |

- P01-S01-M01-T01 — Record ADR-1: Hyperswitch runs unmodified as the payment engine.
- P01-S01-M01-T02 — Record ADR-2: pilot on Mode A with Mode B deferred to post-pilot.
- P01-S01-M01-T03 — Record ADR-3, ADR-4, ADR-5: database split, permission gate, fund neutrality by absence.
- P01-S01-M02-T01 — Issue the plan for signature; log approvers.
- P01-S01-M02-T02 — Define the weekly reporting format (status, %, blockers, next gate).
- P01-S01-M02-T03 — Publish the phase-gate and sign-off checklist used at every gate

### P01-S02 — Repository and standards

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P01-S02-M01 | Repositories created and protected | Main branch protected, PR review required, no direct pushes | T0+3d | Not Started |
| P01-S02-M02 | Standards published | Standards document merged; linter and formatter enforced by CI | T0+4d | Not Started |

- P01-S02-M01-T01 — Create `platform-api`, `platform-web`, `platform-infra`.
- P01-S02-M01-T02 — Configure branch protection and required checks.
- P01-S02-M01-T03 — Add CODEOWNERS and a pull-request template
- P01-S02-M02-T01 — Write TypeScript strict-mode, lint, format and commit conventions.
- P01-S02-M02-T02 — Define migration rules: forward-only, reviewed, never edited after apply.
- P01-S02-M02-T03 — Add the ADR template and folder structure

### P01-S03 — CI/CD and environments

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P01-S03-M01 | Pipeline runs | Build, lint, unit tests and migration check green on a sample PR | T0+4d | Not Started |
| P01-S03-M02 | Fund-neutrality gate active | Pipeline fails when a forbidden route or table is added | T0+5d | Not Started |
| P01-S03-M03 | Environment skeleton | Two compose projects start cleanly; staging namespace provisioned | T0+7d | Not Started |

- P01-S03-M01-T01 — Build the pipeline with caching and parallel jobs.
- P01-S03-M01-T02 — Add dependency caching so a full run stays under five minutes
- P01-S03-M01-T03 — Publish the required-check list and status badge to the team
- P01-S03-M02-T01 — Implement the grep gate on route and table names (payout, split, escrow, balance, settle-to-merchant).
- P01-S03-M02-T02 — Add a deliberate failing fixture proving the gate blocks a merge.
- P01-S03-M02-T03 — Document the gate in the standards so it cannot be disabled casually
- P01-S03-M03-T01 — Separate `hs-engine` and `platform` compose projects with distinct networks and volumes.
- P01-S03-M03-T02 — Write the runbook and verify it on a clean machine.
- P01-S03-M03-T03 — Record resource limits per compose project to protect the Docker VM

### P01-S04 — External engagements

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P01-S04-M01 | Sandbox access requested | Written requests lodged with two providers; reference numbers recorded | T0+5d | Not Started |
| P01-S04-M02 | Legal brief issued | Counsel engaged with a written scope covering PG/PA classification and fund flows | T0+5d | Not Started |

- P01-S04-M01-T01 — Prepare the provider brief describing the model, fund flow and requested permission.
- P01-S04-M01-T02 — Record provider contact, reference number and expected response date
- P01-S04-M01-T03 — Send the technical questionnaire with the fund-flow summary attached
- P01-S04-M02-T01 — Issue the legal brief; agree a delivery date inside eight weeks.
- P01-S04-M02-T02 — Agree fee, timeline and deliverable format with counsel
- P01-S04-M02-T03 — Provide the fund-flow diagram and deployment model as annexes

## 7–13. Cross-cutting work

**Frontend:** none beyond an empty application that boots. **Backend:** a service responding to `/healthz` with typed configuration. **Database:** platform database provisioned, migration runner working, no tables. **Integration:** none; external work is request-only. **Security:** secret handling decided (KMS-backed), no credentials in repositories, branch protection on. **Testing:** smoke test for both services; gate fixture for the fund-neutrality check.

## 14. Deliverables

Three protected repositories · green pipeline · fund-neutrality gate · two compose projects · standards document · ADR set · runbook · lodged sandbox and legal requests.

## 15. Acceptance criteria

A clean machine reaches "services up, tests green" from the runbook alone; CI fails on a deliberately added payout route; external requests are filed with references.

## 16. Completion tracking

Planned T0+1w · Actual Pending · evidence: pipeline run link, runbook walkthrough recording, request acknowledgements.

## 17. Risks and mitigation

| Risk | Mitigation |
|---|---|
| Legal engagement takes longer than a week | Issue on day one; treat as a P12 gate, not a P01 blocker |
| Provider outreach stalls | Founder owns it; escalate at every weekly review |
| Environment sprawl on one machine | Two isolated compose projects; stop non-essential containers before builds |

## 18. Completion and approval conditions

Head of Engineering signs the phase closed when all four stages show `Completed` with evidence links and the two external requests have acknowledgement references.

---

# P02 — Foundation and Architecture

| Tracking | Value |
|---|---|
| Phase ID | P02 |
| Planned window | W02–W04 · T0+1w → T0+4w |
| Planned completion | T0+4w |
| Actual start / completion | Pending / Pending |
| Status | Not Started · 0 % |
| Owner | Head of Engineering |
| Dependencies | P01 complete; database provisioned |
| Completion timestamp | Planned T0+4w · Actual Pending |

## 1. Overview and objective

Turn the skeleton into a multi-tenant foundation: configuration that fails fast, a data model with tenant isolation enforced at the repository layer, real authentication and authorisation, merchant onboarding, and a frontend shell that later phases fill in.

## 2. Expected outcome

An operator can create a merchant, issue an API key once, log in with MFA, and be structurally unable to see another merchant's data.

## 3. Entry conditions

P01 closed; KMS access available; production-like staging namespace.

## 4. Stages

| Stage | Title | Window | Owner | Milestones |
|---|---|---|---|---|
| P02-S01 | Backend foundation | W02 | Backend | 3 |
| P02-S02 | Data model and migrations | W02–W03 | Backend | 3 |
| P02-S03 | Identity, access and tenancy | W03 | Backend | 4 |
| P02-S04 | Merchant onboarding | W04 | Backend | 3 |
| P02-S05 | Frontend shell | W03–W04 | Frontend | 3 |

## 5. Stages, milestones and tasks

### P02-S01 — Backend foundation

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P02-S01-M01 | Typed configuration | Service refuses to start with a missing or malformed setting, naming the key | T0+8d | Not Started |
| P02-S01-M02 | Observability baseline | Structured logs with request ids; metrics endpoint; trace propagation | T0+10d | Not Started |
| P02-S01-M03 | Error taxonomy | Canonical error codes documented and emitted consistently | T0+10d | Not Started |

- P02-S01-M01-T01 — Implement config schema validation per environment.
- P02-S01-M01-T02 — Load secrets from KMS with a local development fallback.
- P02-S01-M01-T03 — Print the resolved environment once at startup with secrets redacted
- P02-S01-M02-T01 — Add request-id middleware and JSON logging with redaction rules.
- P02-S01-M02-T02 — Add redaction rules for keys, tokens and customer identifiers
- P02-S01-M02-T03 — Build the first dashboard with error rate and latency panels
- P02-S01-M03-T01 — Define `{type, code, message, retriable, request_id}` and the code list.
- P02-S01-M03-T02 — Map database and validation failures into the canonical codes
- P02-S01-M03-T03 — Add a test asserting every thrown error resolves to a known code

### P02-S02 — Data model and migrations

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P02-S02-M01 | Core tables created | `merchant`, `app_user`, `api_key`, `audit_event` migrated in staging | T0+9d | Not Started |
| P02-S02-M02 | Tenant-safe repository layer | A query without merchant context throws at runtime, proven by test | T0+11d | Not Started |
| P02-S02-M03 | Audit integrity | Updates to `audit_event` are rejected by the database | T0+11d | Not Started |

- P02-S02-M01-T01 — Write migrations with indexes on lookup columns.
- P02-S02-M01-T02 — Add a seed script for a staging merchant and admin user
- P02-S02-M01-T03 — Verify rollback leaves no orphaned objects
- P02-S02-M02-T01 — Build the scoped repository helper and lint rule requiring it.
- P02-S02-M02-T02 — Add a test that fails when a query omits merchant context
- P02-S02-M02-T03 — Document the repository pattern in the standards document
- P02-S02-M03-T01 — Add the append-only trigger and a test that attempts an update.
- P02-S02-M03-T02 — Add tests attempting update and delete on the audit table
- P02-S02-M03-T03 — Route all audit writes through a single helper

### P02-S03 — Identity, access and tenancy

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P02-S03-M01 | Authentication complete | Login, MFA enrolment, lockout after repeated failures | T0+14d | Not Started |
| P02-S03-M02 | Authorisation complete | Owner/operator/viewer enforced server-side on every route | T0+16d | Not Started |
| P02-S03-M03 | Isolation proven | Cross-tenant requests return 404 on every endpoint | T0+17d | Not Started |
| P02-S03-M04 | Session security | Rotation, expiry, revocation on password change | T0+17d | Not Started |

- P02-S03-M01-T01 — Implement password hashing with current parameters and MFA (TOTP).
- P02-S03-M01-T02 — Implement password reset with single-use expiring tokens
- P02-S03-M01-T03 — Add rate limiting and lockout counters per account and IP
- P02-S03-M02-T01 — Add deny-by-default middleware and a role matrix test.
- P02-S03-M02-T02 — Encode the role matrix as data and test every cell
- P02-S03-M02-T03 — Add a guard that fails closed when a route declares no role
- P02-S03-M03-T01 — Write the cross-tenant test suite covering all endpoints.
- P02-S03-M03-T02 — Fuzz with random identifiers across tenants
- P02-S03-M03-T03 — Register the suite as a release gate
- P02-S03-M04-T01 — Implement session rotation and forced logout.
- P02-S03-M04-T02 — Implement idle timeout and absolute expiry
- P02-S03-M04-T03 — Invalidate sessions on role change and password reset

### P02-S04 — Merchant onboarding

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P02-S04-M01 | Merchant creation | Admin can create a merchant with agreement and DPA references recorded | T0+18d | Not Started |
| P02-S04-M02 | API key lifecycle | Key shown once, stored hashed, revocable, never retrievable | T0+19d | Not Started |
| P02-S04-M03 | Onboarding audited | Every step writes an audit row with actor and before/after | T0+19d | Not Started |

- P02-S04-M01-T01 — Implement `POST /admin/merchants` with validation.
- P02-S04-M01-T02 — Validate agreement reference format and uniqueness
- P02-S04-M01-T03 — Emit a merchant-created event for audit and onboarding
- P02-S04-M02-T01 — Implement issue, list-with-prefix and revoke.
- P02-S04-M02-T02 — Show key prefix and last-used timestamp in the dashboard
- P02-S04-M02-T03 — Test that the raw key is unrecoverable after creation
- P02-S04-M03-T01 — Wire audit writes and assert them in tests.
- P02-S04-M03-T02 — Capture before and after snapshots for each onboarding step
- P02-S04-M03-T03 — Expose the trail in the merchant audit view

### P02-S05 — Frontend shell

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P02-S05-M01 | Shell navigable | Layout, navigation, protected routes, session handling | T0+15d | Not Started |
| P02-S05-M02 | Auth screens | Login, MFA, error and lockout states | T0+17d | Not Started |
| P02-S05-M03 | Onboarding wizard | Three steps with validation and a one-time key reveal | T0+19d | Not Started |

- P02-S05-M01-T01 — Build the app shell and route guards.
- P02-S05-M01-T02 — Implement responsive navigation and breadcrumbs
- P02-S05-M01-T03 — Add an error boundary and a 404 route
- P02-S05-M02-T01 — Implement auth screens against the real API.
- P02-S05-M02-T02 — Implement lockout and MFA failure states
- P02-S05-M02-T03 — Redirect expired sessions back to the target route after login
- P02-S05-M03-T01 — Implement the wizard with a copy-once key screen and warning.
- P02-S05-M03-T02 — Preserve entered data when navigating back a step
- P02-S05-M03-T03 — Add copy confirmation on the one-time key screen

## 7–13. Cross-cutting work

**Frontend:** shell, auth, onboarding wizard; no data views. **Backend:** config, db, tenancy, observability modules; auth, merchant and key endpoints. **Database:** four tables, indexes, append-only audit trigger. **Integration:** none external. **Security:** KMS secrets, MFA, lockout, deny-by-default, cross-tenant tests in CI. **Testing:** tenant isolation suite is the phase gate; migration up/down in CI.

## 14. Deliverables

Working multi-tenant foundation; seeded staging merchant; isolation test suite; API contract for auth and onboarding.

## 15. Acceptance criteria

Cross-tenant access returns 404 everywhere; every sensitive action is audited; a merchant can be created and issued a key end-to-end in staging.

## 16. Completion tracking

Planned T0+4w · Actual Pending · evidence: isolation suite run, audit assertions, staging walkthrough.

## 17. Risks and mitigation

| Risk | Mitigation |
|---|---|
| Tenant leak through a forgotten query | Repository helper + lint rule + dedicated test suite |
| MFA friction delays testing | Seed accounts with pre-enrolled test devices |
| Schema churn as later phases arrive | Forward-only migrations; additive changes preferred |

## 18. Completion and approval conditions

All five stages `Completed`; isolation suite green on two consecutive runs; Head of Engineering sign-off.

---

# P03 — Payment Core and Unified API

| Tracking | Value |
|---|---|
| Phase ID | P03 |
| Planned window | W05–W07 · T0+4w → T0+7w |
| Planned completion | T0+7w |
| Actual start / completion | Pending / Pending |
| Status | Not Started · 0 % |
| Owner | Backend lead |
| Dependencies | P02 complete |
| Completion timestamp | Planned T0+7w · Actual Pending |

## 1. Overview and objective

Define and implement the payment lifecycle our product exposes, before any real connector exists. This is where idempotency, the canonical status set and the rule that an unknown outcome is never reported as a failure become code that later phases cannot bypass.

## 2. Expected outcome

A versioned payment API that behaves correctly against a fake provider and a real engine instance, with every duplicate and unknown-state scenario covered by a test.

## 3. Entry conditions

Hyperswitch instance reachable in staging; OpenAPI tooling chosen; P02 error taxonomy available.

## 4. Stages

| Stage | Title | Window | Owner | Milestones |
|---|---|---|---|---|
| P03-S01 | Contract and domain model | W05 | Backend lead | 3 |
| P03-S02 | Engine client and idempotency | W05–W06 | Backend | 4 |
| P03-S03 | Webhooks and eventing | W06–W07 | Backend | 3 |
| P03-S04 | Test harness and concurrency | W07 | Backend + QA | 3 |

## 5. Stages, milestones and tasks

### P03-S01 — Contract and domain model

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P03-S01-M01 | OpenAPI published | `/v1/payments`, `/v1/payments/{id}`, `/v1/payments/{id}/verify` specified and linted | T0+8w | Not Started |
| P03-S01-M02 | Canonical statuses agreed | Seven statuses defined with semantics and allowed transitions | T0+8w | Not Started |
| P03-S01-M03 | State machine implemented | Illegal transitions rejected with a typed error | T0+9w | Not Started |

- P03-S01-M01-T01 — Draft the spec with examples for every status.
- P03-S01-M01-T02 — Add request and response examples for all seven statuses
- P03-S01-M01-T03 — Wire spec linting and breaking-change detection into CI
- P03-S01-M02-T01 — Document `PENDING_VERIFICATION` semantics and its exit paths.
- P03-S01-M02-T02 — Write the semantics table and have product and support review it
- P03-S01-M02-T03 — Define which statuses are terminal and which can be re-verified
- P03-S01-M03-T01 — Implement the transition table and an exhaustive test.
- P03-S01-M03-T02 — Generate the transition test matrix from the table
- P03-S01-M03-T03 — Emit a metric on every rejected transition

### P03-S02 — Engine client and idempotency

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P03-S02-M01 | Typed engine client | Timeouts, retries with backoff, error mapping; no raw HTTP in feature code | T0+9w | Not Started |
| P03-S02-M02 | Idempotency store | Key + request hash persisted; replay returns the original payment | T0+10w | Not Started |
| P03-S02-M03 | Conflict handling | Same key with different body returns 409 and changes nothing | T0+10w | Not Started |
| P03-S02-M04 | Status mapper | Hyperswitch statuses mapped; unknown → `PENDING_VERIFICATION` | T0+10w | Not Started |

- P03-S02-M01-T01 — Implement the client with circuit-breaker behaviour.
- P03-S02-M01-T02 — Add per-endpoint timeout and circuit-breaker settings
- P03-S02-M01-T03 — Record request id and latency for every engine call
- P03-S02-M02-T01 — Implement the store with a unique constraint and 24-hour retention.
- P03-S02-M02-T02 — Add retention and cleanup for expired keys
- P03-S02-M02-T03 — Test replay after the original response was lost
- P03-S02-M03-T01 — Implement hash comparison and the conflict path.
- P03-S02-M03-T02 — Return the original response on identical replay
- P03-S02-M03-T03 — Log conflicts with a privacy-safe body hash
- P03-S02-M04-T01 — Write the mapping table as data, not code, for auditability.
- P03-S02-M04-T02 — Add an alert for unmapped statuses
- P03-S02-M04-T03 — Review the mapping against provider documentation line by line

### P03-S03 — Webhooks and eventing

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P03-S03-M01 | Inbound webhook handling | Signature verified, event deduped, state applied once | T0+11w | Not Started |
| P03-S03-M02 | Out-of-order safety | Late events cannot regress a terminal state | T0+11w | Not Started |
| P03-S03-M03 | Event audit | Every applied event recorded with payload hash | T0+11w | Not Started |

- P03-S03-M01-T01 — Implement signature verification with a rotation-ready key.
- P03-S03-M01-T02 — Add replay protection by event id and timestamp window
- P03-S03-M01-T03 — Test signature rotation without downtime
- P03-S03-M02-T01 — Implement monotonic state guards and sequence checks.
- P03-S03-M02-T02 — Apply per-payment sequence guards
- P03-S03-M02-T03 — Test a late success arriving after a failure
- P03-S03-M03-T01 — Persist event id, hash and applied transition.
- P03-S03-M03-T02 — Store payload hash and the decided transition
- P03-S03-M03-T03 — Surface the event stream on the payment timeline

### P03-S04 — Test harness and concurrency

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P03-S04-M01 | Fake provider | Six scenarios: success, decline, timeout, pending→success, pending→failure, duplicate webhook | T0+12w | Not Started |
| P03-S04-M02 | Concurrency proven | 50 concurrent identical creates produce exactly one payment | T0+12w | Not Started |
| P03-S04-M03 | Unknown-state proven | Timeout yields `PENDING_VERIFICATION` and zero automatic retries | T0+12w | Not Started |

- P03-S04-M01-T01 — Build the fake provider with scripted timelines.
- P03-S04-M01-T02 — Add configurable delays and scripted timelines
- P03-S04-M01-T03 — Expose a control endpoint to force each scenario
- P03-S04-M02-T01 — Write the concurrency test with a barrier.
- P03-S04-M02-T02 — Run the test on every PR touching payment code
- P03-S04-M02-T03 — Add the different-key case expecting two payments
- P03-S04-M03-T01 — Assert retry count is zero and the state is unknown.
- P03-S04-M03-T02 — Assert the customer-facing copy in the same test
- P03-S04-M03-T03 — Assert the zero-retry metric

## 7–13. Cross-cutting work

**Frontend:** none in scope; an internal test console is optional and excluded from acceptance. **Backend:** `payments_api`, `engine_client`, status mapper, state machine, webhook handler, idempotency store. **Database:** `payment_ref` (index and pointer) and `payment_event` (append-only). The engine remains the system of record. **Integration:** Hyperswitch staging only. **Security:** webhook secret handling, no PII in logs, request hashing without storing sensitive payloads. **Testing:** contract tests against the live engine in CI; property tests on the state machine.

## 14. Deliverables

Published OpenAPI v1 · typed engine client · idempotency and conflict handling · state machine · webhook pipeline · fake provider harness · concurrency and unknown-state suites.

## 15. Acceptance criteria

All concurrency, idempotency, dedupe and unknown-state tests pass; the spec matches the implementation; no endpoint can return `FAILED` for an unconfirmed outcome.

## 16. Completion tracking

Planned T0+7w · Actual Pending · evidence: test reports, spec diff review, mapper table signed off.

## 17. Risks and mitigation

| Risk | Mitigation |
|---|---|
| Engine statuses map imprecisely | Mapper as data + explicit unmapped queue |
| Idempotency bypassed by a new endpoint | Shared middleware; test asserts every write route uses it |
| Webhook storms in later phases | Rate limiting and backpressure designed now |

## 18. Completion and approval conditions

Four stages `Completed`; the unknown-state test is a release gate from this point onward; Backend lead and Head of Engineering sign off.

---

# P04 — First Provider Integration

| Tracking | Value |
|---|---|
| Phase ID | P04 |
| Planned window | W08–W09 · T0+7w → T0+9w |
| Planned completion | T0+9w |
| Actual start / completion | Pending / Pending |
| Status | Not Started · 0 % |
| Owner | Backend lead |
| Dependencies | P03 complete; sandbox credentials from P01-S04 |
| Completion timestamp | Planned T0+9w · Actual Pending |

## 1. Overview and objective

Connect one approved provider end to end and complete the API-only payment journey. Everything learned here — real statuses, real error codes, real webhook behaviour — reshapes the mapper and becomes the pattern for every later connector.

## 2. Expected outcome

A sandbox payment and refund complete through a real provider and are readable through our API; the provider-onboarding runbook exists and is proven.

## 3. Entry conditions

Sandbox credentials issued; connector account creatable in the engine; P03 webhook endpoint publicly reachable in staging.

## 4. Stages

| Stage | Title | Window | Owner | Milestones |
|---|---|---|---|---|
| P04-S01 | Provider validation | W08 | Backend | 3 |
| P04-S02 | Connector configuration | W08 | Backend | 3 |
| P04-S03 | Sandbox transaction and mapping | W08–W09 | Backend | 3 |
| P04-S04 | Refunds and runbook | W09 | Backend + QA | 3 |

## 5. Stages, milestones and tasks

### P04-S01 — Provider validation

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P04-S01-M01 | Capability matrix | Methods, limits, currencies, refund support, rate limits documented | T0+8w+1d | Not Started |
| P04-S01-M02 | Status and error inventory | Every documented status and error captured, with mapping proposal | T0+8w+3d | Not Started |
| P04-S01-M03 | Webhook specification | Signing scheme, retry behaviour and payload shape recorded | T0+8w+4d | Not Started |

- P04-S01-M01-T01 — Test the sandbox for each method we intend to offer.
- P04-S01-M01-T02 — Record which methods support refunds and partial refunds
- P04-S01-M01-T03 — Note settlement timing per method
- P04-S01-M02-T01 — Provoke errors deliberately (bad VPA, insufficient funds, expired intent).
- P04-S01-M02-T02 — Group errors into customer-safe categories
- P04-S01-M02-T03 — Flag codes that must be treated as unknown
- P04-S01-M03-T01 — Capture three real webhook deliveries and store as fixtures.
- P04-S01-M03-T02 — Document the signature algorithm and secret rotation
- P04-S01-M03-T03 — Capture a failed-signature example as a fixture

### P04-S02 — Connector configuration

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P04-S02-M01 | Engine account wired | Merchant and connector account created; credentials encrypted and versioned | T0+8w+3d | Not Started |
| P04-S02-M02 | Credential lifecycle | Rotation rehearsed without downtime | T0+8w+4d | Not Started |
| P04-S02-M03 | Configuration as code | Provider setup reproducible from a script, not a UI session | T0+8w+5d | Not Started |

- P04-S02-M01-T01 — Create the engine merchant account for the test merchant.
- P04-S02-M01-T02 — Store credential version and rotation date
- P04-S02-M01-T03 — Verify the account is scoped to the test merchant only
- P04-S02-M02-T01 — Perform a rotation in staging and verify no failed payments.
- P04-S02-M02-T02 — Document rotation with rollback steps
- P04-S02-M02-T03 — Test an in-flight payment during rotation
- P04-S02-M03-T01 — Write the provisioning script and run it against a clean environment.
- P04-S02-M03-T02 — Make the provisioning script idempotent
- P04-S02-M03-T03 — Store its output as onboarding evidence

### P04-S03 — Sandbox transaction and mapping

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P04-S03-M01 | First live sandbox payment | Payment succeeds via API; status transitions observed | T0+9w | Not Started |
| P04-S03-M02 | Mapping verified | Every observed status maps; unmapped recorded as unknown | T0+9w+1d | Not Started |
| P04-S03-M03 | Regression fixtures | Requests/responses recorded for replay in CI | T0+9w+2d | Not Started |

- P04-S03-M01-T01 — Execute the payment and capture the full trace.
- P04-S03-M01-T02 — Record the full trace and observed status sequence
- P04-S03-M01-T03 — Add the payment to the regression fixtures
- P04-S03-M02-T01 — Update the mapper table and re-run all status tests.
- P04-S03-M02-T02 — Re-run the mapper suite against real statuses
- P04-S03-M02-T03 — Document every unmapped status with a decision
- P04-S03-M03-T01 — Commit fixtures with an anonymisation pass.
- P04-S03-M03-T02 — Anonymise payloads before committing
- P04-S03-M03-T03 — Write the fixture refresh procedure

### P04-S04 — Refunds and runbook

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P04-S04-M01 | Full refund works | Refund succeeds in sandbox and is reflected in status API | T0+9w+3d | Not Started |
| P04-S04-M02 | Edge cases captured | Refund-after-failure, duplicate refund, refund timeout documented | T0+9w+4d | Not Started |
| P04-S04-M03 | Runbook proven | A second engineer adds a provider in a scratch environment using only the runbook | T0+9w+5d | Not Started |

- P04-S04-M01-T01 — Implement `/v1/refunds` against the provider.
- P04-S04-M01-T02 — Implement idempotent refund creation
- P04-S04-M01-T03 — Show refund status on the payment detail
- P04-S04-M02-T01 — Run each edge case and record the true behaviour.
- P04-S04-M02-T02 — Document refund-after-settlement behaviour
- P04-S04-M02-T03 — Record the duplicate-refund response verbatim
- P04-S04-M03-T01 — Time the runbook exercise and record gaps for P07.
- P04-S04-M03-T02 — Record elapsed time and gaps found
- P04-S04-M03-T03 — Add the missing steps the exercise revealed

## 7–13. Cross-cutting work

**Frontend:** provider account card in the dashboard shell (status only). **Backend:** `provider_accounts` module, refund endpoint, credential handling. **Database:** `provider_account`; `payment_ref` gains provider and provider payment id. **Integration:** the provider's sandbox, its webhook endpoint, its status API. **Security:** credentials encrypted with per-tenant data keys; never logged; rotation tested. **Testing:** sandbox success, decline, refund; signature tampering rejected; mapping completeness asserted.

## 14. Deliverables

One provider working end to end · capability matrix · mapping table · fixtures · refund path · provider runbook.

## 15. Acceptance criteria

Sandbox payment and refund succeed and are visible via API; every observed status is mapped or explicitly unknown; the runbook is proven by a second engineer.

## 16. Completion tracking

Planned T0+9w · Actual Pending · evidence: payment and refund references, mapping review, runbook exercise notes.

## 17. Risks and mitigation

| Risk | Mitigation |
|---|---|
| Sandbox behaviour differs from production | Record behaviour; confirm with provider before pilot |
| Provider restricts the model mid-project | Track permission status weekly; keep a second provider in view |
| Connector lacks a needed UPI nuance | Document the gap; decide extend-vs-accept in P07 planning |

## 18. Completion and approval conditions

Four stages `Completed`; mapping reviewed by the lead; runbook accepted as the standard for P07.

---

# P05 — Customer Checkout

| Tracking | Value |
|---|---|
| Phase ID | P05 |
| Planned window | W10–W11 · T0+9w → T0+11w |
| Planned completion | T0+11w |
| Actual start / completion | Pending / Pending |
| Status | Not Started · 0 % |
| Owner | Frontend lead |
| Dependencies | P04 complete |
| Completion timestamp | Planned T0+11w · Actual Pending |

## 1. Overview and objective

Deliver the first real customer-facing journey: a hosted page where a person pays by UPI and is told the truth about the result — including the case where nobody yet knows.

## 2. Expected outcome

A complete payment on desktop (QR) and mobile (intent) in sandbox, with success, failure and unknown states all behaving correctly.

## 3. Entry conditions

Provider live in staging; checkout route reserved; branding assets from the test merchant.

## 4. Stages

| Stage | Title | Window | Owner | Milestones |
|---|---|---|---|---|
| P05-S01 | States and design | W10 | Frontend | 3 |
| P05-S02 | Payment initiation | W10 | Frontend + Backend | 3 |
| P05-S03 | Truth states and recovery | W10–W11 | Both | 4 |
| P05-S04 | Quality and accessibility | W11 | Frontend + QA | 3 |

## 5. Stages, milestones and tasks

### P05-S01 — States and design

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P05-S01-M01 | State map approved | Seven states with entry, exit and copy reviewed | T0+9w+2d | Not Started |
| P05-S01-M02 | Components built | Amount, countdown, method tile, receipt components in the design system | T0+9w+4d | Not Started |
| P05-S01-M03 | Mobile-first layout | 360 px layout verified; no horizontal scroll | T0+9w+5d | Not Started |

- P05-S01-M01-T01 — Write the copy for the unknown state first; it sets the tone.
- P05-S01-M01-T02 — Write the copy for each of the seven states
- P05-S01-M01-T03 — Review the copy with someone outside payments
- P05-S01-M02-T01 — Build components with loading and error variants.
- P05-S01-M02-T02 — Build countdown and receipt components with tests
- P05-S01-M02-T03 — Add high-contrast variants
- P05-S01-M03-T01 — Verify on the three smallest common viewports.
- P05-S01-M03-T02 — Check landscape orientation behaviour
- P05-S01-M03-T03 — Verify tap targets against the accessibility minimum

### P05-S02 — Payment initiation

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P05-S02-M01 | Checkout session | Server-created session binds page token to payment id, expires safely | T0+10w | Not Started |
| P05-S02-M02 | UPI handoff | Intent link on mobile, QR on desktop, both provider-issued | T0+10w+2d | Not Started |
| P05-S02-M03 | Expiry behaviour | Expired session shows a clear restart path, never a false result | T0+10w+3d | Not Started |

- P05-S02-M01-T01 — Implement session creation with single-use tokens.
- P05-S02-M01-T02 — Bind single-use tokens to expiry and payment
- P05-S02-M01-T03 — Test replay of an expired token
- P05-S02-M02-T01 — Render provider QR and intent without inventing data.
- P05-S02-M02-T02 — Handle the app-not-installed fallback
- P05-S02-M02-T03 — Test QR rendering at three screen densities
- P05-S02-M03-T01 — Implement the countdown and expiry transition.
- P05-S02-M03-T02 — Create a fresh session from the restart path
- P05-S02-M03-T03 — Test expiry during the waiting state

### P05-S03 — Truth states and recovery

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P05-S03-M01 | Polling and verifying | Backoff polling, capped cycles, server-side confirmation | T0+10w+5d | Not Started |
| P05-S03-M02 | Unknown state | "Do not pay again" screen; no retry button while status unknown | T0+11w | Not Started |
| P05-S03-M03 | Return URL guard | Success only after server confirmation; forged return cannot fake it | T0+11w+1d | Not Started |
| P05-S03-M04 | Failure and retry | Retry offered only on confirmed failure | T0+11w+2d | Not Started |

- P05-S03-M01-T01 — Implement the polling hook with a maximum attempt budget.
- P05-S03-M01-T02 — Cap polling attempts and surface the verifying state
- P05-S03-M01-T03 — Handle network loss without showing a false result
- P05-S03-M02-T01 — Build the unknown screen with support contact and reference.
- P05-S03-M02-T02 — Show the support reference and contact path
- P05-S03-M02-T03 — Verify no retry control renders in this state
- P05-S03-M03-T01 — Verify the guard with a manual forged URL.
- P05-S03-M03-T02 — Confirm with the server before rendering success
- P05-S03-M03-T03 — Test a tampered or replayed return URL
- P05-S03-M04-T01 — Implement the failure screen with a safe retry path.
- P05-S03-M04-T02 — Offer retry only on confirmed failure
- P05-S03-M04-T03 — Test double submission of the retry

### P05-S04 — Quality and accessibility

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P05-S04-M01 | Accessibility pass | Keyboard, contrast, labels, focus order verified | T0+11w+3d | Not Started |
| P05-S04-M02 | Performance budget | ≤200 KB initial JS enforced in CI; usable on throttled 3G | T0+11w+3d | Not Started |
| P05-S04-M03 | Browser matrix | Latest Chrome, Safari, Firefox, and two Android browsers pass | T0+11w+4d | Not Started |

- P05-S04-M01-T01 — Run the audit and fix findings.
- P05-S04-M01-T02 — Fix focus order and screen-reader announcements
- P05-S04-M01-T03 — Re-run the audit after fixes
- P05-S04-M02-T01 — Add the bundle budget check to the pipeline.
- P05-S04-M02-T02 — Add a bundle-size report to every PR
- P05-S04-M02-T03 — Test on a throttled 3G profile
- P05-S04-M03-T01 — Execute the matrix and record results.
- P05-S04-M03-T02 — Test the two most used UPI apps on Android
- P05-S04-M03-T03 — Record device and browser results in release notes

## 7–13. Cross-cutting work

**Frontend:** the checkout route, seven states, shared components, branding layer. **Backend:** session creation, page status endpoint, return handler, confirmation guard. **Database:** `checkout_session` with expiry and single-use token. **Integration:** provider QR/intent and status APIs. **Security:** no card data in the page, token single-use, no PII in analytics. **Testing:** real sandbox UPI payment on both paths; forged-return test; timeout test; budget check.

## 14. Deliverables

Hosted checkout · seven states · branding · analytics events · accessibility report · performance budget.

## 15. Acceptance criteria

Real payment completes on desktop and mobile; unknown state never shows failure; forged return cannot show success; JS budget and accessibility checks pass.

## 16. Completion tracking

Planned T0+11w · Actual Pending · evidence: sandbox payment references, audit report, bundle report.

## 17. Risks and mitigation

| Risk | Mitigation |
|---|---|
| UPI intent behaviour varies by app | Test on the four most used apps; document fallbacks |
| Merchant branding expectations grow | Template with fixed slots; no per-merchant code |
| Unknown state misread as failure | Copy review with a non-technical reader before sign-off |

## 18. Completion and approval conditions

Four stages `Completed`; a real payment demonstrated live to the founder; frontend lead and Head of Engineering sign off.

---

# P06 — Merchant Dashboard

| Tracking | Value |
|---|---|
| Phase ID | P06 |
| Planned window | W09–W11 · T0+8w → T0+11w (overlaps P04–P05) |
| Planned completion | T0+11w |
| Actual start / completion | Pending / Pending |
| Status | Not Started · 0 % |
| Owner | Frontend lead |
| Dependencies | P02 complete; fixtures available from P03 |
| Completion timestamp | Planned T0+11w · Actual Pending |

## 1. Overview and objective

Give the merchant an operational view built on real data: what came in, what succeeded, what is unknown, what it cost, and who changed what. Built against fixtures from week 9 so the frontend never waits on backend latency.

## 2. Expected outcome

A merchant can log in, find a payment, understand its state, manage provider accounts and API keys, and see an audit trail — without contacting support.

## 3. Entry conditions

Auth and tenancy working; fixtures for payments and providers; design system agreed in P05-S01.

## 4. Stages

| Stage | Title | Window | Owner | Milestones |
|---|---|---|---|---|
| P06-S01 | Design system and fixtures | W09 | Frontend | 3 |
| P06-S02 | Core payment views | W09–W10 | Frontend | 4 |
| P06-S03 | Provider and account management | W10–W11 | Frontend + Backend | 4 |
| P06-S04 | States, roles and export | W11 | Frontend + QA | 3 |

## 5. Stages, milestones and tasks

### P06-S01 — Design system and fixtures

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P06-S01-M01 | Component library | Table, filter, status chip, empty state, skeleton | T0+8w+3d | Not Started |
| P06-S01-M02 | Fixture server | Deterministic data for 100k payments, all statuses | T0+8w+5d | Not Started |
| P06-S01-M03 | Navigation model | Information architecture approved with the founder | T0+8w+5d | Not Started |

- P06-S01-M01-T01 — Build components with keyboard and focus behaviour.
- P06-S01-M01-T02 — Add keyboard navigation and focus states
- P06-S01-M01-T03 — Document usage rules for each component
- P06-S01-M02-T01 — Seed realistic Indian merchant data, no PII.
- P06-S01-M02-T02 — Seed all seven statuses across both providers
- P06-S01-M02-T03 — Add a fixture reset command
- P06-S01-M03-T01 — Review nav with two merchant conversations if available.
- P06-S01-M03-T02 — Validate the model against three real merchant tasks
- P06-S01-M03-T03 — Lock navigation for the pilot

### P06-S02 — Core payment views

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P06-S02-M01 | Overview (M1) | Six headline metrics with drill-down | T0+9w+2d | Not Started |
| P06-S02-M02 | Payments list (M2) | Filters, saved views, pagination, export | T0+9w+5d | Not Started |
| P06-S02-M03 | Payment detail (M3) | Attempt timeline and references; explanation slot reserved | T0+10w | Not Started |
| P06-S02-M04 | Verify action | Status refresh with rate limit and audit | T0+10w+1d | Not Started |

- P06-S02-M01-T01 — Implement aggregates with a daily rollup table.
- P06-S02-M01-T02 — Wire drill-down from each metric to a filtered list
- P06-S02-M01-T03 — Handle the no-data day state
- P06-S02-M02-T01 — Implement URL-persisted filters and cursor pagination.
- P06-S02-M02-T02 — Persist filters in the URL for sharing
- P06-S02-M02-T03 — Add column selection and saved views
- P06-S02-M03-T01 — Build the timeline component reusing the checkout status vocabulary.
- P06-S02-M03-T02 — Render the attempt timeline with provider references
- P06-S02-M03-T03 — Reserve the explanation slot for P07
- P06-S02-M04-T01 — Wire the action to the P03 verify endpoint.
- P06-S02-M04-T02 — Rate limit per payment and per merchant
- P06-S02-M04-T03 — Audit every manual verification

### P06-S03 — Provider and account management

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P06-S03-M01 | Provider accounts (M7) | Connect, view status, rotate credentials | T0+10w+2d | Not Started |
| P06-S03-M02 | API keys and webhooks (M10) | Issue, revoke, register endpoint, delivery log | T0+10w+4d | Not Started |
| P06-S03-M03 | Team and roles (M11) | Invite, change role, deactivate | T0+10w+5d | Not Started |
| P06-S03-M04 | Merchant audit view | Filterable trail of the merchant's own actions | T0+11w | Not Started |

- P06-S03-M01-T01 — Build the provider card with permitted-methods placeholder for P07.
- P06-S03-M01-T02 — Show last successful call and error rate
- P06-S03-M01-T03 — Add the rotation flow with confirmation
- P06-S03-M02-T01 — Implement the one-time key reveal with copy protection.
- P06-S03-M02-T02 — Add the delivery log with replay
- P06-S03-M02-T03 — Rotate secrets without breaking delivery
- P06-S03-M03-T01 — Implement role changes with server-side enforcement.
- P06-S03-M03-T02 — Send invitations with expiring tokens
- P06-S03-M03-T03 — Prevent removing the last owner
- P06-S03-M04-T01 — Surface audit rows scoped to the merchant.
- P06-S03-M04-T02 — Filter by actor, action and date
- P06-S03-M04-T03 — Paginate without leaking other tenants

### P06-S04 — States, roles and export

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P06-S04-M01 | Empty and error states | Every screen has empty, loading and error variants | T0+11w+1d | Not Started |
| P06-S04-M02 | Role matrix | Viewer cannot mutate anything, enforced server-side | T0+11w+2d | Not Started |
| P06-S04-M03 | Export fidelity | Export totals equal on-screen totals exactly | T0+11w+3d | Not Started |

- P06-S04-M01-T01 — Write the state inventory and implement each.
- P06-S04-M01-T02 — Write the state inventory and assign owners
- P06-S04-M01-T03 — Review each state with product
- P06-S04-M02-T01 — Test every mutation with each role.
- P06-S04-M02-T02 — Test every mutation for every role
- P06-S04-M02-T03 — Automate the matrix as a single test
- P06-S04-M03-T01 — Reconcile export against the aggregate query.
- P06-S04-M03-T02 — Reconcile totals against the aggregate query
- P06-S04-M03-T03 — Stream large exports

## 7–13. Cross-cutting work

**Frontend:** M1, M2, M3, M7, M10, M11 plus shared components. **Backend:** reporting aggregates, payment search, provider account, key and webhook endpoints, user management. **Database:** daily aggregate table; indexes for status, provider, method, date. **Integration:** engine data only. **Security:** server-side role checks, key hashing, no cross-tenant queries. **Testing:** state snapshots, role matrix, 100k-payment performance, export reconciliation.

## 14. Deliverables

Working merchant dashboard · design system · fixtures · role matrix · export.

## 15. Acceptance criteria

Every screen has all states; numbers drill to transactions; roles enforced server-side; export matches; list renders under 500 ms at 100k rows.

## 16. Completion tracking

Planned T0+11w · Actual Pending · evidence: screen recordings, role test report, performance measurement.

## 17. Risks and mitigation

| Risk | Mitigation |
|---|---|
| Dashboard built on data that later changes shape | Fixtures aligned to the P03 contract; contract tests |
| Scope creep into analytics | M1–M3, M7, M10, M11 only; P10 owns cost views |
| Frontend blocked by backend | Fixture-first rule from day one |

## 18. Completion and approval conditions

Four stages `Completed`; a merchant-facing walkthrough recorded; frontend lead and Head of Engineering sign off.

---

# P07 — Second Provider, Permission Gate and Routing

| Tracking | Value |
|---|---|
| Phase ID | P07 |
| Planned window | W12–W14 · T0+11w → T0+14w |
| Planned completion | T0+14w |
| Actual start / completion | Pending / Pending |
| Status | Not Started · 0 % |
| Owner | Head of Engineering |
| Dependencies | P04 runbook; P06 payment detail surface; written permission in progress |
| Completion timestamp | Planned T0+14w · Actual Pending |

## 1. Overview and objective

Make the platform genuinely multi-provider, and convert the provider-permission rule from a policy sentence into a technical gate. This phase is where the product becomes an orchestrator rather than a proxy.

## 2. Expected outcome

Two providers live; an unpermitted provider cannot be selected by any code path; every payment carries a replayable decision record explaining why it routed where it did.

## 3. Entry conditions

Second provider's sandbox credentials; a written permission position for at least one provider; decision ledger schema agreed.

## 4. Stages

| Stage | Title | Window | Owner | Milestones |
|---|---|---|---|---|
| P07-S01 | Second provider onboarding | W12 | Backend | 3 |
| P07-S02 | Permission registry and enforcement | W12–W13 | Backend | 4 |
| P07-S03 | Eligibility and routing engine | W13 | Backend lead | 4 |
| P07-S04 | Decision ledger and explainability | W13–W14 | Both | 3 |
| P07-S05 | Failover and provider health | W14 | Backend | 3 |

## 5. Stages, milestones and tasks

### P07-S01 — Second provider onboarding

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P07-S01-M01 | Provider added via runbook | Second provider configured using only the P04 runbook | T0+11w+3d | Not Started |
| P07-S01-M02 | Runbook updated | Gaps found during onboarding are corrected in the document | T0+11w+4d | Not Started |
| P07-S01-M03 | Parity verified | Both providers support the same happy path and refund | T0+11w+5d | Not Started |

- P07-S01-M01-T01 — Time the onboarding to establish the real cost of a connector.
- P07-S01-M01-T02 — Record time taken and friction points
- P07-S01-M01-T03 — Verify webhook signing for the new provider
- P07-S01-M02-T01 — Patch the runbook and re-verify the changed steps.
- P07-S01-M02-T02 — Add the differences found between providers
- P07-S01-M02-T03 — Have a second engineer follow the updated runbook
- P07-S01-M03-T01 — Run the same acceptance script against both.
- P07-S01-M03-T02 — Run the same acceptance script on both providers
- P07-S01-M03-T03 — Document any asymmetry in the capability matrix

### P07-S02 — Permission registry and enforcement

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P07-S02-M01 | Registry implemented | Provider, scope, evidence reference, granted/expiry dates, revocation | T0+12w | Not Started |
| P07-S02-M02 | Gate enforced | Selection refuses an unpermitted provider; attempt is logged as excluded | T0+12w+2d | Not Started |
| P07-S02-M03 | Fail-closed proven | Removing permission instantly stops routing to that provider | T0+12w+3d | Not Started |
| P07-S02-M04 | Evidence storage | Written permission artefacts stored and linked, not pasted into a wiki | T0+12w+4d | Not Started |

- P07-S02-M01-T01 — Implement the table with an expiry index.
- P07-S02-M01-T02 — Add an expiry index and a revocation reason field
- P07-S02-M01-T03 — Seed with the permissions currently in writing
- P07-S02-M02-T01 — Put the check inside selection, not in the UI.
- P07-S02-M02-T02 — Refuse selection with an explicit exclusion reason
- P07-S02-M02-T03 — Persist the exclusion in the decision record
- P07-S02-M03-T01 — Write the revocation test and the audit assertion.
- P07-S02-M03-T02 — Test revocation with traffic in flight
- P07-S02-M03-T03 — Assert the audit entry on revocation
- P07-S02-M04-T01 — Implement secure evidence upload with access logging.
- P07-S02-M04-T02 — Store artefacts with access logging
- P07-S02-M04-T03 — Link the evidence from the payment explanation

### P07-S03 — Eligibility and routing engine

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P07-S03-M01 | Eligibility rules | Method, merchant enablement, permission, amount limits, health applied in order | T0+12w+5d | Not Started |
| P07-S03-M02 | Routing v1 | Priority order plus merchant preference, deterministic tie-break | T0+13w | Not Started |
| P07-S03-M03 | Merchant preferences | Read-only view in dashboard; edit enabled with audit | T0+13w+2d | Not Started |
| P07-S03-M04 | Score transparency | Weights and inputs visible in the decision record | T0+13w+3d | Not Started |

- P07-S03-M01-T01 — Implement eligibility as a pure function with exhaustive tests.
- P07-S03-M01-T02 — Order the checks cheapest-first
- P07-S03-M01-T03 — Test each rule alone and in combination
- P07-S03-M02-T01 — Implement deterministic ordering and record the tie-break reason.
- P07-S03-M02-T02 — Implement a deterministic tie-break with a reason
- P07-S03-M02-T03 — Test equal-score candidates
- P07-S03-M03-T01 — Build M9 in read-only mode first.
- P07-S03-M03-T02 — Enable editing with validation and audit
- P07-S03-M03-T03 — Test a preference pointing at an unpermitted provider
- P07-S03-M04-T01 — Persist inputs and weights per decision.
- P07-S03-M04-T02 — Expose weights and inputs in the decision record
- P07-S03-M04-T03 — Document how each input is calculated

### P07-S04 — Decision ledger and explainability

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P07-S04-M01 | Ledger written | Every attempt stores candidates, exclusions, scores, chosen provider, reason code | T0+13w+4d | Not Started |
| P07-S04-M02 | Explanation UI | Payment detail shows why, including which providers were excluded and why | T0+14w | Not Started |
| P07-S04-M03 | Replay | Any decision can be replayed and reproduces the same outcome | T0+14w+1d | Not Started |

- P07-S04-M01-T01 — Implement the append-only decision write inside the payment path.
- P07-S04-M01-T02 — Write asynchronously with a synchronous reason
- P07-S04-M01-T03 — Backfill decisions for earlier payments
- P07-S04-M02-T01 — Build the explanation card with plain-language reasons.
- P07-S04-M02-T02 — Use plain language for each exclusion reason
- P07-S04-M02-T03 — Handle the no-eligible-candidate case
- P07-S04-M03-T01 — Implement replay against stored inputs; assert determinism on 100 samples.
- P07-S04-M03-T02 — Replay against stored inputs deterministically
- P07-S04-M03-T03 — Export the replay as an evidence pack

### P07-S05 — Failover and provider health

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P07-S05-M01 | Safe failover | Confirmed failure retries on the next eligible provider once | T0+14w+2d | Not Started |
| P07-S05-M02 | Unknown never fails over | Unknown outcome triggers verification, never a second charge | T0+14w+3d | Not Started |
| P07-S05-M03 | Health monitoring | Rolling success rate and error mix per provider and method | T0+14w+4d | Not Started |

- P07-S05-M01-T01 — Implement the failover policy with a single-retry ceiling.
- P07-S05-M01-T02 — Cap at one retry and record both attempts
- P07-S05-M01-T03 — Test failover when only one provider is permitted
- P07-S05-M02-T01 — Assert zero additional authorisations in the unknown test.
- P07-S05-M02-T02 — Assert zero new authorisations in the test
- P07-S05-M02-T03 — Add the assertion to the release gate
- P07-S05-M03-T01 — Build the health snapshot job and its dashboard tile.
- P07-S05-M03-T02 — Compute rolling windows per method
- P07-S05-M03-T03 — Alert when a provider degrades below threshold

## 7–13. Cross-cutting work

**Frontend:** permission registry screen (A2), route explanation (M3), routing preferences (M9), health tile. **Backend:** `permission_registry`, `decisions`, eligibility engine, routing policy, failover, health aggregator. **Database:** `provider_permission`, `routing_decision`, health snapshot. **Integration:** second provider sandbox and webhook. **Security:** permission changes audited; evidence access logged; gate has no bypass flag. **Testing:** fail-closed test, failover test, determinism test, unknown-state test repeated with two providers.

## 14. Deliverables

Two live providers · permission registry · enforced gate · routing v1 · decision ledger · explanation UI · health monitoring.

## 15. Acceptance criteria

Routing to an unpermitted provider is impossible; revocation takes effect immediately; failover passes with the first provider disabled; 100 % of attempts have a replayable decision.

## 16. Completion tracking

Planned T0+14w · Actual Pending · evidence: gate test output, revocation recording, replay report, failover drill.

## 17. Risks and mitigation

| Risk | Mitigation |
|---|---|
| Permission not granted by week 14 | Ship with one provider; routing demonstrated in staging only |
| Provider refuses orchestration on its terms | Fall back to merchant-chosen provider; keep neutrality story |
| Decision ledger slows the payment path | Asynchronous write with a synchronous in-memory reason |

## 18. Completion and approval conditions

Five stages `Completed`; the gate test is archived as an evidence pack; Head of Engineering and Compliance sign off.

---

# P08 — UPI Operations

| Tracking | Value |
|---|---|
| Phase ID | P08 |
| Planned window | W15–W16 · T0+14w → T0+16w |
| Planned completion | T0+16w |
| Actual start / completion | Pending / Pending |
| Status | Not Started · 0 % |
| Owner | Backend lead |
| Dependencies | P05 checkout; P07 routing |
| Completion timestamp | Planned T0+16w · Actual Pending |

## 1. Overview and objective

Treat UPI's untidy states — pending at bank, dropped by the customer, flagged for risk, paid but unconfirmed — as a first-class operating capability with its own queue, scheduler and rules.

## 2. Expected outcome

Most pending payments resolve without human action; the remainder sit in a queue with ageing, ownership and an auditable resolution path.

## 3. Entry conditions

Checkout live in staging; provider status endpoints available; support process agreed with the founder.

## 4. Stages

| Stage | Title | Window | Owner | Milestones |
|---|---|---|---|---|
| P08-S01 | Pending verification queue | W15 | Backend | 3 |
| P08-S02 | Verification scheduler | W15 | Backend | 3 |
| P08-S03 | UTR review | W15–W16 | Backend | 3 |
| P08-S04 | Error taxonomy and console | W16 | Frontend + Backend | 3 |

## 5. Stages, milestones and tasks

### P08-S01 — Pending verification queue

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P08-S01-M01 | Queue data model | Every pending payment appears once, with age and last check | T0+14w+3d | Not Started |
| P08-S01-M02 | Queue UI | Sorted by age, filterable, bulk selection | T0+14w+5d | Not Started |
| P08-S01-M03 | Escalation view | Items older than the agreed threshold highlighted | T0+15w | Not Started |

- P08-S01-M01-T01 — Implement the `upi_task` table and its state machine.
- P08-S01-M01-T02 — Add the task state machine with transition tests
- P08-S01-M01-T03 — Index by due date and merchant
- P08-S01-M02-T01 — Build M8 with the same table components as P06.
- P08-S01-M02-T02 — Add bulk actions with confirmation
- P08-S01-M02-T03 — Show the last verification result per row
- P08-S01-M03-T01 — Implement ageing thresholds and visual escalation.
- P08-S01-M03-T02 — Make thresholds configurable
- P08-S01-M03-T03 — Notify the on-call owner at breach

### P08-S02 — Verification scheduler

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P08-S02-M01 | Backoff schedule | 15 s, 1 min, 5 min, 30 min, 2 h, 24 h, capped | T0+15w | Not Started |
| P08-S02-M02 | Idempotent checks | Repeated checks never change state twice | T0+15w+2d | Not Started |
| P08-S02-M03 | Termination | Successful or failed states stop scheduling; exhausted items escalate | T0+15w+3d | Not Started |

- P08-S02-M01-T01 — Implement the scheduler with per-provider intervals.
- P08-S02-M01-T02 — Make intervals provider-configurable
- P08-S02-M01-T03 — Test the cap and the terminal transition
- P08-S02-M02-T01 — Guard with the state machine from P03.
- P08-S02-M02-T02 — Guard against concurrent checks of one task
- P08-S02-M02-T03 — Test duplicate scheduler ticks
- P08-S02-M03-T01 — Implement the escalation handoff at the cap.
- P08-S02-M03-T02 — Stop scheduling on terminal states
- P08-S02-M03-T03 — Escalate at attempt exhaustion

### P08-S03 — UTR review

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P08-S03-M01 | Submission path | Customer or merchant can submit a UTR with evidence | T0+15w+4d | Not Started |
| P08-S03-M02 | Review workflow | Reviewer can accept as evidence, never as proof | T0+15w+5d | Not Started |
| P08-S03-M03 | No false positives | Test proves a UTR alone cannot mark a payment succeeded | T0+16w | Not Started |

- P08-S03-M01-T01 — Implement the submission form with validation.
- P08-S03-M01-T02 — Validate UTR format and duplicates
- P08-S03-M01-T03 — Bind submission to payment and merchant
- P08-S03-M02-T01 — Implement the review panel and decision log.
- P08-S03-M02-T02 — Record reviewer, decision and evidence
- P08-S03-M02-T03 — Test the rejection path with a reason
- P08-S03-M03-T01 — Write the adversarial test and keep it in the regression suite.
- P08-S03-M03-T02 — Keep the adversarial test in the regression suite
- P08-S03-M03-T03 — Assert the audit trail on every decision

### P08-S04 — Error taxonomy and console

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P08-S04-M01 | UPI error mapping | Dropped, flagged, insufficient funds, invalid VPA, limit, bank down | T0+16w+2d | Not Started |
| P08-S04-M02 | Customer-facing copy | Each error has plain-language text and a safe next action | T0+16w+3d | Not Started |
| P08-S04-M03 | Daily report | Unresolved count and value reported each morning | T0+16w+4d | Not Started |

- P08-S04-M01-T01 — Map provider codes to our taxonomy with tests.
- P08-S04-M01-T02 — Map each provider code with a test
- P08-S04-M01-T03 — Publish the taxonomy for support
- P08-S04-M02-T01 — Review copy with a non-technical reader.
- P08-S04-M02-T02 — Review copy with a non-technical reader
- P08-S04-M02-T03 — Keep strings translation-ready
- P08-S04-M03-T01 — Schedule the report and route it to operations.
- P08-S04-M03-T02 — Schedule and route the report to operations
- P08-S04-M03-T03 — Include unresolved value, not only count

## 7–13. Cross-cutting work

**Frontend:** M8 queue, UTR panel, error copy, payment-detail states. **Backend:** `upi_ops`, scheduler worker, UTR endpoints, taxonomy extension. **Database:** `upi_task`, indexes on due date and merchant, retention rules. **Integration:** provider status endpoints only. **Security:** UTR data treated as PII; access logged; no auto-approval path. **Testing:** scheduler resolution, idempotency, UTR-not-proof adversarial test, ageing alerts.

## 14. Deliverables

Pending-verification queue · scheduler · UTR review · error taxonomy · daily report.

## 15. Acceptance criteria

Every pending payment has a next check scheduled; no payment resolves on UTR alone; the queue is empty or explained at each day's close.

## 16. Completion tracking

Planned T0+16w · Actual Pending · evidence: scheduler run logs, adversarial test, daily report sample.

## 17. Risks and mitigation

| Risk | Mitigation |
|---|---|
| Provider status API lags badly | Cap cycles and escalate to manual review |
| Support team overloaded during pilot | Automation first; queue is the exception path, not the default |
| Operators over-trust UTR claims | Test-enforced rule plus UI that says "evidence, not proof" |

## 18. Completion and approval conditions

Four stages `Completed`; adversarial UTR test in regression; Backend lead sign-off.

---

# P09 — Internal Admin Dashboard

| Tracking | Value |
|---|---|
| Phase ID | P09 |
| Planned window | W17–W18 · T0+16w → T0+18w |
| Planned completion | T0+18w |
| Actual start / completion | Pending / Pending |
| Status | Not Started · 0 % |
| Owner | Frontend lead |
| Dependencies | P07 decision ledger; P08 queues |
| Completion timestamp | Planned T0+18w · Actual Pending |

## 1. Overview and objective

Give the internal team the controls to run merchants and payments without touching a database: onboarding, permissions, health, investigation, support actions, audit.

## 2. Expected outcome

Every routine internal task is available in the admin console, audited, and safe — with no impersonation and no SQL.

## 3. Entry conditions

Merchant and permission APIs exist; decision ledger populated; support runbook drafted.

## 4. Stages

| Stage | Title | Window | Owner | Milestones |
|---|---|---|---|---|
| P09-S01 | Merchant administration | W17 | Frontend | 3 |
| P09-S02 | Permissions and health | W17 | Frontend + Backend | 3 |
| P09-S03 | Investigation and support | W17–W18 | Backend | 4 |
| P09-S04 | Audit and access hardening | W18 | Backend + QA | 3 |

## 5. Stages, milestones and tasks

### P09-S01 — Merchant administration

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P09-S01-M01 | Merchant list and detail (A1) | Status, agreements, DPA, incident history | T0+16w+2d | Not Started |
| P09-S01-M02 | Lifecycle actions | Create, suspend, reinstate — all audited | T0+16w+3d | Not Started |
| P09-S01-M03 | Onboarding assistance | Ability to complete a stuck onboarding step | T0+16w+4d | Not Started |

- P09-S01-M01-T01 — Build the list with health indicators.
- P09-S01-M01-T02 — Add health and incident indicators
- P09-S01-M01-T03 — Test filters and pagination
- P09-S01-M02-T01 — Implement actions with reason capture.
- P09-S01-M02-T02 — Require a reason for suspension
- P09-S01-M02-T03 — Audit the action and notify the merchant
- P09-S01-M03-T01 — Implement guided completion without impersonation.
- P09-S01-M03-T02 — Complete a stuck step without impersonation
- P09-S01-M03-T03 — Log the assistance action

### P09-S02 — Permissions and health

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P09-S02-M01 | Permission UI complete (A2) | Add, evidence, expiry warning, revoke | T0+16w+5d | Not Started |
| P09-S02-M02 | Connector health (A3) | Success rate, latency, error mix, last failure | T0+17w | Not Started |
| P09-S02-M03 | Expiry alerting | Warning at 30 days, block at expiry | T0+17w+1d | Not Started |

- P09-S02-M01-T01 — Add expiry countdown and revocation confirmation.
- P09-S02-M01-T02 — Add expiry countdown and revocation confirmation
- P09-S02-M01-T03 — Require evidence before activation
- P09-S02-M02-T01 — Build tiles from the P07 health snapshots.
- P09-S02-M02-T02 — Add last-failure detail
- P09-S02-M02-T03 — Link failures to affected payments
- P09-S02-M03-T01 — Implement the alert and the automatic block.
- P09-S02-M03-T02 — Warn at 30 days to owner and compliance
- P09-S02-M03-T03 — Block routing automatically at expiry

### P09-S03 — Investigation and support

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P09-S03-M01 | Decision replay (A4) | Any payment's decision reproduced with evidence export | T0+17w+2d | Not Started |
| P09-S03-M02 | Settlement exceptions (A5) | Cross-merchant ageing queue with assignment | T0+17w+3d | Not Started |
| P09-S03-M03 | Support actions | Resend webhook, re-run verification, refresh status | T0+17w+4d | Not Started |
| P09-S03-M04 | Safe-by-design | Rate limits, idempotency, confirmation dialogs | T0+17w+5d | Not Started |

- P09-S03-M01-T01 — Build the export pack (JSON plus human-readable summary).
- P09-S03-M01-T02 — Build the JSON and human-readable export
- P09-S03-M01-T03 — Handle a payment with no recorded decision
- P09-S03-M02-T01 — Implement assignment and resolution notes.
- P09-S03-M02-T02 — Add assignment and resolution notes
- P09-S03-M02-T03 — Show ageing buckets
- P09-S03-M03-T01 — Implement each action with an audit entry.
- P09-S03-M03-T02 — Rate limit and audit each action
- P09-S03-M03-T03 — Test idempotency on double click
- P09-S03-M04-T01 — Test double-click and retry behaviour.
- P09-S03-M04-T02 — Add confirmation dialogs for destructive actions
- P09-S03-M04-T03 — Review each action for reversibility

### P09-S04 — Audit and access hardening

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P09-S04-M01 | Audit search (A8) | Filter by actor, action, target, date | T0+18w | Not Started |
| P09-S04-M02 | Admin session policy | MFA mandatory, shorter expiry than merchant | T0+18w+1d | Not Started |
| P09-S04-M03 | No impersonation | Review proves no route to act as a merchant user | T0+18w+2d | Not Started |

- P09-S04-M01-T01 — Implement search with export.
- P09-S04-M01-T02 — Add export with the same filters
- P09-S04-M01-T03 — Scope results by admin role
- P09-S04-M02-T01 — Configure policy and test expiry.
- P09-S04-M02-T02 — Enforce MFA and a shorter expiry
- P09-S04-M02-T03 — Test forced logout
- P09-S04-M03-T01 — Write the design review note and record it.
- P09-S04-M03-T02 — Record the design review outcome
- P09-S04-M03-T03 — Add a test proving no route acts as a merchant user

## 7–13. Cross-cutting work

**Frontend:** A1, A2, A3, A4, A5, A8 with a stricter admin layout. **Backend:** admin namespace, support actions, export. **Database:** no new tables; queries over existing ones. **Integration:** none new. **Security:** separate session policy, rate limits, full audit, no impersonation. **Testing:** audit assertions on every action, permission tests, double-submit tests.

## 14. Deliverables

Admin console · permission management · health · replay · exceptions · support actions · audit search.

## 15. Acceptance criteria

No pilot task requires database access; every action audited; admin sessions MFA-only and short-lived; no impersonation path exists.

## 16. Completion tracking

Planned T0+18w · Actual Pending · evidence: console walkthrough, audit samples, access review note.

## 17. Risks and mitigation

| Risk | Mitigation |
|---|---|
| Admin becomes a bypass for business rules | No write path that the merchant API cannot also take |
| Support actions cause duplicates | Idempotent design plus rate limits |
| Over-broad admin access | Role split: support, operations, engineering |

## 18. Completion and approval conditions

Four stages `Completed`; access review signed; Head of Engineering sign-off.

---

# P10 — Reconciliation and Cost Intelligence

| Tracking | Value |
|---|---|
| Phase ID | P10 |
| Planned window | W17–W19 · T0+16w → T0+19w (overlaps P09) |
| Planned completion | T0+19w |
| Actual start / completion | Pending / Pending |
| Status | Not Started · 0 % |
| Owner | Backend lead |
| Dependencies | P04 and P07 payment data; settlement report access |
| Completion timestamp | Planned T0+19w · Actual Pending |

## 1. Overview and objective

Turn payment records into money truth: what actually settled, what it actually cost, and where the two disagree. This phase produces the evidence the pilot depends on and the value story the merchant buys.

## 2. Expected outcome

A merchant can see settlements, matched and unmatched value, fee and GST decomposition per transaction, and a value statement that separates verified leakage from identified opportunity.

## 3. Entry conditions

Settlement reports obtainable for both providers; payment identifiers stable across phases; pilot merchant sample data available.

## 4. Stages

| Stage | Title | Window | Owner | Milestones |
|---|---|---|---|---|
| P10-S01 | Ingestion and normalisation | W17 | Backend | 4 |
| P10-S02 | Matching engine | W17–W18 | Backend lead | 4 |
| P10-S03 | Cost engine | W18 | Backend | 3 |
| P10-S04 | Reporting and value statement | W18–W19 | Both | 4 |

## 5. Stages, milestones and tasks

### P10-S01 — Ingestion and normalisation

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P10-S01-M01 | File parsers | Both providers' formats parsed, versioned, tested against real files | T0+16w+3d | Not Started |
| P10-S01-M02 | API ingestion | Where an API exists, fetched and stored identically | T0+16w+4d | Not Started |
| P10-S01-M03 | Mapping UI | Unknown columns can be mapped without a release | T0+16w+5d | Not Started |
| P10-S01-M04 | Idempotent ingest | Re-uploading a file changes nothing | T0+17w | Not Started |

- P10-S01-M01-T01 — Collect three months of reports per provider.
- P10-S01-M01-T02 — Version each parser and record it per file
- P10-S01-M01-T03 — Add golden-file tests per format
- P10-S01-M02-T01 — Implement the API client behind the same normaliser.
- P10-S01-M02-T02 — Reuse the same normaliser as files
- P10-S01-M02-T03 — Handle pagination and rate limits
- P10-S01-M03-T01 — Build the mapping screen with saved profiles.
- P10-S01-M03-T02 — Save mapping profiles per provider
- P10-S01-M03-T03 — Test an unknown column end to end
- P10-S01-M04-T01 — Hash files and enforce uniqueness.
- P10-S01-M04-T02 — Hash files and enforce uniqueness
- P10-S01-M04-T03 — Test that re-upload changes nothing

### P10-S02 — Matching engine

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P10-S02-M01 | Layer A matching | Transaction to settlement line via the T1–T4 hierarchy | T0+17w+2d | Not Started |
| P10-S02-M02 | Confidence rule | Auto-match only at or above 0.95; below goes to review | T0+17w+3d | Not Started |
| P10-S02-M03 | Exception taxonomy | Missing, amount, fee, duplicate, refund, late | T0+17w+4d | Not Started |
| P10-S02-M04 | Threshold achieved | 90 % of value matched on first pass for a real month | T0+18w | Not Started |

- P10-S02-M01-T01 — Implement each tier with explicit precedence.
- P10-S02-M01-T02 — Implement tiers in precedence order
- P10-S02-M01-T03 — Log which tier matched each line
- P10-S02-M02-T01 — Make the threshold configurable but logged.
- P10-S02-M02-T02 — Make the threshold configurable and logged
- P10-S02-M02-T03 — Test the boundary at exactly 0.95
- P10-S02-M03-T01 — Implement classification with reason codes.
- P10-S02-M03-T02 — Attach a reason code to each exception
- P10-S02-M03-T03 — Build the review queue
- P10-S02-M04-T01 — Measure against a pilot month and record the shortfall causes.
- P10-S02-M04-T02 — Measure against a real month
- P10-S02-M04-T03 — Publish the shortfall causes

### P10-S03 — Cost engine

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P10-S03-M01 | Fee and tax decomposition | MDR-equivalent, provider fee, GST separated per line | T0+18w+1d | Not Started |
| P10-S03-M02 | Attribution | Cost per transaction, provider, method, amount band | T0+18w+2d | Not Started |
| P10-S03-M03 | Tolerance | Recomputed totals match provider totals within ₹1 per batch | T0+18w+3d | Not Started |

- P10-S03-M01-T01 — Implement the decomposition with rounding rules documented.
- P10-S03-M01-T02 — Document rounding rules
- P10-S03-M01-T03 — Test against three known settlements
- P10-S03-M02-T01 — Materialise the attribution table nightly.
- P10-S03-M02-T02 — Materialise nightly with a backfill job
- P10-S03-M02-T03 — Expose cost per transaction
- P10-S03-M03-T01 — Build the variance report and prove the tolerance.
- P10-S03-M03-T02 — Build the variance report
- P10-S03-M03-T03 — Alert on batches outside tolerance

### P10-S04 — Reporting and value statement

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P10-S04-M01 | Settlements view (M5) | Batches, matched value, exceptions, UTR per line | T0+18w+4d | Not Started |
| P10-S04-M02 | Cost view (M6) | Effective cost by provider and method with baselines | T0+19w | Not Started |
| P10-S04-M03 | Value statement | Verified, measured and identified kept strictly separate | T0+19w+1d | Not Started |
| P10-S04-M04 | Exports | CSV and PDF matching on-screen figures | T0+19w+2d | Not Started |

- P10-S04-M01-T01 — Build the settlements table with drill-down.
- P10-S04-M01-T02 — Show UTR per line with drill-down
- P10-S04-M01-T03 — Handle unmatched batches
- P10-S04-M02-T01 — Build the cost explorer with the effective-percentage column.
- P10-S04-M02-T02 — Show effective percentage with baselines
- P10-S04-M02-T03 — Add provider comparison
- P10-S04-M03-T01 — Implement the three-section statement with no grand total.
- P10-S04-M03-T02 — Enforce three separate sections
- P10-S04-M03-T03 — Remove any grand total
- P10-S04-M04-T01 — Verify exports against the aggregate query.
- P10-S04-M04-T02 — Reconcile figures against the query
- P10-S04-M04-T03 — Test PDF pagination

## 7–13. Cross-cutting work

**Frontend:** M5, M6, exception detail, value statement. **Backend:** `settlement_ingest`, `cost_engine`, matching service, reporting aggregates. **Database:** `settlement_file`, `settlement_line`, `cost_attribution`; parser version per file. **Integration:** provider settlement APIs and files. **Security:** settlement data contains merchant-identifying information; access scoped and logged; retention defined. **Testing:** real-month reconciliation, tolerance check, corrupt file rejection, duplicate upload.

## 14. Deliverables

Settlement ingest · matching engine · exception queue · cost engine · M5 and M6 · value statement · exports.

## 15. Acceptance criteria

90 % of value matched on first pass; cost within ₹1 per batch; no screen shows a rate-derived number where settlement data exists; three-section statement enforced.

## 16. Completion tracking

Planned T0+19w · Actual Pending · evidence: reconciliation report for a real month, variance report, statement review.

## 17. Risks and mitigation

| Risk | Mitigation |
|---|---|
| Report formats change without notice | Versioned parsers plus mapping UI |
| Fee data incomplete in reports | Fallback to provider API; mark lines as derived |
| Matching threshold missed | Publish shortfall causes; human review path from day one |

## 18. Completion and approval conditions

Four stages `Completed`; reconciliation evidence pack archived; Backend lead and Head of Engineering sign off.

---

# P11 — Security and System Testing

| Tracking | Value |
|---|---|
| Phase ID | P11 |
| Planned window | W20–W21 · T0+19w → T0+21w |
| Planned completion | T0+21w |
| Actual start / completion | Pending / Pending |
| Status | Not Started · 0 % |
| Owner | QA / release manager |
| Dependencies | P06–P10 complete; feature freeze declared |
| Completion timestamp | Planned T0+21w · Actual Pending |

## 1. Overview and objective

Prove the system is safe to place in front of real money, and that its failure modes create neither duplicate charges nor false status reports. No new features enter after this phase begins.

## 2. Expected outcome

A test report with pass/fail per scenario, a fixed-defect list, a residual-risk register, and a system the team is willing to put in front of three merchants.

## 3. Entry conditions

Feature freeze signed; staging mirrors production configuration; test data seeded.

## 4. Stages

| Stage | Title | Window | Owner | Milestones |
|---|---|---|---|---|
| P11-S01 | End-to-end coverage | W20 | QA | 3 |
| P11-S02 | Failure and duplicate drills | W20 | Backend + QA | 4 |
| P11-S03 | Security assessment | W20–W21 | Backend + external | 4 |
| P11-S04 | Performance and recovery | W21 | DevOps | 3 |

## 5. Stages, milestones and tasks

### P11-S01 — End-to-end coverage

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P11-S01-M01 | Full journey suite | Payment, refund, settlement, cost, notification across both providers | T0+19w+2d | Not Started |
| P11-S01-M02 | UPI paths | QR and intent, success, decline, pending, unknown | T0+19w+3d | Not Started |
| P11-S01-M03 | Dashboard journeys | Merchant and admin tasks executed end to end | T0+19w+4d | Not Started |

- P11-S01-M01-T01 — Automate the journeys with deterministic fixtures.
- P11-S01-M01-T02 — Automate against deterministic fixtures
- P11-S01-M01-T03 — Run nightly in staging
- P11-S01-M02-T01 — Cover each state with an assertion on customer copy.
- P11-S01-M02-T02 — Assert customer copy per state
- P11-S01-M02-T03 — Cover the unknown state explicitly
- P11-S01-M03-T01 — Script the top ten support tasks.
- P11-S01-M03-T02 — Script the top ten support tasks
- P11-S01-M03-T03 — Record time per task

### P11-S02 — Failure and duplicate drills

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P11-S02-M01 | Fault injection | Provider down, slow, 5xx, malformed, dropped webhook, out-of-order | T0+19w+5d | Not Started |
| P11-S02-M02 | Duplicate drill | Zero duplicate charges across all injected scenarios | T0+20w | Not Started |
| P11-S02-M03 | Webhook reliability | Retries, signatures, replay, ordering | T0+20w+1d | Not Started |
| P11-S02-M04 | Truth drill | No unknown outcome reported as failed anywhere in the UI or API | T0+20w+2d | Not Started |

- P11-S02-M01-T01 — Build the fault-injection harness.
- P11-S02-M01-T02 — Build the harness with reusable scenario profiles
- P11-S02-M01-T03 — Schedule weekly runs
- P11-S02-M02-T01 — Run 200 injected scenarios and count charges.
- P11-S02-M02-T02 — Run 200 scenarios and count charges
- P11-S02-M02-T03 — Publish the zero-duplicate evidence
- P11-S02-M03-T01 — Verify delivery logs and replay behaviour.
- P11-S02-M03-T02 — Verify retries and ordering
- P11-S02-M03-T03 — Test replay from the console
- P11-S02-M04-T01 — Assert status vocabulary across API, dashboard and checkout.
- P11-S02-M04-T02 — Assert status vocabulary across every surface
- P11-S02-M04-T03 — Add the check to the release gate

### P11-S03 — Security assessment

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P11-S03-M01 | Isolation and access | Cross-tenant and role-boundary tests green | T0+20w+3d | Not Started |
| P11-S03-M02 | Secret hygiene | No secret in logs, errors, exports or repositories | T0+20w+4d | Not Started |
| P11-S03-M03 | Dependency and config review | No critical vulnerabilities; secure defaults verified | T0+20w+5d | Not Started |
| P11-S03-M04 | External penetration test | Report received with findings triaged | T0+21w | Not Started |

- P11-S03-M01-T01 — Extend the isolation suite to every new endpoint.
- P11-S03-M01-T02 — Extend isolation tests to every new endpoint
- P11-S03-M01-T03 — Fuzz with random identifiers
- P11-S03-M02-T01 — Run the redaction scan across logs and exports.
- P11-S03-M02-T02 — Scan logs, errors and exports for secrets
- P11-S03-M02-T03 — Fix findings and re-scan
- P11-S03-M03-T01 — Execute the dependency audit and fix criticals.
- P11-S03-M03-T02 — Fix criticals before sign-off
- P11-S03-M03-T03 — Record accepted risks explicitly
- P11-S03-M04-T01 — Commission the test and book remediation time.
- P11-S03-M04-T02 — Triage findings by severity
- P11-S03-M04-T03 — Book the remediation window

### P11-S04 — Performance and recovery

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P11-S04-M01 | Load test | Pilot volume sustained; p95 recorded and accepted | T0+21w+2d | Not Started |
| P11-S04-M02 | Restore drill | Backup restored into a clean environment with verified data | T0+21w+3d | Not Started |
| P11-S04-M03 | Runbook rehearsal | On-call follows the incident runbook through a simulated outage | T0+21w+4d | Not Started |

- P11-S04-M01-T01 — Model pilot volume with headroom and record latency.
- P11-S04-M01-T02 — Model pilot volume with headroom
- P11-S04-M01-T03 — Record p95 and p99
- P11-S04-M02-T01 — Execute restore and compare row counts and checksums.
- P11-S04-M02-T02 — Compare row counts and checksums
- P11-S04-M02-T03 — Measure restore time against the objective
- P11-S04-M03-T01 — Run the outage simulation and note gaps.
- P11-S04-M03-T02 — Simulate an outage end to end
- P11-S04-M03-T03 — Record gaps and correct the runbook

## 7–13. Cross-cutting work

**Frontend:** regression and accessibility only. **Backend:** fixes, no features. **Database:** index tuning, restore validation. **Integration:** both providers under fault injection. **Security:** the phase's core output. **Testing:** this phase is the test.

## 14. Deliverables

Test report · defect list with fixes · residual-risk register · penetration test report · restore evidence.

## 15. Acceptance criteria

Zero duplicate charges; zero false failure states; no critical security findings open; restore inside the recovery objective; report signed.

## 16. Completion tracking

Planned T0+21w · Actual Pending · evidence: test report, pen-test report, restore log.

## 17. Risks and mitigation

| Risk | Mitigation |
|---|---|
| Pen test finds a blocker late | Book it in W20, keep W21 for remediation |
| Feature requests reopen scope | Freeze enforced by the change process (Class 1 only) |
| Test environment drift | Staging mirrors production configuration |

## 18. Completion and approval conditions

Four stages `Completed`; all severity-1 and severity-2 findings closed; Head of Engineering and Compliance sign the release to pilot.

---

# P12 — Merchant Pilot

| Tracking | Value |
|---|---|
| Phase ID | P12 |
| Planned window | W22–W30 · T0+21w → T0+30w |
| Planned completion | T0+30w |
| Actual start / completion | Pending / Pending |
| Status | Not Started · 0 % |
| Owner | Founder (commercial) + Head of Engineering (technical) |
| Dependencies | P11 release approval; three signed merchants; provider permissions documented |
| Completion timestamp | Planned T0+30w · Actual Pending |

## 1. Overview and objective

Produce evidence, on real merchants, that the platform works and is worth paying for — measured against a baseline recorded before any routing change, and reported without inflation.

## 2. Expected outcome

A pilot report with measured deltas, cost findings, incident counts and merchant feedback, plus a go/no-go recommendation.

## 3. Entry conditions

P11 signed; merchant agreements and DPAs executed; provider credentials and webhook endpoints ready.

## 4. Stages

| Stage | Title | Window | Owner | Milestones |
|---|---|---|---|---|
| P12-S01 | Merchant onboarding | W22 | Founder | 3 |
| P12-S02 | Baseline period | W23–W26 | Head of Eng. | 3 |
| P12-S03 | Measurement period | W27–W30 | Head of Eng. | 4 |
| P12-S04 | Pilot reporting | W30 | Founder | 3 |

## 5. Stages, milestones and tasks

### P12-S01 — Merchant onboarding

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P12-S01-M01 | Three merchants signed | Agreement, DPA and support terms executed | T0+22w | Not Started |
| P12-S01-M02 | Technical onboarding | Provider accounts connected, keys issued, webhooks verified | T0+22w+3d | Not Started |
| P12-S01-M03 | Support channel live | Named contact per merchant; escalation path agreed | T0+22w+4d | Not Started |

- P12-S01-M01-T01 — Complete paperwork and record references in the merchant record.
- P12-S01-M01-T02 — Record agreement and DPA references in the merchant record
- P12-S01-M01-T03 — Confirm support terms per merchant
- P12-S01-M02-T01 — Run the onboarding checklist with each merchant.
- P12-S01-M02-T02 — Run the onboarding checklist with each merchant
- P12-S01-M02-T03 — Verify webhooks from the merchant side
- P12-S01-M03-T01 — Publish the support rota and response targets.
- P12-S01-M03-T02 — Publish the rota and response targets
- P12-S01-M03-T03 — Test the escalation path once

### P12-S02 — Baseline period

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P12-S02-M01 | Routing disabled | Traffic flows as the merchant already operates | T0+23w | Not Started |
| P12-S02-M02 | Metrics captured | Success, latency, cost, failures recorded daily | T0+26w | Not Started |
| P12-S02-M03 | Baseline frozen | Dataset signed off before any change | T0+26w+2d | Not Started |

- P12-S02-M01-T01 — Confirm configuration and record it.
- P12-S02-M01-T02 — Record the configuration snapshot
- P12-S02-M01-T03 — Confirm the disabled state with each merchant
- P12-S02-M02-T01 — Verify daily completeness against settlement files.
- P12-S02-M02-T02 — Verify completeness against settlement files
- P12-S02-M02-T03 — Backfill any missing day immediately
- P12-S02-M03-T01 — Sign the baseline pack with the merchant.
- P12-S02-M03-T02 — Sign the baseline pack with each merchant
- P12-S02-M03-T03 — Store it immutably

### P12-S03 — Measurement period

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P12-S03-M01 | Routing enabled | Only permitted providers offered; gate verified live | T0+27w | Not Started |
| P12-S03-M02 | Thirty days captured | No missing days per merchant | T0+30w | Not Started |
| P12-S03-M03 | Incidents managed | Every issue logged, owned and closed or explained | T0+30w | Not Started |
| P12-S03-M04 | Weekly reviews | Three reviews held with each merchant | T0+30w | Not Started |

- P12-S03-M01-T01 — Enable orchestration per merchant with a rollback switch.
- P12-S03-M01-T02 — Enable per merchant with a rollback switch
- P12-S03-M01-T03 — Verify the permission gate live
- P12-S03-M02-T01 — Run the completeness monitor daily.
- P12-S03-M02-T02 — Run the completeness monitor daily
- P12-S03-M02-T03 — Report any gap within one day
- P12-S03-M03-T01 — Maintain the incident log with severity and owner.
- P12-S03-M03-T02 — Log severity, owner and resolution
- P12-S03-M03-T03 — Review open incidents weekly
- P12-S03-M04-T01 — Record decisions and requests from each review.
- P12-S03-M04-T02 — Record decisions and requests per review
- P12-S03-M04-T03 — Close actions before the next review

### P12-S04 — Pilot reporting

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P12-S04-M01 | Metrics pack | Seven metrics, baseline versus measured, per merchant | T0+30w+2d | Not Started |
| P12-S04-M02 | Cost findings | At least one discrepancy found and explained | T0+30w+3d | Not Started |
| P12-S04-M03 | Go/no-go memo | Recommendation with evidence and open questions | T0+30w+4d | Not Started |

- P12-S04-M01-T01 — Produce the pack with confidence intervals, not just averages.
- P12-S04-M01-T02 — Report confidence intervals, not averages
- P12-S04-M01-T03 — Keep verified and identified separate
- P12-S04-M02-T01 — Write the discrepancy narrative end to end.
- P12-S04-M02-T02 — Write the discrepancy end to end
- P12-S04-M02-T03 — Quantify the recoverable amount
- P12-S04-M03-T01 — Circulate to approvers before the gate meeting.
- P12-S04-M03-T02 — Circulate to approvers before the gate meeting
- P12-S04-M03-T03 — Record the decision and its conditions

## 7–13. Cross-cutting work

**Frontend:** pilot dashboard (A7), feedback capture, defect fixes. **Backend:** instrumentation only; no new features. **Database:** `pilot_metric_daily` populated nightly. **Integration:** live-or-limited provider credentials subject to legal clearance. **Security:** production-like controls; incident process exercised. **Testing:** daily completeness, duplicate monitor, status-consistency monitor.

## 14. Deliverables

Onboarded merchants · frozen baseline pack · measurement dataset · incident log · pilot report · go/no-go memo.

## 15. Acceptance criteria

All seven metrics captured every day; zero duplicate charges; one cost discrepancy explained; merchants confirm the dashboard reflects reality.

## 16. Completion tracking

Planned T0+30w · Actual Pending · evidence: baseline signature, daily completeness report, pilot pack.

## 17. Risks and mitigation

| Risk | Mitigation |
|---|---|
| Merchant churns mid-pilot | Recruit a fourth as reserve from W20 |
| Routing produces no measurable gain | Report it as a finding; the cost product still stands |
| Volume too low for significance | Report confidence intervals; extend measurement if needed |

## 18. Completion and approval conditions

Four stages `Completed`; pilot report accepted by the founder and Head of Engineering; go/no-go recorded.

---

# P13 — Production Launch

| Tracking | Value |
|---|---|
| Phase ID | P13 |
| Planned window | W31–W34 · T0+30w → T0+34w |
| Planned completion | T0+34w |
| Actual start / completion | Pending / Pending |
| Status | Not Started · 0 % |
| Owner | Head of Engineering + Founder |
| Dependencies | P12 pilot report accepted; legal opinion on file; provider go-live approvals |
| Completion timestamp | Planned T0+34w · Actual Pending |

## 1. Overview and objective

Move from a working pilot to a reliable commercial service: production infrastructure, monitoring that actually fires, recovery that has been rehearsed, and onboarding one merchant at a time with a review gate between each.

## 2. Expected outcome

A live service with paying merchants, documented operations, and evidence that the controls work — not just that they exist.

## 3. Entry conditions

Pilot report approved; residual risks accepted in writing; legal and provider approvals on file; on-call rota staffed.

## 4. Stages

| Stage | Title | Window | Owner | Milestones |
|---|---|---|---|---|
| P13-S01 | Production readiness | W31 | DevOps | 4 |
| P13-S02 | Controls and assurance | W31–W32 | Head of Eng. | 4 |
| P13-S03 | Go-live and gradual onboarding | W32–W34 | Founder | 4 |
| P13-S04 | Post-launch review | W34 | Head of Eng. | 3 |

## 5. Stages, milestones and tasks

### P13-S01 — Production readiness

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P13-S01-M01 | Infrastructure provisioned | India region, isolated network, separate databases and secrets | T0+30w+2d | Not Started |
| P13-S01-M02 | Configuration parity | Production matches staging configuration, differences documented | T0+30w+3d | Not Started |
| P13-S01-M03 | Migration rehearsal | Production schema applied to a copy first, then for real | T0+30w+4d | Not Started |
| P13-S01-M04 | Smoke suite | Post-deploy checks pass from a clean environment | T0+30w+5d | Not Started |

- P13-S01-M01-T01 — Provision with infrastructure-as-code, no manual console steps.
- P13-S01-M01-T02 — Provision through infrastructure-as-code only
- P13-S01-M01-T03 — Record every resource in the inventory
- P13-S01-M02-T01 — Diff configuration and justify every difference.
- P13-S01-M02-T02 — Diff configuration and justify each difference
- P13-S01-M02-T03 — Test a rollback deployment
- P13-S01-M03-T01 — Rehearse on a production copy and record timings.
- P13-S01-M03-T02 — Rehearse on a production copy
- P13-S01-M03-T03 — Record timing and lock impact
- P13-S01-M04-T01 — Automate the smoke suite into the deploy pipeline.
- P13-S01-M04-T02 — Automate smoke checks into the deploy pipeline
- P13-S01-M04-T03 — Fail the deploy when smoke fails

### P13-S02 — Controls and assurance

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P13-S02-M01 | Monitoring and alerting | Success-rate, pending-age, settlement-gap and error-budget alerts fire on simulation | T0+31w | Not Started |
| P13-S02-M02 | Backup and DR | Restore drill passes in production with documented RTO/RPO | T0+31w+2d | Not Started |
| P13-S02-M03 | Operational procedures | Incident, change and status-page procedures signed | T0+31w+3d | Not Started |
| P13-S02-M04 | Security confirmation | Pen-test remediation verified; DPA and privacy documents published | T0+31w+4d | Not Started |

- P13-S02-M01-T01 — Inject a synthetic failure and confirm the alert reaches on-call.
- P13-S02-M01-T02 — Inject a synthetic failure for each alert
- P13-S02-M01-T03 — Confirm routing reaches on-call
- P13-S02-M02-T01 — Restore in production and compare checksums.
- P13-S02-M02-T02 — Restore in production and compare checksums
- P13-S02-M02-T03 — Publish RTO and RPO
- P13-S02-M03-T01 — Tabletop the top three incident scenarios.
- P13-S02-M03-T02 — Tabletop the top three incident scenarios
- P13-S02-M03-T03 — Publish the status page
- P13-S02-M04-T01 — Publish documents and confirm merchant-facing links.
- P13-S02-M04-T02 — Verify remediation of every finding
- P13-S02-M04-T03 — Publish privacy and DPA documents

### P13-S03 — Go-live and gradual onboarding

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P13-S03-M01 | Live credentials enabled | Production provider credentials active, permission records current | T0+32w | Not Started |
| P13-S03-M02 | First merchant live | Real traffic, monitored, no severity-1 incident for seven days | T0+32w+5d | Not Started |
| P13-S03-M03 | Gradual ramp | One merchant per week, each gated by a review | T0+34w | Not Started |
| P13-S03-M04 | Rollback proven | Canary rollback executed and timed | T0+34w | Not Started |

- P13-S03-M01-T01 — Switch credentials with a documented window and rollback.
- P13-S03-M01-T02 — Switch credentials inside a window with rollback ready
- P13-S03-M01-T03 — Update permission records to match
- P13-S03-M02-T01 — War-room the first 48 hours with named roles.
- P13-S03-M02-T02 — War-room the first 48 hours
- P13-S03-M02-T03 — Review logs and incidents daily
- P13-S03-M03-T01 — Hold the weekly gate review before each new merchant.
- P13-S03-M03-T02 — Gate each merchant on a review
- P13-S03-M03-T03 — Track incident rate per cohort
- P13-S03-M04-T01 — Execute rollback in production and record the time.
- P13-S03-M04-T02 — Execute and time the rollback
- P13-S03-M04-T03 — Record the procedure as proven

### P13-S04 — Post-launch review

| ID | Milestone | Acceptance criteria | Planned | Status |
|---|---|---|---|---|
| P13-S04-M01 | Launch metrics review | Volume, success, latency, cost and incidents reported | T0+34w+2d | Not Started |
| P13-S04-M02 | Lessons and corrections | Defects and process gaps logged with owners | T0+34w+3d | Not Started |
| P13-S04-M03 | Next-horizon plan | Mode B assessment, third provider, partial refunds prioritised | T0+34w+4d | Not Started |

- P13-S04-M01-T01 — Produce the launch report from real data.
- P13-S04-M01-T02 — Report volume, success, latency and cost
- P13-S04-M01-T03 — Compare launch results with the pilot
- P13-S04-M02-T01 — Update runbooks and this plan's change log.
- P13-S04-M02-T02 — Log defects and process gaps with owners
- P13-S04-M02-T03 — Update runbooks from the findings
- P13-S04-M03-T01 — Draft the post-launch roadmap for approval.
- P13-S04-M03-T02 — Draft the post-launch roadmap
- P13-S04-M03-T03 — Prioritise the Mode B assessment

## 7–13. Cross-cutting work

**Frontend:** legal and status pages, onboarding polish, production branding. **Backend:** production configuration, feature flags for ramp, tuned rate limits. **Database:** production migration, backup schedule, replica only if volume demands. **Integration:** live provider credentials and production webhook endpoints. **Security:** final remediation verification, published privacy documents, access review. **Testing:** smoke suite, canary, rollback rehearsal, DR restore.

## 14. Deliverables

Production environment · monitoring and alerts · DR evidence · operational procedures · live merchants · launch report · next-horizon plan.

## 15. Acceptance criteria

Alerts fire on simulation; restore passes in production; first three merchants complete a week without a severity-1 incident; rollback timed and documented; approvals on file.

## 16. Completion tracking

Planned T0+34w · Actual Pending · evidence: alert simulation log, restore report, merchant go-live records, launch report.

## 17. Risks and mitigation

| Risk | Mitigation |
|---|---|
| Launch pressure erodes the permission rule | Gate is technical; disabling it requires a Class 1 change |
| First merchant incident damages trust | War room, rollback proven, communication template ready |
| Cost of running production exceeds plan | Track infrastructure spend weekly from W31 |

## 18. Completion and approval conditions

Four stages `Completed`; three merchants live for one week each; founder, Head of Engineering and Compliance sign the launch closed.

---

# ANNEX A — Project tracking registers

The registers below are the management view. They are generated from the phase sections above and are the artefact updated at each weekly status meeting: only `Actual start`, `Actual completion`, `Status` and `%` change; identifiers never do.

## A.1 Phase-level tracking sheet

| Phase | Planned window | Planned completion | Actual start | Actual completion | Status | % | Owner |
|---|---|---|---|---|---|---|---|
| P01 | W01 | T0+1w | Pending | Pending | Not Started | 0 % | Head of Eng. |
| P02 | W02–W04 | T0+4w | Pending | Pending | Not Started | 0 % | Head of Eng. |
| P03 | W05–W07 | T0+7w | Pending | Pending | Not Started | 0 % | Backend lead |
| P04 | W08–W09 | T0+9w | Pending | Pending | Not Started | 0 % | Backend lead |
| P05 | W10–W11 | T0+11w | Pending | Pending | Not Started | 0 % | Frontend lead |
| P06 | W09–W11 | T0+11w | Pending | Pending | Not Started | 0 % | Frontend lead |
| P07 | W12–W14 | T0+14w | Pending | Pending | Not Started | 0 % | Head of Eng. |
| P08 | W15–W16 | T0+16w | Pending | Pending | Not Started | 0 % | Backend lead |
| P09 | W17–W18 | T0+18w | Pending | Pending | Not Started | 0 % | Frontend lead |
| P10 | W17–W19 | T0+19w | Pending | Pending | Not Started | 0 % | Backend lead |
| P11 | W20–W21 | T0+21w | Pending | Pending | Not Started | 0 % | QA / release |
| P12 | W22–W30 | T0+30w | Pending | Pending | Not Started | 0 % | Founder + Eng. |
| P13 | W31–W34 | T0+34w | Pending | Pending | Not Started | 0 % | Eng. + Founder |

## A.2 Stage register

| Stage | Title | Phase | Milestones | Tasks | Planned completion | Status |
|---|---|---|---|---|---|---|
| P01-S01 | Decisions and governance | P01 | 2 | 6 | T0+5d | Not Started |
| P01-S02 | Repository and standards | P01 | 2 | 6 | T0+4d | Not Started |
| P01-S03 | CI/CD and environments | P01 | 3 | 9 | T0+7d | Not Started |
| P01-S04 | External engagements | P01 | 2 | 6 | T0+5d | Not Started |
| P02-S01 | Backend foundation | P02 | 3 | 9 | T0+10d | Not Started |
| P02-S02 | Data model and migrations | P02 | 3 | 9 | T0+11d | Not Started |
| P02-S03 | Identity, access and tenancy | P02 | 4 | 12 | T0+17d | Not Started |
| P02-S04 | Merchant onboarding | P02 | 3 | 9 | T0+19d | Not Started |
| P02-S05 | Frontend shell | P02 | 3 | 9 | T0+19d | Not Started |
| P03-S01 | Contract and domain model | P03 | 3 | 9 | T0+9w | Not Started |
| P03-S02 | Engine client and idempotency | P03 | 4 | 12 | T0+10w | Not Started |
| P03-S03 | Webhooks and eventing | P03 | 3 | 9 | T0+11w | Not Started |
| P03-S04 | Test harness and concurrency | P03 | 3 | 9 | T0+12w | Not Started |
| P04-S01 | Provider validation | P04 | 3 | 9 | T0+8w+4d | Not Started |
| P04-S02 | Connector configuration | P04 | 3 | 9 | T0+8w+5d | Not Started |
| P04-S03 | Sandbox transaction and mapping | P04 | 3 | 9 | T0+9w+2d | Not Started |
| P04-S04 | Refunds and runbook | P04 | 3 | 9 | T0+9w+5d | Not Started |
| P05-S01 | States and design | P05 | 3 | 9 | T0+9w+5d | Not Started |
| P05-S02 | Payment initiation | P05 | 3 | 9 | T0+10w+3d | Not Started |
| P05-S03 | Truth states and recovery | P05 | 4 | 12 | T0+11w+2d | Not Started |
| P05-S04 | Quality and accessibility | P05 | 3 | 9 | T0+11w+4d | Not Started |
| P06-S01 | Design system and fixtures | P06 | 3 | 9 | T0+8w+5d | Not Started |
| P06-S02 | Core payment views | P06 | 4 | 12 | T0+10w+1d | Not Started |
| P06-S03 | Provider and account management | P06 | 4 | 12 | T0+11w | Not Started |
| P06-S04 | States, roles and export | P06 | 3 | 9 | T0+11w+3d | Not Started |
| P07-S01 | Second provider onboarding | P07 | 3 | 9 | T0+11w+5d | Not Started |
| P07-S02 | Permission registry and enforcement | P07 | 4 | 12 | T0+12w+4d | Not Started |
| P07-S03 | Eligibility and routing engine | P07 | 4 | 12 | T0+13w+3d | Not Started |
| P07-S04 | Decision ledger and explainability | P07 | 3 | 9 | T0+14w+1d | Not Started |
| P07-S05 | Failover and provider health | P07 | 3 | 9 | T0+14w+4d | Not Started |
| P08-S01 | Pending verification queue | P08 | 3 | 9 | T0+15w | Not Started |
| P08-S02 | Verification scheduler | P08 | 3 | 9 | T0+15w+3d | Not Started |
| P08-S03 | UTR review | P08 | 3 | 9 | T0+16w | Not Started |
| P08-S04 | Error taxonomy and console | P08 | 3 | 9 | T0+16w+4d | Not Started |
| P09-S01 | Merchant administration | P09 | 3 | 9 | T0+16w+4d | Not Started |
| P09-S02 | Permissions and health | P09 | 3 | 9 | T0+17w+1d | Not Started |
| P09-S03 | Investigation and support | P09 | 4 | 12 | T0+17w+5d | Not Started |
| P09-S04 | Audit and access hardening | P09 | 3 | 9 | T0+18w+2d | Not Started |
| P10-S01 | Ingestion and normalisation | P10 | 4 | 12 | T0+17w | Not Started |
| P10-S02 | Matching engine | P10 | 4 | 12 | T0+18w | Not Started |
| P10-S03 | Cost engine | P10 | 3 | 9 | T0+18w+3d | Not Started |
| P10-S04 | Reporting and value statement | P10 | 4 | 12 | T0+19w+2d | Not Started |
| P11-S01 | End-to-end coverage | P11 | 3 | 9 | T0+19w+4d | Not Started |
| P11-S02 | Failure and duplicate drills | P11 | 4 | 12 | T0+20w+2d | Not Started |
| P11-S03 | Security assessment | P11 | 4 | 12 | T0+21w | Not Started |
| P11-S04 | Performance and recovery | P11 | 3 | 9 | T0+21w+4d | Not Started |
| P12-S01 | Merchant onboarding | P12 | 3 | 9 | T0+22w+4d | Not Started |
| P12-S02 | Baseline period | P12 | 3 | 9 | T0+26w+2d | Not Started |
| P12-S03 | Measurement period | P12 | 4 | 12 | T0+30w | Not Started |
| P12-S04 | Pilot reporting | P12 | 3 | 9 | T0+30w+4d | Not Started |
| P13-S01 | Production readiness | P13 | 4 | 12 | T0+30w+5d | Not Started |
| P13-S02 | Controls and assurance | P13 | 4 | 12 | T0+31w+4d | Not Started |
| P13-S03 | Go-live and gradual onboarding | P13 | 4 | 12 | T0+34w | Not Started |
| P13-S04 | Post-launch review | P13 | 3 | 9 | T0+34w+4d | Not Started |

## A.3 Master milestone register

| Milestone | Title | Planned | Actual | Status |
|---|---|---|---|---|
| P01-S01-M01 | Architecture decisions ratified | T0+2d | Pending | Not Started |
| P01-S01-M02 | Delivery governance agreed | T0+5d | Pending | Not Started |
| P01-S02-M01 | Repositories created and protected | T0+3d | Pending | Not Started |
| P01-S02-M02 | Standards published | T0+4d | Pending | Not Started |
| P01-S03-M01 | Pipeline runs | T0+4d | Pending | Not Started |
| P01-S03-M02 | Fund-neutrality gate active | T0+5d | Pending | Not Started |
| P01-S03-M03 | Environment skeleton | T0+7d | Pending | Not Started |
| P01-S04-M01 | Sandbox access requested | T0+5d | Pending | Not Started |
| P01-S04-M02 | Legal brief issued | T0+5d | Pending | Not Started |
| P02-S01-M01 | Typed configuration | T0+8d | Pending | Not Started |
| P02-S01-M02 | Observability baseline | T0+10d | Pending | Not Started |
| P02-S01-M03 | Error taxonomy | T0+10d | Pending | Not Started |
| P02-S02-M01 | Core tables created | T0+9d | Pending | Not Started |
| P02-S02-M02 | Tenant-safe repository layer | T0+11d | Pending | Not Started |
| P02-S02-M03 | Audit integrity | T0+11d | Pending | Not Started |
| P02-S03-M01 | Authentication complete | T0+14d | Pending | Not Started |
| P02-S03-M02 | Authorisation complete | T0+16d | Pending | Not Started |
| P02-S03-M03 | Isolation proven | T0+17d | Pending | Not Started |
| P02-S03-M04 | Session security | T0+17d | Pending | Not Started |
| P02-S04-M01 | Merchant creation | T0+18d | Pending | Not Started |
| P02-S04-M02 | API key lifecycle | T0+19d | Pending | Not Started |
| P02-S04-M03 | Onboarding audited | T0+19d | Pending | Not Started |
| P02-S05-M01 | Shell navigable | T0+15d | Pending | Not Started |
| P02-S05-M02 | Auth screens | T0+17d | Pending | Not Started |
| P02-S05-M03 | Onboarding wizard | T0+19d | Pending | Not Started |
| P03-S01-M01 | OpenAPI published | T0+8w | Pending | Not Started |
| P03-S01-M02 | Canonical statuses agreed | T0+8w | Pending | Not Started |
| P03-S01-M03 | State machine implemented | T0+9w | Pending | Not Started |
| P03-S02-M01 | Typed engine client | T0+9w | Pending | Not Started |
| P03-S02-M02 | Idempotency store | T0+10w | Pending | Not Started |
| P03-S02-M03 | Conflict handling | T0+10w | Pending | Not Started |
| P03-S02-M04 | Status mapper | T0+10w | Pending | Not Started |
| P03-S03-M01 | Inbound webhook handling | T0+11w | Pending | Not Started |
| P03-S03-M02 | Out-of-order safety | T0+11w | Pending | Not Started |
| P03-S03-M03 | Event audit | T0+11w | Pending | Not Started |
| P03-S04-M01 | Fake provider | T0+12w | Pending | Not Started |
| P03-S04-M02 | Concurrency proven | T0+12w | Pending | Not Started |
| P03-S04-M03 | Unknown-state proven | T0+12w | Pending | Not Started |
| P04-S01-M01 | Capability matrix | T0+8w+1d | Pending | Not Started |
| P04-S01-M02 | Status and error inventory | T0+8w+3d | Pending | Not Started |
| P04-S01-M03 | Webhook specification | T0+8w+4d | Pending | Not Started |
| P04-S02-M01 | Engine account wired | T0+8w+3d | Pending | Not Started |
| P04-S02-M02 | Credential lifecycle | T0+8w+4d | Pending | Not Started |
| P04-S02-M03 | Configuration as code | T0+8w+5d | Pending | Not Started |
| P04-S03-M01 | First live sandbox payment | T0+9w | Pending | Not Started |
| P04-S03-M02 | Mapping verified | T0+9w+1d | Pending | Not Started |
| P04-S03-M03 | Regression fixtures | T0+9w+2d | Pending | Not Started |
| P04-S04-M01 | Full refund works | T0+9w+3d | Pending | Not Started |
| P04-S04-M02 | Edge cases captured | T0+9w+4d | Pending | Not Started |
| P04-S04-M03 | Runbook proven | T0+9w+5d | Pending | Not Started |
| P05-S01-M01 | State map approved | T0+9w+2d | Pending | Not Started |
| P05-S01-M02 | Components built | T0+9w+4d | Pending | Not Started |
| P05-S01-M03 | Mobile-first layout | T0+9w+5d | Pending | Not Started |
| P05-S02-M01 | Checkout session | T0+10w | Pending | Not Started |
| P05-S02-M02 | UPI handoff | T0+10w+2d | Pending | Not Started |
| P05-S02-M03 | Expiry behaviour | T0+10w+3d | Pending | Not Started |
| P05-S03-M01 | Polling and verifying | T0+10w+5d | Pending | Not Started |
| P05-S03-M02 | Unknown state | T0+11w | Pending | Not Started |
| P05-S03-M03 | Return URL guard | T0+11w+1d | Pending | Not Started |
| P05-S03-M04 | Failure and retry | T0+11w+2d | Pending | Not Started |
| P05-S04-M01 | Accessibility pass | T0+11w+3d | Pending | Not Started |
| P05-S04-M02 | Performance budget | T0+11w+3d | Pending | Not Started |
| P05-S04-M03 | Browser matrix | T0+11w+4d | Pending | Not Started |
| P06-S01-M01 | Component library | T0+8w+3d | Pending | Not Started |
| P06-S01-M02 | Fixture server | T0+8w+5d | Pending | Not Started |
| P06-S01-M03 | Navigation model | T0+8w+5d | Pending | Not Started |
| P06-S02-M01 | Overview (M1) | T0+9w+2d | Pending | Not Started |
| P06-S02-M02 | Payments list (M2) | T0+9w+5d | Pending | Not Started |
| P06-S02-M03 | Payment detail (M3) | T0+10w | Pending | Not Started |
| P06-S02-M04 | Verify action | T0+10w+1d | Pending | Not Started |
| P06-S03-M01 | Provider accounts (M7) | T0+10w+2d | Pending | Not Started |
| P06-S03-M02 | API keys and webhooks (M10) | T0+10w+4d | Pending | Not Started |
| P06-S03-M03 | Team and roles (M11) | T0+10w+5d | Pending | Not Started |
| P06-S03-M04 | Merchant audit view | T0+11w | Pending | Not Started |
| P06-S04-M01 | Empty and error states | T0+11w+1d | Pending | Not Started |
| P06-S04-M02 | Role matrix | T0+11w+2d | Pending | Not Started |
| P06-S04-M03 | Export fidelity | T0+11w+3d | Pending | Not Started |
| P07-S01-M01 | Provider added via runbook | T0+11w+3d | Pending | Not Started |
| P07-S01-M02 | Runbook updated | T0+11w+4d | Pending | Not Started |
| P07-S01-M03 | Parity verified | T0+11w+5d | Pending | Not Started |
| P07-S02-M01 | Registry implemented | T0+12w | Pending | Not Started |
| P07-S02-M02 | Gate enforced | T0+12w+2d | Pending | Not Started |
| P07-S02-M03 | Fail-closed proven | T0+12w+3d | Pending | Not Started |
| P07-S02-M04 | Evidence storage | T0+12w+4d | Pending | Not Started |
| P07-S03-M01 | Eligibility rules | T0+12w+5d | Pending | Not Started |
| P07-S03-M02 | Routing v1 | T0+13w | Pending | Not Started |
| P07-S03-M03 | Merchant preferences | T0+13w+2d | Pending | Not Started |
| P07-S03-M04 | Score transparency | T0+13w+3d | Pending | Not Started |
| P07-S04-M01 | Ledger written | T0+13w+4d | Pending | Not Started |
| P07-S04-M02 | Explanation UI | T0+14w | Pending | Not Started |
| P07-S04-M03 | Replay | T0+14w+1d | Pending | Not Started |
| P07-S05-M01 | Safe failover | T0+14w+2d | Pending | Not Started |
| P07-S05-M02 | Unknown never fails over | T0+14w+3d | Pending | Not Started |
| P07-S05-M03 | Health monitoring | T0+14w+4d | Pending | Not Started |
| P08-S01-M01 | Queue data model | T0+14w+3d | Pending | Not Started |
| P08-S01-M02 | Queue UI | T0+14w+5d | Pending | Not Started |
| P08-S01-M03 | Escalation view | T0+15w | Pending | Not Started |
| P08-S02-M01 | Backoff schedule | T0+15w | Pending | Not Started |
| P08-S02-M02 | Idempotent checks | T0+15w+2d | Pending | Not Started |
| P08-S02-M03 | Termination | T0+15w+3d | Pending | Not Started |
| P08-S03-M01 | Submission path | T0+15w+4d | Pending | Not Started |
| P08-S03-M02 | Review workflow | T0+15w+5d | Pending | Not Started |
| P08-S03-M03 | No false positives | T0+16w | Pending | Not Started |
| P08-S04-M01 | UPI error mapping | T0+16w+2d | Pending | Not Started |
| P08-S04-M02 | Customer-facing copy | T0+16w+3d | Pending | Not Started |
| P08-S04-M03 | Daily report | T0+16w+4d | Pending | Not Started |
| P09-S01-M01 | Merchant list and detail (A1) | T0+16w+2d | Pending | Not Started |
| P09-S01-M02 | Lifecycle actions | T0+16w+3d | Pending | Not Started |
| P09-S01-M03 | Onboarding assistance | T0+16w+4d | Pending | Not Started |
| P09-S02-M01 | Permission UI complete (A2) | T0+16w+5d | Pending | Not Started |
| P09-S02-M02 | Connector health (A3) | T0+17w | Pending | Not Started |
| P09-S02-M03 | Expiry alerting | T0+17w+1d | Pending | Not Started |
| P09-S03-M01 | Decision replay (A4) | T0+17w+2d | Pending | Not Started |
| P09-S03-M02 | Settlement exceptions (A5) | T0+17w+3d | Pending | Not Started |
| P09-S03-M03 | Support actions | T0+17w+4d | Pending | Not Started |
| P09-S03-M04 | Safe-by-design | T0+17w+5d | Pending | Not Started |
| P09-S04-M01 | Audit search (A8) | T0+18w | Pending | Not Started |
| P09-S04-M02 | Admin session policy | T0+18w+1d | Pending | Not Started |
| P09-S04-M03 | No impersonation | T0+18w+2d | Pending | Not Started |
| P10-S01-M01 | File parsers | T0+16w+3d | Pending | Not Started |
| P10-S01-M02 | API ingestion | T0+16w+4d | Pending | Not Started |
| P10-S01-M03 | Mapping UI | T0+16w+5d | Pending | Not Started |
| P10-S01-M04 | Idempotent ingest | T0+17w | Pending | Not Started |
| P10-S02-M01 | Layer A matching | T0+17w+2d | Pending | Not Started |
| P10-S02-M02 | Confidence rule | T0+17w+3d | Pending | Not Started |
| P10-S02-M03 | Exception taxonomy | T0+17w+4d | Pending | Not Started |
| P10-S02-M04 | Threshold achieved | T0+18w | Pending | Not Started |
| P10-S03-M01 | Fee and tax decomposition | T0+18w+1d | Pending | Not Started |
| P10-S03-M02 | Attribution | T0+18w+2d | Pending | Not Started |
| P10-S03-M03 | Tolerance | T0+18w+3d | Pending | Not Started |
| P10-S04-M01 | Settlements view (M5) | T0+18w+4d | Pending | Not Started |
| P10-S04-M02 | Cost view (M6) | T0+19w | Pending | Not Started |
| P10-S04-M03 | Value statement | T0+19w+1d | Pending | Not Started |
| P10-S04-M04 | Exports | T0+19w+2d | Pending | Not Started |
| P11-S01-M01 | Full journey suite | T0+19w+2d | Pending | Not Started |
| P11-S01-M02 | UPI paths | T0+19w+3d | Pending | Not Started |
| P11-S01-M03 | Dashboard journeys | T0+19w+4d | Pending | Not Started |
| P11-S02-M01 | Fault injection | T0+19w+5d | Pending | Not Started |
| P11-S02-M02 | Duplicate drill | T0+20w | Pending | Not Started |
| P11-S02-M03 | Webhook reliability | T0+20w+1d | Pending | Not Started |
| P11-S02-M04 | Truth drill | T0+20w+2d | Pending | Not Started |
| P11-S03-M01 | Isolation and access | T0+20w+3d | Pending | Not Started |
| P11-S03-M02 | Secret hygiene | T0+20w+4d | Pending | Not Started |
| P11-S03-M03 | Dependency and config review | T0+20w+5d | Pending | Not Started |
| P11-S03-M04 | External penetration test | T0+21w | Pending | Not Started |
| P11-S04-M01 | Load test | T0+21w+2d | Pending | Not Started |
| P11-S04-M02 | Restore drill | T0+21w+3d | Pending | Not Started |
| P11-S04-M03 | Runbook rehearsal | T0+21w+4d | Pending | Not Started |
| P12-S01-M01 | Three merchants signed | T0+22w | Pending | Not Started |
| P12-S01-M02 | Technical onboarding | T0+22w+3d | Pending | Not Started |
| P12-S01-M03 | Support channel live | T0+22w+4d | Pending | Not Started |
| P12-S02-M01 | Routing disabled | T0+23w | Pending | Not Started |
| P12-S02-M02 | Metrics captured | T0+26w | Pending | Not Started |
| P12-S02-M03 | Baseline frozen | T0+26w+2d | Pending | Not Started |
| P12-S03-M01 | Routing enabled | T0+27w | Pending | Not Started |
| P12-S03-M02 | Thirty days captured | T0+30w | Pending | Not Started |
| P12-S03-M03 | Incidents managed | T0+30w | Pending | Not Started |
| P12-S03-M04 | Weekly reviews | T0+30w | Pending | Not Started |
| P12-S04-M01 | Metrics pack | T0+30w+2d | Pending | Not Started |
| P12-S04-M02 | Cost findings | T0+30w+3d | Pending | Not Started |
| P12-S04-M03 | Go/no-go memo | T0+30w+4d | Pending | Not Started |
| P13-S01-M01 | Infrastructure provisioned | T0+30w+2d | Pending | Not Started |
| P13-S01-M02 | Configuration parity | T0+30w+3d | Pending | Not Started |
| P13-S01-M03 | Migration rehearsal | T0+30w+4d | Pending | Not Started |
| P13-S01-M04 | Smoke suite | T0+30w+5d | Pending | Not Started |
| P13-S02-M01 | Monitoring and alerting | T0+31w | Pending | Not Started |
| P13-S02-M02 | Backup and DR | T0+31w+2d | Pending | Not Started |
| P13-S02-M03 | Operational procedures | T0+31w+3d | Pending | Not Started |
| P13-S02-M04 | Security confirmation | T0+31w+4d | Pending | Not Started |
| P13-S03-M01 | Live credentials enabled | T0+32w | Pending | Not Started |
| P13-S03-M02 | First merchant live | T0+32w+5d | Pending | Not Started |
| P13-S03-M03 | Gradual ramp | T0+34w | Pending | Not Started |
| P13-S03-M04 | Rollback proven | T0+34w | Pending | Not Started |
| P13-S04-M01 | Launch metrics review | T0+34w+2d | Pending | Not Started |
| P13-S04-M02 | Lessons and corrections | T0+34w+3d | Pending | Not Started |
| P13-S04-M03 | Next-horizon plan | T0+34w+4d | Pending | Not Started |

## A.4 Workload summary

| Phase | Title | Stages | Milestones | Tasks |
|---|---|---|---|---|
| P01 | Project Preparation | 4 | 9 | 27 |
| P02 | Foundation and Architecture | 5 | 16 | 48 |
| P03 | Payment Core and Unified API | 4 | 13 | 39 |
| P04 | First Provider Integration | 4 | 12 | 36 |
| P05 | Customer Checkout | 4 | 13 | 39 |
| P06 | Merchant Dashboard | 4 | 14 | 42 |
| P07 | Second Provider, Permission Gate and Routing | 5 | 17 | 51 |
| P08 | UPI Operations | 4 | 12 | 36 |
| P09 | Internal Admin Dashboard | 4 | 13 | 39 |
| P10 | Reconciliation and Cost Intelligence | 4 | 15 | 45 |
| P11 | Security and System Testing | 4 | 14 | 42 |
| P12 | Merchant Pilot | 4 | 13 | 39 |
| P13 | Production Launch | 4 | 15 | 45 |
| **Total** | | **54** | **176** | **528** |

---

# ANNEX B — Critical dependencies

| Dependency | Depends on | Why it is critical | Consequence if late |
|---|---|---|---|
| P06 dashboard | P02, P03 fixtures | Screens need a stable contract | Frontend idle or rework |
| P05 checkout | P04 provider | No real payment without a connector | Customer journey slips |
| P07 routing | P04 runbook, P06 detail | Needs two providers and a place to explain | Orchestration story unproven |
| P08 UPI ops | P05, P07 | Pending states only exist once real UPI runs | Support burden in pilot |
| P10 reconciliation | P04, P07 data, report access | Needs payment ids and settlement files | Cost claims unsupported |
| P11 hardening | P06–P10 | Tests need the finished surface | Pilot starts without evidence |
| P12 pilot | P11 + three merchants | Needs a stable release and signed merchants | No evidence, no launch |
| P13 launch | Pilot report, legal opinion, provider approvals | Commercial and regulatory gates | Cannot onboard paying merchants |

**External dependencies (cannot be engineered around):** written provider permission · PG/PA legal opinion · settlement report access at the agreed plan tier · three signed pilot merchants · penetration test booking.

---

# ANNEX C — Parallel development opportunities

| Parallel pair | Window | Precondition | Risk if unmanaged |
|---|---|---|---|
| P06 dashboard ∥ P04 provider work | W09–W11 | Fixtures frozen at W09 | Contract drift between UI and API |
| P09 admin ∥ P08 UPI operations | W17–W18 | Shared component library agreed | Duplicate components |
| P10 reconciliation ∥ P09 admin | W17–W19 | Payment ids stable | Matching built on unstable keys |
| Security test authoring ∥ P07–P09 | W12–W19 | Test plan approved | Tests arrive too late to influence design |
| Provider/Business conversations ∥ all engineering | W01–W34 | Founder time protected | Sandbox access arrives after code is ready |

**Never parallelise:** routing before two providers exist; reconciliation before settlement files exist; pilot before hardening; merchant-facing launch before the legal opinion.

---

# ANNEX D — Consolidated risk register

| ID | Risk | P | I | Mitigation | Owner | Trigger |
|---|---|---|---|---|---|---|
| R01 | Provider permission refused | H | H | Start in W01; design survives single provider | Founder | No written intent by W10 |
| R02 | Adverse legal opinion | M | H | Commission W01; remain fund-neutral by construction | Compliance | Opinion by W06 |
| R03 | Connector gaps for UPI edge cases | M | M | Validate in P04; extend only with evidence | Backend lead | >3 unmapped statuses |
| R04 | Settlement access limited by plan tier | M | M | File-first ingest; manual upload path | Founder | No report by W12 |
| R05 | Pilot merchants not recruited | M | H | Recruit during P07–P09; keep a reserve | Founder | <3 signed by W18 |
| R06 | Duplicate charge in production | L | H | Idempotency, unknown-state rule, drills | Head of Eng. | Any duplicate in staging |
| R07 | Upstream engine change breaks integration | M | M | Pinned version, contract tests | DevOps | Failing contract test |
| R08 | Environment memory pressure | M | L | Isolated compose projects | DevOps | Docker VM >85 % |
| R09 | Scope creep during hardening | M | M | Change control; feature freeze | Head of Eng. | Class 1 request after W20 |
| R10 | Key person dependency | M | M | Documentation, paired ownership per module | Head of Eng. | Single-owner module |

---

# ANNEX E — Progress reporting

Weekly, every Friday, one page per phase in flight:

1. Milestones due this week: planned vs actual.
2. Milestones completed, with evidence links.
3. Blockers with owner and age.
4. Completion % (milestone-weighted) against plan.
5. Risks changed since last week.
6. Decisions needed from management.

Monthly, management receives: the phase tracking sheet (A.1), schedule variance in weeks, and any Class 1 change requests.

**Completion timestamp discipline.** Three dates exist for every milestone and they are never conflated: *planned completion* (baseline), *actual completion* (work finished), and *accepted* (evidence reviewed). The register records planned and accepted; a milestone that is finished but unverified stays `In Progress` at 90 %.

---

# ANNEX F — Approval

| Role | Name | Decision | Date |
|---|---|---|---|
| Founder / CEO | | Approve / Approve with changes / Reject | Pending |
| Head of Engineering | | Approve / Approve with changes / Reject | Pending |
| Head of Compliance | | Approve / Approve with changes / Reject | Pending |

Approval of this document authorises P01 only. Each subsequent phase starts on the explicit gate decision of the previous phase, recorded in the change log.

## Change log

| Version | Date | Change | Approver |
|---|---|---|---|
| 2.0 | 2026-12-02 | Restructured to Phase → Stage → Milestone → Task with tracking fields | Pending |
| 1.0 | 2026-12-02 | First phase-wise development plan issued | Pending |
