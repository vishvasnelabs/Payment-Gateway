# ADR-002 · UPI Gateway is a pattern source, not a deployed service

**Status:** Proposed · 2026-12-03 · **Deciders:** Head of Engineering, Founder

## Context

UPI Gateway (Laravel 12, MIT, v1.1.0 RC) implements UPI order creation, QR and intent flows, verification, UTR review and account rotation for a single merchant. It has 525 test methods and a genuinely good verifier contract. It is also single-tenant by schema, exposes three API endpoints against sixty-two web routes, and one of its verifiers scrapes a consumer business surface rather than calling a documented API.

## Decision

We do not deploy UPI Gateway. We adopt four behaviours, re-implemented in our platform: the verifier state contract (`pending` is a state, not an exception), the UTR review workflow (evidence, never proof), webhook signing with event id and sequence, and the notion of a verification lease with capped attempts. Attribution is recorded in the code comments of the modules that adopt them.

## Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Deploy both systems | Two stacks, two merchant models, two auth systems, one small team |
| Port the Laravel app to our stack | Its value is behaviour, not structure; the port would be a rewrite |
| Copy the verifier implementations | One depends on an unofficial mechanism; the others are provider-specific and thin |
| Use it only for QR issuance | QR must be payee-PSP issued; we must not issue QR codes |

## Consequences

- Positive: one runtime we own; no unofficial integration in the money path.
- Positive: UPI operations can be designed for multi-tenancy from the start.
- Negative: roughly three weeks of P7 work that a deployment would have appeared to save.
- Negative: the rotation/limit feature is deferred, and some merchants with multiple VPAs may ask for it.

## Reopening condition

If P7 proves a specific capability cannot be re-implemented within its estimate, that capability is reassessed individually — not the whole decision.
