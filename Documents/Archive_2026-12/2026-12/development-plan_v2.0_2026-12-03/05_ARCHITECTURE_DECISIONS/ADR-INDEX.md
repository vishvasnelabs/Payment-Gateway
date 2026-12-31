# ARCHITECTURE DECISIONS — INDEX

**Version 2.0 · 2026-12-03**

| ADR | Title | Status | Reopens if |
|---|---|---|---|
| ADR-001 | Hyperswitch is the payment engine; our platform is the product | Proposed | P6 shows connector or routing limits that cannot be worked around |
| ADR-002 | UPI Gateway is a pattern source, not a deployed service | Proposed | P7 cannot re-implement a required behaviour inside its estimate |
| ADR-003 | Pilot runs in our cloud with encrypted credentials | Proposed | Two pilot merchants refuse cloud custody |
| ADR-004 | Provider permission is enforced in code and fails closed | Proposed | Never |
| ADR-005 | Fund neutrality is enforced by absence, not configuration | Proposed | Never |
| ADR-006 | Hyperswitch runs unmodified, pinned, contract-tested | Proposed | A required hook genuinely does not exist |
| ADR-007 | Service authentication is mTLS plus short-lived tokens | Proposed | Managed infrastructure cannot support mTLS |
| ADR-008 | Our payment id is authoritative; the engine id is never exposed | Proposed | Never |

Each record: context, decision, alternatives rejected, consequences, reopening condition.
