# ADR-002 · UPI Gateway is a pattern source, not a deployed service

**Status:** Proposed · 2026-12-03

## Context
UPI Gateway (Laravel 12, MIT, v1.1.0 RC) implements UPI orders, QR and intent, verification, UTR review and account rotation for one merchant. It has 525 test methods and a genuinely good verifier contract. It is single-tenant by schema, exposes three API endpoints against sixty-two web routes, and one verifier scrapes a consumer business surface.

## Decision
We do not deploy it. Four behaviours are re-implemented in our platform: the verifier state contract (`pending` is a state), UTR review as evidence-not-proof, webhook signing with event id and sequence, and verification leases with capped attempts. Attribution is recorded in the modules that adopt them.

## Alternatives rejected
| Alternative | Why |
|---|---|
| Deploy both | Two stacks, two merchant models, two auth systems, one small team |
| Port the Laravel app | Its value is behaviour, not structure |
| Copy the verifiers | One is unofficial; the others are provider-thin |
| Use it for QR issuance | QR must be payee-PSP issued |

## Consequences
Positive: one runtime we own; no unofficial integration in the money path; UPI operations designed multi-tenant from the start.
Negative: roughly three weeks of P7 work that deployment would appear to save; rotation is deferred and some merchants may ask for it.

## Reopening condition
If P7 proves a specific capability cannot be re-implemented within its estimate, that capability alone is reassessed — not the decision.
