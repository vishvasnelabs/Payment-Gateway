# PHASE 01 · EXISTING REPOSITORY ASSESSMENT AND TECHNICAL DISCOVERY

| | |
|---|---|
| **Duration** | 2 weeks · W02–W03 |
| **Owner** | Head of Engineering |
| **Gate** | M1 — six-verdict matrix and integration option signed |
| **Status** | Not started · Actual completion: pending |

## 1 · Objective
Establish the technical truth about both foundations and about our own code before a single requirement is fixed. Separate what the repositories do from what their documentation claims, and record the observation behind every verdict.

## 2 · Business outcome
No month is spent rebuilding a connector that exists, and no launch depends on a scraper that should not exist.

## 3 · Technical outcome
Per-capability verdicts (reuse as-is, configure, extend, adapt/port, build, reject), a dependency and licence position, and a chosen integration option with its rejected alternatives.

## 4 · Scope
Code inspection, runtime verification, licence and maintenance review, connector sampling, tenancy inspection, integration options A/B/C, gap analysis, repository risk register.

## 5 · Exclusions
Modifying either repository; writing product code; fixing upstream defects; deciding requirements.

## 6 · Prerequisites
P0 charter; both repositories present locally; a disposable Docker environment; read-only database access.

## 7 · Dependencies
P0 — without a signed scope the assessment expands indefinitely.

## 8 · Repositories and modules
`hyperswitch` (`router`, `hyperswitch_connectors`, `euclid`, `storage_impl`, `diesel_models`, `payment_link`), `upi-gateway` (`app/Models`, `app/Services/Verifiers`, routes, migrations), and our project directory (documents only).

## 9 · Frontend tasks
Run the engine's control centre and the UPI Gateway UI once each, to judge what they are rather than what they claim.

## 10 · Backend tasks
Boot both stacks; exercise one payment path in each; capture configuration gates, negative caching and failure modes.

## 11 · Database tasks
Read-only schema inspection: table counts, tenancy columns, migration behaviour. No migration is applied to any shared database.

## 12 · Integration tasks
One API call to the engine and one to UPI Gateway in sandbox, to confirm contract shape and error format.

## 13 · Security tasks
Identify secret handling, default credentials, admin surfaces, official versus unofficial integrations, and anything in the money path that is not signed.

## 14 · Testing and QA
Assess test coverage by observation — counts, categories, what is genuinely covered — not by trusting a badge.

## 15 · Tools and technologies
Docker, git, static inspection (`grep`, `rg`), a scratch database, log reading.

## 16 · Step-by-step activities
1. Record versions, licences, last commits (P1-T01).
2. Map crate and service boundaries; identify the engine API surface (P1-T02).
3. Enumerate connectors; sample three for UPI depth (P1-T03).
4. Boot the engine; document the startup gate and cache behaviour (P1-T04).
5. Boot UPI Gateway; run one order and one verification (P1-T05).
6. Inspect schemas for tenancy and ownership (P1-T06).
7. Classify every capability with six verdicts (P1-T07).
8. Score options A/B/C on nine criteria (P1-T08).
9. Write the gap list with effort shape per gap (P1-T09).

## 17 · Deliverables
Hyperswitch assessment · UPI Gateway assessment · our platform assessment · feature reusability matrix · integration feasibility report · technical gap analysis · repository risk register · recommended integration architecture.

## 18 · Acceptance criteria
Every matrix row has a verdict, an evidence line and a phase; no capability is marked reusable without an observation; the unofficial verifier is explicitly rejected with reasoning; the chosen option names its rejected alternatives.

## 19 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Assessment drifts into prototyping | Time-boxed to ten working days; deeper work becomes a P6/P7 task |
| A convenient feature proves unusable | The matrix forces the verdict before requirements are written |
| Two stacks tempt a merge | Options are scored; merge rejected on staffing and tenancy grounds |

## 20 · Responsible roles
Head of Engineering (accountable) · one backend engineer (responsible) · founder (informed).

## 21 · Estimated duration
10 working days, assuming both repositories are already runnable locally.

## 22 · Completion and approval gate
**M1** — technical authority signs the matrix, the gap list and the chosen architecture. P2 may start only afterwards.

## Task breakdown

| ID | Task | Module / repo | Pri | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|---|
| P1-T01 | Record versions, licences, cadence | both repos | Critical | — | Backend | 0.5 | Tag, commit, licence, last-commit table |
| P1-T02 | Map crates and API surface | hyperswitch | Critical | T01 | Backend | 1 | Component map: what each crate does for us |
| P1-T03 | Connector inventory + depth sample | hyperswitch | Critical | T02 | Backend | 1 | 332 confirmed; three connectors assessed for UPI |
| P1-T04 | Boot engine, capture startup gates | hyperswitch/infra | Critical | T02 | Backend | 1 | Config gate and cache behaviour reproducible |
| P1-T05 | Boot UPI Gateway, run one flow | upi-gateway | High | T01 | Backend | 1 | Order created and verified; behaviour recorded |
| P1-T06 | Schema and tenancy inspection | both DBs | Critical | T04, T05 | Backend | 0.5 | Table counts; tenancy columns present or absent |
| P1-T07 | Six-verdict capability matrix | docs | Critical | T03–T06 | Lead | 2 | Every capability has verdict, evidence, phase |
| P1-T08 | Integration option comparison | docs | Critical | T07 | Lead | 1 | A/B/C scored on nine criteria; one recommended |
| P1-T09 | Gap list and effort shape | docs | High | T07 | Lead | 1 | Gaps mapped to phases with week estimates |
