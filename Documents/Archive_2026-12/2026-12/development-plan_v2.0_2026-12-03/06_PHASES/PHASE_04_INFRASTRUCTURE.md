# PHASE 04 · DEVELOPMENT ENVIRONMENT AND INFRASTRUCTURE FOUNDATION

| | |
|---|---|
| **Duration** | 2 weeks · W06–W08 |
| **Owner** | DevOps (0.5) with Head of Engineering |
| **Gate** | M4 — clean machine to running stack; gates enforced |
| **Status** | Not started · Actual completion: pending |

## 1 · Objective
Make the environment boring: reproducible stacks, a pipeline that catches mistakes, secrets that never touch a repository, and an engine bring-up procedure that does not fail on a fresh machine.

## 2 · Business outcome
New engineers contribute in a day rather than a fortnight; a broken build cannot reach a merchant.

## 3 · Technical outcome
Two compose projects, three environments, a pipeline with six checks, KMS-backed secrets, service identity (mTLS), and a rehearsed restore.

## 4 · Scope
Local, staging and production topology; containers; CI/CD; migration discipline; secret management; logging, metrics, tracing baseline; backup and restore; service authentication.

## 5 · Exclusions
Application features; production credentials; penetration testing (P11).

## 6 · Prerequisites
P2 contracts sufficient to name the services; ADR-006 (pinning) and ADR-007 (service auth).

## 7 · Dependencies
P1 for observed engine behaviour; P2 for module boundaries.

## 8 · Repositories and modules
New: `platform-api`, `platform-web`, `platform-infra`. Engine consumed as a pinned image.

## 9 · Frontend tasks
App shell builds and deploys; a preview environment per pull request; static asset hosting.

## 10 · Backend tasks
Service container, health endpoints, migration runner, worker container, queue wiring, mTLS client and server configuration.

## 11 · Database tasks
Migration framework with forward-only rule; seed scripts; clean rebuild verified; backup schedule defined.

## 12 · Integration tasks
Engine bring-up automation: seed the `payment_callback` row, invalidate the engine config cache, gate the platform on engine health.

## 13 · Security tasks
Secret manager integration; no secrets in images or logs; least-privilege CI tokens; per-environment certificates; dependency and image scanning.

## 14 · Testing and QA
The pipeline proves itself: a forbidden payout route fails the build; a broken migration fails; a failing test blocks merge; an expired certificate fails the deploy.

## 15 · Tools and technologies
Docker Compose, GitHub Actions, Postgres, Redis, KMS, Prometheus/Grafana, Loki, Sentry, Trivy.

## 16 · Step-by-step activities
1. Create repositories, protect `main`, add templates (P4-T01).
2. Write both compose files with separate networks and resource limits (P4-T02).
3. Automate engine bring-up with seed, cache invalidation and health gate (P4-T03).
4. Build CI with six checks and the fund-neutrality gate (P4-T04).
5. Prove each gate with a deliberately failing fixture (P4-T05).
6. Wire KMS secrets and service certificates (P4-T06).
7. Add structured logs with trace ids, metrics endpoint and one dashboard (P4-T07).
8. Rehearse backup and restore into a clean environment (P4-T08).
9. Write the runbook; have a second engineer follow it (P4-T09).

## 17 · Deliverables
Environment architecture · docker and setup documentation · CI/CD plan · deployment plan · monitoring plan · backup and recovery plan · runbook.

## 18 · Acceptance criteria
One command brings the stack up from a clean checkout; every gate has a proving fixture; no secret in any repository or image; restore verified by checksum; a second person completes the runbook unaided.

## 19 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Engine config gate breaks fresh environments | Automated seed plus cache invalidation, proven in CI |
| Two stacks exhaust the developer machine | Resource limits, optional profiles, documented minimums |
| Pipeline slow enough to be bypassed | Aggressive caching; target under ten minutes warm |

## 20 · Responsible roles
DevOps (responsible) · Head of Engineering (accountable) · backend (consulted).

## 21 · Estimated duration
10 working days.

## 22 · Completion and approval gate
**M4** — technical authority runs the runbook on an untouched machine and reaches a healthy stack.

## Task breakdown

| ID | Task | Module / repo | Pri | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|---|
| P4-T01 | Repositories, protection, templates | platform-infra | Critical | — | DevOps | 1 | Direct pushes rejected; PR template present |
| P4-T02 | Compose topology | platform-infra | Critical | T01 | DevOps | 1.5 | Two projects start independently, isolated networks |
| P4-T03 | Engine bring-up automation | engine_client / infra | Critical | T02 | Backend | 1.5 | Fresh environment reaches healthy engine, no manual steps |
| P4-T04 | CI pipeline and gates | platform-infra | Critical | T01 | DevOps | 2 | Six checks + fund-neutrality gate, <10 min warm |
| P4-T05 | Gate proving fixtures | platform-infra | Critical | T04 | DevOps | 1 | Each gate demonstrably blocks a merge |
| P4-T06 | Secrets and service certificates | platform-infra | Critical | T02 | DevOps | 1 | KMS only; mTLS verified both directions |
| P4-T07 | Observability baseline | platform-api | High | T02 | DevOps | 1 | Trace id propagated; metrics and dashboard live |
| P4-T08 | Backup and restore drill | platform-infra | High | T02 | DevOps | 1 | Restore verified by row count and checksum |
| P4-T09 | Runbook and second-person test | docs | Critical | T01–T08 | Lead | 1 | Second engineer reaches a running stack unaided |
