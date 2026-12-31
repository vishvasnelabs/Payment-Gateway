# ADR-003 · Pilot runs in our cloud; merchant-side deployment deferred

**Status:** Proposed · 2026-12-03

## Context
The proposal names merchant-side deployment — credentials and provider calls inside the merchant's infrastructure — as a differentiator. An agent requires packaging, remote configuration, upgrades and a support model we do not have. Mid-market merchants routinely accept encrypted credential custody under a DPA; they rarely accept an unproven agent.

## Decision
P0–P12 run in Mode A: credentials encrypted with per-tenant data keys, KEK in KMS, decryption only inside the connector call, never logged or displayed. Mode B is assessed after the pilot with real merchant security feedback.

## Alternatives rejected
| Alternative | Why |
|---|---|
| Mode B for the pilot | Six extra weeks, unproven demand, support burden at the worst moment |
| Hybrid per merchant in v1 | Two deployment paths before the first payment works |

## Consequences
Positive: one deployment model; encryption and access control become a single testable design.
Negative: the differentiator is deferred; a security-sensitive merchant may decline; the permission story must be argued on behaviour rather than architecture until Mode B exists.

## Reopening condition
Two or more pilot candidates refusing cloud custody moves Mode B forward immediately, with its own phase estimate.
