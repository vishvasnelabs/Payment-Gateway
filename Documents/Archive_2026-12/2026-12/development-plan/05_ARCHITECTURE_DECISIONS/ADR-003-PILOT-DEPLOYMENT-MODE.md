# ADR-003 · Pilot runs in our cloud; merchant-side deployment deferred

**Status:** Proposed · 2026-12-03 · **Deciders:** Founder, Head of Engineering, Compliance

## Context

The proposal names merchant-side deployment — credentials and provider calls inside the merchant's infrastructure — as a differentiator. A merchant-side agent requires packaging, remote configuration, upgrades, and a support model we do not have. Mid-market pilot merchants are unlikely to accept an unproven agent in their infrastructure, while they routinely accept encrypted credential custody under a DPA.

## Decision

Phase 1 through Phase 12 run in Mode A: credentials encrypted with per-tenant data keys, keys held in KMS, decryption only inside the connector call path, never logged, never in a dashboard. Mode B remains on the roadmap and is assessed after the pilot with real merchant security feedback.

## Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Mode B for the pilot | Six extra weeks, no proven demand, support burden at the worst moment |
| Hybrid per merchant in v1 | Two deployment paths to test before the first payment works |

## Consequences

- Positive: one deployment model through the pilot; faster to evidence.
- Positive: encryption and access controls become a single, testable design.
- Negative: the differentiator is deferred, and a security-sensitive merchant may decline.
- Negative: the permission story must be argued on behaviour, not architecture, until Mode B exists.

## Reopening condition

If two or more pilot candidates refuse cloud custody, Mode B moves forward in the roadmap immediately, with its own phase estimate.
