# 03 · ARCHITECTURE OVERVIEW

**Status:** recommended, subject to ADR-001 approval · **Version 1.0 · 2026-12-03**

## 1. Shape

Three deployable parts, one direction of travel.

```
Merchant apps ─┐                                    ┌─ Provider A
Checkout ──────┤→ Platform API ──→ Hyperswitch ─────┼─ Provider B
Admin console ─┘        │            (engine)       └─ Provider C
                        │                │
                        ├─ Platform DB   └─ Engine DB
                        │
                 Workers: settlement ingest · cost · upi ops · notifications
```

| Part | Runs | Owns | May not |
|---|---|---|---|
| Platform API + workers | Our infrastructure | Merchants, permissions, decisions, settlements, cost, audit | Hold funds, initiate payouts, call a provider directly except for read-only settlement fetches |
| Hyperswitch | Our infrastructure, unmodified upstream image | Payment and refund lifecycle, connector calls, provider webhooks, routing rules | Know about our merchant permission model |
| Provider | External | Processing, settlement to the merchant | Be called by a browser or a merchant client directly |

## 2. The ownership matrix

Ambiguity here is what produces double charges and disputed invoices, so each row has exactly one owner.

| Concern | Owner | Consequence of getting it wrong |
|---|---|---|
| Payment lifecycle and state machine | Hyperswitch | Two sources of truth drift; status becomes a guess |
| Public transaction identifier | Our platform (maps to engine id) | Merchants see ids that change when we change engines |
| Merchant identity and configuration | Our platform | Engine merchant accounts become the product's tenant model |
| Provider credentials | Our platform (encrypted); engine stores a connector reference | Credentials duplicated in two systems |
| Payment status as shown to merchants | Our platform, derived from engine events | Merchants see raw engine vocabulary |
| Provider webhook ingestion | Hyperswitch, forwarded to us | Signature verification duplicated and divergent |
| Merchant webhook emission | Our platform | Delivery semantics become the engine's problem |
| Database | Split: engine DB, platform DB; no cross-database joins | Coupled upgrades, unsafe migrations |
| Error handling and codes | Our platform normalises engine and provider errors | Merchants code against engine internals |
| Refunds | Engine executes; our platform authorises and records | Refund limits and audit lost |
| Reconciliation and settlement | Our platform | Financial truth depends on a payment processor's report format |
| Audit log | Our platform | Compliance evidence scattered |

## 3. Data flow: one payment

1. Merchant calls `POST /v1/payments` with an idempotency key.
2. Platform authenticates, resolves the merchant, checks the idempotency store.
3. Platform evaluates eligibility: method support, merchant enablement, **active written permission**, amount limits, provider health.
4. Platform writes a routing decision (candidates, exclusions, chosen provider, reason) and calls the engine with the engine merchant account and connector.
5. Engine calls the provider; the customer completes UPI intent or QR.
6. Provider sends a webhook to the engine; the engine verifies the signature and updates state.
7. Engine forwards the event; platform normalises it, applies it through its own state machine, and emits `payment.succeeded` / `payment.failed` / `payment.pending_verification` to the merchant.
8. If the outcome is unknown, platform opens a verification task with a backoff schedule; no retry is issued until state is known.
9. Settlement arrives later as a file or API; platform matches it to the payment and attributes fee and tax.
10. Dashboard and reports read from platform aggregates, never from the engine directly.

## 4. State model

```
CREATED → REQUIRES_ACTION → PROCESSING → SUCCEEDED
                              │      ↘ FAILED
                              ├→ PENDING_VERIFICATION → (verify) → SUCCEEDED | FAILED
                              └→ CANCELLED
```

Rules: transitions are declared in data; a terminal state cannot be regressed by a late event; `PENDING_VERIFICATION` is never displayed as failure; a verification never creates a new authorisation.

## 5. Tenancy

Every platform table carries `merchant_id`; every query goes through a repository helper that requires the tenant context. The tenant comes from the verified token, never from a request body. Engine isolation is per merchant account. A cross-tenant read is treated as a security incident, not a bug.

## 6. Deployment shape

| Environment | Composition | Purpose |
|---|---|---|
| Local | Two compose projects: engine stack, platform stack | Development, no shared volumes |
| Staging | Same images, small hosts, sandbox providers | Gates, rehearsal, demo |
| Production | Managed Postgres, object storage, two app hosts behind a proxy | Pilot and beyond |

No Kubernetes at this size. One compose file per environment, one image per role.

## 7. Observability

One trace id per payment, propagated from our API through the engine call to the webhook and the settlement match. Metrics that matter: payment success rate, pending age, verification attempts per payment, duplicate-charge count (should be a flat zero), settlement match rate, cost variance. Logs never contain transcript-like payloads, credentials, or full customer identifiers.

## 8. What we are explicitly not doing

- No shared database between engine and platform.
- No fork of Hyperswitch in v1; a pin, an upstream watch, and contract tests instead.
- No synchronous call from a browser to a provider.
- No queue topic that bypasses the permission check.
- No "temporary" payout code, ever — the CI gate exists because temporary code becomes permanent.
