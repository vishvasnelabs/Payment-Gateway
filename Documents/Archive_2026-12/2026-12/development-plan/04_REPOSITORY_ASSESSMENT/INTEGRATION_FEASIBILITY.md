# INTEGRATION FEASIBILITY

**Version 1.0 · 2026-12-03**
Question: how should Hyperswitch, UPI Gateway and our platform work together? Three options were evaluated against nine criteria.

## 1. The options

**Option A — Separate services.** Hyperswitch and UPI Gateway both deployed; our platform integrates over HTTP and events.
**Option B — Hybrid.** Hyperswitch is the engine; selected UPI Gateway behaviours are re-implemented; our platform owns the product layer.
**Option C — Unified application.** Merge components into one tightly coupled application.

## 2. Comparison

| Criterion | A · Separate services | B · Hybrid | C · Unified |
|---|---|---|---|
| Maintainability | Poor — two stacks, two merchant models, two auth systems | Good — one stack of ours, one engine | Very poor — merged Rust and PHP |
| Security surface | Large — PHP app exposed, unofficial verifier in path | Contained — one API surface we wrote | Worst — shared process, shared secrets |
| Reliability | Split brain on payment status | Single owner per concern | Coupled failures |
| Performance | Extra hop, two state stores | One hop to engine | Marginal gain, high risk |
| Development complexity | High — integrate two foreign models | Medium | Prohibitive — PHP/Laravel inside Rust |
| Operational complexity | Two deployments, two upgrade streams | Two containers, one codebase of ours | One artefact, no isolation |
| Data consistency | Duplicate transaction state | Engine owns lifecycle | Shared DB, coupled migrations |
| Upgrade cost | Two upstreams to track | One upstream, pinned | Fork both, forever |
| Scalability | Unclear ownership under load | Scales on our layer | Bottlenecked by merge complexity |

## 3. Recommendation

**Option B.** Reasons, in order of weight:

1. **The merchant model decides it.** UPI Gateway is single-tenant by schema. Making it multi-tenant is a rewrite of its core, not an integration.
2. **One vendor stack is a staffing constraint.** Two engineers cannot defend a Rust engine and a PHP application and still build a product.
3. **The one capability worth keeping is a pattern, not code.** The `pending()` verifier contract and the UTR workflow port in days; the Laravel app does not port at all.
4. **The unofficial verifier is disqualifying.** Anything in the money path must be documented and signed.
5. **Hyperswitch already carries the connectors.** The reason to keep a second stack — UPI depth — is addressed by validating two connectors, not by operating another product.

## 4. Integration design (Option B)

| Boundary | Mechanism | Contract |
|---|---|---|
| Platform → Engine | HTTPS, JSON, engine API | Typed client, per-endpoint timeouts, contract tests |
| Engine → Platform | Webhook (engine event) | Signature verified, event deduped by id, mapped to our vocabulary |
| Platform → Provider (read-only) | Settlement API or file upload | Only for reports; never for payment initiation |
| Merchant → Platform | `/v1` REST + webhooks out | Versioned, idempotent, signed |
| Browser → Engine | Never | Hosted links only, no engine credentials in a browser |

## 5. What each system is allowed to know

| Fact | Engine | Platform | Merchant |
|---|---|---|---|
| Full payment state | Yes (owner) | Mirrored, normalised | Public status only |
| Provider credentials | Reference only | Encrypted owner | Never |
| Merchant permission to route | No | Owner | Visible, read-only |
| Settlement and cost | No | Owner | Their own only |
| Customer PII | Minimal, per connector need | Minimised, hashed where possible | Their own transaction |

## 6. Migration path if Option B proves wrong

Documented, because a plan that cannot change is a plan that will be wrong silently:

- If connector depth is insufficient for UPI (P6 evidence), add our own adapter behind `engine_client` — the interface does not change.
- If engine limits routing expressiveness (P6), move routing into our layer and use the engine only as a connector executor.
- If the engine must be patched, fork at P6 with an ADR, accepting the merge cost.
- If UPI Gateway's rotation model proves necessary, port that behaviour into `upi_ops` — still without deploying the app.

## 7. Verdict

Option B, with the boundaries in §4 and the fallbacks in §6. Recorded as ADR-001 and ADR-002.
