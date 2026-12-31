# Development Blueprint — India-First Payment Orchestration Platform

**Version:** 1.0 · **Date:** 2026-12-02 · **Status:** for review and approval — no code written, no repository, database, Docker service or infrastructure changed.
**Source of truth:** `India_First_Payment_Orchestration_Product_Proposal_Final.docx`. This document does not change product direction; it describes how to build what that proposal approved.

---

## 1. Review of existing code and environment

### 1.1 Hyperswitch — the engine we should not rebuild

Reviewed at `~/hyperswitch` (running locally since 2026-11-30).

| Fact | Value |
|---|---|
| Licence | Apache 2.0 — free to run, modify and self-host; NOTICE must be preserved if we fork |
| Language | Rust, single deployable router + supporting workers |
| Workspace size | 38 crates (`router`, `hyperswitch_connectors`, `euclid`, `storage_impl`, `diesel_models`, `payment_link`, `scheduler`, `drainer`, …) |
| Connectors | **332 connector modules** in `crates/hyperswitch_connectors/src/connectors` |
| Routing | `euclid` rule engine with strategy families (priority, volume split, advanced/DSSA) |
| API surface | Route modules for payments, refunds, disputes, customers, payment methods, payment links, api_keys, routing, configs, analytics_report, user/admin |
| Persistence | Diesel ORM, one schema module per entity (business_profile, api_keys, payment_attempt, refund, …) |
| Control centre | Separate repository/image (not in this workspace) — React |
| Verification | Running stack verified: router healthy, control centre at :9000, Superposition config service, `payment_callback` launch gate |

**What this means:** connector plumbing, payment/refund lifecycle, routing rules, payment links, disputes and multi-merchant structures already exist and are maintained by a large upstream project. Rebuilding them would burn months and produce something strictly worse.

### 1.2 UPI Gateway — patterns worth copying, code worth not depending on

Reviewed at `~/Desktop/UPI_Gateway_2026-12/Code/upi-gateway` (built and run on 2026-12-01).

| Fact | Value |
|---|---|
| Stack | Laravel 12 / PHP 8.3 / MySQL, 24 migrations, 19 tables |
| Domain models | `Order`, `PaymentAccount`, `User`, `WebhookLog`, `WebhookOutbox`, `VerificationNode`, `AdminAuditLog`, `VerificationLeaseRecoveryAudit` |
| Verifier design | `Verifier` interface: `check(Order): VerificationResult` — never throws for "not paid yet", returns `pending()`; implementations for Paytm PG, Paytm for Business (unofficial), PhonePe PG, manual UTR, hosted checkout |
| Webhook design | HMAC-SHA256, timestamp window, event id + sequence for merchant-side dedupe/order |
| UPI specifics | QR + `upi://` intent generation, per-merchant UPI accounts, rotation mode + daily limits, manual UTR review |
| API surface | Only 3 API endpoints (`POST /orders`, `GET /orders/{id}`, `GET /accounts`); 62 web routes carry the UI |

**What this means:** the *patterns* are useful and directly inform our design — especially the verifier contract (`pending` is a state, not an exception), the UTR review queue, and outbox-based webhooks. The Laravel code itself is a single-tenant deployment with an unofficial Paytm integration; it is not a foundation we should fork.

### 1.3 Development environment — what exists, what is missing

| Component | Status | Consequence |
|---|---|---|
| Docker Desktop 29.9.3 | Running | Hyperswitch (12 containers) + UPI Gateway (2) already occupy ~9.7 GB of the VM |
| Node.js 24.22 / npm 11.19 | Installed | Our India layer and dashboards can be built today |
| **Rust toolchain (rustc/cargo)** | **Missing** | Compiling Hyperswitch from source is not possible yet; we run published images |
| PHP / Composer | Missing (UPI Gateway runs in Docker) | Irrelevant to our build |
| psql / redis-cli clients | Missing | Use `docker exec` for now |
| Hardware | 10 cores, 16 GB RAM, 708 GB free | Enough for dev + one local Hyperswitch; not enough for two full stacks plus OpenSearch |

**Environment decisions:** install Rust only if we fork Hyperswitch (Phase 3 at the earliest). Until then we consume upstream images, keep our own services in TypeScript, and give our stack its own compose project so it does not fight the existing one for memory.

---

## 2. Technical architecture

### 2.1 Decision record

| ID | Decision | Alternative rejected | Why |
|---|---|---|---|
| ADR-1 | **Run upstream Hyperswitch unmodified as the payment engine**; build the India layer as separate services alongside it | Fork Hyperswitch and modify internals | 332 connectors and a live routing engine are maintained upstream; a fork means permanent merge debt. We fork only when a required hook does not exist. |
| ADR-2 | **Pilot on Mode A** (our cloud, provider credentials encrypted with KMS); **Mode B** (merchant-side agent) is a Phase 5 deliverable | Pilot on Mode B | Merchant-side packaging does not exist yet; mid-market merchants accept encrypted custody under a DPA. Mode B remains the long-term differentiator and is not dropped. |
| ADR-3 | Hyperswitch DB is the **system of record for payment state**; our DB owns tenancy extensions, permissions, settlements, cost and decisions | One merged database | Avoids coupling to upstream schema churn; keeps upgrade path clean |
| ADR-4 | **Provider permission registry is a hard gate** in provider selection, fail-closed | Treat permission as documentation | A provider without written permission must be technically impossible to route to, not merely discouraged |
| ADR-5 | **No payout, split-settlement or merchant-balance code path exists at all** | Feature flags to disable them | Fund neutrality is enforced by absence plus tests, not by configuration |

### 2.2 Components

```
                        ┌──────────────────────────────────────────┐
  Merchant dashboard ──▶│  Control plane (Next.js + TS service)    │
  Internal admin    ──▶ │  onboarding · permissions · cost · recon │
                        └───────┬──────────────────────┬───────────┘
                                │                      │
                    routing + payment APIs      settlement files/APIs
                                │                      │
                        ┌───────▼────────┐     ┌───────▼────────────┐
                        │ Hyperswitch    │     │ Settlement ingest   │
                        │ (unmodified)   │     │ + cost attribution  │
                        │ connectors     │     └───────┬────────────┘
                        │ routing, recon │             │
                        └───────┬────────┘             │
                                │ HTTPS                │
                        ┌───────▼────────┐             │
                        │ Payment        │             │
                        │ providers      │─────────────┘
                        └────────────────┘  (reports, APIs)
```

| Component | Owns | Built with | Phase |
|---|---|---|---|
| Payment engine | Connector calls, payment/refund lifecycle, routing rules, webhooks to merchants | Hyperswitch (upstream image) | 1 |
| Control plane API | Merchants, onboarding, provider accounts, permission registry, decisions, cost, reports | TypeScript service (Fastify) + Postgres | 1 |
| Dashboards | Merchant dashboard, internal admin | Next.js (App Router), React | 2 |
| Checkout | Hosted payment page for merchants without their own UI | Next.js route + Hyperswitch payment links | 1 |
| Settlement service | File/API ingestion, normalisation, matching, cost attribution | TypeScript worker + Postgres | 2 |
| Decision ledger | Persists routing inputs/exclusions/reason per attempt and links to the Hyperswitch attempt id | Postgres table + API | 3 |
| Provider permission registry | Signed permission records per provider, scope, dates, evidence | Postgres table + admin UI + selection guard | 3 |
| Notification service | Merchant webhooks with signature, retries, replay | TypeScript worker | 2 |

### 2.3 Runtime topology

Two compose projects, separate networks, no shared volumes:

1. `hs-engine` — Hyperswitch stack (router, Postgres, Redis, config service, control centre for internal use only).
2. `platform` — our API, worker, dashboards, and a Postgres instance for platform data.

For local development both run on one machine; in staging they are separate hosts. The pilot runs one engine instance for all pilot merchants (Mode A), with merchant isolation enforced by Hyperswitch merchant accounts plus our tenant scoping.

---

## 3. UI/UX specifications

### 3.1 Merchant dashboard

| # | Screen | Purpose | Key elements | Phase |
|---|---|---|---|---|
| M1 | Overview | One-glance health | Today's volume, success rate vs 7-day baseline, pending-verification count, settlement due, open exceptions, cost this month | 2 |
| M2 | Payments | Find and act on a payment | Filters (date, method, provider, status, amount band), saved views, bulk export, status chips incl. `PENDING_VERIFICATION` | 2 |
| M3 | Payment detail | Explain what happened | Timeline of attempts and status events, **route explanation card** (eligible providers, exclusions with reasons, chosen route), provider references, actions (verify status, resend webhook) | 3 |
| M4 | Refunds | Issue and track refunds | List, create refund (full in MVP), provider reference, state | 3 |
| M5 | Settlements | Reconcile money | Settlement batches, matched/unmatched value, UTR, fee + GST breakdown per line, exception queue | 2 |
| M6 | Cost analysis | Show true cost | Cost by provider, method, amount band; effective cost % vs measured baseline; export | 2 |
| M7 | Provider accounts | Connect and manage | Per-provider card: status, permitted methods (from permission registry), credential rotation, last successful call | 1 |
| M8 | UPI operations | Handle UPI's messy states | Pending-verification queue, UTR submission review, ageing, resolution actions | 2 |
| M9 | Routing rules | Set preferences | Rule list, priority, conditions (method, amount band, provider), "explain this rule" preview | 4 |
| M10 | Webhooks & API keys | Integrate safely | Endpoint list, signing secret rotation, delivery log with replay, key issue/revoke | 2 |
| M11 | Team & audit | Control access | Users, roles (owner/operator/viewer), audit trail of sensitive actions | 4 |

**Cross-cutting requirements:** every number drills to transactions; empty states explain what to do next; all money shown in ₹ with fees and GST separated; no claim of "savings" anywhere — verified and identified value are visually distinct.

### 3.2 Customer checkout

| State | What the customer sees | Rules |
|---|---|---|
| Method selection | Merchant branding, amount, enabled methods | Only methods the merchant's providers actually support |
| UPI handoff | QR for desktop, intent button for mobile, 5-minute countdown | Generated by the provider, never by us |
| Waiting | "Checking with your bank" with a live timer | No retry button while the status is unknown |
| Verifying | "Confirming your payment" | Triggered by webhook or poll; maximum one automatic verification cycle |
| Success | Receipt, order reference, merchant's return URL | Only after provider confirmation |
| Failure | Reason in plain language + retry | Retry only when the provider confirms failure |
| Unknown/timeout | "We're confirming your payment — do not pay again" | This screen is the product's promise; it must never be replaced by a generic error |

**Accessibility and performance:** mobile-first, ≤ 200 KB initial JS for the checkout route, works on 3G, no dependency on third-party fonts.

### 3.3 Internal admin dashboard

| # | Screen | Purpose | Phase |
|---|---|---|---|
| A1 | Merchants | Onboard, suspend, view health; agreement and DPA status | 1 |
| A2 | Provider permission registry | Record provider, permission scope, written evidence, effective and expiry dates; revoke instantly | 3 |
| A3 | Connector health | Per-provider success rate, latency, error mix, last failure | 2 |
| A4 | Decision replay | Pick a payment, replay why it routed as it did, export evidence pack | 3 |
| A5 | Settlement exceptions | Ageing queue across merchants, assignment, resolution notes | 2 |
| A6 | Cost anomalies | Fee or GST deviations vs expected, per merchant | 3 |
| A7 | Pilot dashboard | The seven pilot metrics, baseline vs current, per merchant | 4 |
| A8 | Audit log | Who did what, when, with before/after | 1 |

---

## 4. Backend modules and dependencies

Build order follows this graph; a module may not be started before everything it depends on is accepted.

```
config ─┬─▶ db ─┬─▶ tenancy ─┬─▶ provider_accounts ─┬─▶ permission_registry
        │       │            │                       │
        │       ├─▶ engine_client (Hyperswitch API) ─┴─▶ payments_api
        │       │                                        │
        │       ├─▶ decisions ◀──────────────────────────┘
        │       ├─▶ settlement_ingest ──▶ cost_engine ──▶ reporting
        │       └─▶ webhooks_out
        └─▶ observability (from day one, no dependencies)
```

| Module | Responsibility | Depends on | Owned by | Phase |
|---|---|---|---|---|
| `config` | Typed settings, secrets loading, environment separation | — | us | 1 |
| `db` | Migrations, connection pooling, tenant-scoped repository helpers | config | us | 1 |
| `tenancy` | Merchants, users, roles, API keys, scoping | db | us | 1 |
| `engine_client` | Typed client for Hyperswitch APIs; maps our merchant → engine merchant account | config | us | 1 |
| `provider_accounts` | Attach/detach provider accounts, credential lifecycle | tenancy, engine_client | us | 1 |
| `permission_registry` | Written permissions per provider; consulted before any route | provider_accounts | us | 3 |
| `payments_api` | Create/read payments, idempotency, error taxonomy | engine_client, permission_registry | us | 1 |
| `decisions` | Persist routing inputs, exclusions, reason; link to attempt | payments_api | us | 3 |
| `settlement_ingest` | Provider file/API ingestion, normalisation, dedupe | tenancy | us | 2 |
| `cost_engine` | Fee/GST attribution per transaction, benchmarks | settlement_ingest | us | 2 |
| `webhooks_out` | Signed merchant webhooks, retries, replay | payments_api | us | 2 |
| `reporting` | Aggregates for dashboards and exports | cost_engine, decisions | us | 2 |
| `upi_ops` | Pending-verification and UTR queues, verification scheduling | payments_api | us | 2 |
| `observability` | Structured logs, metrics, traces, audit | config | us | 1 |

---

## 5. Hyperswitch reuse versus gaps

| Capability | Hyperswitch today | Gap for us | Action |
|---|---|---|---|
| Provider connectors | 332 modules, maintained | Indian UPI depth varies by connector | **Reuse**; validate per provider in sandbox |
| Payment and refund lifecycle | Full state machine with attempts | Canonical `PENDING_VERIFICATION` semantics must be mapped to ours | **Reuse + map** |
| Routing rules | Euclid strategies, configurable | No permission gate; no merchant-facing explanation | **Extend** (registry guard + decision ledger) |
| Webhooks to merchants | Signed delivery, retries | Our event vocabulary and replay UI | **Reuse + wrap** |
| Payment links / hosted checkout | `payment_link` crate exists | Branding and UPI-specific states | **Reuse + theme** |
| Reconciliation | Advertised module; generic | Indian settlement files, GST, UTR-level matching | **Build** (our settlement service) |
| Cost observability | Module exists upstream | Merchant-specific effective cost from settlement data | **Build on our side** |
| Control centre | React app, internal ops | Merchant-facing product UX, permission registry, UPI ops | **Build our own** |
| Vault / tokenisation | Available | Not needed for MVP (no card storage) | **Defer** |
| Multi-tenancy | Merchant accounts, profiles | Merchant-facing onboarding and scoping | **Reuse + wrap** |

**Rule:** if Hyperswitch already exposes it through an API, we call it. We write code only where the table says Build or Extend.

---

## 6. Database and API design

### 6.1 Ownership split

| Concern | System of record |
|---|---|
| Payment, attempt, refund, dispute state | Hyperswitch (its Postgres) |
| Merchant, users, roles, API keys | Our Postgres |
| Provider accounts and permissions | Our Postgres (credentials encrypted; engine holds the connector reference) |
| Settlement files, lines, matches | Our Postgres |
| Cost attribution, decisions, audit, pilot metrics | Our Postgres |

Cross-system rule: every row in our DB that refers to a payment stores `engine_payment_id` plus `merchant_id`; nothing is duplicated that the engine owns.

### 6.2 New tables (our schema)

| Table | Purpose | Key columns |
|---|---|---|
| `merchant` | Tenant | `id`, `name`, `status`, `engine_merchant_id`, `agreement_ref`, `dpa_signed_at` |
| `app_user` | Dashboard users | `id`, `merchant_id`, `email`, `role`, `status` |
| `api_key` | Merchant API keys | `id`, `merchant_id`, `prefix`, `hash`, `scopes`, `revoked_at` |
| `provider_account` | Provider link | `id`, `merchant_id`, `provider`, `engine_connector_account_id`, `status`, `credential_version` |
| `provider_permission` | Written permission | `id`, `provider`, `scope`, `evidence_ref`, `granted_at`, `expires_at`, `revoked_at`, `recorded_by` |
| `settlement_file` | One uploaded/received report | `id`, `merchant_id`, `provider`, `period`, `hash`, `rows`, `status` |
| `settlement_line` | Normalised row | `id`, `settlement_file_id`, `provider_payment_id`, `amount`, `fee`, `tax`, `utr`, `type`, `matched_payment_id` |
| `cost_attribution` | Per-transaction cost | `id`, `merchant_id`, `payment_id`, `method`, `amount_band`, `fee`, `tax`, `effective_pct`, `source` |
| `routing_decision` | Explainability | `id`, `payment_id`, `attempt_no`, `candidates jsonb`, `exclusions jsonb`, `scores jsonb`, `chosen_provider`, `reason_code`, `created_at` |
| `upi_task` | Pending/UTR work | `id`, `merchant_id`, `payment_id`, `kind` (`pending_verification`/`utr_review`), `state`, `attempts`, `due_at`, `resolved_at` |
| `audit_event` | Immutable trail | `id`, `merchant_id`, `actor`, `action`, `target`, `before jsonb`, `after jsonb`, `created_at` |
| `pilot_metric_daily` | Pilot evidence | `date`, `merchant_id`, `success_rate`, `p50_latency`, `p95_latency`, `cost_per_txn`, `duplicates`, `status_incidents` |

### 6.3 Public API (v1)

| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/payments` | Create a payment; `Idempotency-Key` required |
| GET | `/v1/payments/{id}` | Status, attempts, decision summary |
| POST | `/v1/payments/{id}/verify` | Force a status verification (rate-limited) |
| POST | `/v1/refunds` | Full refund (MVP) |
| GET | `/v1/settlements` | Batches and match status |
| GET | `/v1/costs` | Cost aggregates by provider and method |
| POST | `/v1/webhooks/endpoints` | Register merchant webhook endpoint |

Outbound events: `payment.succeeded`, `payment.failed`, `payment.pending_verification`, `payment.resolved`, `refund.succeeded`, `refund.failed`, `settlement.matched`, `settlement.exception`.

### 6.4 Conventions

- **Idempotency:** key + request hash stored; same key with different body → `409`.
- **Unknown is a state:** `PENDING_VERIFICATION` is returned as a first-class status, never mapped to `failed`.
- **Errors:** `{ type, code, message, retriable, request_id }` with a canonical code list shared with the dashboard.
- **Versioning:** URL version (`/v1`); additive changes only within a version.
- **Pagination:** cursor-based on all list endpoints.

---

## 7. Security and testing

### 7.1 Security requirements

| Area | Requirement |
|---|---|
| Fund neutrality | No payout, split, balance or escrow tables or endpoints; a CI check greps for forbidden routes/tables and fails the build |
| Provider credentials | AES-256-GCM envelope encryption, per-tenant data keys, KEK in KMS; decryption only inside the connector call path; never logged |
| PCI scope | No card data stored; hosted checkout or provider tokenisation only; SAQ-A/A-EP target |
| Data residency | All data in an India region; documented sub-processors; no cross-border egress |
| PII | Customer name/email/phone hashed or dropped at ingest; retention policy in code, not in a wiki |
| AuthN/AuthZ | Merchant API keys (hashed), dashboard sessions with MFA, role checks server-side on every route |
| Webhooks | Inbound: provider signature verification; outbound: HMAC with timestamp, replay protection, event ids |
| Audit | Append-only `audit_event` for permissions, credentials, refunds, manual status actions |
| Rate limits | Per merchant and per IP on create/verify endpoints |

### 7.2 Test strategy

| Layer | What | Gate |
|---|---|---|
| Unit | Pure functions: cost maths, status mapping, permission evaluation, signature verification | ≥ 90 % on `cost_engine`, `permission_registry`, status mapping |
| Contract | Our client against Hyperswitch API; each provider against its sandbox with recorded fixtures | Green per provider before that provider is enabled |
| Integration | Payment create → provider → webhook → settlement → cost, against a fake provider | Every API endpoint covered |
| Chaos | Timeout, 5xx, dropped webhook, out-of-order events, duplicate delivery | Zero duplicate charges; zero `failed` on unknown outcomes |
| Permission | Attempt to route to a provider without written permission | Must fail closed, with an audit event |
| Security | Secret redaction scan, cross-tenant read attempts, signature tamper | Zero findings |
| Pilot rehearsal | Full flow with the real merchant's own providers in sandbox | Signed off before go-live |

---

## 8. Phased roadmap

Effort assumes 1 tech lead, 2 backend engineers, 1 frontend engineer, part-time DevOps — about 4 people.

| Phase | Weeks | Deliverables | Depends on | Acceptance criteria |
|---|---|---|---|---|
| **0. Decisions and setup** | 1–2 | ADR sign-off, Rust/Node toolchains, two compose projects, staging skeleton, provider sandbox accounts requested | Proposal approved | Environment reproducible from a README in < 1 hour; sandbox credentials in hand or formally requested |
| **1. Engine + payments** | 3–6 | Hyperswitch running unmodified; `tenancy`, `engine_client`, `provider_accounts`, `payments_api`; one provider live in sandbox; hosted checkout | Phase 0 | A test payment completes end-to-end through one provider; idempotent replay returns the same payment; unknown status surfaces as `PENDING_VERIFICATION` |
| **2. Money truth** | 7–10 | Settlement ingest (file-first), cost engine, merchant dashboard M2/M5/M6/M7/M8, notification service | Phase 1 | Settlement file for a pilot month reconciles ≥ 90 % of value; cost per transaction recomputes to the provider's total within ₹1 per batch |
| **3. Explainability + permission gate** | 11–14 | Permission registry (A2) enforcing selection, decision ledger, payment detail explanation (M3), second provider, connector health (A3) | Phase 2 | Routing to a non-permitted provider is impossible; every payment has a replayable decision record |
| **4. Pilot hardening** | 15–18 | Pilot instrumentation (A7), audit log (A8), runbooks, on-call, security review with pilot merchant | Phase 3 | Pilot dashboard populates all seven metrics; security review passed; rollback rehearsed |
| **5. Pilot run** | 19–24 | 4-week baseline, 30-day measurement, weekly review, report | Phase 4 | Metrics captured without gaps; zero duplicate charges; decision memo produced |
| **6. Post-pilot** | > 24 | Mode B merchant-side agent spike, reconciliation deepening, third provider | Pilot report | Go/no-go on Mode B informed by merchant security feedback |

**Critical path:** provider permission (external) → Phase 3 gate. If PayU or Easebuzz does not confirm in writing, Phase 3 ships with a single provider and the routing story stays untested — which is itself a valid pilot result.

---

## 9. MVP scope and pilot plan

**In scope for the pilot:** one or two providers, hosted checkout, payment + full refund, status verification with `PENDING_VERIFICATION`, settlement file ingest for those providers, cost attribution, merchant dashboard core (M1, M2, M5, M6, M7, M8), audit log, pilot metrics.

**Out of scope:** routing optimisation beyond a simple priority rule, partial refunds, disputes, card vault, Mode B agent, mobile app, QR issuance, multi-currency, payouts, split settlements, ML.

**Pilot design (per the proposal §6.6):** 3 merchants, 2 providers, 4-week baseline with no routing changes, then a 30-day measurement window. Metrics: success rate, provider performance, latency (p50/p95), actual cost per transaction, failure analysis, duplicate payments (target zero), incorrect-status incidents (target zero). No improvement percentages are promised in advance; targets are agreed after the baseline.

**Pilot exit criteria:** all seven metrics captured for every pilot day; zero duplicate charges; at least one cost discrepancy found and explained; merchants confirm the dashboard reflects reality; provider permissions documented in writing.

---

## 10. Open decisions and risks

| # | Item | Why it blocks | Owner | Needed by |
|---|---|---|---|---|
| 1 | Written provider permission (PayU/Easebuzz first) | Phase 3 gate; without it routing cannot be demonstrated | Business leadership | Week 12 |
| 2 | Legal opinion on PG vs PA for the operating model | Merchant-facing launch | Counsel | Week 6 |
| 3 | ADR-2 confirmation: Mode A for pilot, Mode B later | Affects credential custody and merchant security review | Founders | Week 2 |
| 4 | Settlement report access at each provider's plan tier | Phase 2 data source | Partnerships | Week 8 |
| 5 | Hyperswitch connector quality for the chosen providers (UPI edge cases) | Determines how much we extend vs accept | Engineering | Week 6 |
| 6 | Rust toolchain install vs container-only development | Contributor onboarding and debugging depth | Engineering | Week 2 |
| 7 | Merchant willingness to share settlement files | Phase 2 viability | Pilot conversations | Week 10 |

**Principal risks:** upstream Hyperswitch changes breaking our integration (mitigate with pinned image versions and contract tests); provider sandbox behaviour diverging from production (mitigate with pilot baselines); settlement file format drift (mitigate with versioned parsers and a mapping UI); the pilot producing no measurable improvement because there is only one provider (mitigate by treating that as a scoped finding, not a failure).

---

## 11. Approval requested

Approve: ADR-1 to ADR-5 (§2.1); the component ownership split (§2.2); the screen inventory and phasing (§3); the module build order (§4); the reuse-versus-build boundary (§5); the schema and API contracts (§6); and the roadmap with its acceptance criteria (§8). On approval, Phase 0 begins — toolchain, environment skeleton and sandbox account requests — with no product code until Phase 1 is explicitly cleared.
