# 09 · TESTING AND QUALITY STRATEGY

**Version 2.0 · 2026-12-03**

## 1. The rule

A defect is caught at the lowest layer that can catch it, and a payment defect is caught before money moves. Interface tests prove behaviour, not markup.

## 2. Layers

| Layer | Proves | Runs | Gate |
|---|---|---|---|
| Unit | Pure logic: cost maths, status mapping, eligibility, signatures | Every push | ≥ 90 % on cost, permission, status modules |
| Integration | A route or job against real Postgres and queue, providers faked | Every push | Migrations applied; no shared state |
| Contract | Our client against the engine; our API against OpenAPI | Every push | Breaking change fails the build |
| End to end | A person's journey on staging | Every deploy to staging | Green twice consecutively |
| Load and soak | Holds at pilot volume with headroom | Before P11 and each gate | p95 within target |
| Recovery | Restore into a clean environment | Before P12, then quarterly | RTO met, checksums match |

## 3. Suites that get special attention

| Suite | Why | Pass condition |
|---|---|---|
| Idempotency | The central promise | Replay returns original; conflict → 409; no second charge |
| Unknown state | The failure that destroys trust | Timeout → pending verification; zero retries |
| Failover | Provider outages are normal | Only on confirmed failure; zero duplicates |
| Webhook chaos | Providers retry, duplicate, reorder | One transition per event; no regressions |
| Tenancy | Worst possible breach | Cross-tenant access → 404 everywhere |
| Permission | A compliance promise | Unpermitted provider unselectable; revocation immediate |
| UTR | Human claims versus money | UTR alone never marks success |
| Reconciliation | Financial truth | Match at threshold; tolerance within ₹1 |
| Late success | Reality arrives out of order | Terminal state not corrupted; event visible |
| Deletion and retention | Legal obligation | Gone from every store, certified |

## 4. Test data rules

- No test sends real money, email or message; sandbox only.
- Fixtures anonymised before commit; deterministic by seed.
- Real settlement files used only with identifiers stripped, stored as golden files.
- No production data in staging without written approval and a documented scrub.

## 5. Defect policy

| Severity | Definition | Response |
|---|---|---|
| S1 | Money at risk, duplicate charge, cross-tenant, false success | Stop, fix, post-mortem, gate reopens |
| S2 | A merchant cannot complete a core task | Fix before the next gate |
| S3 | Degraded but workable | Fix in phase or schedule |
| S4 | Cosmetic | Backlog |

A single S1 after P11 reopens the release gate. No waivers.

## 6. Deliberately not tested

Pixel regression on dashboards (the component library carries the contract); provider production behaviour we cannot observe; legal correctness of provider terms (counsel, not tests). Stating this prevents false confidence.
