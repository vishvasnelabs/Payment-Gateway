# FEATURE REUSABILITY MATRIX

**Version 2.0 · 2026-12-03**
Six verdicts only: **Reuse as-is · Configure · Extend · Adapt/Port · Build · Reject.** Every row names the phase that acts on it.

## Payments

| Capability | Hyperswitch | UPI Gateway | Verdict | Phase |
|---|---|---|---|---|
| Payment creation and lifecycle | Full | Basic orders | Reuse as-is | P6 |
| State machine | Full | Order status enum | Reuse as-is, wrap | P6 |
| Refunds (full) | Full | Absent | Reuse as-is | P6 |
| Refunds (partial) | Upstream | — | Reject for v1 | — |
| Disputes | Full | — | Reject for v1 | — |
| Payment links | `payment_link` crate | Hosted checkout | Configure | P8 |
| Idempotency | Partial, engine-level | Reference dedupe | Build at edge | P5 |
| Connector library | 332 modules | 4 verifiers | Reuse as-is | P6 |
| Connector configuration | API-driven | Per-merchant accounts | Configure | P6 |
| Routing engine | Euclid strategies | None | Extend with permission gate | P6 |
| Decision explanation | Partial logs | None | Build | P6 |

## UPI

| Capability | Hyperswitch | UPI Gateway | Verdict | Phase |
|---|---|---|---|---|
| UPI intent | Via connectors | Yes | Configure | P7 |
| QR display | Via connectors | Generates its own | Configure (display only) | P7 |
| Pending-state contract | Generic statuses | `pending()` verifier | Adapt/port | P7 |
| Verification scheduling | None | Leases, attempts | Adapt/port | P7 |
| UTR review | None | Full workflow | Adapt/port | P7 |
| Error taxonomy | Generic | Provider-specific | Adapt/port | P7 |
| Account rotation | None | Yes | Reject for v1 | — |
| QR issuance | None | Yes | Reject | — |
| Unofficial Paytm verifier | None | Scraper | Reject | — |

## Platform

| Capability | Hyperswitch | UPI Gateway | Verdict | Phase |
|---|---|---|---|---|
| Merchant identity | Merchant accounts | Single tenant | Build, map to engine | P5 |
| Roles and permissions | Admin API | Admin role | Build | P5 |
| API keys | Engine keys | Merchant keys | Build (separate) | P5 |
| Provider credentials | Connector accounts | Encrypted per merchant | Build vault | P6 |
| Provider permission model | None | None | Build | P6 |
| Webhooks to merchants | Exists | Outbox + sequence | Build on engine events | P6 |
| Audit log | Partial | `AdminAuditLog` | Build | P5 |
| Service authentication | API keys | Session | Build (mTLS/JWT) | P4 |
| Design system | N/A | Blade UI | Build | P8 |
| Merchant dashboard | Control centre (internal) | Merchant UI | Build | P8 |
| Customer checkout | Payment links | Hosted checkout | Build on links | P8 |
| Internal admin | Control centre | Admin panel | Build | P9 |

## Money

| Capability | Hyperswitch | UPI Gateway | Verdict | Phase |
|---|---|---|---|---|
| Settlement ingestion | Not verified | None | Build | P10 |
| Matching and exceptions | Not verified | None | Build | P10 |
| Fee and tax attribution | Advertised, unverified | None | Build | P10 |
| Reconciliation reporting | Not verified | None | Build | P10 |

## Summary

| Verdict | Count | What it means |
|---|---|---|
| Reuse as-is | 8 | The heavy, undifferentiated half |
| Configure | 6 | Setup, not development |
| Extend | 2 | Small, high-value additions |
| Adapt/Port | 5 | Behaviours worth copying; code not worth running |
| Build | 16 | The product itself |
| Reject | 6 | Scraper, QR issuance, Laravel app, partial refunds, disputes, rotation |

**The point of this matrix:** it turns "integrate the repositories" into thirty-seven decisions with a phase and an owner, so nobody rebuilds a connector that exists or ships a scraper that should not.
