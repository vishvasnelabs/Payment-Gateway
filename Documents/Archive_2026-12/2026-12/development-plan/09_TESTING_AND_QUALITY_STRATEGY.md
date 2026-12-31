# 09 · TESTING AND QUALITY STRATEGY

**Version 1.0 · 2026-12-03**

## 1. The rule

A defect is caught at the lowest layer that can catch it, and a payment defect is caught before money moves. Interface tests prove behaviour, not markup.

## 2. Layers

| Layer | Proves | Runs | Gate |
|---|---|---|---|
| Unit | Logic and edges of pure functions: cost maths, status mapping, eligibility, signatures | Every push | Coverage ≥ 90 % on cost, permission, status modules |
| Integration | A route or job against a real database and queue, providers faked | Every push | Migrations applied, no shared state |
| Contract | Our client against the engine API; our API against the OpenAPI spec | Every push | Breaking change fails the build |
| End to end | A person's journey on staging | Every deploy to staging | Green twice consecutively |
| Load and soak | Holds at pilot volume with headroom | Before P11 and each gate | p95 within target |
| Recovery | Restore into a clean environment | Before P12 and quarterly | RTO met, checksums match |

## 3. The suites that get special attention

| Suite | Why it exists | Pass condition |
|---|---|---|
| Idempotency | The product's central promise | Replay returns original; conflict returns 409; no second charge |
| Unknown-state | The failure mode that ruins trust | Timeout yields `PENDING_VERIFICATION`; zero automatic retries |
| Failover | Provider outages are normal | Failover only on confirmed failure; zero duplicates |
| Webhook chaos | Providers retry, duplicate and reorder | One transition per event; no regressions |
| Tenancy | The worst possible breach | Cross-tenant access returns 404 everywhere |
| Permission | A compliance promise | Unpermitted provider unselectable; revocation immediate |
| UTR | Human claims versus money | A UTR alone never marks success |
| Reconciliation | Financial truth | Match rate at threshold; tolerance within ₹1 |
| Injection | Model and UI inputs | No action taken from untrusted content |
| Deletion and retention | Legal obligation | Data gone from every store, certified |

## 4. Test data rules

- No test sends a real email, message or payment to a third party; sandbox only.
- Fixtures anonymised before commit; identifiers deterministic by seed.
- Real settlement files used only with identifiers stripped, stored as golden files.
- No production data in staging without written approval and a documented scrub.

## 5. Defect policy

| Severity | Definition | Response |
|---|---|---|
| S1 | Money at risk, duplicate charge, cross-tenant, false success | Stop, fix, post-mortem, gate reopens |
| S2 | A merchant cannot complete a core task | Fix before the next gate |
| S3 | Degraded but workable | Fixed within the phase or scheduled |
| S4 | Cosmetic | Backlog |

A single S1 at any point after P11 reopens the release gate. No waivers.

## 6. What is not tested, deliberately

Visual pixel regression on dashboards (the component library carries the contract); provider production behaviour we cannot observe; legal correctness of provider terms (counsel, not tests). Stating this is part of the strategy: it prevents false confidence.
