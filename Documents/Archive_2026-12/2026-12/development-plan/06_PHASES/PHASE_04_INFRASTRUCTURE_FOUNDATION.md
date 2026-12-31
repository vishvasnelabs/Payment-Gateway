# PHASE 04 · DEVELOPMENT ENVIRONMENT AND INFRASTRUCTURE FOUNDATION

| | |
|---|---|
| **Duration** | 2 weeks · W06–W07 |
| **Owner** | DevOps (0.5) with Head of Engineering |
| **Gate** | Clean machine to running stack in one command; CI enforces the gates |
| **Status** | Not started · Actual completion: pending |

## 1 · Phase objective
Make the environment boring. Every later phase assumes a reproducible stack, a pipeline that catches mistakes, and secrets that never touch a repository.

## 2 · Business outcome
New engineers contribute in a day, not a fortnight; a broken build is caught before a merchant sees it.

## 3 · Technical outcome
Two compose projects, three environments, CI with six checks, secret management behind KMS, and a recovery procedure that has been rehearsed.

## 4 · Scope and exclusions
In scope: local/development/staging/production topology, containers, CI/CD, secrets, migrations discipline, logging and metrics baseline, backup. Excluded: application features, production credentials.

## 5 · Prerequisites
P2 contracts frozen enough to know the services; ADR-006 (pinning).

## 6 · Dependencies on earlier phases
P1 for the engine's operational behaviour; P2 for module boundaries.

## 7 · Repositories and modules involved
New repositories `platform-api`, `platform-web`, `platform-infra`. Engine consumed as a pinned image.

## 8 · Frontend tasks
App shell builds and deploys; preview environment per pull request; static asset hosting.

## 9 · Backend tasks
Service container, health endpoints, migration runner, worker container, queue wiring.

## 10 · Database tasks
Migration framework with forward-only rule; seed scripts; a clean rebuild verified.

## 11 · Integration tasks
Engine bring-up automation: seed the `payment_callback` configuration row, invalidate the engine's config cache, wait for health before starting the API.

## 12 · Security tasks
Secret manager integration; no secrets in images or logs; least-privilege CI tokens; signed commits; dependency scanning.

## 13 · Testing and QA tasks
Pipeline proves itself: a deliberately forbidden payout route must fail the build; a broken migration must fail; a failing test must block merge.

## 14 · Tools and technologies
Docker Compose, GitHub Actions, Postgres, Redis, KMS-backed secret store, Prometheus/Grafana, Loki, Sentry.

## 15 · Step-by-step implementation activities
1. Create the three repositories and protect `main` (P4-T01).
2. Write the compose files: engine stack and platform stack, separate networks (P4-T02).
3. Add the engine bring-up script with seed, cache invalidation and health gate (P4-T03).
4. Build CI: install, lint, typecheck, test, migration check, image build, and the fund-neutrality gate (P4-T04).
5. Prove each gate with a deliberately failing fixture (P4-T05).
6. Wire secrets from KMS into both stacks (P4-T06).
7. Add structured logging, metrics endpoint, and a first dashboard (P4-T07).
8. Rehearse a backup and restore into a clean environment (P4-T08).
9. Write the runbook and have someone else follow it (P4-T09).

## 16 · Expected deliverables
Environment architecture · docker and setup documentation · CI/CD plan · deployment plan · monitoring and logging plan · backup and recovery plan.

## 17 · Acceptance criteria
One command brings the stack up from a clean checkout; every pipeline gate has a proving fixture; no secret exists in a repository; restore completes and is verified; the runbook has been followed by a second person.

## 18 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Engine config gate breaks fresh environments | Automated seed plus cache invalidation, proven in CI |
| Two stacks exhaust the developer machine | Resource limits, documented minimums, optional profiles |
| Pipeline too slow to be respected | Cache aggressively; target under ten minutes |

## 19 · Responsible roles
DevOps (responsible) · Head of Engineering (accountable) · backend engineer (consulted).

## 20 · Estimated duration
10 working days.

## 21 · Completion and approval gate
Technical authority runs the runbook on a machine they have not touched and reaches a healthy stack.

## Task breakdown

| ID | Task | Priority | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|
| P4-T01 | Repositories, protection, templates | Critical | — | DevOps | 1 | Three repos; direct pushes rejected; PR template present |
| P4-T02 | Compose topology | Critical | T01 | DevOps | 1.5 | Two projects start independently with isolated networks |
| P4-T03 | Engine bring-up automation | Critical | T02 | Backend | 1.5 | Fresh environment reaches healthy engine without manual steps |
| P4-T04 | CI pipeline and gates | Critical | T01 | DevOps | 2 | Six checks plus fund-neutrality gate, under ten minutes warm |
| P4-T05 | Gate proving fixtures | Critical | T04 | DevOps | 1 | Each gate demonstrably blocks a merge |
| P4-T06 | Secret management | Critical | T02 | DevOps | 1 | Secrets from KMS only; scan finds none in repo or image |
| P4-T07 | Observability baseline | High | T02 | DevOps | 1 | Logs with trace id, metrics endpoint, one dashboard |
| P4-T08 | Backup and restore drill | High | T02 | DevOps | 1 | Restore verified by row count and checksum |
| P4-T09 | Runbook and second-person test | Critical | T01–T08 | Lead | 1 | A second engineer reaches a running stack unaided |
