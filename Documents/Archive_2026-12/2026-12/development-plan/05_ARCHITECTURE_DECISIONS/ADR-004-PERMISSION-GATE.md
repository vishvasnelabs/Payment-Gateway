# ADR-004 · Provider permission is enforced in code and fails closed

**Status:** Proposed · 2026-12-03 · **Deciders:** Head of Engineering, Compliance

## Context

Razorpay and Cashfree notified merchants in January 2025 that they would stop supporting third-party routing from 30 April 2025. An API existing does not mean its use is permitted. If permission lives in a spreadsheet or a policy document, the first engineer under deadline pressure will route around it — literally.

## Decision

A `provider_permission` record is required for a provider to be selectable. It carries scope, an evidence reference to a written artefact, granted and expiry dates, and revocation. Selection consults it before any other rule. A failure to read permissions yields no eligible providers. Every exclusion is written to the decision record with a reason.

## Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Document permission in a policy | Not enforceable; untestable |
| Feature flag per provider | Binary, undated, no evidence, no scope |
| Trust the account being enabled | Enabling an account is not permission to orchestrate |

## Consequences

- Positive: compliance is demonstrated by a test, not an assertion.
- Positive: expiry forces a conversation before it becomes a violation.
- Negative: an expired record blocks payments until renewed — deliberate, and alerted at 30 days.
- Negative: every new provider adds onboarding friction; that friction is the point.

## Reopening condition

None for enforcement. The **scope** model (per method, per flow) may be refined as provider agreements arrive — refining scope does not weaken the gate.
