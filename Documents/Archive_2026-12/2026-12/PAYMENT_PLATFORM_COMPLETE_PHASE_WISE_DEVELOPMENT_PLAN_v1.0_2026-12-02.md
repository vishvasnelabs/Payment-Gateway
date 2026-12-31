# Complete Phase-Wise Development Plan


**Version:** 1.0 · **Date:** 2026-12-02 · **Status:** execution plan for approval — planning only, nothing built or changed.
**Built on:** `India_First_Payment_Orchestration_Product_Proposal_Final.docx` (product direction) and `DEVELOPMENT_BLUEPRINT_v1.0` (architecture, module and screen IDs). This plan does not revise either document; it sequences them into buildable phases.

---

## How to read this plan

Each phase contains: objective, tasks, implementation sequence, frontend work, backend work, database work, integration work, testing, deliverables, acceptance criteria, dependencies and duration. Screen IDs (M1–M11, A1–A8) and module names come from the blueprint; nothing here renames them.

**Team assumed:** 1 tech lead (also backend), 2 backend engineers, 1 frontend engineer, 0.5 DevOps, plus founder time for provider and merchant conversations. Durations are calendar weeks for this team; they assume provider sandbox access exists when a phase needs it.

### Why the phases are ordered this way

The proposed order in the brief put the merchant dashboard (Phase 2) and the unified payment API (Phase 4) ahead of provider integration (Phase 3). That sequence builds screens before there is a payment to show and defines an API before knowing what a real provider returns. Three adjustments are therefore made:

1. **The payment API contract comes before the first connector**, because the connector's job is to satisfy that contract, not the reverse.
2. **Checkout comes immediately after the first provider works**, so the team proves one real end-to-end payment journey by week 11 rather than month six.
3. **Dashboard and admin are built in parallel with payment work**, using fixtures, instead of blocking the critical path.

The rest of the brief's structure is preserved: UPI depth after the first provider, routing only after two providers exist, intelligence after settlement data exists, then hardening, pilot and launch.

### The first complete working payment journey

| Milestone | Phase | What "working" means |
|---|---|---|
| API-only journey | end of Phase 3 | A test payment is created by API, routed to one provider, confirmed by webhook, and readable by status API |
| **Customer journey** | **end of Phase 4** | A real person pays on a hosted page by UPI and lands on a success screen, with the merchant notified |
| Multi-provider journey | end of Phase 6 | The same payment succeeds even when the first provider is made unavailable, through a permitted second provider |
| Measured journey | end of Phase 11 | Success rate, latency and cost are measured per merchant against a pre-recorded baseline |

---

# Phase 0 — Project Preparation

**Objective:** Create a reproducible development environment, repository layout, standards and infrastructure skeleton so that every later phase starts from the same known state.

**Tasks**
1. Confirm the five architecture decisions from the blueprint (engine reuse, pilot deployment mode, database split, permission gate, fund-neutrality by absence) in writing.
2. Install the Rust toolchain only if Phase 3 reveals a need to patch Hyperswitch; otherwise record the decision to stay on upstream images.
3. Create three repositories or one monorepo with three workspaces: `platform-api`, `platform-web`, `platform-infra`.
4. Define environments: local, staging, production — same IaC, different variables.
5. Write the development standards: TypeScript strict mode, lint and format on commit, conventional commits, branch protection, PR review requirement, migration rules (forward-only, reviewed), secret handling.
6. Create the two compose projects that isolate our stack from the existing Hyperswitch stack.
7. Prepare the provider sandbox account requests (PayU, Easebuzz) and the legal brief for the PG/PA opinion.
8. Establish an ADR folder and record ADR-1 to ADR-5.
9. Set up CI: build, lint, unit tests, migration check, and the fund-neutrality grep gate (fails if a payout/split/balance route or table appears).

**Implementation sequence:** 1 → 8 → 3 → 4 → 5 → 6 → 9 → 2 → 7. Standards before scaffolding; CI before the first feature so it never has to be retrofitted; external requests (sandbox accounts, legal brief) start on day one because they have the longest lead time.

**Frontend work:** none beyond the empty Next.js app booting.

**Backend work:** empty service that starts, serves `/healthz`, reads typed config, and connects to an empty database.

**Database work:** the platform database exists with a migration runner; no tables yet.

**Integration work:** none. External: sandbox account requests, legal engagement letter.

**Testing:** a smoke test that boots both services and hits `/healthz`; a CI run that proves the grep gate blocks a deliberately added forbidden route.

**Deliverables:** three repositories with CI green; two compose files; standards document; ADR-1 to ADR-5; environment runbook that a new engineer can follow to a working shell in under an hour.

**Acceptance criteria:** a clean machine reaches "services up, tests green" using only the runbook; CI fails on a deliberately forbidden payout route; sandbox requests are formally submitted and tracked.

**Dependencies:** approval of the blueprint; founder availability for provider outreach.

**Duration:** 1 week (overlaps the tail of Phase 1 planning).

---

# Phase 1 — Foundation and Architecture

**Objective:** Turn the empty skeleton into a working multi-tenant foundation: architecture locked, database migrated, authentication and authorisation real, merchant accounts creatable.

**Tasks**
1. Finalise component boundaries: control plane, engine client, workers — and write the sequence diagram for payment creation.
2. Build the `config` module: typed settings, secret loading from environment/KMS, per-environment validation that fails fast on missing keys.
3. Build the `db` module: connection pool, migration runner, tenant-scoped repository helpers that refuse queries without a merchant context.
4. Create the initial schema: `merchant`, `app_user`, `api_key`, `audit_event`.
5. Implement authentication: password login for dashboard users with MFA enrolment, session handling, lockout rules.
6. Implement authorisation: roles owner/operator/viewer, server-side checks on every route, deny-by-default middleware.
7. Implement merchant onboarding: create merchant, create owner user, issue first API key (shown once), record agreement and DPA references.
8. Build the audit module and write an entry for every sensitive action from this phase onward.
9. Stand up the Next.js shell: layout, navigation, login page, empty dashboard frame.

**Implementation sequence:** 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 1 (the diagram is written last, from what was actually built, and reviewed against the blueprint).

**Frontend work:** login, MFA prompt, merchant onboarding wizard (three steps: business details, owner account, first API key), dashboard shell with navigation placeholder. No data views yet.

**Backend work:** `config`, `db`, `tenancy`, `observability` modules; auth endpoints (`/auth/login`, `/auth/mfa`, `/auth/logout`); merchant endpoints (`POST /admin/merchants`, `GET /admin/merchants/{id}`); API-key issue/revoke.

**Database work:** four tables; `merchant.engine_merchant_id` nullable until Phase 3; unique constraint on `app_user.email` per merchant; `api_key.hash` indexed; `audit_event` append-only with a trigger rejecting updates.

**Integration work:** none external. Internal: the platform database only.

**Testing:** tenant isolation tests (a user from merchant A receives 404 for merchant B's resources); auth tests including lockout; migration up/down check in CI; audit assertions on onboarding and key issuance.

**Deliverables:** a user can sign up (admin-created), log in with MFA, and receive an API key; tenant isolation is proven by tests.

**Acceptance criteria:** cross-tenant access returns 404 in every endpoint; every sensitive action produces an audit row; `npm test` covers auth, tenancy and audit paths.

**Dependencies:** Phase 0 complete.

**Duration:** 3 weeks.

---

# Phase 2 — Payment Core and Unified API

**Objective:** Build the payment lifecycle contract our product exposes, ahead of any real connector, and prove it against a fake provider. This is where idempotency and the "unknown is not failure" rule become code rather than intention.

**Tasks**
1. Write the OpenAPI specification for `/v1/payments`, `/v1/payments/{id}`, `/v1/payments/{id}/verify`.
2. Implement `engine_client`: typed HTTP client for Hyperswitch, error mapping, retries with backoff, timeout policy.
3. Implement `payments_api`: create, read, verify — with idempotency key storage and request hashing.
4. Define the canonical status set: `CREATED`, `REQUIRES_ACTION`, `PROCESSING`, `SUCCEEDED`, `FAILED`, `PENDING_VERIFICATION`, `CANCELLED`.
5. Implement the status mapper from Hyperswitch statuses to ours, including the rule that an unknown or timed-out result becomes `PENDING_VERIFICATION`.
6. Build the fake provider used by tests: scenarios for success, hard decline, timeout, pending-then-success, pending-then-failure, duplicate webhook, out-of-order webhook.
7. Implement webhook ingestion for engine callbacks: signature check, event dedupe, idempotent application, state transition audit.
8. Implement the state machine with an explicit transition table and reject illegal transitions.
9. Wire structured logging and metrics: payment created, status changed, verification triggered.

**Implementation sequence:** 1 → 4 → 5 → 8 → 2 → 3 → 6 → 7 → 9. Contract and states before code; the fake provider before the webhook path, so webhook tests have something to deliver.

**Frontend work:** none (API phase). A minimal internal test console page is optional and excluded from acceptance.

**Backend work:** `payments_api`, `engine_client`, status mapper, webhook handler, state machine, idempotency store.

**Database work:** `payment_ref` table (our pointer to engine payment id, merchant id, status cache, idempotency key, request hash) and `payment_event` (append-only transitions). Engine remains the system of record; these tables are the index and audit.

**Integration work:** Hyperswitch API (sandbox instance), no real provider yet.

**Testing:** 50 concurrent identical creates produce one payment; same key with different body returns 409; a timeout yields `PENDING_VERIFICATION` and zero retries; duplicate webhooks produce one transition; illegal transitions are rejected; contract tests run against the live engine API in CI.

**Deliverables:** a documented, versioned payment API that behaves correctly against a fake provider and a real engine instance.

**Acceptance criteria:** the concurrency, idempotency, unknown-state and webhook-dedupe tests all pass; the OpenAPI spec is published and matches the implementation.

**Dependencies:** Phase 1.

**Duration:** 3 weeks.

---

# Phase 3 — First Provider Integration

**Objective:** Connect one approved provider end-to-end and complete the API-only payment journey. Everything learned here reshapes the mapper and the connector configuration.

**Tasks**
1. Validate the provider's sandbox: credentials, supported methods, refunds, status endpoint, webhook signing, rate limits.
2. Create the engine merchant account and connector account for the test merchant; store credentials encrypted, record the credential version.
3. Map provider statuses and error codes to our canonical set; document every unmapped code.
4. Run the first live sandbox payment by API; capture the full request/response as a fixture.
5. Implement refunds (full only) against the provider and record the behaviour.
6. Build the connector capability matrix: which methods, which currencies, what limitations.
7. Add provider-specific quirks to the test suite as regression fixtures.
8. Write the runbook for adding the next provider — it will be used in Phase 6 and must be accurate.

**Implementation sequence:** 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8.

**Frontend work:** provider account form in the dashboard shell (status card only, no analytics).

**Backend work:** `provider_accounts` module; connector configuration through the engine; refund endpoint `/v1/refunds`.

**Database work:** `provider_account` table; `payment_ref.provider` and `provider_payment_id` populated; refund rows.

**Integration work:** the chosen provider's sandbox; webhook endpoint registered with that provider.

**Testing:** sandbox success, decline and refund; webhook signature verification with the provider's real secret; a deliberately wrong signature is rejected; status mapper matches every observed provider status.

**Deliverables:** one provider working end-to-end by API; a fixtures set; a repeatable provider-onboarding runbook.

**Acceptance criteria:** a sandbox payment and a sandbox refund complete and are visible through our API; every provider status observed is mapped or explicitly documented as unknown→`PENDING_VERIFICATION`.

**Dependencies:** Phase 2; provider sandbox credentials; written permission status confirmed (routing still disabled at this point, so permission is not yet a gate, but the conversation must be live).

**Duration:** 2 weeks.

---

# Phase 4 — Customer Checkout

**Objective:** Deliver the first real customer-facing payment journey: a hosted page where a person pays by UPI and is told the truth about the outcome.

**Tasks**
1. Design the six checkout states from the blueprint: method selection, UPI handoff, waiting, verifying, success, failure, unknown.
2. Implement the hosted page: server-rendered, mobile-first, ≤200 KB initial JS.
3. Implement UPI intent handoff and QR display from provider-issued data only.
4. Implement status polling with backoff, capped cycles, and the "do not pay again" state.
5. Implement the return-URL flow and server-side confirmation before showing success.
6. Implement the merchant branding layer (logo, colour, support contact).
7. Add analytics events for funnel steps (no PII).
8. Accessibility pass: keyboard, contrast, screen-reader labels.

**Implementation sequence:** 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8. Polling before success handling, because the truth rule shapes the screens.

**Frontend work:** the checkout route and all seven states, plus the shared components (amount display, countdown, receipt).

**Backend work:** checkout session creation, status endpoint for the page, return-URL handler, server-side confirmation guard.

**Database work:** `checkout_session` table linking page token → payment id; expiry handling.

**Integration work:** the Phase 3 provider; UPI flows as supported by that provider.

**Testing:** a real sandbox UPI payment on desktop (QR) and mobile (intent); a timeout produces the unknown screen and no retry button; a forged return URL cannot show success; page works on 3G profile with JS budget enforced.

**Deliverables:** a customer can pay by UPI on a hosted page and receive an honest outcome screen; merchant is notified.

**Acceptance criteria:** end-to-end payment completed on both desktop and mobile paths in sandbox; unknown state never displays "failed"; the JS budget check passes in CI.

**Dependencies:** Phase 3.

**Duration:** 2 weeks.

---

# Phase 5 — Merchant Dashboard

**Objective:** Give the merchant a working operational view of what the platform is doing, built against real data from Phases 3–4.

**Tasks**
1. Overview (M1): today's volume, success rate vs 7-day average, pending-verification count, settlement due, open exceptions.
2. Payments (M2): filters, saved views, export, status chips including `PENDING_VERIFICATION`.
3. Payment detail (M3): attempt timeline, provider references, verify-status action — route explanation is added in Phase 6.
4. Provider accounts (M7): connect, status, permitted methods, rotation of credentials, last successful call.
5. Settings and team (M11): users, roles, audit view for the merchant.
6. API keys and webhooks (M10): key issue/revoke, endpoint registration, delivery log.
7. Empty, loading and error states for every screen; skeleton screens with fixtures before live data.
8. Dashboard-level permission checks mirrored server-side.

**Implementation sequence:** fixtures → M1 → M2 → M3 → M7 → M10 → M11 → 7 → 8. Build against fixtures first so the frontend is never blocked on backend latency.

**Frontend work:** M1, M2, M3, M7, M10, M11; shared table, filter and status-chip components.

**Backend work:** `reporting` module (aggregates), payment list/search API, provider account API, webhook endpoint API, user/role API.

**Database work:** materialised daily aggregates table for dashboard speed; indexes for filtering by status, provider, method and date.

**Integration work:** engine data only; no new external systems.

**Testing:** snapshot tests per screen state; permission tests per role; pagination and export correctness; a 100k-payment dataset renders the list under 500 ms.

**Deliverables:** a merchant can log in, see their payments, inspect one, manage provider accounts and API keys, and see who did what.

**Acceptance criteria:** every screen has empty/loading/error states; every number drills to transactions; role matrix enforced server-side; export matches on-screen totals exactly.

**Dependencies:** Phases 1–4; can start in parallel with Phase 3 using fixtures.

**Duration:** 3 weeks (overlaps Phase 3 by 1 week).

---

# Phase 6 — Second Provider, Permission Gate and Routing

**Objective:** Make the platform genuinely multi-provider, and make the provider permission rule a technical gate rather than a policy statement.

**Tasks**
1. Add the second provider using the Phase 3 runbook; record how long it took and what the runbook missed.
2. Build the provider permission registry: record provider, scope, written evidence reference, granted/expiry dates, revocation.
3. Enforce the registry in provider selection: an unpermitted provider cannot be chosen, and the attempt is logged as excluded with a reason.
4. Build the eligibility engine: method support, merchant enablement, permission, amount limits, health.
5. Implement routing v1: priority order plus merchant preference, with explicit exclusions.
6. Build the decision ledger: persist candidates, exclusions, scores, chosen provider, reason code.
7. Expose the route explanation on payment detail (M3) and a replay endpoint for admin.
8. Implement safe failure: on confirmed failure, attempt the next eligible provider; on unknown, verify first.
9. Implement provider availability monitoring: rolling success rate and error mix per provider and method.

**Implementation sequence:** 2 → 3 → 1 → 4 → 5 → 6 → 7 → 8 → 9. The permission gate is built before the second provider is enabled, so it is impossible to route to a provider that lacks written permission during development.

**Frontend work:** permission registry screen (A2), route explanation card in M3, routing preferences screen (M9, read-only in this phase).

**Backend work:** `permission_registry`, `decisions`, eligibility engine, routing policy, failover logic, health aggregator.

**Database work:** `provider_permission`, `routing_decision`; index on decision lookups by payment; health snapshot table.

**Integration work:** second provider sandbox; webhook registration for it.

**Testing:** routing to an unpermitted provider is impossible (unit and integration); a forced failure fails over within the latency budget; an unknown outcome never fails over; decision replay matches the recorded route for 100 sampled payments.

**Deliverables:** two providers live; permission gate enforced; every payment has a replayable route decision.

**Acceptance criteria:** the permission test fails closed; the failover test passes with the first provider disabled; the decision ledger explains 100 % of attempted payments.

**Dependencies:** Phase 3 (runbook), Phase 5 (M3 surface), written permission from at least one provider.

**Duration:** 3 weeks.
# Phase 7 — UPI Operations

**Objective:** Handle UPI's untidy states properly — pending at bank, dropped by customer, flagged for risk, paid-but-unconfirmed — as a first-class operating capability rather than a set of exceptions.

**Tasks**
1. Build the pending-verification queue (M8): every payment in `PENDING_VERIFICATION`, with age, provider, amount and last verification attempt.
2. Implement the verification scheduler: backoff schedule (15 s, 1 min, 5 min, 30 min, 2 h, 24 h), capped attempts, provider-specific polling.
3. Build the UTR review queue: customer-submitted UTR against a pending payment, with evidence and a reviewer decision.
4. Enforce the rule that a UTR is a claim, not proof: the payment stays pending until the provider confirms.
5. Add UPI-specific error mapping: dropped, flagged, insufficient funds, invalid VPA, limit exceeded, bank unavailable.
6. Add ageing alerts and a daily unresolved report.
7. Implement the "verify now" action with rate limiting and audit.

**Implementation sequence:** 1 → 2 → 5 → 3 → 4 → 6 → 7.

**Frontend work:** M8 queue with bulk actions, UTR review panel, payment-detail additions for UPI state history.

**Backend work:** `upi_ops` module, verification scheduler worker, UTR endpoints, error taxonomy extension.

**Database work:** `upi_task` table with state machine; indexes on due date and merchant; retention rules.

**Integration work:** provider status endpoints; no new providers.

**Testing:** a simulated pending payment resolves via scheduler; a UTR submission never marks a payment paid without provider confirmation; ageing alerts fire at the right thresholds; verification stops at the cap and escalates.

**Deliverables:** an operations console where UPI exceptions are worked, and automation that resolves most of them without human action.

**Acceptance criteria:** every pending payment has a scheduled next check; no payment is marked succeeded on UTR alone (test-enforced); the queue is empty or explained at the end of each pilot day.

**Dependencies:** Phases 4 and 5.

**Duration:** 2 weeks.

---

# Phase 8 — Internal Admin Dashboard

**Objective:** Give the internal team the controls to run merchants and payments without touching the database.

**Tasks**
1. Merchants (A1): list, detail, suspend, view agreements and DPA status.
2. Provider permission registry UI (A2): add, evidence upload, expiry warnings, revoke.
3. Connector health (A3): success rate, latency, error mix, last failure per provider.
4. Decision replay (A4): pick a payment, see the decision record, export an evidence pack.
5. Settlement exceptions (A5): cross-merchant ageing queue with assignment.
6. Audit log (A8): searchable, filterable, immutable.
7. Support actions: resend webhook, re-run verification, force a status refresh — all audited and rate-limited.
8. Impersonation-free design: no "log in as merchant"; use scoped support views instead.

**Implementation sequence:** 1 → 6 → 3 → 7 → 2 → 4 → 5 → 8.

**Frontend work:** A1, A2, A3, A4, A5, A8 screens; shared admin layout with stricter session policy.

**Backend work:** admin API namespace, support action endpoints, evidence-pack export.

**Database work:** no new tables; queries over `provider_permission`, `routing_decision`, `settlement_*`, `audit_event`.

**Integration work:** none new.

**Testing:** every admin action writes an audit row; role checks enforced; support actions are idempotent and rate-limited; evidence export reproduces the decision.

**Deliverables:** internal operators can onboard a merchant, verify permissions, investigate a payment and replay its decision without SQL.

**Acceptance criteria:** no admin task during the pilot requires database access; every support action is audited; admin sessions require MFA and expire faster than merchant sessions.

**Dependencies:** Phases 5 and 6.

**Duration:** 2 weeks.

---

# Phase 9 — Reconciliation and Cost Intelligence

**Objective:** Turn payment data into money truth: what actually settled, what it cost, and where it does not match.

**Tasks**
1. Build settlement ingestion, file-first: parsers for the two providers' report formats, versioned, with a mapping UI for unknown columns.
2. Normalise settlement lines: payment id, amount, fee, tax, UTR, type, adjustment, settlement date.
3. Implement matching Layer A (transaction ↔ settlement line) with the T1–T4 hierarchy and the 0.95 confidence rule.
4. Build the exception taxonomy and queue: missing in settlement, amount mismatch, fee mismatch, duplicate line, refund not settled, late settlement.
5. Build the cost engine: fee + GST decomposition, effective cost %, per provider/method/amount band.
6. Build cost benchmarks against the merchant's own baseline and its other providers.
7. Build the value statement: verified leakage, measured operational saving, identified opportunity — three separate sections, never one total.
8. Build merchant reporting (M5, M6) and exports.

**Implementation sequence:** 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8.

**Frontend work:** M5 settlements, M6 cost analysis, exception detail, value statement view.

**Backend work:** `settlement_ingest`, `cost_engine`, matching service, reporting aggregates.

**Database work:** `settlement_file`, `settlement_line`, `cost_attribution`; indexes for match lookups; parser version recorded per file.

**Integration work:** provider settlement reports (API where available, file upload where not).

**Testing:** a real pilot month reconciles ≥90 % of value on first pass; recomputed cost matches the provider total within ₹1 per batch; a deliberately corrupted file is rejected with a clear error; duplicate file upload is idempotent.

**Deliverables:** a merchant can see what settled, what it cost, and what does not match — with every number drillable to a transaction.

**Acceptance criteria:** Layer-A matching meets the staged targets; cost attribution is within tolerance; no number on screen is computed from published rates rather than settlement data.

**Dependencies:** Phases 4–7; settlement report access from providers.

**Duration:** 3 weeks (can overlap Phase 8).

---

# Phase 10 — Security and Complete System Testing

**Objective:** Prove the system is safe to put in front of real money, and that failure modes do not create duplicates or lies.

**Tasks**
1. Full end-to-end suite across two providers and both UPI paths.
2. Failure injection: provider down, slow, 5xx, malformed response, dropped webhook, out-of-order webhook, duplicate delivery.
3. Duplicate-payment prevention drill: same idempotency key under load, retry after timeout, failover after unknown — none may produce two charges.
4. Webhook reliability: delivery retries, signature verification, replay from the admin console.
5. Security testing: tenant isolation, secret redaction in logs, permission-boundary tests, dependency scan, MFA enforcement, rate limits.
6. Performance testing: sustained load at pilot volume with p95 latency measured; database query review.
7. Access-control matrix test across all roles and both dashboards.
8. Restore drill: back up, destroy, restore, verify data integrity.

**Implementation sequence:** 4 → 2 → 3 → 1 → 5 → 7 → 6 → 8.

**Frontend work:** none new; accessibility and browser-matrix regression only.

**Backend work:** hardening fixes only; no new features after this phase starts.

**Database work:** index and query tuning; backup/restore procedure validated.

**Integration work:** both provider sandboxes under fault injection.

**Testing:** this phase *is* the testing phase; its output is the report.

**Deliverables:** a test report with pass/fail per scenario, a list of fixed defects, and a residual-risk register.

**Acceptance criteria:** zero duplicate charges across all injection scenarios; zero `failed` states for unknown outcomes; all security tests pass; restore drill completes inside the recovery-time objective.

**Dependencies:** Phases 6–9 complete; feature freeze declared.

**Duration:** 2 weeks.

---

# Phase 11 — Merchant Pilot

**Objective:** Produce evidence, on real merchants, that the platform works and is worth paying for — without overstating anything.

**Tasks**
1. Onboard three merchants: agreement, DPA, provider accounts, API keys, webhook endpoints.
2. Run a four-week baseline with routing disabled; record success rate, latency, cost, failures.
3. Enable orchestration; run the 30-day measurement window.
4. Weekly review with each merchant; log every issue with severity and owner.
5. Operate daily: clear the UPI queue, reconcile settlements, investigate anomalies.
6. Fix defects found in the pilot through a controlled release process.
7. Produce the pilot report: measured deltas, cost findings, incident counts, merchant feedback.

**Implementation sequence:** 1 → 2 → 3 → 4/5 (continuous) → 6 (as needed) → 7.

**Frontend work:** pilot-specific views (A7 pilot dashboard), merchant feedback capture, defect fixes.

**Backend work:** instrumentation for the seven pilot metrics; no new features.

**Database work:** `pilot_metric_daily` populated nightly.

**Integration work:** live-but-limited provider credentials once legal clearance exists; otherwise production-like sandbox.

**Testing:** daily data-completeness check (no missing days); duplicate-charge monitor; status-consistency monitor.

**Deliverables:** a pilot report with real numbers and a go/no-go recommendation.

**Acceptance criteria:** all seven metrics captured for every pilot day; zero duplicate charges; at least one cost discrepancy found and explained; merchants confirm the dashboard matches their reality.

**Dependencies:** Phases 9–10; three signed merchants; provider permissions documented.

**Duration:** 9 weeks (1 onboarding + 4 baseline + 4 measurement and review).

---

# Phase 12 — Production Launch

**Objective:** Move from a working pilot to a reliable commercial service.

**Tasks**
1. Provision production infrastructure in an India region with separate database and secrets.
2. Monitoring and alerting: success-rate drops, pending-verification age, settlement gaps, error budget.
3. Backup and disaster recovery: tested restore, documented RTO/RPO.
4. Security review: external penetration test, credential-handling review, DPA and privacy documentation.
5. Operational procedures: incident response, on-call rota, change management, status page.
6. Production provider credentials and go-live approval per provider.
7. Gradual onboarding: one merchant per week for the first month, with a review gate each time.
8. Launch readiness review and sign-off.

**Implementation sequence:** 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8.

**Frontend work:** production branding, legal pages, status page links, onboarding polish.

**Backend work:** production configuration, feature flags for gradual rollout, rate limits tuned.

**Database work:** production schema migration, backup schedule, read replica if volume requires.

**Integration work:** live provider credentials; production webhook endpoints.

**Testing:** smoke tests in production, canary merchant, rollback rehearsal.

**Deliverables:** a live service with paying merchants, monitoring, and documented operations.

**Acceptance criteria:** monitoring fires correctly on a simulated incident; restore drill passes in production; first three merchants complete a week without a severity-1 incident; legal and provider approvals on file.

**Dependencies:** pilot report approved; legal opinion obtained; provider go-live approvals.

**Duration:** 2 weeks, then a four-week gradual onboarding window.

---

# How the whole product comes together

1. **Weeks 1–4:** environment, repositories, CI, database and auth. Nothing user-visible, everything else depends on it.
2. **Weeks 5–7:** the payment contract exists and behaves correctly against a fake provider. Idempotency and the unknown-state rule are proven before any real money is involved.
3. **Weeks 8–9:** the first real provider answers. The API-only journey completes.
4. **Weeks 10–11:** a customer pays on a hosted page and sees an honest result screen. **This is the first complete working payment journey.**
5. **Weeks 9–11 (parallel):** the merchant dashboard is built against fixtures and then real data.
6. **Weeks 12–14:** second provider, permission gate, routing and the decision ledger. The platform becomes an orchestrator rather than a proxy.
7. **Weeks 15–19:** UPI operations, admin console, settlement ingestion and cost attribution. The product starts telling merchants things they did not know about their own money.
8. **Weeks 20–21:** hardening and proof, no new features.
9. **Weeks 22–30:** pilot with three merchants and real baselines.
10. **Weeks 31–34:** production launch and gradual onboarding.

---

# Parallel work map

| Can run in parallel | Why it is safe | Constraint |
|---|---|---|
| Frontend dashboard (Phase 5) with provider integration (Phase 3) | Fixtures fully define the data shapes | Final wiring waits for real payloads |
| Admin console (Phase 8) with UPI operations (Phase 7) | Different routes, different roles | Shared layout components should be agreed first |
| Settlement parser work (Phase 9) with routing (Phase 6) | Settlements arrive after the fact | Matching needs stable payment ids from Phase 6 |
| Security test design (Phase 10) from week 12 | Tests can be written before the code is final | Execution waits for feature freeze |
| Provider conversations (business) from week 1 | External lead time is the longest | Engineering cannot start a connector before the permission question is at least in motion |

**Must not run in parallel:** routing before two providers exist; reconciliation before settlement files exist; pilot before hardening; any merchant-facing launch before the legal opinion.

---

# Product tiers

| Tier | Contents | Reached at |
|---|---|---|
| **MVP** (internal demo) | Phases 0–6: one payment journey, two providers, routing, dashboard read views | Week 14 |
| **Pilot version** | Adds UPI operations, admin, settlement and cost intelligence, hardening | Week 21 |
| **Production version** | Adds production infrastructure, monitoring, DR, security review, gradual onboarding | Week 34 |
| **Future** | Mode B merchant-side agent, partial refunds, disputes, ML routing, multi-currency, mobile app, payment links at scale | Post-launch |

---

# Hyperswitch and UPI Gateway usage

| Rule | How this plan follows it |
|---|---|
| Hyperswitch is the orchestration foundation | Phases 2–3 configure it; no connector is written by us |
| Reuse existing capability | Payments, refunds, routing rules, webhooks, payment links, disputes all delegated |
| UPI Gateway only for verified gaps | Its verifier contract and UTR queue pattern inform Phase 7; its code is not imported |
| No blind merge of the two repositories | Two separate systems; our layer is new code |
| No rebuilding working capability | The reuse table in the blueprint is the gate: a new module requires a "Build" entry there |
| Custom development identified | India layer: permission registry, decision ledger, settlement/cost, UPI operations, merchant UX |

---

# Mandatory constraints and where they are enforced

| Constraint | Enforcement point | Proof |
|---|---|---|
| No direct bank transfer / IMPS / NEFT feature | No module, route or table exists; CI grep gate | Phase 0 CI check; Phase 10 access matrix |
| Merchant funds never held or pooled | No payout, balance, split or escrow code; settlement is provider → merchant | ADR-5; CI gate; architecture review in Phase 10 |
| Settlement direct between provider and merchant | We read settlement reports; we never initiate settlement | Phase 9 scope; admin has no settlement action |
| Written provider permission before routing | `provider_permission` consulted by selection; fail-closed | Phase 6 test; Phase 10 security test |
| Merchant credentials protected per approved model | Encrypted at rest, decrypted only in the connector path; Mode B deferred | Phase 1 and Phase 10 reviews |
| Unknown status verified before retry | State machine plus verification scheduler | Phases 2, 7, 10 tests |
| PG/PA regulatory validation | Legal opinion before merchant-facing launch; no fund-touching feature without a new decision | Gates in Phases 11 and 12 |

---

# Roadmap, milestones and dependencies

| Phase | Weeks | Cumulative | Milestone |
|---|---|---|---|
| 0 Preparation | 1 | 1 | Environment reproducible |
| 1 Foundation | 3 | 4 | **M1** Tenant, auth and audit working |
| 2 Payment core | 3 | 7 | **M2** Payment API proven against fake provider |
| 3 First provider | 2 | 9 | **M3** API-only payment journey |
| 4 Checkout | 2 | 11 | **M4** First complete customer payment |
| 5 Dashboard | 3 (overlaps 3–4) | 11 | **M5** Merchant can operate the product |
| 6 Second provider + routing | 3 | 14 | **M6** Multi-provider with permission gate |
| 7 UPI operations | 2 | 16 | **M7** Exceptions handled systematically |
| 8 Admin | 2 | 18 | **M8** Internals operable without SQL |
| 9 Reconciliation and cost | 3 (overlaps 8) | 19 | **M9** Money truth demonstrable |
| 10 Hardening | 2 | 21 | **M10** Feature freeze and test report |
| 11 Pilot | 9 | 30 | **M11** Pilot report with measured numbers |
| 12 Production launch | 2 + 4 onboarding | 34 | **M12** Live with paying merchants |

**Team roles:** tech lead/architect (full time), two backend engineers (full time), one frontend engineer (full time from week 5), DevOps (half time), founder/product (half time, owns provider partnerships and pilot merchants), external payments counsel (milestone-based).

**Critical risks**

| Risk | Impact | Mitigation | Trigger to act |
|---|---|---|---|
| Provider permission not granted | Routing cannot launch; product becomes advisory | Start PayU/Easebuzz in week 1; design survives single-provider | No written intent by week 10 |
| Legal opinion adverse | Merchant-facing launch blocked | Commission early; keep fund-neutral by construction | Opinion by week 6 |
| Connector quality for chosen providers | UPI edge cases leak into our code | Validate in Phase 3 before committing to the provider | More than 3 unmapped statuses |
| Settlement report access missing | Cost intelligence degrades | File-first design; manual upload path | No report by week 12 |
| Pilot merchants not recruited | No evidence | Recruit during Phases 6–9, not after | Fewer than 3 signed by week 18 |
| Single-machine memory pressure | Local development instability | Two compose projects; stop non-essential containers | Docker VM above 85 % |

---

# Master task checklist

**Phase 0** — P0-01 core team and roles agreed · P0-02 blueprint ADRs signed · P0-03 repositories created · P0-04 CI with lint/tests/migration check · P0-05 fund-neutrality grep gate · P0-06 compose projects · P0-07 standards document · P0-08 sandbox account requests sent · P0-09 legal brief issued · P0-10 runbook written

**Phase 1** — P1-01 config module · P1-02 db module and migrations · P1-03 merchant/user/api_key/audit tables · P1-04 login and MFA · P1-05 role middleware · P1-06 merchant onboarding API · P1-07 audit writes · P1-08 Next.js shell · P1-09 onboarding wizard · P1-10 tenant-isolation tests

**Phase 2** — P2-01 OpenAPI spec · P2-02 engine client · P2-03 idempotency store · P2-04 canonical statuses · P2-05 status mapper · P2-06 state machine · P2-07 fake provider · P2-08 webhook ingest · P2-09 metrics and logs · P2-10 concurrency and dedupe tests

**Phase 3** — P3-01 sandbox validation · P3-02 engine merchant and connector account · P3-03 status/error mapping · P3-04 first sandbox payment · P3-05 refunds · P3-06 capability matrix · P3-07 fixtures · P3-08 provider runbook

**Phase 4** — P4-01 checkout states · P4-02 hosted page · P4-03 UPI intent and QR · P4-04 polling and unknown state · P4-05 return URL guard · P4-06 branding · P4-07 funnel analytics · P4-08 accessibility and JS budget · P4-09 desktop and mobile sandbox tests

**Phase 5** — P5-01 fixtures · P5-02 M1 overview · P5-03 M2 payments · P5-04 M3 detail · P5-05 M7 provider accounts · P5-06 M10 keys and webhooks · P5-07 M11 team and audit · P5-08 empty/error states · P5-09 role matrix · P5-10 export

**Phase 6** — P6-01 second provider via runbook · P6-02 permission registry · P6-03 fail-closed enforcement · P6-04 eligibility engine · P6-05 routing v1 · P6-06 decision ledger · P6-07 route explanation UI · P6-08 failover logic · P6-09 health monitoring · P6-10 replay tests

**Phase 7** — P7-01 pending queue · P7-02 verification scheduler · P7-03 UTR review · P7-04 UTR-is-not-proof rule · P7-05 UPI error taxonomy · P7-06 ageing alerts · P7-07 verify-now action

**Phase 8** — P8-01 A1 merchants · P8-02 A2 permissions · P8-03 A3 health · P8-04 A4 replay · P8-05 A5 exceptions · P8-06 A8 audit · P8-07 support actions · P8-08 no-impersonation review

**Phase 9** — P9-01 file parsers · P9-02 mapping UI · P9-03 normalisation · P9-04 matching hierarchy · P9-05 exception taxonomy · P9-06 cost engine · P9-07 benchmarks · P9-08 value statement · P9-09 M5/M6 screens · P9-10 reconciliation tests

**Phase 10** — P10-01 E2E suite · P10-02 fault injection · P10-03 duplicate-charge drill · P10-04 webhook reliability · P10-05 security tests · P10-06 performance tests · P10-07 access matrix · P10-08 restore drill · P10-09 residual risk register

**Phase 11** — P11-01 merchant agreements and DPAs · P11-02 provider accounts · P11-03 baseline period · P11-04 routing enablement · P11-05 daily operations · P11-06 weekly reviews · P11-07 defect fixes · P11-08 pilot report

**Phase 12** — P12-01 production infrastructure · P12-02 monitoring and alerts · P12-03 backup and DR · P12-04 pen test · P12-05 incident procedures · P12-06 live credentials · P12-07 gradual onboarding · P12-08 launch sign-off

---

# Approval

Approve the phase sequence, the durations and the staffed roles. On approval, Phase 0 begins: repositories, CI, standards, and the two external requests (provider sandbox accounts and the legal brief) that gate everything downstream.
