# INTEGRATION FEASIBILITY

**Version 2.0 · 2026-12-03**

## 1. The three options

- **A — Separate services.** Hyperswitch and UPI Gateway both deployed; our platform integrates over HTTP and events.
- **B — Hybrid.** Hyperswitch is the engine; selected UPI Gateway behaviours are ported; our platform owns the product layer.
- **C — Unified application.** Merge components into one tightly coupled application.

## 2. Scoring on nine criteria

| Criterion | A | B | C |
|---|---|---|---|
| Maintainability | Poor — two stacks, two merchant models | Good — one stack of ours, one engine | Very poor — Rust and PHP merged |
| Security | Large surface; unofficial verifier in path | Contained; one API we wrote | Worst — shared process, shared secrets |
| Performance | Extra hop, two state stores | One hop to engine | Marginal gain, high risk |
| Scalability | Unclear ownership under load | Scales on our layer | Bottlenecked by merge complexity |
| Development complexity | High | Medium | Prohibitive |
| Operational complexity | Two deployments, two upgrade streams | Two containers, one codebase of ours | One artefact, no isolation |
| Data consistency | Split brain on status | Engine owns lifecycle | Shared DB, coupled migrations |
| Upgrades | Two upstreams | One, pinned | Fork both permanently |
| Cost to first customer | Highest (integration debt) | Lowest | Highest (rewrite) |

## 3. Recommendation — B

Reasons, ordered by weight:

1. **The tenant model decides it.** UPI Gateway is single-tenant by schema; making it multi-tenant is a rewrite of its core.
2. **Staffing.** Two engineers cannot defend a Rust engine, a PHP application and a product simultaneously.
3. **The valuable part is a pattern, not code.** The `pending()` verifier contract and the UTR workflow port in days; the Laravel application does not port at all.
4. **The unofficial verifier disqualifies deployment.** Anything in the money path must be documented and signed.
5. **Connector depth is already solved.** The reason to run a second stack — UPI breadth — is addressed by validating two connectors, not by operating another product.

## 4. Service boundaries and contracts

| Boundary | Transport | Authentication | Contract |
|---|---|---|---|
| Merchant → Platform | HTTPS/JSON | API key (hashed) or session | `/v1`, versioned, idempotent |
| Platform → Engine | HTTPS/JSON | mTLS + bearer, service account per environment | Typed client, contract-tested |
| Engine → Platform | HTTPS webhook | Engine signature | Event id, dedupe, status mapping |
| Platform → Provider | HTTPS | Per-merchant credential, decrypted in-call | Read-only (settlement) in v1 |
| Worker → Platform DB | SQL | Managed credential | Migrations forward-only |

## 5. Identifier mapping

| Meaning | Identifier | Authority |
|---|---|---|
| Public payment id | `pay_…` | Platform |
| Engine payment id | Engine-generated | Engine, stored only |
| Provider reference / RRN | Provider | Evidence, not a key |
| UTR | Bank | Evidence, not a key |

Rule: merchants only ever see `pay_…`. Reconciliation matches provider reference → `pay_…`; a failure is an exception, never a guess.

## 6. Data ownership and consistency

| Data | Owner | Consistency mechanism |
|---|---|---|
| Payment lifecycle | Engine | Single writer; platform mirrors via events |
| Merchant, roles, keys | Platform | Platform is authoritative; engine merchant created by script |
| Permissions | Platform | Checked before any engine call |
| Settlement and cost | Platform | Derived from provider reports |
| Audit | Platform | Append-only |

No distributed transaction exists between the two systems. Consistency is achieved by making the engine the single writer for payment state and the platform idempotent in applying its events.

## 7. Failure recovery across the boundary

| Failure | Behaviour |
|---|---|
| Engine unreachable | Platform returns retry-after; no payment created; queue drains later |
| Event lost | Reconciliation sweep re-reads engine state for payments without a terminal event |
| Duplicate event | Deduped by event id; state application is idempotent |
| Engine upgrade breaks a contract | Contract tests fail in CI before deployment |
| Platform down during an event | Engine retries; events replay from its outbox |

## 8. Deployment and upgrade

Engine and platform deploy independently, on pinned digests, into a shared private network. Engine upgrades are gated by contract tests and the payment suites; platform deploys are rolling with backwards-compatible migrations. Neither system may write to the other's database.

## 9. If Option B proves wrong

- Connector depth insufficient → add our own adapter behind `engine_client`; the interface does not change.
- Routing expressiveness insufficient → move routing into our layer; engine becomes a connector executor.
- Engine must be patched → fork with an ADR, accepting merge cost.
- Rotation becomes necessary → port that behaviour into `upi_ops`, still without deploying Laravel.

Recorded as ADR-001 and ADR-002.
