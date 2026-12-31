# ADR-006 · Hyperswitch runs unmodified, pinned, with contract tests

**Status:** Proposed · 2026-12-03 · **Deciders:** Head of Engineering

## Context

A fork gives control and costs a permanent merge. The engine moves fast — hotfix tags inside the current release line, commits within the last ten days of inspection. Our integration surface is a handful of endpoints; most of our product lives outside the engine.

## Decision

Consume upstream images, pinned by digest in every environment. Contract tests run against the pinned version in CI and fail the build if a response shape changes. Upgrades are deliberate: bump the digest, run contracts, run the payment suites, promote. No local patches in v1.

## Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Fork now | Merge debt before the first customer |
| Track `latest` | Silent breakage in production |
| Reimplement the engine API surface | Years of work to reach parity |

## Consequences

- Positive: upgrades are routine and bounded.
- Positive: the team's Rust knowledge stays optional.
- Negative: a needed behaviour that the engine lacks must be achieved outside it, or by upstream contribution.
- Negative: contract tests become a single point of discipline; if they rot, the pin becomes stale.

## Reopening condition

A required hook genuinely absent from the engine — evidenced by a failed P6 task, not by preference — reopens this ADR with a scoped patch set and an exit plan.
