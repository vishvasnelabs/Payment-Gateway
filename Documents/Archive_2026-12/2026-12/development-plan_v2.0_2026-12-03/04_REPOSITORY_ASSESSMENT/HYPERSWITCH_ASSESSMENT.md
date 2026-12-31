# HYPERSWITCH — TECHNICAL ASSESSMENT

**Inspected:** `~/hyperswitch` at commit `6eaaaa2`, 2026-11-24, tag `2026.11.11.1-hotfix12`. Every figure was observed on that date; inferences are labelled.

## 1. Identity

| Fact | Value | How observed |
|---|---|---|
| Licence | Apache 2.0 | `LICENSE` |
| Version | `2026.11.11.1-hotfix12` | `git describe --tags` |
| Last commit | 2026-11-24 | `git log -1` |
| Language | Rust, multi-crate workspace | `Cargo.toml`, `crates/` |
| Crates | 38 | `ls crates` |
| Connectors | 332 modules | `ls crates/hyperswitch_connectors/src/connectors \| wc -l` |
| Tests | ~980 test attributes | `grep -rc '#\[test\]\|#\[tokio::test\]'` |
| Compose services | 32 | `grep -c 'image:' docker-compose.yml` |

## 2. Architecture

| Layer | Function | Relevance |
|---|---|---|
| `router` | HTTP API: payments, refunds, disputes, customers, payment methods, payment links, api_keys, routing, configs, analytics_report, admin | The integration surface |
| `hyperswitch_connectors` | 332 provider implementations behind a connector trait | The reason to adopt it |
| `euclid` | Rule engine and routing strategies | Holds basic routing; cannot express our permission gate |
| `storage_impl` / `diesel_models` | Diesel persistence, one schema module per entity | Its database, not ours |
| `scheduler`, `drainer` | Background execution and outbound events | Partly duplicates our worker needs |
| `payment_link` | Hosted payment links | Candidate for checkout v1 |
| Vault | Card tokenisation | Not used in v1 |

## 3. Observed runtime behaviour

1. **Startup is configuration-gated.** The router validates `payment_callback` per tenant and exits with `InvalidConfigurationValueError` when the row is absent. Healthy behaviour, but it must be automated.
2. **Failed configuration reads are negatively cached.** After a crash the null result persisted in Redis with a 48-hour TTL; fixing the database alone did not fix the boot. Any deployment automation must invalidate that key when seeding.

**Recommendation:** treat engine bring-up as code — seed, cache invalidation, health gate — and prove it in CI. This is a P4 task derived from observation, not a discovery to repeat.

## 4. Capability classification

| Capability | Verdict | Evidence | Phase |
|---|---|---|---|
| Payment and refund lifecycle | **Reuse as-is** | Core route modules, state machine | P6 |
| Connector library | **Reuse as-is** | 332 modules | P6 |
| Connector configuration | **Configure** | Merchant and connector accounts via API | P6 |
| Routing rules | **Extend** | Euclid exists; permission gate and explanation are ours | P6 |
| Webhooks to merchants | **Configure + wrap** | Delivery exists; our vocabulary wraps it | P6 |
| Payment links | **Configure** | `payment_link` crate | P8 |
| Reconciliation module | **Reject for v1** | Not present as a router module in this build; not verified | P10 builds ours |
| Cost observability | **Reject for v1** | Advertised, not verified in this build | P10 builds ours |
| Admin API | **Reject exposure** | Exists; internal only | — |
| Card vault | **Reject for v1** | Not needed; PCI scope | — |

## 5. Repository risks

| Risk | Likelihood | Impact | Handling |
|---|---|---|---|
| Upstream breaking change | Medium | Medium | Pin digest; contract tests fail the build |
| Connector quality varies by provider | High | Medium | Per-provider validation in P6; accept or extend consciously |
| Operational weight (Postgres, Redis, workers) | Certain | Low | Separate compose project, resource limits |
| Configuration model assumes its own tenancy | Certain | Low | Mapping layer in `engine_client` |
| Rust unavailable on the team machine | Certain | Low | Container-first; install only if a patch is required |

## 6. What must not be assumed

- That a connector supports UPI intent, QR and polling equally — validate per provider.
- That "refunds supported" means partial refunds.
- That reconciliation or cost modules are usable; neither was verified.
- That API availability implies commercial permission to orchestrate — it does not.

## 7. Verdict

**Adopt as the payment engine, unmodified, pinned and contract-tested.** It removes an estimated four to six months of connector and lifecycle work. It supplies none of the product: permissions, decisions, cost, reconciliation, UPI operations and merchant experience are ours.
