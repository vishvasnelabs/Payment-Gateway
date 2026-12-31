# ADR-004 · Provider permission is enforced in code and fails closed

**Status:** Proposed · 2026-12-03

## Context
Razorpay and Cashfree notified merchants in January 2025 that third-party routing support would end on 30 April 2025. An API existing does not mean its use is permitted. If permission lives in a spreadsheet or a policy paragraph, the first engineer under deadline pressure will route around it — literally.

## Decision
A `provider_permission` record is required for a provider to be selectable: scope, evidence reference, granted date, expiry, revocation. Selection consults it before any other rule. A read failure yields zero eligible providers. Every exclusion is written to the decision record with a reason.

## Alternatives rejected
| Alternative | Why |
|---|---|
| Policy document only | Not enforceable, not testable |
| Boolean feature flag | Binary, undated, no scope, no evidence |
| "The account is enabled, so it's allowed" | Enabling an account is not permission to orchestrate |

## Consequences
Positive: compliance is demonstrated by a test; expiry forces a renewal conversation before it becomes a violation.
Negative: an expired record blocks traffic until renewed (deliberate, alerted at 30 days); every new provider carries onboarding friction — that friction is the point.

## Reopening condition
None for enforcement. The scope model may be refined as agreements arrive; refinement does not weaken the gate.
