# ADR-005 · Fund neutrality is enforced by absence, not configuration

**Status:** Proposed · 2026-12-03

## Context
The platform must not receive, hold, pool or settle merchant funds. A flag that disables payout features is a promise; a codebase that cannot express a payout is an invariant. Flags get flipped during incidents, demos and "temporary" experiments.

## Decision
No payout, split-settlement, escrow, balance or settlement-execution table, route, module or job exists. Settlement runs provider → merchant. A CI gate greps source and migrations for those names and fails the build. Adding one requires a Class 1 change with founder and compliance approval.

## Alternatives rejected
| Alternative | Why |
|---|---|
| Feature-flagged payout module | One flag away from a licensed activity |
| Read-only balance views | Still models funds we do not hold |
| Defer until asked | Removing it later costs more than never adding it |

## Consequences
Positive: the regulatory position is defensible in an inspection; engineers cannot accidentally build a regulated feature.
Negative: some merchant requests (splits, marketplace payouts) are declined and belong to a licensed entity; the gate needs maintenance as naming evolves.

## Reopening condition
None. A change here is a new company, not a new ADR.
