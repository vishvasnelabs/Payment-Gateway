# PHASE 01 · REPOSITORY ASSESSMENT AND TECHNICAL DISCOVERY

| | |
|---|---|
| **Duration** | 1.5 weeks · W02–W03 |
| **Owner** | Head of Engineering |
| **Gate** | Reuse / adapt / build / reject decided per capability, with evidence |
| **Status** | Not started · Actual completion: pending |

## 1 · Phase objective
Establish the technical truth about the two foundations before any requirement is fixed. Separate what the repositories actually do from what their documentation claims.

## 2 · Business outcome
No month is spent rebuilding a connector that exists, and no launch depends on a scraper that should not exist.

## 3 · Technical outcome
A per-capability verdict with evidence, a dependency and licence position, and a recommended integration architecture.

## 4 · Scope and exclusions
In scope: code inspection, runtime verification, licence and maintenance review, integration options, gap analysis. Excluded: modifying either repository, writing our code, deciding requirements.

## 5 · Prerequisites
Phase 0 charter signed; both repositories available locally; a disposable environment for running them.

## 6 · Dependencies on earlier phases
P0 for scope boundaries — without them the assessment expands indefinitely.

## 7 · Repositories and modules involved
`hyperswitch` (all crates, particularly `router`, `hyperswitch_connectors`, `euclid`); `upi-gateway` (models, services, verifiers, routes); our own project directory (documents only).

## 8 · Frontend tasks
Run the engine's control centre and the UPI Gateway UI once, to judge what they are, not what they claim.

## 9 · Backend tasks
Boot both stacks; exercise one payment path in each; capture configuration gates and failure modes.

## 10 · Database tasks
Inspect schemas read-only: table counts, tenancy columns, migration behaviour. No migrations applied to any shared database.

## 11 · Integration tasks
Test one engine API call and one UPI Gateway API call end to end in sandbox, to confirm the contract shape.

## 12 · Security tasks
Identify secrets handling, default credentials, admin surfaces, unofficial integrations, and anything in the money path that is not signed.

## 13 · Testing and QA tasks
Assess test coverage by observation (counts, categories, what is covered), not by trusting a badge.

## 14 · Tools and technologies
Docker, git, grep-based static inspection, a scratch database, read-only access to logs.

## 15 · Step-by-step implementation activities
1. Record versions, licences, last commit dates (P1-T01).
2. Map service boundaries and crates; identify the engine API surface (P1-T02).
3. Enumerate connectors and sample three for depth (P1-T03).
4. Run the engine stack; note startup gates and caching behaviour (P1-T04).
5. Run the UPI Gateway; execute one order and one verification (P1-T05).
6. Inspect schemas for tenancy and ownership (P1-T06).
7. Classify every capability: reuse, adapt, build, reject (P1-T07).
8. Compare integration options A/B/C on nine criteria (P1-T08).
9. Write the gap list with effort shape per gap (P1-T09).

## 16 · Expected deliverables
Hyperswitch assessment · UPI Gateway assessment · our platform assessment · feature reusability matrix · dependency and security assessment · integration feasibility report · gap analysis · repository risk register.

## 17 · Acceptance criteria
Every row in the reusability matrix has a verdict, an evidence line and a phase; no capability is marked reusable without an observation; the unofficial verifier is explicitly rejected with reasoning.

## 18 · Risks and mitigations
| Risk | Mitigation |
|---|---|
| Assessment expands into prototyping | Time-box to 7 working days; anything deeper becomes a P6/P7 task |
| A convenient feature turns out unusable | The matrix forces the verdict before requirements are written |
| Two stacks tempt a merge | Options are scored; the merge is rejected on staffing grounds |

## 19 · Responsible roles
Head of Engineering (accountable) · one backend engineer (responsible) · founder (informed).

## 20 · Estimated duration
7 working days. Assumes both repositories are already local and runnable.

## 21 · Completion and approval gate
Technical authority signs the matrix and the recommended architecture. Requirements work (P2) may start only after this gate, because every requirement depends on what is actually available.

## Task breakdown

| ID | Task | Priority | Deps | Role | Days | Output / acceptance |
|---|---|---|---|---|---|---|
| P1-T01 | Record versions, licences, maintenance | Critical | — | Backend | 0.5 | Table of tag, commit, licence, cadence per repo |
| P1-T02 | Map engine crates and API surface | Critical | T01 | Backend | 1 | Component map naming what each crate does for us |
| P1-T03 | Connector inventory and depth sample | Critical | T02 | Backend | 1 | 332 confirmed; three connectors assessed for UPI depth |
| P1-T04 | Boot engine, capture startup gates | Critical | T02 | Backend | 1 | Documented config gate and cache behaviour, reproducible |
| P1-T05 | Boot UPI Gateway, run one flow | High | T01 | Backend | 1 | Order created and verified; behaviour recorded |
| P1-T06 | Schema and tenancy inspection | Critical | T04, T05 | Backend | 0.5 | Table counts; tenancy columns present or absent |
| P1-T07 | Capability verdicts | Critical | T03–T06 | Lead | 1.5 | Matrix with reuse/adapt/build/reject and evidence |
| P1-T08 | Integration option comparison | Critical | T07 | Lead | 1 | A/B/C scored on nine criteria; recommendation written |
| P1-T09 | Gap and effort shape | High | T07 | Lead | 0.5 | Gap list mapped to later phases |
