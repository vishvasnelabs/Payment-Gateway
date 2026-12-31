# ADR-001 · Hyperswitch is the payment engine; our platform is the product

**Status:** Proposed · 2026-12-03 · **Deciders:** Founder, Head of Engineering

## Context

Hyperswitch supplies 332 connector integrations, a payment and refund state machine, routing rules and signed webhook delivery, under Apache 2.0, actively maintained (release `2026.11.11.1-hotfix12`). Building equivalents is four to six months of undifferentiated work with a worse outcome. Our differentiation is not connectors; it is permission, explainability, UPI operations and cost truth.

## Decision

Hyperswitch runs unmodified as the payment engine. Our platform owns merchant identity, provider accounts and permissions, routing decisions and their explanation, UPI operations, settlement and cost, all merchant-facing APIs and every screen. The engine is accessed through one typed client; nothing else calls it.

## Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Build connectors ourselves | Four to six months, 332 connectors of parity, permanent maintenance |
| Fork Hyperswitch and modify it | Merge debt forever; upstream moves weekly |
| Use a commercial orchestrator | No control over permission semantics, cost model, or data residency |

## Consequences

- Positive: the hard, commodity half exists on day one; our effort goes to the product.
- Positive: an engine upgrade is a version bump plus contract tests, not a refactor.
- Negative: we inherit its operational weight (Postgres, Redis, workers) and its configuration model, which we must map.
- Negative: our merchant model and its merchant model must be kept in step; the mapping is owned by `engine_client`.

## Reopening condition

If P6 evidence shows the connectors cannot express UPI intent/QR/pending correctly, or routing cannot be gated without patching, this ADR reopens with that evidence attached.
