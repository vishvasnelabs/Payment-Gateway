# ADR-005 · Fund neutrality is enforced by absence, not configuration

**Status:** Proposed · 2026-12-03 · **Deciders:** Founder, Head of Engineering, Compliance

## Context

The platform must not receive, hold, pool or settle merchant funds. A flag that disables payout features is a promise; a codebase that cannot express a payout is an invariant. Flags get flipped during incidents, demos and "temporary" experiments.

## Decision

No payout, split-settlement, escrow, merchant-balance or settlement-execution table, route, module or job exists. Settlement runs provider → merchant directly. A CI gate greps source and migrations for those names and fails the build. Adding one requires a Class 1 change with founder and compliance approval.

## Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Feature-flagged payout module | One flag away from a licensed activity |
| "Read-only" balance views | Still requires us to model funds we do not hold |
| Deferred until asked | The cost of removing it later exceeds never adding it |

## Consequences

- Positive: the regulatory position is defensible in an inspection.
- Positive: engineers cannot accidentally build a regulated feature.
- Negative: some merchant requests (splits, marketplace payouts) are declined; they belong to a licensed entity.
- Negative: the gate needs maintenance as naming evolves; the list is versioned with the gate.

## Reopening condition

None. A change here is a new company, not a new ADR.
