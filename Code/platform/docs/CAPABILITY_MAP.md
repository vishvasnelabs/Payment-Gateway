# Capability map — what Hyperswitch provides, what Nelabs must build

**Status:** assessment for discussion. Nothing here is implemented.
**Date:** 8 December 2026
**Method:** read the pinned engine source (`~/hyperswitch` @ `2026.11.11.1-hotfix12`),
the control-centre source (`juspay/hyperswitch-control-center`, HEAD 8 Dec 2026),
and our own frozen contract. Every row names its evidence. Where capability was
declared but not exercised, it says so.

Four buckets:

- **A — available as-is.** Reuse; no development.
- **B — available, needs configuration or integration.** Days, not weeks.
- **C — partial; needs extension.** Real work, bounded.
- **D — missing; Nelabs must build.**

---

## A · Available as-is — reuse, do not rebuild

| Capability | Where it lives | Evidence |
|---|---|---|
| Create / retrieve payment | `POST /payments`, `/v2/payments` | `routes/app.rs` scope `/payments` |
| **Read provider state again (sync)** | `POST /payments/{id}/sync` | `web::resource("/sync")` in `routes/app.rs` |
| Refunds (create, retrieve, list) | `/refunds`, `/v2/refunds` | engine scopes |
| Connector configuration + onboarding | `/connector_onboarding`, control-centre **Connectors** | CC `src/screens/Connectors` |
| Provider/merchant accounts, profiles, organisations | `/v2/merchant-accounts`, `/v2/profiles`, `/v2/organizations` | engine scopes |
| API keys | `/v2/api-keys`, `/key` | engine scopes |
| Webhooks + relay | `/webhooks`, `/webhooks/relay`, `/v2/webhooks` | engine scopes |
| Routing: single, priority, volume split, advanced rules | `/routing`, `/v2/routing-algorithms` | `RoutingAlgorithm::{Single,Priority,VolumeSplit,Advanced}` |
| Success-based routing | `/success_based` | engine scope |
| 3DS / authentication / exemptions | `/authentication`, `/three_ds_decision` | engine scopes; CC `ThreeDSFlow`, `ThreeDsExemptionFlow` |
| Disputes | `/disputes` | engine scope |
| Payment links | `/payment_link`, CC **PaymentLinks** | engine scope + CC screen |
| Mandates / subscriptions | `/mandates`, `/subscriptions` | engine scopes |
| Blocklist, GSM, fraud signals | `/blocklist`, `/gsm`, `/v2/gsm` | engine scopes |
| Surcharge / fee decisioning | `crates/router/src/core/surcharge_decision_config.rs`, CC **Surcharge** | source + CC screen |
| File upload (settlement files, reports) | `/files` | engine scope |
| Operator console for all of the above | control centre, 45 screen modules | `src/screens/` |

**Consequence.** Payments CRUD, refunds, connector management, key management,
webhook delivery and routing configuration do **not** need building. Parts of
`services/payments` that mirror them are candidates for deletion.

---

## B · Available — configuration or integration only

| Capability | What is needed | Effort |
|---|---|---|
| Analytics dashboards | engine ships analytics routes behind `olap`; CC has `Analytics` + `NewAnalytics`. Needs OLAP (OpenSearch) configured and populated | config + validation |
| Branding | `config/config.toml` (`logo_url`, `favicon_url`), `config/theme.json` | done this cycle |
| Merchant ↔ provider permission **linkage** | engine holds accounts and connectors; our evidence model must *reference* them, not duplicate them | design in D below |
| Multi-tenant console build | CC module flags per deployment | config |
| UPI Intent on paytm/phonepe | needs UCS deployed; declared in matrix/config, **not exercised** | deploy + test |
| Runtime capability discovery | `GET /feature_matrix` | already used |

---

## C · Partial — needs a bounded extension

| Capability | What exists | What is missing | Owner |
|---|---|---|---|
| **Intelligent routing** | rule-based, volume, priority, success-based | our business rules: provider permission gate, UPI capability, cost weighting, merchant policy ordering | Nelabs — as *inputs* to engine rules, not a replacement engine |
| **Cost intelligence / KPIs** | surcharge decisioning; per-payment fee fields | cost per provider per merchant, effective MDR, savings vs baseline, KPI set | Nelabs |
| **Roles and permissions** | engine `/role`, `/v2/users`; CC **UserManagement** | merchant-scoped roles (admin/operator/viewer), permission evidence, audit immutability | Nelabs |
| **Verification semantics** | `/sync` reads provider state | **policy**: queue, cadence, never-reroute-on-unknown, escalation, customer copy | Nelabs (built) |
| **UPI intent rendering** | connectors declare intent; no QR declared anywhere | capability fail-closed rendering, placeholder refusal, expiry window | Nelabs (built) |
| **Webhooks → merchant notifications** | engine delivers events | merchant-facing notification preferences and replay UX | Nelabs |
| **Audit trail** | engine audit flag | immutable merchant-facing audit of permission and status changes | Nelabs (built) |

---

## D · Missing — Nelabs must build

| Capability | Why the engine cannot | Status |
|---|---|---|
| **UTR capture and evidence rules** | no UTR concept in the engine — a UTR is bank evidence, not a provider status | built, tested (`utr.ts` rules, `utr_store.ts` durable log with a cap of 5, migration 024) |
| **Verification queue and escalation** | engine retries *payments*; we verify *outcomes*. Different state, different risk | built, tested (`queue.ts`, `scheduler.ts`) |
| **Provider permission + compliance gate** | engine has no evidence model; D8 defines merchant authorisation + captured terms | built, tested |
| **Fund-neutrality enforcement** | engine ships payouts and settlement — features we must be able to prove absent | built as a CI gate |
| **Settlement reconciliation** | `/files` uploads files; no reconciliation engine against our records | **not built** |
| **Merchant onboarding for Indian SMBs** | engine onboarding is engineer-facing | partial |
| **Customer-facing copy contract** | none | built, 18 codes tested |
| **Checkout for Indian methods** | CC previews SDK; no hosted Indian checkout | **not built** (8.3) |

---

## Minimum additional development

Everything in D, plus the extension half of C:

| # | Item | Estimate |
|---|---|---|
| 1 | UTR + verification queue + policy (**done**) | — |
| 2 | Permission evidence + compliance gate (**done**) | — |
| 3 | Customer copy contract (**done**) | — |
| 4 | Routing *inputs*: permission, capability, cost weighting into engine rules | 1 wk |
| 5 | Cost intelligence KPIs | 1 wk |
| 6 | Merchant-scoped roles + audit surface | 1 wk |
| 7 | Settlement reconciliation | 2 wk |
| 8 | Indian checkout (8.3) | 1 wk |
| 9 | Console integration (CC fork or our console) | 2–4 wk |

**Roughly 8–10 weeks of genuinely Nelabs-specific work** — against a plan that
had assumed considerably more, because the engine already owns payments,
refunds, connectors, routing primitives, disputes, links, 3DS and keys.

---

## What this assessment implies for work already done

| Our artefact | Verdict under this strategy |
|---|---|
| `failover.ts`, `scheduler.ts`, `breaker.ts` | **delete** — engine routing + health do this |
| `payments.ts`, refunds plumbing | **delete** — engine does this |
| `utr.ts`, `utr_store.ts`, `queue.ts`, `copy.ts`, `report.ts` | **keep** — nothing in the engine covers them |
| permission gate, audit, tenancy | **keep** — engine has no evidence model |
| `apps/console` (React, 8.2) | **superseded** if the CC fork proceeds; kept until the fork passes the same screens |
| `apps/ui` tokens and fixtures | **keep** — fixtures and state contract outlive any UI choice |

---

## Open questions for approval

1. Does "reuse Hyperswitch as much as possible" extend to **deleting our
   payments plumbing** and treating the engine as the payments system of record?
   That is the logical conclusion of this map, and it is a larger change than
   swapping a UI.
2. Settlement reconciliation (D6) presumes a settlement file from providers.
   Which provider produces one we can consume first?
3. Analytics (B) needs OLAP running. Is deploying OpenSearch in scope for P8–P9?
