# FEATURE REUSABILITY MATRIX

**Version 1.0 · 2026-12-03**
Four verdicts only: **Reuse** (use as-is), **Adapt** (port the behaviour, not the code), **Build** (ours), **Reject** (do not use). Every row names the phase that acts on it.

## Payments

| Capability | Hyperswitch | UPI Gateway | Verdict | Phase |
|---|---|---|---|---|
| Payment creation and lifecycle | Full | Basic order model | Reuse engine | P6 |
| State machine | Full | Order status enum | Reuse engine, wrap | P6 |
| Idempotency | Partial (engine-level) | Reference-based dedupe | Build at API edge | P5 |
| Refunds (full) | Full | Not present | Reuse engine | P6 |
| Refunds (partial) | Supported upstream | — | Defer | post-v1 |
| Disputes | Full | — | Defer | post-v1 |
| Payment links / hosted page | Exists (`payment_link`) | Hosted checkout UI | Reuse + theme | P8 |
| Connector coverage | 332 modules | 4 verifiers | Reuse engine | P6 |

## UPI

| Capability | Hyperswitch | UPI Gateway | Verdict | Phase |
|---|---|---|---|---|
| UPI intent handoff | Via connectors, per-provider | Yes | Reuse connector, build UI | P7 |
| Dynamic QR | Via connectors | Generates its own | Reuse connector; **never issue QR** | P7 |
| Pending/unknown handling | Generic statuses | `pending()` contract | **Adapt** the contract | P7 |
| UTR review | None | Full workflow | **Adapt** the workflow | P7 |
| Account rotation and limits | None | Yes | Defer (post-v1) | — |
| Unofficial Paytm verifier | None | Yes, scraping | **Reject** | — |
| UPI error taxonomy | Generic | Provider-specific | **Adapt** the mapping | P7 |
| Verification scheduling | None | Leases and attempts | **Adapt** the pattern | P7 |

## Merchant and platform

| Capability | Hyperswitch | UPI Gateway | Verdict | Phase |
|---|---|---|---|---|
| Merchant identity | Merchant accounts | Single tenant | Build ours, map to engine account | P5 |
| Roles and permissions | Admin API | Admin role only | Build | P5 |
| API key management | Yes (engine keys) | Merchant API keys | Build ours, separate from engine | P5 |
| Provider credentials | Connector accounts | Encrypted per merchant | Build vault, engine reference | P6 |
| Provider permission model | None | None | **Build** (unique to us) | P6 |
| Routing | Euclid strategies | None | Reuse engine rules, gate with ours | P6 |
| Decision explainability | Partial logs | None | Build ledger | P6 |
| Webhooks to merchants | Yes | Outbox with sequence | Build ours on engine events | P6 |
| Audit log | Partial | AdminAuditLog | Build | P5 |

## Money

| Capability | Hyperswitch | UPI Gateway | Verdict | Phase |
|---|---|---|---|---|
| Settlement ingestion | Not verified in build | None | Build | P9 |
| Matching | Not verified | None | Build | P9 |
| Cost attribution (fee, tax) | Advertised, unverified | None | Build from settlement | P9 |
| Reconciliation reporting | Not verified | None | Build | P9 |

## Experience

| Capability | Hyperswitch | UPI Gateway | Verdict | Phase |
|---|---|---|---|---|
| Merchant dashboard | Control centre (internal) | Merchant UI, Blade | Build ours | P8 |
| Customer checkout | Payment links | Hosted checkout | Build ours on links | P8 |
| Internal admin | Control centre | Admin panel | Build ours | P10 |
| Design system | N/A | N/A | Build | P8 |

## Summary

| Verdict | Count | Share of product |
|---|---|---|
| Reuse | 12 | The heavy, undifferentiated half |
| Adapt | 6 | Behaviours worth copying, code not worth running |
| Build | 14 | The product itself |
| Reject | 3 | Scraper, QR issuance, deploying Laravel |
| Defer | 4 | Rotation, partial refunds, disputes, Mode B |

**The point of the matrix:** it converts "integrate the repositories" into a list of decisions, each with a phase and an owner, so nobody spends a sprint rebuilding a connector that already exists or shipping a scraper that should not exist.
