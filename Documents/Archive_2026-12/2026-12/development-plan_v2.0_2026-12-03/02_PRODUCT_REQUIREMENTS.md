# 02 · PRODUCT REQUIREMENTS

**Version 2.0 · 2026-12-03 · draft for approval**
Priority: **M** must (blocks pilot) · **S** should · **C** could (post-launch). IDs are permanent.

## 1. Actors

| Actor | Must not be able to |
|---|---|
| Merchant owner | See another merchant's data |
| Merchant operator | Issue or revoke keys, change team |
| Merchant viewer | Change any state |
| Customer (payer) | Replay a session, claim success, see merchant tools |
| Support engineer (internal) | Act as a merchant, read plaintext provider secrets |
| Compliance officer (internal) | Modify payments |
| Platform admin (internal) | Disable the permission gate without an approval record |

## 2. Payment requirements

| ID | Requirement | Pri |
|---|---|---|
| FR-P-01 | Create a payment for amount, currency and method; return our id and a status | M |
| FR-P-02 | Require `Idempotency-Key`; identical replay returns the original; conflicting replay → 409 | M |
| FR-P-03 | Return one of seven statuses: CREATED, REQUIRES_ACTION, PROCESSING, SUCCEEDED, FAILED, PENDING_VERIFICATION, CANCELLED | M |
| FR-P-04 | Never return FAILED for an unknown or unconfirmed outcome | M |
| FR-P-05 | Verify endpoint re-reads provider state without creating a new authorisation | M |
| FR-P-06 | Persist the routing decision: candidates, exclusions with reasons, scores, chosen provider, reason code | M |
| FR-P-07 | Reject with no eligible provider, listing each exclusion reason | M |
| FR-P-08 | Full refunds against a captured payment | M |
| FR-P-09 | Refuse a refund exceeding the captured amount | M |
| FR-P-10 | Accept a late success event without regressing a terminal state incorrectly | M |
| FR-P-11 | Expose a per-payment event timeline to the merchant | S |

## 3. Provider and permission requirements

| ID | Requirement | Pri |
|---|---|---|
| FR-V-01 | Attach or detach a provider account per merchant; credentials encrypted at rest | M |
| FR-V-02 | Record permission: provider, scope, evidence reference, granted, expiry, revocation | M |
| FR-V-03 | Refuse selection without an active permission; log the exclusion | M |
| FR-V-04 | Fail closed when permission state cannot be read | M |
| FR-V-05 | Rotate credentials without failed payments | S |
| FR-V-06 | Show provider health: success rate, latency, error mix, last failure | S |

## 4. UPI requirements

| ID | Requirement | Pri |
|---|---|---|
| FR-U-01 | UPI intent on mobile, QR on desktop, provider-issued data only | M |
| FR-U-02 | Pending payments verified on a scheduled backoff, capped and audited | M |
| FR-U-03 | UTR accepted as evidence, never as proof | M |
| FR-U-04 | UPI failure codes mapped to customer language and operator action | M |
| FR-U-05 | Never generate or issue a UPI QR independently | M |

## 5. Money requirements

| ID | Requirement | Pri |
|---|---|---|
| FR-R-01 | Ingest settlement reports, file-first, parser versioned | M |
| FR-R-02 | Match with explicit confidence (auto-match ≥ 0.95) | M |
| FR-R-03 | Classify every exception with a reason code | M |
| FR-R-04 | Attribute fee and tax per transaction; totals within ₹1 per batch | M |
| FR-R-05 | Present verified, measured and identified value as three separate figures | M |

## 6. Experience requirements

| ID | Requirement | Pri |
|---|---|---|
| FR-X-01 | Merchant dashboard: overview, payments, detail, refunds, settlements, cost, providers, keys, webhooks, team, audit | M |
| FR-X-02 | Hosted checkout with seven designed states including unknown | M |
| FR-X-03 | Internal console: merchants, permissions, health, replay, exceptions, audit, support actions | M |
| FR-X-04 | Immutable audit row for every sensitive action, with before and after | M |
| FR-X-05 | No impersonation path anywhere | M |

## 7. Non-functional

| ID | Requirement | Target |
|---|---|---|
| NFR-01 | Payment create latency p95, excluding provider | < 400 ms |
| NFR-02 | Status read p95 | < 150 ms |
| NFR-03 | Dashboard list at 100k payments | < 500 ms |
| NFR-04 | Checkout initial JS | ≤ 200 KB |
| NFR-05 | API availability during pilot hours | 99.5 % |
| NFR-06 | RTO / RPO | 1 hour / 15 minutes |
| NFR-07 | Data residency | India only |
| NFR-08 | Cross-tenant access | Zero, proven by suite |
| NFR-09 | Secrets in logs or exports | Zero, proven by scan |
| NFR-10 | Audit retention | 24 months |

## 8. Data ownership

| Entity | Owner | Note |
|---|---|---|
| Payment, attempt, refund state | Hyperswitch | System of record |
| Merchant, user, role, API key | Platform | Engine merchant mirrored |
| Provider account and permission | Platform | Engine holds connector reference only |
| Settlement file and line | Platform | Originals immutable |
| Cost, decision, audit | Platform | Append-only for audit |

## 9. Out of scope for v1

Partial refunds · disputes · multi-currency · card vault · payouts · split settlement · balances · mobile app · merchant-side agent · ML routing.

## 10. Open questions

| # | Question | Blocks |
|---|---|---|
| Q1 | Is the merchant of record in every flow, including hosted checkout? | Legal opinion |
| Q2 | Which settlement fields exist at each plan tier? | FR-R-01 |
| Q3 | Who owns a UTR claim — payer or merchant? | FR-U-03 wording |
| Q4 | Is a partial refund needed in the pilot? | v1 scope |
