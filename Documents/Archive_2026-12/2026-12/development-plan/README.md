# DEVELOPMENT PLAN — README

**Project:** India-First Payment Platform (orchestration layer)
**Document set version:** 1.0 · 2026-12-03
**Status:** planning only — no code, repository, database or infrastructure change has been made

## What this directory is

The complete, self-contained development plan for the platform, written as a set of documents an engineering team can work from: a charter, requirements, architecture, a repository assessment of the two foundations we are building on, architecture decisions, thirteen phase plans, and the tracking documents that sit across them.

## How to read it

1. Start with `00_MASTER_DEVELOPMENT_ROADMAP.md` — the whole plan in six pages.
2. Read `01_PROJECT_CHARTER.md` for what is being built and what is explicitly excluded.
3. `04_REPOSITORY_ASSESSMENT/` establishes what we can reuse, adapt, build or reject. Nothing in later documents assumes a feature exists because a repository mentions it.
4. `05_ARCHITECTURE_DECISIONS/` holds the decisions that are expensive to reverse. Read them before arguing about implementation.
5. `06_PHASES/` is the execution sequence. Each file is standalone and follows the same twenty-one sections.
6. `07`–`10` are the cross-cutting registers: risk, dependencies and milestones, testing, open questions.

## Evidence convention

Every material claim carries one of four labels:

| Label | Meaning |
|---|---|
| **VERIFIED** | Observed directly in the repository or a primary source, with the observation recorded |
| **ASSUMPTION** | Reasoned but unconfirmed; a phase task exists to confirm it |
| **RECOMMENDATION** | A judgement call by the author, requiring approval |
| **OPEN** | Unresolved, blocking a decision or a gate |

Anything unlabelled is narrative, not evidence.

## What is deliberately not here

No code, no prompts, no vendor pricing, no implementation instructions that would presume approval. Phase 0 and Phase 1 are separate by design: direction is agreed before technology is judged, and technology is judged before requirements are finalised.

## Change control

This plan changes by version, not by edit. A change is recorded in `10_OPEN_QUESTIONS_AND_DECISIONS.md` with its class (scope, schedule, technical, editorial) and approver. Identifiers (`P05-T03`, `ADR-004`) are permanent and never reused.
