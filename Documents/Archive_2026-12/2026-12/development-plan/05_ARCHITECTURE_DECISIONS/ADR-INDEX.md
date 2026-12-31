# ARCHITECTURE DECISIONS — INDEX

| ADR | Title | Status | Reopens if |
|---|---|---|---|
| ADR-001 | Hyperswitch is the payment engine; our platform is the product | Proposed | Connector depth or routing limits prove insufficient (P6) |
| ADR-002 | UPI Gateway is a pattern source, not a deployed service | Proposed | A capability proves impossible to re-implement in P7 |
| ADR-003 | Pilot runs in our cloud with encrypted credentials; merchant-side deployment deferred | Proposed | A pilot merchant refuses cloud custody |
| ADR-004 | Provider permission is enforced in code and fails closed | Proposed | Never — this is a compliance condition |
| ADR-005 | Fund neutrality is enforced by absence, not configuration | Proposed | Never — same |
| ADR-006 | Hyperswitch runs unmodified, pinned, with contract tests; no fork in v1 | Proposed | A required hook does not exist (evidence required) |

Each ADR follows the same shape: context, decision, alternatives rejected, consequences, reopening condition.
