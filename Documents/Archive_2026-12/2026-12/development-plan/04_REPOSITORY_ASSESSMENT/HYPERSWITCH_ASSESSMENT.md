# HYPERSWITCH — TECHNICAL ASSESSMENT

**Inspected:** `~/hyperswitch` at commit `6eaaaa2`, 2026-11-24 · **Document version:** 1.0 · 2026-12-03
Every figure below was observed in the repository on that date. Where something is inferred rather than seen, it is labelled.

## 1. Identity and health

| Fact | Value | Source |
|---|---|---|
| Licence | Apache 2.0 | `LICENSE` |
| Release tag | `2026.11.11.1-hotfix12` | `git describe` |
| Last commit | `6eaaaa2`, 2026-11-24 | `git log -1` |
| Language | Rust, multi-crate workspace | `Cargo.toml` |
| Workspace size | 38 crates | `ls crates` |
| Connectors | 332 connector modules | `ls crates/hyperswitch_connectors/src/connectors` |
| Tests | ~980 test attributes across crates | `grep -rc '#\[test\]\|#\[tokio::test\]'` |
| Compose services | 32 defined services | `docker-compose.yml` |
| Maintenance | Active; hotfix tags within the current release line | tags and commit dates |

**VERIFIED:** the project is alive, licensed permissively, and large. That combination is the whole argument for building on it rather than beside it.

## 2. Architecture as observed

| Layer | What exists | Relevance to us |
|---|---|---|
| `router` | HTTP API, route modules for payments, refunds, disputes, customers, payment methods, payment links, api_keys, routing, configs, analytics_report, admin | The engine API we call |
| `hyperswitch_connectors` | 332 provider integrations behind a connector trait | Removes the single largest build cost |
| `euclid` | Rule engine and routing strategy families | Can hold basic routing; cannot express our permission gate |
| `storage_impl` / `diesel_models` | Diesel-based persistence, one schema module per entity | Their DB, not ours |
| `scheduler`, `drainer` | Background execution and outbound event delivery | Duplicate of our worker needs; use theirs where it fits |
| `payment_link` | Hosted payment link creation | Candidate for checkout v1 |
| Control centre | Separate repository/image (React) | Internal ops only; not merchant-facing |
| Vault | Card tokenisation available | Out of scope for v1; we store no card data |

## 3. Operationally observed behaviour

Running the stack locally during research produced two findings that matter for planning:

1. **Startup is configuration-gated.** The router validates `payment_callback` per tenant at boot and panics with `InvalidConfigurationValueError` if the row is absent. This is healthy (fail fast) but must be automated in our deployment, or every fresh environment dies on first start.
2. **A failed configuration read is negatively cached.** After a crash, the null result was cached in Redis with a 48-hour TTL, so fixing the database alone did not fix the boot. Any deployment automation must invalidate the cache as part of seeding.

**RECOMMENDATION:** treat engine bring-up as code (seed + cache invalidation + health gate), never as a manual checklist. This is a P4 task, not a discovery to be repeated.

## 4. Capability assessment

| Capability | Status | Evidence | Our decision |
|---|---|---|---|
| Payment and refund lifecycle | Production-grade, widely deployed | Core route modules and state machine | **Reuse** |
| Connector coverage | 332 modules, uneven per provider | Directory count; per-provider capability unverified | **Reuse with per-provider validation** |
| Routing rules | Exists (Euclid strategies) | `crates/euclid` | **Extend** — permission gate and explainability are ours |
| Webhooks to merchants | Exists, signed and retried | Event delivery modules | **Wrap** with our event vocabulary |
| Payment links / hosted page | Exists | `crates/payment_link` | **Reuse**, theme it |
| Reconciliation | Advertised as a module; not a core router feature in this workspace | Not found as a router module | **Build ours**; revisit if the module matures |
| Cost observability | Advertised; not verified in this build | — | **Build ours** from settlement data |
| Multi-merchant structure | Merchant accounts and profiles | Storage schemas | **Reuse** as isolation boundary |
| Admin API | Exists (`admin` routes) | Route modules | **Do not expose**; internal only |
| Card vault | Exists | Vault modules | **Not used** in v1 |

## 5. Risks introduced by depending on it

| Risk | Likelihood | Impact | Handling |
|---|---|---|---|
| Upstream breaking change between releases | Medium | Medium | Pin the image; contract tests in CI; upgrade deliberately |
| Connector quality varies by provider | High | Medium | P1 validation per provider; accept or extend consciously |
| Operational weight (Postgres, Redis, workers) | Certain | Low | Two compose projects; documented resource limits |
| Configuration model assumes tenants we must map | Certain | Low | Mapping layer in `engine_client` |
| Rust toolchain absent on the team machine | Certain | Low | Container-first; install only if a patch is required |

## 6. What we must never assume

- That a connector supports UPI intent, QR and status polling equally. Validate per provider.
- That "refunds supported" means full and partial. Assume full only until proven.
- That the shipped reconciliation or cost modules are usable. Neither was verified in this build.
- That an API existing means a provider permits our use of it. Permission is a commercial fact, not a technical one.

## 7. Verdict

**Adopt as the payment engine, unmodified, pinned, and contract-tested.** It removes roughly four to six months of connector and lifecycle work. It does not provide the product: permissions, decisions, cost, reconciliation, merchant experience and UPI operations are ours.
