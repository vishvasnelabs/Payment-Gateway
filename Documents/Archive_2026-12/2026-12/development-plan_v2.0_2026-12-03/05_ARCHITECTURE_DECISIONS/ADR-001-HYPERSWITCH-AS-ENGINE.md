# ADR-001 · Hyperswitch is the payment engine; our platform is the product

**Status:** Proposed · 2026-12-03 · **Deciders:** Founder, Head of Engineering

## Context
Hyperswitch supplies 332 connector integrations, a payment and refund state machine, routing rules and signed webhook delivery, under Apache 2.0, actively maintained (tag `2026.11.11.1-hotfix12`, commit 2026-11-24). Building equivalents is four to six months of undifferentiated work with a worse outcome. Our differentiation is permission, explainability, UPI operations and cost truth — not connectors.

## Decision
Hyperswitch runs unmodified as the payment engine. Our platform owns merchant identity, provider accounts and permissions, routing decisions and their explanation, UPI operations, settlement and cost, all merchant APIs and every screen. The engine is reached through one typed client; nothing else calls it.

## Alternatives rejected
| Alternative | Why |
|---|---|
| Build connectors ourselves | Four to six months for parity, then maintain 300+ integrations forever |
| Fork and modify | Permanent merge debt; upstream moves weekly |
| Commercial orchestrator | No control over permission semantics, cost model or residency |

## Consequences
Positive: the commodity half exists on day one; an engine upgrade is a version bump plus contract tests.
Negative: we inherit its operational weight and its tenancy model, which we must map; our merchant model and its merchant model must stay in step, owned by `engine_client`.

## Reopening condition
P6 evidence that connectors cannot express UPI intent/QR/pending, or that routing cannot be gated without patching, reopens this with that evidence attached.
