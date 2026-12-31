# DEVELOPMENT PLAN v2.0 — README

**Project:** India-First Payment Platform (merchant-side orchestration, reconciliation, cost intelligence)
**Version:** 2.0 · 2026-12-03 · **Status:** for approval — planning only
**Supersedes:** Implementation Plan v1.0 (33-page PDF) and the v1.0 document set.

## What this is

The complete, self-contained development plan: charter, requirements, architecture, a documented assessment of the two repositories we build on, eight architecture decisions, thirteen phase plans, and five cross-cutting registers. An engineering team can work from it; a board can approve from it.

## Reading order

1. `00_MASTER_DEVELOPMENT_ROADMAP.md` — the plan in six pages, including what changed from v1.0.
2. `01_PROJECT_CHARTER.md` — what is built, what is refused, who decides.
3. `04_REPOSITORY_ASSESSMENT/` — the evidence. Nothing later assumes a feature exists because a repository mentions it.
4. `05_ARCHITECTURE_DECISIONS/` — the eight choices that are expensive to reverse.
5. `06_PHASES/` — execution. Each file has the same twenty-two sections.
6. `07`–`11` — risk, dependencies, testing, open questions, technical designs.

## Evidence convention

| Label | Meaning |
|---|---|
| **VERIFIED** | Observed in the repository or a primary source, with the observation recorded |
| **ASSUMPTION** | Reasoned but unconfirmed; a phase task exists to confirm it |
| **RECOMMENDATION** | A judgement call requiring approval |
| **OPEN** | Unresolved, blocking a decision or a gate |

## What this plan does not contain

No code, no prompts, no vendor pricing. Phase 0 and Phase 1 are deliberately separate: direction is agreed before technology is judged, and technology is judged before requirements are frozen.

## Change control

The plan changes by version, not by edit. A change is recorded in `10_OPEN_QUESTIONS_AND_DECISIONS.md` with its class (scope, schedule, technical, editorial) and approver. Identifiers (`P05-T03`, `ADR-004`, `M7`) are permanent and never reused.
