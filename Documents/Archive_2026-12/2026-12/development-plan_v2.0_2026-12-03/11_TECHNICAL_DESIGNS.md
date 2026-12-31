# 11 · TECHNICAL DESIGNS

**Version 2.0 · 2026-12-03**
The designs that decide whether this product is safe. Each rule is stated as something a test can check, not an intention.

## 1. Payment state ownership across three systems

| System | Owns | Never owns |
|---|---|---|
| Provider | Actual money movement and its own record | Our merchant model |
| Engine | Payment and refund state, attempts, connector responses | Permission, cost, settlement matching |
| Platform | The merchant-visible status, decisions, permissions, settlement, cost, audit | The authoritative payment state |

**Rule:** the engine is the single writer of payment state; the platform derives its status from engine events and its own terminal rules. When the two disagree, the engine wins for money facts and the platform wins for what a merchant is shown — and the disagreement is logged as an incident, not resolved silently.

## 2. Lifecycle and allowed transitions

```
CREATED ──▶ REQUIRES_ACTION ──▶ PROCESSING ──▶ SUCCEEDED (terminal)
                                   │
                                   ├──▶ FAILED (terminal, only on provider evidence)
                                   ├──▶ CANCELLED (terminal, only before authorisation)
                                   └──▶ PENDING_VERIFICATION ──▶ SUCCEEDED | FAILED
```

Rules: transitions are declared in a table, not in conditionals. Terminal states cannot be left except by a documented reversal (late success). `PENDING_VERIFICATION` has two exits and no others. A rejected transition raises a metric, because it means a caller assumed something false.

## 3. Idempotency

Key: merchant-supplied `Idempotency-Key`, scoped to merchant, retained 24 hours. Stored with a hash of the canonical request body.

| Case | Behaviour |
|---|---|
| Same key, same hash, original complete | Return the original response, same status code |
| Same key, same hash, original in flight | Return 409 with retry-after (or wait up to 2 s) |
| Same key, different hash | 409, no state change, logged as a conflict |
| No key on a write | 400 — the key is required, not optional |

The middleware wraps every write route, and a test asserts every write route is wrapped.

## 4. Duplicate payment prevention

Four layers, because one is never enough:

1. **Edge idempotency** — the same request cannot create two payments.
2. **Unknown-state rule** — a timeout becomes `PENDING_VERIFICATION`, never a retry.
3. **Failover rule** — a second provider is attempted only after *confirmed* failure, capped at one retry.
4. **Verification rule** — verification reads provider state; it never creates an authorisation.

The drill: 200 injected scenarios, each counted for charges created per logical payment. Target zero, published as evidence.

## 5. Webhooks: validation, retries, deduplication

| Aspect | Inbound (provider → engine → platform) | Outbound (platform → merchant) |
|---|---|---|
| Signature | Provider scheme, verified by the engine | HMAC-SHA256 over timestamp + body |
| Replay window | Provider-defined, enforced by the engine | 5 minutes |
| Dedupe key | Event id | Event id, exposed in the header |
| Retries | Engine policy | 8 attempts, exponential, then dead-letter with replay |
| Ordering | Not guaranteed; sequence guard per payment | Best effort; consumers must be idempotent |
| Failure handling | Recorded, alerted if unprocessed | Delivery log with manual replay |

## 6. Out-of-order events and late success

Each payment carries a `state_version`. An event with a lower version than the stored one is applied only if it changes a non-terminal field (for example, adding a provider reference); otherwise it is recorded and ignored.

**Late success after failure:** if the provider confirms success after we reported failure, the payment moves to `SUCCEEDED` and an incident is opened, because a customer was told the wrong thing. The merchant is notified with an explicit `payment.corrected` event. This is not a silent correction.

## 7. Reversals

A reversal (provider voids or reverses) is a distinct event, not a refund. It moves a `SUCCEEDED` payment to `REVERSED` and creates a settlement expectation of zero. Refunds remain a separate lifecycle object with their own id, so accounting never confuses the two.

## 8. Refund lifecycle and its ambiguity

```
REQUESTED ──▶ PROCESSING ──▶ SUCCEEDED | FAILED
                    └──▶ PENDING_VERIFICATION (provider silent)
```

Full refunds only in v1, capped at captured amount, idempotent on `Idempotency-Key`. A refund whose outcome is unknown is verified before any retry, exactly like a payment. Partial refunds are excluded because their ambiguity (remaining balance, multiple partials, settlement lines) is a separate design, not a parameter.

## 9. Pending payment verification

| Attempt | Delay | Action |
|---|---|---|
| 1 | 15 s | Read provider state |
| 2 | 1 min | Read again |
| 3 | 5 min | Read, escalate on repeated transport errors |
| 4 | 30 min | Read, notify merchant "still confirming" |
| 5 | 2 h | Read, open a task for an operator |
| 6 | 24 h | Read, resolve manually or close as unknown-written-off with a recorded decision |

A lease prevents two workers checking the same payment. Verification never creates an authorisation, and the attempt count is visible on the payment.

## 10. Credential storage and rotation

- Envelope encryption: AES-256-GCM per record, data key per merchant, KEK in KMS, rotation of the KEK is transparent.
- Decryption happens inside the connector call only; the plaintext never leaves that scope.
- Versioned: each provider account stores a credential version and rotation date.
- Rotation is dual-key: new credentials are accepted while old ones remain valid for one settlement cycle, then revoked.
- Rehearsed in P6 under live sandbox traffic, and again in P12 with production credentials.

## 11. Tenant isolation

Every platform table carries `merchant_id`; every query goes through a repository helper that requires it; a lint rule and a test fail the build if a raw query appears. The tenant is read from the verified token, never from a body or query parameter. Cross-tenant access returns 404, not 403, to avoid confirming existence.

## 12. Database ownership and migrations

Two databases, no shared schema, no cross-database joins. Platform migrations are forward-only, reviewed, and backwards-compatible for one release so a rollback does not require a down-migration. The engine's database is never migrated by us; its schema changes arrive with its image.

## 13. Service authentication

mTLS between platform and engine (ADR-007), with a 15-minute bearer token scoped per service. Merchant traffic uses hashed API keys at the edge. Internal calls carry a trace id and a service identity claim that appears in audit rows for machine actions.

## 14. Monitoring and tracing

One trace id per payment, propagated from the merchant request through the engine call, the webhook, the settlement match and the cost attribution.

| Signal | Alert threshold |
|---|---|
| Payment success rate | Below 95 % for 15 minutes |
| Pending payments older than 30 minutes | More than 5 in the queue |
| Duplicate-charge counter | Any value above zero |
| Settlement match rate | Below 85 % for a day |
| Cost variance | Any batch outside ₹1 |
| Engine error rate | Above 2 % for 10 minutes |
| Webhook delivery failures | Above 5 % in an hour |

## 15. Backup and disaster recovery

Nightly full backup plus continuous WAL archiving; 15-minute RPO, 1-hour RTO. Restores are rehearsed in P11 and P12, verified by row counts and checksums, and timed. Object storage (settlement originals) is versioned and replicated within the region.

## 16. Incident management

| Severity | Definition | Response |
|---|---|---|
| Sev-1 | Money at risk, duplicates, cross-tenant, false success | Page immediately; incident lead; comms within 30 minutes |
| Sev-2 | Payments failing for one merchant | Page in hours; fix same day |
| Sev-3 | Degraded, workaround exists | Next business day |
| Sev-4 | Cosmetic | Backlog |

Every Sev-1 and Sev-2 produces a written post-mortem within five working days: timeline, cause, blast radius, corrective actions with owners. Post-mortems are blameless and published internally.
