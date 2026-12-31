# 02 · PRODUCT REQUIREMENTS

**Status:** draft for approval · **Version 1.0 · 2026-12-03**
Requirement IDs are permanent. Priority: **M** must (blocks pilot), **S** should (pilot quality), **C** could (post-launch).

## 1. Actors

| Actor | Description | Must not be able to |
|---|---|---|
| Merchant owner | Full control of their workspace, including keys and team | See another merchant's data |
| Merchant operator | Day-to-day payments, refunds, verification | Issue or revoke API keys, change team |
| Merchant viewer | Read-only reporting and reconciliation | Change any state |
| Customer (payer) | Pays on a hosted page | See merchant tools, replay a session, or claim success |
| Support engineer (internal) | Assist, investigate, resend webhooks | Act as a merchant, view plaintext provider secrets |
| Compliance officer (internal) | Record and revoke provider permissions | Modify payments |
| Platform admin (internal) | Everything above plus merchant lifecycle | Disable the permission gate without an approval record |

## 2. Functional requirements

### 2.1 Payments

| ID | Requirement | Priority |
|---|---|---|
| FR-P-01 | Create a payment for an amount, currency and method, returning our payment id and a status | M |
| FR-P-02 | Accept an `Idempotency-Key`; identical replay returns the original payment; conflicting replay returns 409 | M |
| FR-P-03 | Return one of seven canonical statuses: `CREATED`, `REQUIRES_ACTION`, `PROCESSING`, `SUCCEEDED`, `FAILED`, `PENDING_VERIFICATION`, `CANCELLED` | M |
| FR-P-04 | Never report `FAILED` for an outcome that is unknown or unconfirmed | M |
| FR-P-05 | Provide a verification endpoint that re-queries provider state without creating a new charge | M |
| FR-P-06 | Record the routing decision: candidates, exclusions with reasons, chosen provider, reason code | M |
| FR-P-07 | Reject a payment when no provider is eligible, with a specific reason per exclusion | M |
| FR-P-08 | Support full refunds against the original payment | M |
| FR-P-09 | Prevent a refund exceeding the captured amount (full refunds only in v1) | M |

### 2.2 Providers and permissions

| ID | Requirement | Priority |
|---|---|---|
| FR-V-01 | Attach and detach a provider account per merchant, with credentials encrypted at rest | M |
| FR-V-02 | Record provider permission: scope, evidence reference, granted and expiry dates, revocation | M |
| FR-V-03 | Refuse to select a provider with no active permission, and log the exclusion | M |
| FR-V-04 | Fail closed: an error reading permissions yields no eligible providers | M |
| FR-V-05 | Rotate provider credentials without failed payments | S |
| FR-V-06 | Show per-provider health: success rate, latency, error mix, last failure | S |

### 2.3 UPI

| ID | Requirement | Priority |
|---|---|---|
| FR-U-01 | Support UPI intent handoff on mobile and QR on desktop, using provider-issued data only | M |
| FR-U-02 | Track pending payments with a scheduled verification backoff, capped and auditable | M |
| FR-U-03 | Accept a customer- or merchant-submitted UTR as evidence, never as proof of payment | M |
| FR-U-04 | Map UPI failure codes to customer-safe language and an operator action | M |
| FR-U-05 | Never generate or issue a UPI QR independently of the payee PSP | M |

### 2.4 Money truth

| ID | Requirement | Priority |
|---|---|---|
| FR-R-01 | Ingest provider settlement reports (file first, API where offered), versioned by parser | M |
| FR-R-02 | Match transactions to settlement lines with an explicit confidence rule (auto-match ≥ 0.95) | M |
| FR-R-03 | Classify exceptions: missing, amount, fee, duplicate, refund-not-settled, late | M |
| FR-R-04 | Attribute fee and tax per transaction; totals must reconcile to the provider statement within ₹1 per batch | M |
| FR-R-05 | Present verified findings, measured savings and identified opportunities as three separate figures, never a single total | M |

### 2.5 Merchant and internal experience

| ID | Requirement | Priority |
|---|---|---|
| FR-X-01 | Merchant dashboard: overview, payments, payment detail, settlements, cost, providers, keys, webhooks, team, audit | M |
| FR-X-02 | Hosted checkout with seven designed states, including unknown | M |
| FR-X-03 | Internal console: merchants, permissions, health, decision replay, exceptions, audit, support actions | M |
| FR-X-04 | Every sensitive action writes an immutable audit row with actor, before and after | M |
| FR-X-05 | No impersonation path anywhere in the internal console | M |

## 3. Non-functional requirements

| ID | Requirement | Target |
|---|---|---|
| NFR-01 | Payment creation latency (p95), excluding provider time | < 400 ms |
| NFR-02 | Status read latency (p95) | < 150 ms |
| NFR-03 | Dashboard list rendering at 100k payments | < 500 ms |
| NFR-04 | Checkout initial JavaScript | ≤ 200 KB |
| NFR-05 | Availability of our API during pilot hours | 99.5 % |
| NFR-06 | Recovery time objective / recovery point objective | 1 hour / 15 minutes |
| NFR-07 | Data residency | India region only |
| NFR-08 | Cross-tenant data access | Zero, proven by suite |
| NFR-09 | Secrets in logs or exports | Zero, proven by scan |
| NFR-10 | Audit retention | 24 months minimum |

## 4. Data requirements

| Entity | Owner | Notes |
|---|---|---|
| Payment, attempt, refund state | Hyperswitch | System of record |
| Merchant, user, role, API key | Our platform | Engine merchant mirrored, not authoritative |
| Provider account and permission | Our platform | Credentials encrypted; engine holds the connector reference |
| Settlement file and line | Our platform | Originals stored immutably |
| Cost attribution, routing decision, audit | Our platform | Append-only for audit |
| Customer PII | Minimised | Name and contact hashed or dropped at ingest where not required |

## 5. Out of scope for v1

Partial refunds · disputes · multi-currency · card vault · payouts · split settlement · merchant balances · mobile app · merchant-side agent deployment · ML-based routing · subscription billing of merchants.

Each is either a regulatory exposure or a distraction from proving the core loop.

## 6. Open requirements questions

| # | Question | Blocks |
|---|---|---|
| Q1 | Is "merchant of record" the merchant in every flow, including the hosted checkout? | Legal opinion, P3 |
| Q2 | Which settlement report fields are available at each provider's plan tier? | FR-R-01 |
| Q3 | Does the merchant or the payer own the UTR submission legally? | FR-U-03 wording |
| Q4 | Is a partial refund expected in the pilot? | v1 scope |
