# ADR-006 · Hyperswitch runs unmodified, pinned and contract-tested

**Status:** Proposed · 2026-12-03

## Context
A fork gives control and costs a permanent merge. The engine moves quickly — hotfix tags inside the current release line, commits within days of inspection. Our integration surface is a handful of endpoints; most of the product lives outside the engine.

## Decision
Consume upstream images pinned by digest in every environment. Contract tests run against the pinned version in CI and fail the build on a response-shape change. Upgrades are deliberate: bump digest → contracts → payment suites → staging → production. No local patches in v1.

## Alternatives rejected
| Alternative | Why |
|---|---|
| Fork now | Merge debt before the first customer |
| Track `latest` | Silent breakage in production |
| Reimplement the API surface | Years to parity |

## Consequences
Positive: upgrades are routine and bounded; the team's Rust knowledge stays optional.
Negative: a behaviour the engine lacks must be achieved outside it or contributed upstream; contract tests become a discipline — if they rot, the pin goes stale.

## Reopening condition
A required hook genuinely absent from the engine, evidenced by a failed P6 task rather than preference, reopens this with a scoped patch set and an exit plan.
