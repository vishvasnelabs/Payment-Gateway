# DEVELOPMENT PLAN — SCRATCH TO DELIVERY

**Version:** 3.0 · **Date:** 2026-12-03 · **Status:** For approval — planning only, nothing built
**Scope:** from an empty machine to a delivery-ready product with paying merchants
**Basis:** approved Product Proposal (Final), Development Blueprint v1.0, Master Development Plan v2.0 — same product direction, same technical decisions, reworked into stage-by-stage working instructions with explicit time periods.

---

## 1. What this document is

A build manual. Every phase has a duration. Every stage inside a phase has a duration and a numbered step-by-step guide telling the engineer what to do first, second, third — and how to know the step worked before moving on.

It is written so that a developer who joins on day one can open Phase 02, Stage 03, and start work without asking what "build authentication" means.

## 2. The build path at a glance

| Phase | What it delivers | Duration | Weeks |
|---|---|---|---|
| P01 | Working machine, repositories, CI, external requests lodged | 1 week | W01 |
| P02 | Multi-tenant foundation: config, database, auth, onboarding | 3 weeks | W02–W04 |
| P03 | Payment contract and lifecycle, proven against a fake provider | 3 weeks | W05–W07 |
| P04 | One real provider connected end to end | 2 weeks | W08–W09 |
| P05 | Customer checkout — first real payment | 2 weeks | W10–W11 |
| P06 | Merchant dashboard | 3 weeks | W09–W11 (overlaps) |
| P07 | Second provider, permission gate, routing | 3 weeks | W12–W14 |
| P08 | UPI operations: pending states, UTR, error handling | 2 weeks | W15–W16 |
| P09 | Internal admin console | 2 weeks | W17–W18 |
| P10 | Reconciliation and cost intelligence | 3 weeks | W17–W19 (overlaps) |
| P11 | Security and full-system testing | 2 weeks | W20–W21 |
| P12 | Merchant pilot with measured baselines | 9 weeks | W22–W30 |
| P13 | Production launch and gradual onboarding | 4 weeks | W31–W34 |

**Total: 34 weeks elapsed** with 1 tech lead, 2 backend engineers, 1 frontend engineer, half-time DevOps, half-time founder, external counsel on milestones.

**Delivery-ready is defined at week 34**, not at the end of coding: three merchants live, zero duplicate charges, permissions on file, legal opinion on file, monitoring and restore proven (Annex A).

## 3. Time model

| Unit | Convention |
|---|---|
| Working day | 6 productive hours; a "day" in a stage is one person-day |
| Stage duration | Person-days of the owning role, shown at the stage heading |
| Phase duration | Calendar weeks, including review and buffer |
| Overlap | Only where stated in the phase table; never on the critical path |
| Start date | T0 = the Monday after written approval; all dates are relative until then |

Each phase also carries a **cumulative week range** so management can place any stage on a calendar the moment T0 is fixed.

## 4. Progress tracking

Every stage has a tracking line: planned days, planned completion week, actual completion, status (`Not Started` / `In Progress` / `Blocked` / `Completed`), and completion percentage. Nothing is pre-marked complete. A stage is complete only when its verification step passes and the evidence is attached.

Weekly, each phase in flight reports: stages finished against plan, blockers with owner and age, and percentage complete by stage count.

## 5. Team and ownership

| Role | Count | Owns |
|---|---|---|
| Head of Engineering | 1 | Architecture, phase gates, review, P03, P07, P10 ownership |
| Backend engineers | 2 | P02–P04, P08, P10, security controls |
| Frontend engineer | 1 | P05, P06, P09, checkout and dashboards |
| DevOps | 0.5 | P01, P13, pipelines, monitoring, DR |
| Founder | 0.5 | Provider relationships, legal engagement, pilot merchants |
| Counsel | External | PG/PA opinion, DPA review |

## 6. The machine you start from

Phase 01 assumes nothing is installed beyond a macOS or Linux workstation with internet access. What exists on the reference machine today and what must be added:

| Component | Status at start | Action in P01 |
|---|---|---|
| Docker Desktop | Installed and running | Confirm version, set memory limit |
| Node.js 24 + npm | Installed | Confirm, pin version in `.nvmrc` |
| Git | Installed | Confirm identity and signing key |
| Rust toolchain | **Absent** | Install only if Hyperswitch must be patched (not planned before P13) |
| PostgreSQL client | Absent | Use `docker exec` until a GUI is needed |
| Hyperswitch stack | Running from the research phase | Treated as a reference environment, not as our stack |

## 7. Non-negotiable constraints carried through every phase

1. Fund-neutral by construction: no payout, split, balance or escrow code, table or route exists anywhere.
2. Settlement runs provider → merchant; we read reports, we never initiate settlement.
3. No IMPS, NEFT or direct bank transfer product.
4. Written provider permission is a technical gate, not a policy note.
5. An unknown payment outcome is verified before any retry — never assumed failed, never re-attempted blind.
6. PG/PA classification is confirmed by written opinion before merchant-facing launch.
7. Customer payments only through supported, approved providers.

Each phase's acceptance section names which of these it exercises, so compliance is continuous rather than a final audit.

---

# P01 — Project Preparation

| Plan | Value |
|---|---|
| Duration | 1 week (5 working days) |
| Weeks | W01 · T0 → T0+1w |
| Owner | Head of Engineering |
| Team | Lead + DevOps |
| Depends on | Approval of this plan |
| Exit milestone | A clean machine reaches a running skeleton from the runbook alone |
| Tracking | Actual start — · Actual end — · Status Not Started · 0 % |

## 1. Objective

Create the conditions for everything after: decisions recorded, repositories protected, pipeline enforcing standards, environments isolated, and the two long-lead external requests — provider sandbox access and the legal brief — lodged on day one.

## 2. What you have at the end

Three protected repositories, a green pipeline that refuses fund-handling code, two isolated compose projects, a runbook proven on a second machine, and written requests out to two providers and to counsel.

## 3. Entry conditions

Plan approved; team staffed; budget authority for counsel; founder available for provider outreach.

## 4. Stages and time

| Stage | Purpose | Days | Week | Owner |
|---|---|---|---|---|
| P01-S01 | Ratify decisions and governance | 2 | W01 | Lead |
| P01-S02 | Repositories and standards | 1 | W01 | Lead |
| P01-S03 | CI/CD, gates and environments | 1 | W01 | DevOps |
| P01-S04 | External engagements | 1 | W01 | Founder |

## 5. Stage guides

### P01-S01 — Ratify decisions and governance · 2 days

**Purpose.** Turn the blueprint's decisions into signed records so no later argument reopens them.

**Step-by-step guide**
1. Create `docs/adr/` in the infrastructure repository with a numbered template: context, decision, consequences, date, approver.
2. Write ADR-001: Hyperswitch runs unmodified as the payment engine; we extend around it, never inside it.
3. Write ADR-002: pilot runs on Mode A (our cloud, encrypted credentials); merchant-side Mode B is post-pilot.
4. Write ADR-003: Hyperswitch owns payment state; our database owns tenancy, permissions, settlement, cost and decisions.
5. Write ADR-004: provider permission is enforced in selection code and fails closed.
6. Write ADR-005: fund neutrality is enforced by absence plus a CI gate — no payout, split, balance or escrow code exists.
7. Circulate all five to the founder and Head of Compliance; collect explicit approve or reject.
8. Record approval dates in the ADR headers and commit.
9. Set the weekly status meeting, the one-page report format, and the phase-gate checklist.

**Verification.** Five ADRs exist, each with an approver and date; the gate checklist is committed.

**Done when.** A newcomer reading only the ADRs can state the architecture in one paragraph.

### P01-S02 — Repositories and standards · 1 day

**Purpose.** Give the team one place to work and a written definition of "good".

**Step-by-step guide**
1. Create `platform-api` (TypeScript service), `platform-web` (Next.js), `platform-infra` (compose, CI, ADRs, runbooks).
2. Add `README.md` to each with purpose, how to run, how to test, who owns it.
3. Protect `main`: require pull request, one approval, passing checks, no direct pushes, no force push.
4. Add `CODEOWNERS` mapping each path to an owner.
5. Add a pull-request template: what changed, how tested, risk, rollback.
6. Write the standards document: TypeScript strict, ESLint and Prettier, conventional commits, branch naming, migration rules (forward-only, never edited after apply), secret handling.
7. Add `.nvmrc` pinning Node 24 and an `.editorconfig`.
8. Commit and verify branch protection by attempting a direct push — it must be rejected.

**Verification.** A direct push to `main` fails; a pull request shows the template and required checks.

**Done when.** Protection and templates are live on all three repositories.

### P01-S03 — CI/CD, gates and environments · 1 day

**Purpose.** Make the pipeline the enforcement point for quality and for fund neutrality.

**Step-by-step guide**
1. Add `.github/workflows/ci.yml` with jobs: install, lint, typecheck, unit test, build.
2. Add dependency caching; confirm a warm run stays under five minutes.
3. Add a migration check job that runs migrations against a throwaway database.
4. Add the **fund-neutrality gate**: grep the source and migrations for payout, split, escrow, balance, settle-to-merchant route or table names; fail the build on a match.
5. Prove the gate: open a throwaway PR adding a route named `/payouts`, confirm CI fails, close it.
6. Create `compose/hs-engine.yml` for the Hyperswitch stack and `compose/platform.yml` for ours; separate networks and volumes.
7. Set memory limits per service so the two stacks can coexist on a 16 GB machine.
8. Write `RUNBOOK.md`: prerequisites, first run, reset, troubleshooting.
9. Walk the runbook on a second machine or a fresh shell; fix every gap found.

**Verification.** A green run link; a red run link proving the gate; both compose projects start cleanly.

**Done when.** CI is required on `main` and the runbook has been followed end to end by someone who did not write it.

### P01-S04 — External engagements · 1 day

**Purpose.** Start the two things that cannot be compressed later.

**Step-by-step guide**
1. Write a two-page provider brief: what we build, the fund flow, what we are asking for in writing, and what we are not asking for.
2. Send it to two providers (PayU and Easebuzz first), requesting sandbox access and a written position on orchestration.
3. Record contact, reference number, and expected response date in the tracker.
4. Send the legal brief to counsel: PG versus PA classification, fund flow, credential custody model, data residency, DPDP obligations.
5. Agree fee, delivery date and format with counsel; target eight weeks.
6. Diarise follow-ups at day 7 and day 14 for both.

**Verification.** Two references and one engagement letter on file.

**Done when.** Both requests are acknowledged and tracked with owners and dates.

## 6. Phase acceptance

Repositories reproduce from the runbook; CI blocks forbidden code; both external requests lodged with references.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Counsel slow to start | Brief issued day one; treated as a P12 gate, not a P01 blocker |
| Provider silence | Founder-owned; escalate at every weekly review |
| Environment memory pressure | Separate compose projects with explicit limits |

## 8. Approval

Head of Engineering closes the phase when all four stages show evidence links.

---

# P02 — Foundation and Architecture

| Plan | Value |
|---|---|
| Duration | 3 weeks (15 working days) |
| Weeks | W02–W04 · T0+1w → T0+4w |
| Owner | Head of Engineering |
| Team | 2 backend, 1 frontend |
| Depends on | P01 |
| Exit milestone | A merchant exists, logs in with MFA, and cannot see another merchant's data |
| Tracking | Actual start — · Actual end — · Status Not Started · 0 % |

## 1. Objective

Build the multi-tenant floor: configuration that fails fast, a data model with isolation enforced in code, real authentication and roles, merchant onboarding, and the frontend shell later phases fill.

## 2. What you have at the end

A staging environment where an operator creates a merchant, issues an API key once, and the system structurally refuses cross-tenant access.

## 3. Entry conditions

P01 closed; KMS or secret manager available; staging database provisioned.

## 4. Stages and time

| Stage | Purpose | Days | Week | Owner |
|---|---|---|---|---|
| P02-S01 | Config, logging, error contract | 3 | W02 | Backend |
| P02-S02 | Schema, migrations, repository layer | 4 | W02 | Backend |
| P02-S03 | Authentication, roles, isolation | 4 | W03 | Backend |
| P02-S04 | Merchant onboarding and API keys | 2 | W03 | Backend |
| P02-S05 | Frontend shell and onboarding wizard | 2 | W04 | Frontend |

## 5. Stage guides

### P02-S01 — Config, logging, error contract · 3 days

**Purpose.** Make misconfiguration impossible to miss and every failure machine-readable.

**Step-by-step guide**
1. Define a typed configuration schema: database URL, KMS key id, session secret, environment name, log level.
2. Implement loading and validation; on a missing or malformed key, exit with the key name and expected type.
3. Add environment separation (`local`, `staging`, `production`) with identical keys and different values.
4. Add request-id middleware; propagate it through logs, errors and responses.
5. Emit structured JSON logs with redaction rules for keys, tokens, phone numbers and email.
6. Define the error envelope `{type, code, message, retriable, request_id}` and the canonical code list.
7. Map validation, database and unexpected errors into that envelope; no raw exception ever reaches a client.
8. Add `/healthz` and a metrics endpoint; verify both from outside the container.

**Verification.** Starting with a deleted key fails loudly and names it; a forced exception returns a coded envelope with a request id.

**Done when.** Every error path in the skeleton returns the same shape.

### P02-S02 — Schema, migrations, repository layer · 4 days

**Purpose.** Create the tables and the guardrails that keep tenants apart.

**Step-by-step guide**
1. Create migrations for `merchant`, `app_user`, `api_key`, `audit_event`.
2. Add indexes: unique `app_user.email` per merchant, unique `api_key.hash`, `audit_event(merchant_id, created_at)`.
3. Add a database trigger rejecting `UPDATE` and `DELETE` on `audit_event`.
4. Build the repository helper that requires a merchant context argument; make a missing context a runtime error.
5. Add a lint rule or review checklist item requiring the helper for every query.
6. Write a test that calls a query without context and expects the error.
7. Add a seed script: one staging merchant, one owner user, no keys.
8. Verify rollback: migrate down, confirm no orphaned objects, migrate up again.
9. Run the migration check job in CI against a clean database.

**Verification.** Cross-context query throws; audit update rejected; migration round-trip clean.

**Done when.** CI proves the three behaviours on every pull request.

### P02-S03 — Authentication, roles, isolation · 4 days

**Purpose.** Real login, real roles, and proof that tenants cannot see each other.

**Step-by-step guide**
1. Implement password hashing with current parameters; store only the hash.
2. Implement login returning a session; add TOTP enrolment with recovery codes.
3. Add lockout: five failures per account and per IP, exponential backoff.
4. Implement password reset with single-use tokens expiring in 30 minutes.
5. Implement session rotation on privilege change, idle timeout, absolute expiry, logout-everywhere.
6. Define roles: owner (all), operator (payments and refunds), viewer (read only).
7. Add deny-by-default middleware: a route with no declared role is inaccessible.
8. Encode the role matrix as data; generate a test per cell.
9. Write the cross-tenant suite: for every endpoint, request another merchant's object and expect 404.
10. Fuzz with random identifiers to catch enumeration leaks.

**Verification.** The isolation suite is green on two consecutive runs; no route is reachable without a declared role.

**Done when.** The suite is registered as a release gate.

### P02-S04 — Merchant onboarding and API keys · 2 days

**Purpose.** Create tenants safely and issue credentials that cannot be recovered.

**Step-by-step guide**
1. Implement merchant creation: name, contact, agreement reference, DPA signed date, status.
2. Validate the agreement reference format and uniqueness.
3. Emit a merchant-created event for audit and onboarding.
4. Implement key issuance: generate, hash, store prefix and last-used, return the raw key exactly once.
5. Implement list (prefix only) and revoke; revocation takes effect immediately.
6. Add an audit entry for create, issue and revoke, with actor and timestamps.
7. Test that the raw key cannot be retrieved after creation by any endpoint.

**Verification.** A created merchant appears with a key prefix; the raw key is unrecoverable; revocation blocks a request.

**Done when.** Onboarding a merchant takes under two minutes in staging.

### P02-S05 — Frontend shell and onboarding wizard · 2 days

**Purpose.** A working surface to hang later screens on.

**Step-by-step guide**
1. Create the Next.js app with the layout, navigation and protected route group.
2. Add the session provider and redirect unauthenticated users to login, preserving the target route.
3. Build login, MFA prompt, lockout and expired-session screens.
4. Build the onboarding wizard: business details, owner account, key reveal.
5. Make the key reveal copy-protected with an explicit "I have stored this" confirmation.
6. Add error boundary, 404 and loading skeletons.
7. Verify keyboard navigation and that no screen flashes protected content before auth resolves.

**Verification.** A new user completes onboarding and lands on an empty dashboard in under three minutes.

**Done when.** The wizard is used to create the first staging merchant without touching the database.

## 6. Phase acceptance

Cross-tenant access returns 404 everywhere; every sensitive action is audited; a merchant can be created and issued a key end to end.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Tenant leak in a forgotten query | Repository helper, lint rule, dedicated suite |
| MFA slows testing | Pre-enrolled test devices for seed accounts |
| Schema churn later | Forward-only migrations; additive changes |

## 8. Approval

Head of Engineering signs when the isolation suite passes twice consecutively.

---

# P03 — Payment Core and Unified API

| Plan | Value |
|---|---|
| Duration | 3 weeks (15 working days) |
| Weeks | W05–W07 · T0+4w → T0+7w |
| Owner | Head of Engineering |
| Team | 2 backend, QA |
| Depends on | P02; Hyperswitch reachable in staging |
| Exit milestone | Payment API proven against a fake provider, including duplicates and unknown outcomes |
| Tracking | Actual start — · Actual end — · Status Not Started · 0 % |

## 1. Objective

Define the payment lifecycle before any connector exists, and make the two hardest rules real: one payment per idempotency key, and an unknown outcome is never reported as a failure.

## 2. What you have at the end

A published API contract, a state machine, a fake provider harness, and green tests for concurrency, duplication and ambiguity.

## 3. Entry conditions

Engine reachable; error taxonomy from P02; OpenAPI tooling chosen.

## 4. Stages and time

| Stage | Purpose | Days | Week | Owner |
|---|---|---|---|---|
| P03-S01 | Contract, statuses, state machine | 3 | W05 | Lead |
| P03-S02 | Engine client and idempotency | 5 | W05–W06 | Backend |
| P03-S03 | Webhooks and eventing | 4 | W06 | Backend |
| P03-S04 | Fake provider and concurrency proof | 3 | W07 | Backend + QA |

## 5. Stage guides

### P03-S01 — Contract, statuses, state machine · 3 days

**Purpose.** Write the contract once, correctly, so connectors conform to it.

**Step-by-step guide**
1. Draft the OpenAPI spec: `POST /v1/payments`, `GET /v1/payments/{id}`, `POST /v1/payments/{id}/verify`.
2. Define the seven statuses: `CREATED`, `REQUIRES_ACTION`, `PROCESSING`, `SUCCEEDED`, `FAILED`, `PENDING_VERIFICATION`, `CANCELLED`.
3. Write the semantics table: what each status means, which are terminal, which can be re-verified.
4. Define the allowed transitions explicitly; everything else is illegal.
5. Implement the state machine with a transition table in data, not conditionals.
6. Generate the transition test matrix from the table; assert every legal transition and a sample of illegal ones.
7. Add a metric for rejected transitions.
8. Lint the spec in CI and add breaking-change detection.
9. Review the status semantics with support and product before freezing.

**Verification.** Spec renders; illegal transition returns a typed error; matrix test covers all pairs.

**Done when.** The contract is published internally and no endpoint can return `FAILED` for an unconfirmed outcome.

### P03-S02 — Engine client and idempotency · 5 days

**Purpose.** One boundary to the engine, and duplicate-proof creation.

**Step-by-step guide**
1. Build the typed client: connection pooling, per-endpoint timeouts, retry with backoff only on safe failures.
2. Add a circuit breaker; open on repeated 5xx and half-open after cooldown.
3. Record request id and latency for every engine call.
4. Map engine errors into our envelope; never surface engine internals.
5. Implement the idempotency store: key, request hash, response reference, 24-hour retention.
6. On replay with the same key and hash, return the original payment unchanged.
7. On replay with a different hash, return 409 and change nothing.
8. Add cleanup for expired keys and a test for replay after the original response was lost.
9. Write the status mapper as a data table from engine statuses to ours; unknown maps to `PENDING_VERIFICATION`.
10. Add an alert when an unmapped status appears in any environment.

**Verification.** 50 concurrent identical creates produce one payment; conflicting replay returns 409.

**Done when.** No write path exists that bypasses the idempotency middleware.

### P03-S03 — Webhooks and eventing · 4 days

**Purpose.** Receive provider outcomes safely, once, in any order.

**Step-by-step guide**
1. Implement signature verification with support for two active secrets (rotation).
2. Reject stale timestamps outside a five-minute window.
3. Dedupe by event id; store the id and a payload hash.
4. Apply events through the state machine; reject transitions that would regress a terminal state.
5. Add per-payment sequence guards for out-of-order delivery.
6. Record every applied event with the transition it caused.
7. Stream the event list onto the payment timeline.
8. Test: duplicate delivery, late success after failure, signature rotation, tampered signature.

**Verification.** Duplicate delivery produces one transition; a late event cannot un-fail a payment.

**Done when.** The four tests are in CI and a rotation was performed without downtime.

### P03-S04 — Fake provider and concurrency proof · 3 days

**Purpose.** Test the hard cases without waiting for a real provider.

**Step-by-step guide**
1. Build a fake provider with six scripted scenarios: success, decline, timeout, pending→success, pending→failure, duplicate webhook.
2. Add configurable delays and a control endpoint to force a scenario.
3. Write the concurrency test with a barrier and 50 parallel identical creates.
4. Write the different-key case expecting two distinct payments.
5. Write the timeout test asserting `PENDING_VERIFICATION` with zero automatic retries.
6. Assert the customer-facing copy in the same test.
7. Register all of it to run on any pull request touching payment code.

**Verification.** All three suites green; metrics show zero retries in the timeout case.

**Done when.** The suites are release gates, not optional checks.

## 6. Phase acceptance

Concurrency, idempotency, dedupe and ambiguity tests pass; spec matches implementation.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Statuses map imprecisely | Mapper as data plus unmapped alert |
| New endpoint bypasses idempotency | Shared middleware; test asserts every write route uses it |
| Webhook storms later | Rate limiting and backpressure designed now |

## 8. Approval

Lead and Head of Engineering sign when the three suites are enforced in CI.

---

# P04 — First Provider Integration

| Plan | Value |
|---|---|
| Duration | 2 weeks (10 working days) |
| Weeks | W08–W09 · T0+7w → T0+9w |
| Owner | Backend lead |
| Team | 2 backend, QA |
| Depends on | P03; sandbox credentials from P01-S04 |
| Exit milestone | A sandbox payment and refund complete through a real provider and are visible via our API |
| Tracking | Actual start — · Actual end — · Status Not Started · 0 % |

## 1. Objective

Connect one approved provider end to end and let reality correct the design. Every status, error and webhook quirk discovered here becomes the template for every later connector.

## 2. What you have at the end

One provider live in sandbox, a capability matrix, a status mapping with no unexplained gaps, recorded fixtures, and a runbook that a second engineer has already used successfully.

## 3. Entry conditions

Engine merchant account creatable; credentials issued; staging reachable from the provider's webhook system; permission conversation in progress with the provider.

## 4. Stages and time

| Stage | Purpose | Days | Week | Owner |
|---|---|---|---|---|
| P04-S01 | Validate the provider's real behaviour | 2 | W08 | Backend |
| P04-S02 | Configure the connector safely | 3 | W08 | Backend |
| P04-S03 | Run and map a real payment | 3 | W08–W09 | Backend |
| P04-S04 | Refunds and the onboarding runbook | 2 | W09 | Backend + QA |

## 5. Stage guides

### P04-S01 — Validate the provider's real behaviour · 2 days

**Purpose.** Replace documentation assumptions with observed facts.

**Step-by-step guide**
1. Create sandbox credentials and confirm the base URL and authentication scheme.
2. For each payment method we intend to offer, execute one payment and record the response shape.
3. Record limits: minimum and maximum amount, supported currencies, refund window.
4. Provoke errors deliberately: invalid VPA, insufficient funds, expired intent, duplicate reference.
5. Capture every status value returned, including intermediate ones.
6. Capture every error code with its HTTP status and message.
7. Register a webhook endpoint and capture three real deliveries.
8. Record the signing scheme, timestamp tolerance and retry behaviour.
9. Write the capability matrix and store it with the provider record.

**Verification.** Matrix covers every method; three webhook payloads stored as fixtures.

**Done when.** No documented behaviour remains unverified.

### P04-S02 — Configure the connector safely · 3 days

**Purpose.** Wire credentials so they are encrypted, versioned and rotatable.

**Step-by-step guide**
1. Create the engine merchant account for the test merchant; record the id.
2. Create the connector account with sandbox credentials, stored encrypted with a per-tenant data key.
3. Record credential version and rotation date in `provider_account`.
4. Verify the connector account is scoped to the test merchant only — no shared credentials.
5. Write the provisioning script that recreates the account from scratch.
6. Run the script against a clean environment to prove it is reproducible and idempotent.
7. Rehearse credential rotation: rotate, confirm no payment fails during the change.
8. Store the script output as onboarding evidence.

**Verification.** Re-running the script changes nothing; rotation completes with zero failed calls.

**Done when.** A provider account can be recreated by script, not by clicking.

### P04-S03 — Run and map a real payment · 3 days

**Purpose.** Make the contract work against a real system.

**Step-by-step guide**
1. Create a payment through our API; follow it through the engine to the provider.
2. Capture the full trace: our request, engine request, provider response, webhook, final state.
3. Compare each observed status against the mapper; add missing rows.
4. For any status that does not map, record it as unknown and confirm the payment lands in `PENDING_VERIFICATION` rather than `FAILED`.
5. Re-run the mapper suite with the real values.
6. Anonymise the payloads and commit them as regression fixtures.
7. Add a fixture refresh procedure to the runbook.
8. Confirm webhook signature verification works with the provider's real secret.
9. Send a request with a tampered signature and confirm rejection.

**Verification.** Payment reaches a terminal state correctly; tampered signature rejected; mapping has no silent gaps.

**Done when.** The full trace is reproducible from fixtures without calling the provider.

### P04-S04 — Refunds and the onboarding runbook · 2 days

**Purpose.** Close the money loop and make the next connector cheap.

**Step-by-step guide**
1. Implement `POST /v1/refunds` for full refunds with idempotency.
2. Execute a refund in sandbox; confirm status and provider reference.
3. Test refund-after-failure, duplicate refund and refund timeout; record the real behaviour of each.
4. Document which of these the provider treats as an error versus a state.
5. Show refund status on the payment detail endpoint.
6. Write the runbook: prerequisites, credential setup, mapping steps, fixtures, common failures.
7. Have a second engineer add a scratch provider using only the runbook; time it.
8. Record every gap found and fix the runbook the same day.

**Verification.** Refund succeeds and is idempotent; the second engineer's attempt finishes without a question.

**Done when.** The runbook is accepted as the standard for P07.

## 6. Phase acceptance

Sandbox payment and refund succeed and are visible via API; every observed status is mapped or explicitly unknown; the runbook is proven by someone else.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Sandbox differs from production | Record behaviour; confirm with provider before P12 |
| Provider restricts the model mid-project | Weekly permission check; second provider already planned |
| Connector lacks a UPI nuance | Document the gap; decide extend-versus-accept in P07 |

## 8. Approval

Backend lead and Head of Engineering sign when the runbook exercise is recorded.

---

# P05 — Customer Checkout

| Plan | Value |
|---|---|
| Duration | 2 weeks (10 working days) |
| Weeks | W10–W11 · T0+9w → T0+11w |
| Owner | Frontend lead |
| Team | Frontend + 1 backend |
| Depends on | P04 |
| Exit milestone | A real person pays by UPI on a hosted page and sees an honest result |
| Tracking | Actual start — · Actual end — · Status Not Started · 0 % |

## 1. Objective

Deliver the customer journey — including the state nobody likes to design: payment outcome unknown. This screen is the product's promise and must never be replaced by a generic error.

## 2. What you have at the end

A hosted checkout that completes on desktop (QR) and mobile (intent), with seven designed states, an accessibility pass, and a hard JavaScript budget.

## 3. Entry conditions

Provider live in staging; branding assets from the test merchant; design tokens agreed.

## 4. Stages and time

| Stage | Purpose | Days | Week | Owner |
|---|---|---|---|---|
| P05-S01 | State map, copy, components | 2 | W10 | Frontend |
| P05-S02 | Session and payment initiation | 3 | W10 | Frontend + Backend |
| P05-S03 | Truth states and recovery | 3 | W10–W11 | Both |
| P05-S04 | Accessibility, performance, devices | 2 | W11 | Frontend + QA |

## 5. Stage guides

### P05-S01 — State map, copy, components · 2 days

**Purpose.** Decide what the customer is told in every situation before building anything.

**Step-by-step guide**
1. Write the seven states: method selection, UPI handoff, waiting, verifying, success, failure, unknown.
2. Write the copy for the unknown state first — it sets the tone for the rest.
3. Define entry and exit for each state and the allowed transitions.
4. Review the copy with someone outside payments; rewrite anything that requires domain knowledge.
5. Build the components: amount display, countdown, method tile, receipt, support reference.
6. Add loading and error variants to each component.
7. Verify the 360 px layout: no horizontal scroll, tap targets at the accessibility minimum.

**Verification.** Every state has approved copy; components render in isolation with all variants.

**Done when.** Copy is signed off by the founder and the state map is committed.

### P05-S02 — Session and payment initiation · 3 days

**Purpose.** Create a checkout that cannot be replayed or faked.

**Step-by-step guide**
1. Implement session creation: random token, bound to payment id and expiry, stored server-side.
2. Make the token single-use; a second use renders an expired page, not a payment.
3. Render the amount and merchant branding from the session, never from query parameters.
4. For mobile, generate the UPI intent from provider-issued data and offer a fallback when no app is installed.
5. For desktop, render the provider QR; verify at three screen densities.
6. Implement the countdown and the expiry transition, with a restart path that creates a new session.
7. Ensure no card fields exist anywhere in the page.

**Verification.** Replaying an expired token shows the expired state; tampering with the amount is impossible.

**Done when.** A payment can be started from a page that contains no provider secrets.

### P05-S03 — Truth states and recovery · 3 days

**Purpose.** Handle the case where nobody knows yet, correctly and calmly.

**Step-by-step guide**
1. Implement polling with backoff and a maximum attempt budget.
2. Show "checking with your bank" during polling; no retry control while the outcome is unknown.
3. On exhaustion, render the unknown state: what happened, what to do, support reference, no "pay again".
4. Implement the return-URL handler: confirm with the server before rendering success.
5. Test a forged return URL and a replayed one; both must not show success.
6. Render failure only on a provider-confirmed failure, with a safe retry that reuses the idempotency key.
7. Test double-submitting the retry.
8. Verify network loss during polling does not produce a false result.

**Verification.** Forged URL, replayed URL, timeout and duplicate retry all behave correctly.

**Done when.** No path in the page can show success without server confirmation, and none shows failure for an unknown outcome.

### P05-S04 — Accessibility, performance, devices · 2 days

**Purpose.** Make the most important page usable by everyone, on a cheap phone, on a bad network.

**Step-by-step guide**
1. Run the accessibility audit; fix focus order, labels, contrast and announcements.
2. Re-run the audit after fixes and keep the report.
3. Add a bundle-size check to CI with a 200 KB initial-JS budget.
4. Measure on a throttled 3G profile; confirm interactive inside the agreed budget.
5. Test on the two most used UPI apps on Android, plus Chrome and Safari.
6. Record device and browser results in the release notes.
7. Capture screenshots of all seven states for the release pack.

**Verification.** Audit clean; budget enforced in CI; device matrix recorded.

**Done when.** A payment completes on a mid-range Android phone over throttled 3G.

## 6. Phase acceptance

Real payment completes on both paths; unknown never shows as failed; forged return cannot fake success; budgets pass.

## 7. Risks

| Risk | Mitigation |
|---|---|
| UPI app behaviour varies | Test the four most used; document fallbacks |
| Branding expectations grow | Fixed template slots; no per-merchant code |
| Unknown state misread | Copy reviewed with a non-technical reader |

## 8. Approval

Frontend lead and Head of Engineering sign after a live demonstration to the founder.

---

# P06 — Merchant Dashboard

| Plan | Value |
|---|---|
| Duration | 3 weeks (15 working days) |
| Weeks | W09–W11 · overlaps P04–P05 |
| Owner | Frontend lead |
| Team | Frontend + 1 backend |
| Depends on | P02; fixtures agreed from P03 |
| Exit milestone | A merchant can operate the product without contacting support |
| Tracking | Actual start — · Actual end — · Status Not Started · 0 % |

## 1. Objective

Give the merchant an honest operational view built on real data: what came in, what is unknown, what it cost, and who did what. Built against fixtures from week 9 so the frontend never waits on the backend.

## 2. What you have at the end

Eleven screens (M1–M3, M7, M10, M11 in this phase), a component library, a fixture server, role enforcement, and exports that match the screen exactly.

## 3. Entry conditions

Auth and tenancy from P02; fixtures defined by the P03 contract; navigation approved.

## 4. Stages and time

| Stage | Purpose | Days | Week | Owner |
|---|---|---|---|---|
| P06-S01 | Design system and fixtures | 3 | W09 | Frontend |
| P06-S02 | Core payment views | 5 | W09–W10 | Frontend |
| P06-S03 | Providers, keys, team | 4 | W10–W11 | Frontend + Backend |
| P06-S04 | States, roles, export | 3 | W11 | Frontend + QA |

## 5. Stage guides

### P06-S01 — Design system and fixtures · 3 days

**Purpose.** Build once, reuse everywhere, and remove backend dependency.

**Step-by-step guide**
1. Build the component library: table with sorting and pagination, filter bar, status chip, empty state, skeleton.
2. Add keyboard navigation and focus states to every interactive component.
3. Document usage rules: when a chip, a badge, a banner.
4. Build the fixture server: 100k payments across both providers and all seven statuses, deterministic by seed.
5. Add a reset command and a "no data" fixture.
6. Agree the navigation model with the founder, checked against three real merchant tasks.
7. Lock the navigation for the pilot; changes after this point require a review.

**Verification.** The app renders the full shell against fixtures with no backend running.

**Done when.** A designer and an engineer can build a screen from the library without new primitives.

### P06-S02 — Core payment views · 5 days

**Purpose.** Answer the merchant's three questions: what happened, why, and what now.

**Step-by-step guide**
1. Build M1 Overview: volume, success rate versus seven-day average, pending count, settlement due, open exceptions.
2. Wire drill-down from every metric to a filtered list.
3. Handle the no-data day and the partial-day states.
4. Build M2 Payments: filters for date, method, provider, status, amount band.
5. Persist filters in the URL so a view can be shared.
6. Add saved views, column selection and cursor pagination.
7. Build M3 Payment detail: status timeline, attempts, provider references, amounts.
8. Reserve a slot for the route explanation card (delivered in P07).
9. Add the verify action with rate limiting and an audit entry.
10. Measure list rendering at 100k rows; optimise until under 500 ms.

**Verification.** Each metric drills to a matching list; the list stays responsive at 100k rows.

**Done when.** A support question can be answered from M3 without opening a database.

### P06-S03 — Providers, keys, team · 4 days

**Purpose.** Let the merchant manage their own integrations and access.

**Step-by-step guide**
1. Build M7 provider accounts: status, permitted methods (placeholder until P07), last successful call, error rate.
2. Add the credential rotation flow with confirmation and audit.
3. Build M10 API keys: issue, one-time reveal, revoke, last used.
4. Build webhook endpoints: register, signing secret, delivery log.
5. Add replay from the delivery log, rate limited and audited.
6. Build M11 team: invite with expiring token, change role, deactivate.
7. Prevent removing or demoting the last owner.
8. Build the merchant-scoped audit view with actor, action, target and time.

**Verification.** A merchant rotates a key and replays a webhook without support involvement.

**Done when.** No credential operation requires an engineer.

### P06-S04 — States, roles, export · 3 days

**Purpose.** Make the product feel finished and behave safely.

**Step-by-step guide**
1. Inventory every screen state: empty, loading, partial, error, permission-denied.
2. Implement each and review with product.
3. Test every mutation as viewer, operator and owner; viewer must be blocked server-side.
4. Automate the role matrix as a single test.
5. Implement CSV export with the current filters.
6. Reconcile export totals against the aggregate query; they must match exactly.
7. Stream large exports; test 100k rows without memory spikes.

**Verification.** Role matrix green; export totals equal on-screen totals.

**Done when.** Every screen has all states and the export is signed off by finance.

## 6. Phase acceptance

Every screen has all states; numbers drill to transactions; roles enforced server-side; export matches.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Data shape changes later | Fixtures aligned to the P03 contract; contract tests |
| Analytics scope creep | Only M1–M3, M7, M10, M11; cost views belong to P10 |
| Frontend blocked on backend | Fixture-first rule |

## 8. Approval

Frontend lead and Head of Engineering sign after a recorded merchant walkthrough.

---

# P07 — Second Provider, Permission Gate and Routing

| Plan | Value |
|---|---|
| Duration | 3 weeks (15 working days) |
| Weeks | W12–W14 · T0+11w → T0+14w |
| Owner | Head of Engineering |
| Team | 2 backend, 1 frontend |
| Depends on | P04 runbook; P06 payment detail; written permission in progress |
| Exit milestone | Multi-provider routing where an unpermitted provider is technically unreachable |
| Tracking | Actual start — · Actual end — · Status Not Started · 0 % |

## 1. Objective

Add the second provider, then turn the permission rule into code. This is the phase where the product becomes an orchestrator instead of a proxy — and where the compliance story becomes structural rather than rhetorical.

## 2. What you have at the end

Two live providers, a permission registry that blocks selection, a routing engine with explicit exclusions, a decision ledger, and an explanation on every payment.

## 3. Entry conditions

Second provider sandbox credentials; at least one written permission position; decision schema agreed.

## 4. Stages and time

| Stage | Purpose | Days | Week | Owner |
|---|---|---|---|---|
| P07-S01 | Second provider via the runbook | 3 | W12 | Backend |
| P07-S02 | Permission registry and enforcement | 4 | W12–W13 | Backend |
| P07-S03 | Eligibility and routing engine | 4 | W13 | Lead |
| P07-S04 | Decision ledger and explanation | 2 | W14 | Both |
| P07-S05 | Failover and provider health | 2 | W14 | Backend |

## 5. Stage guides

### P07-S01 — Second provider via the runbook · 3 days

**Purpose.** Prove the connector process is repeatable and find what the runbook missed.

**Step-by-step guide**
1. Start a timer and follow the P04 runbook exactly, without improvisation.
2. Record every place you had to leave the document.
3. Complete the capability matrix for the second provider; note asymmetries.
4. Verify webhook signing with the new provider's scheme; they will rarely match.
5. Run the same acceptance script used in P04: payment, refund, decline, timeout.
6. Update the runbook with every gap found, same day.
7. Ask a second engineer to follow the updated runbook in a scratch environment.
8. Record the real cost of onboarding a provider — this number informs every future provider decision.

**Verification.** Both providers pass the identical acceptance script.

**Done when.** The runbook produces a working connector without intervention.

### P07-S02 — Permission registry and enforcement · 4 days

**Purpose.** Make "we do not have permission" a state the system cannot ignore.

**Step-by-step guide**
1. Create `provider_permission`: provider, scope (methods), evidence reference, granted date, expiry date, revoked date, recorded by.
2. Add an index on expiry and a status derived from dates, never stored twice.
3. Build the admin API to add, view and revoke a permission, requiring an evidence reference.
4. Implement the selection guard: filter providers by active permission before any other rule.
5. Make the guard fail closed — an error reading permissions means no providers, not all providers.
6. Persist the exclusion reason when a provider is filtered out.
7. Write the revocation test: with traffic flowing, revoke and confirm the next payment cannot use it.
8. Assert an audit entry on every permission change.
9. Seed with the permissions currently held in writing — and only those.

**Verification.** Revocation takes effect on the next payment; audit shows who changed what.

**Done when.** No code path can select a provider without consulting the registry.

### P07-S03 — Eligibility and routing engine · 4 days

**Purpose.** Decide well, and be able to explain the decision later.

**Step-by-step guide**
1. Implement eligibility as a pure function: method support, merchant enablement, permission, amount limits, provider health.
2. Order the checks cheapest-first and stop at the first failure.
3. Return a structured exclusion list rather than a boolean.
4. Implement routing v1: merchant preference, then priority, with a deterministic tie-break.
5. Record the tie-break reason; equal scores must resolve the same way every time.
6. Build the merchant preference screen in read-only mode first.
7. Enable editing with validation and audit; reject a preference pointing at an unpermitted provider.
8. Expose weight and input transparency in the decision record.
9. Test: no eligible providers, one eligible provider, all eligible, equal scores.

**Verification.** Deterministic output for identical inputs; every exclusion carries a reason.

**Done when.** The routing decision can be explained to a merchant in one sentence.

### P07-S04 — Decision ledger and explanation · 2 days

**Purpose.** Answer "why did this payment go there?" months later, for a merchant or an auditor.

**Step-by-step guide**
1. Write the decision record inside the payment path, asynchronously, with a synchronous reason string.
2. Store candidates, exclusions, scores, chosen provider, reason code and engine attempt id.
3. Backfill decisions for payments created before this phase, marked as reconstructed.
4. Build the explanation card on M3 in plain language: which providers were eligible, which were excluded and why, what was chosen.
5. Handle the no-eligible-candidate case with an actionable message.
6. Implement replay: re-run the decision against stored inputs and assert the same output.
7. Build the evidence-pack export: JSON plus a human-readable summary.

**Verification.** 100 sampled payments replay to their recorded outcome.

**Done when.** A merchant can read the explanation without asking what any term means.

### P07-S05 — Failover and provider health · 2 days

**Purpose.** Survive a provider outage without ever charging twice.

**Step-by-step guide**
1. Implement failover on confirmed failure only, capped at one retry on the next eligible provider.
2. Record both attempts and the reason for the switch.
3. Assert zero new authorisations when the outcome is unknown — verification only.
4. Add the unknown-state assertion to the release gate.
5. Compute rolling success rate and error mix per provider and method.
6. Alert when a provider degrades below the agreed threshold.
7. Build the health tile; run a drill disabling the first provider and confirm continuity.

**Verification.** Failover drill passes; duplicate count remains zero.

**Done when.** A provider outage is survivable and visible, not silent.

## 6. Phase acceptance

Unpermitted provider unreachable; revocation immediate; failover passes; 100 % of payments have a replayable decision.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Permission not granted by week 14 | Ship single-provider; demonstrate routing in staging only |
| Provider refuses orchestration terms | Fall back to merchant-chosen provider; keep the neutrality story |
| Ledger slows the payment path | Async write with synchronous reason |

## 8. Approval

Head of Engineering and Compliance sign; the gate test is archived as an evidence pack.

---

# P08 — UPI Operations

| Plan | Value |
|---|---|
| Duration | 2 weeks (10 working days) |
| Weeks | W15–W16 · T0+14w → T0+16w |
| Owner | Backend lead |
| Team | 2 backend, 1 frontend |
| Depends on | P05 checkout; P07 routing |
| Exit milestone | Pending payments resolve automatically or sit in an owned, ageing queue |
| Tracking | Actual start — · Actual end — · Status Not Started · 0 % |

## 1. Objective

Handle UPI's untidy states as an operating capability: pending at bank, dropped by the customer, flagged for risk, paid but unconfirmed. Most should resolve themselves; the rest should be visible, owned and auditable.

## 2. What you have at the end

A pending-verification queue, a verification scheduler with backoff, a UTR review workflow, and a customer-facing error vocabulary.

## 3. Entry conditions

Checkout live in staging; provider status endpoints available; support process agreed.

## 4. Stages and time

| Stage | Purpose | Days | Week | Owner |
|---|---|---|---|---|
| P08-S01 | Pending-verification queue | 3 | W15 | Backend |
| P08-S02 | Verification scheduler | 3 | W15 | Backend |
| P08-S03 | UTR review | 2 | W16 | Backend |
| P08-S04 | Error taxonomy and daily report | 2 | W16 | Both |

## 5. Stage guides

### P08-S01 — Pending-verification queue · 3 days

**Purpose.** Make every uncertain payment visible, aged and owned.

**Step-by-step guide**
1. Create `upi_task` with kind (`pending_verification`, `utr_review`), state, attempts, due date, resolution.
2. Add the state machine and transition tests.
3. Create a task automatically whenever a payment enters `PENDING_VERIFICATION`.
4. Index by due date and merchant for fast queue reads.
5. Build the queue UI (M8): payment, provider, amount, age, last check, last result.
6. Add filters and bulk selection with confirmation.
7. Highlight items past the agreed ageing threshold.
8. Ensure a payment cannot have two open tasks of the same kind.

**Verification.** Every pending payment appears exactly once, with an age and a last result.

**Done when.** The queue can be worked top to bottom without opening a database.

### P08-S02 — Verification scheduler · 3 days

**Purpose.** Resolve most pending payments without a human.

**Step-by-step guide**
1. Implement the backoff schedule: 15 s, 1 min, 5 min, 30 min, 2 h, 24 h.
2. Make intervals configurable per provider; some status APIs lag differently.
3. Guard against concurrent checks of the same task with a lease.
4. Apply results through the existing state machine only.
5. Stop scheduling on terminal states; escalate at attempt exhaustion.
6. Test duplicate scheduler ticks and a worker restart mid-lease.
7. Emit metrics: resolved automatically, escalated, time to resolution.
8. Verify no verification path can create a new authorisation.

**Verification.** A simulated pending payment resolves without intervention; exhaustion escalates.

**Done when.** Automatic resolution rate is measured and reported daily.

### P08-S03 — UTR review · 2 days

**Purpose.** Let customers and merchants submit evidence without letting them declare success.

**Step-by-step guide**
1. Implement UTR submission bound to a payment and merchant, with format validation and duplicate checks.
2. Build the review panel: evidence, history, decision, reason.
3. Make acceptance mean "evidence attached", never "payment succeeded".
4. Record reviewer, decision, timestamp and reason on every action.
5. Write the adversarial test: a submitted UTR alone cannot move a payment to `SUCCEEDED`.
6. Keep that test in the regression suite permanently.

**Verification.** Adversarial test green; every decision audited.

**Done when.** Support can process a UTR claim in under a minute without risk of false success.

### P08-S04 — Error taxonomy and daily report · 2 days

**Purpose.** Turn provider noise into language a customer and an operator can act on.

**Step-by-step guide**
1. Map UPI-specific codes: dropped, flagged, insufficient funds, invalid VPA, limit exceeded, bank unavailable.
2. Write customer-facing copy for each, with a safe next action.
3. Review the copy with a non-technical reader.
4. Add operator guidance for each error class.
5. Build the daily report: unresolved count and value, ageing buckets, top errors.
6. Schedule it and route it to operations each morning.

**Verification.** Every code has copy; the report arrives daily with correct totals.

**Done when.** An operator can explain any UPI failure to a merchant without escalating to engineering.

## 6. Phase acceptance

Every pending payment has a next check; no payment resolves on UTR alone; the queue closes or explains itself daily.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Provider status API lags | Cap cycles, escalate to manual review |
| Support overload during pilot | Automate first; queue is the exception path |
| Operators over-trust UTR claims | Test-enforced rule plus explicit UI wording |

## 8. Approval

Backend lead signs; the adversarial test is registered before sign-off.

---

# P09 — Internal Admin Dashboard

| Plan | Value |
|---|---|
| Duration | 2 weeks (10 working days) |
| Weeks | W17–W18 · T0+16w → T0+18w |
| Owner | Frontend lead |
| Team | 1 frontend, 1 backend |
| Depends on | P07 decision ledger; P08 queues |
| Exit milestone | Every routine internal task is possible without database access |
| Tracking | Actual start — · Actual end — · Status Not Started · 0 % |

## 1. Objective

Give the internal team the controls to run merchants and payments safely: onboarding, permissions, health, investigation, support actions, audit — with no impersonation and no SQL.

## 2. What you have at the end

An admin console covering merchants, permissions, health, replay, exceptions and audit, every action logged.

## 3. Entry conditions

Merchant and permission APIs exist; decision ledger populated; support runbook drafted.

## 4. Stages and time

| Stage | Purpose | Days | Week | Owner |
|---|---|---|---|---|
| P09-S01 | Merchant administration | 2 | W17 | Frontend |
| P09-S02 | Permissions and health | 3 | W17 | Frontend + Backend |
| P09-S03 | Investigation and support actions | 3 | W18 | Backend |
| P09-S04 | Audit and access hardening | 2 | W18 | Backend + QA |

## 5. Stage guides

### P09-S01 — Merchant administration · 2 days

**Purpose.** Onboard and manage merchants without engineering help.

**Step-by-step guide**
1. Build A1: list with status, health indicator, volume, open incidents.
2. Build the detail view: agreements, DPA, provider accounts, recent payments.
3. Implement create, suspend, reinstate — each requiring a reason.
4. Audit every lifecycle action and notify the merchant on suspension.
5. Add assisted onboarding: complete a stuck step on the merchant's behalf, logged as assistance.
6. Test that assistance never exposes the merchant's credentials.

**Verification.** A merchant can be suspended and reinstated with a full audit trail.

**Done when.** Onboarding a new merchant takes under ten minutes.

### P09-S02 — Permissions and health · 3 days

**Purpose.** Manage the compliance gate from a screen, and see provider trouble before merchants do.

**Step-by-step guide**
1. Build A2: add permission with evidence upload, scope, granted and expiry dates.
2. Show a countdown and warn at 30 days; block automatically at expiry.
3. Require evidence before activation; refuse a permission with no artefact.
4. Implement revoke with confirmation and immediate effect.
5. Build A3: success rate, latency, error mix, last failure per provider.
6. Link a failure to the affected payments.
7. Alert on degrade below threshold and on approaching expiry.

**Verification.** Revoking from the UI stops routing; an expiring permission warns then blocks.

**Done when.** Compliance can be demonstrated from the screen, not from a spreadsheet.

### P09-S03 — Investigation and support actions · 3 days

**Purpose.** Answer "what happened to this payment?" in seconds.

**Step-by-step guide**
1. Build A4 decision replay: pick a payment, view the decision, replay, export.
2. Build the evidence pack: JSON plus a summary a merchant can read.
3. Build A5 settlement exceptions: cross-merchant ageing queue with assignment.
4. Add resolution notes and a status per exception.
5. Implement support actions: resend webhook, re-run verification, refresh status.
6. Rate limit each action and make it idempotent; test double-click.
7. Audit every action with actor, target and outcome.

**Verification.** A support engineer resolves a stuck webhook without engineering.

**Done when.** The top ten support scenarios are executable from the console.

### P09-S04 — Audit and access hardening · 2 days

**Purpose.** Make the admin console safe to hold the keys to the product.

**Step-by-step guide**
1. Build A8: search by actor, action, target, date; export results.
2. Enforce MFA for all admin sessions and a shorter expiry than merchant sessions.
3. Split admin roles: support (read and assist), operations (lifecycle), engineering (everything).
4. Review every admin route for impersonation; there must be none.
5. Record the design review as evidence.
6. Test forced logout and expiry.

**Verification.** No impersonation route exists; audit search returns complete history.

**Done when.** Security review signs the admin surface off.

## 6. Phase acceptance

No pilot task needs database access; every action audited; MFA and short sessions enforced.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Admin becomes a bypass of business rules | No write path the merchant API cannot also take |
| Support actions cause duplicates | Idempotent actions and rate limits |
| Over-broad access | Role split, reviewed quarterly |

## 8. Approval

Head of Engineering and Compliance sign after an access review.

---

# P10 — Reconciliation and Cost Intelligence

| Plan | Value |
|---|---|
| Duration | 3 weeks (15 working days) |
| Weeks | W17–W19 · overlaps P09 |
| Owner | Backend lead |
| Team | 2 backend, 1 frontend |
| Depends on | Payment data from P04/P07; settlement report access |
| Exit milestone | Measured cost per transaction that ties back to provider totals |
| Tracking | Actual start — · Actual end — · Status Not Started · 0 % |

## 1. Objective

Turn payments into money truth: what actually settled, what it actually cost, and where the two disagree. This is the phase that produces chargeable value.

## 2. What you have at the end

Settlement ingestion, a matching engine with a confidence rule, a cost engine within tolerance, and a value statement that never mixes verified findings with estimates.

## 3. Entry conditions

Settlement reports obtainable for both providers; stable payment identifiers; a real month of data available for testing.

## 4. Stages and time

| Stage | Purpose | Days | Week | Owner |
|---|---|---|---|---|
| P10-S01 | Ingestion and normalisation | 4 | W17 | Backend |
| P10-S02 | Matching engine | 5 | W17–W18 | Lead |
| P10-S03 | Cost engine | 3 | W18 | Backend |
| P10-S04 | Reporting and value statement | 3 | W19 | Both |

## 5. Stage guides

### P10-S01 — Ingestion and normalisation · 4 days

**Purpose.** Get settlement data in, whatever shape it arrives in.

**Step-by-step guide**
1. Collect three months of settlement reports per provider; store originals immutably.
2. Write a parser per format, versioned, with the version recorded on every file.
3. Add golden-file tests using real files with anonymised identifiers.
4. Implement API ingestion where offered, behind the same normaliser.
5. Normalise lines: payment id, amount, fee, tax, UTR, type, adjustment, settlement date.
6. Build the mapping UI for unknown columns; save profiles per provider.
7. Hash files and enforce uniqueness so re-upload changes nothing.
8. Reject a corrupt file with a specific, actionable error.
9. Test idempotent re-upload and a column rename.

**Verification.** Three months parsed with zero unexplained columns; re-upload changes nothing.

**Done when.** Any new report format can be onboarded by a non-engineer.

### P10-S02 — Matching engine · 5 days

**Purpose.** Decide what settled, with evidence rather than optimism.

**Step-by-step guide**
1. Implement Layer A matching: exact provider payment id, then reference, then amount-plus-date, then fuzzy.
2. Apply tiers strictly in order and log which tier matched.
3. Set auto-match at 0.95 confidence or above; below goes to human review.
4. Make the threshold configurable and log every change to it.
5. Build the exception taxonomy: missing in settlement, amount mismatch, fee mismatch, duplicate line, refund not settled, late settlement.
6. Attach a reason code and a suggested action to each exception.
7. Run against a real month; measure the first-pass match rate.
8. Investigate shortfalls and fix the rules until the agreed threshold is met.
9. Publish the shortfall causes if the threshold is not met — do not tune to hide them.

**Verification.** First-pass value match at or above the agreed threshold, with causes documented.

**Done when.** The matching result is defensible to a finance reviewer line by line.

### P10-S03 — Cost engine · 3 days

**Purpose.** State the real cost of accepting a payment, per transaction.

**Step-by-step guide**
1. Decompose each line into provider fee, tax and net settlement.
2. Document rounding rules and apply them consistently.
3. Compute effective cost percentage per transaction, then aggregate by provider, method and amount band.
4. Materialise attribution nightly with a backfill job.
5. Recompute batch totals and compare against provider statements.
6. Build the variance report; alert on batches outside tolerance.
7. Prove tolerance with three known settlements.

**Verification.** Recomputed totals match provider totals within tolerance on every test batch.

**Done when.** Finance accepts one month of cost attribution as accurate.

### P10-S04 — Reporting and value statement · 3 days

**Purpose.** Turn the data into something a merchant will pay for.

**Step-by-step guide**
1. Build M5 Settlements: batches, matched value, exceptions, UTR per line, drill-down.
2. Build M6 Cost: effective cost by provider and method, with the merchant's own baseline.
3. Add provider comparison for the same method.
4. Build the value statement in three separate sections: verified leakage, measured operational saving, identified opportunity.
5. Remove any grand total; the three numbers answer different questions.
6. Implement CSV and PDF exports that match the screen exactly.
7. Reconcile exports against the aggregate query; test PDF pagination.
8. Have the founder read the statement cold and explain it back.

**Verification.** The statement survives a sceptical reader without overclaiming.

**Done when.** A merchant can see, in one screen, what they spent and what they could stop spending.

## 6. Phase acceptance

Match rate at threshold; cost within tolerance; no rate-derived number where settlement data exists; three-section statement enforced.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Report formats change | Versioned parsers, mapping UI |
| Fee data missing | Fallback to provider API, mark lines as derived |
| Threshold missed | Publish causes, human review path |

## 8. Approval

Backend lead, Head of Engineering and Finance sign.

---

# P11 — Security and System Testing

| Plan | Value |
|---|---|
| Duration | 2 weeks (10 working days) |
| Weeks | W20–W21 · T0+19w → T0+21w |
| Owner | QA / release manager |
| Team | All engineers, external tester |
| Depends on | P06–P10; feature freeze |
| Exit milestone | Test report with zero duplicate charges and no open critical findings |
| Tracking | Actual start — · Actual end — · Status Not Started · 0 % |

## 1. Objective

Prove the system is safe to put in front of real money, and that its failure modes produce neither duplicate charges nor false statements about status. No new features enter once this starts.

## 2. What you have at the end

A test report, a fixed-defect list, a residual-risk register, a penetration test, and restore evidence.

## 3. Entry conditions

Feature freeze signed; staging mirrors production; test data seeded; penetration test booked.

## 4. Stages and time

| Stage | Purpose | Days | Week | Owner |
|---|---|---|---|---|
| P11-S01 | End-to-end coverage | 3 | W20 | QA |
| P11-S02 | Failure and duplicate drills | 3 | W20 | Backend + QA |
| P11-S03 | Security assessment | 2 | W21 | Backend + external |
| P11-S04 | Performance and recovery | 2 | W21 | DevOps |

## 5. Stage guides

### P11-S01 — End-to-end coverage · 3 days

**Purpose.** One suite that walks the whole product, both providers, every status.

**Step-by-step guide**
1. Automate the full journey: create, pay, webhook, settle, cost, notify.
2. Run it against both providers in sandbox with deterministic fixtures.
3. Cover UPI QR and intent, success, decline, pending and unknown.
4. Assert customer-facing copy in each state, not just the data.
5. Script the merchant journeys: find a payment, issue a refund, export.
6. Script the admin journeys: onboard, suspend, replay, resolve an exception.
7. Schedule the suite nightly in staging and on every release candidate.

**Verification.** Full suite green twice consecutively.

**Done when.** A release candidate cannot ship with a red journey.

### P11-S02 — Failure and duplicate drills · 3 days

**Purpose.** Break it on purpose, then count the damage.

**Step-by-step guide**
1. Build fault injection: provider down, slow, 5xx, malformed, dropped webhook, out-of-order, duplicate delivery.
2. Run 200 injected scenarios and count charges created per payment.
3. Assert zero duplicates; investigate any exception to root cause.
4. Test retry after timeout with the same idempotency key.
5. Test failover where the first attempt outcome is unknown — no second authorisation may occur.
6. Verify webhook retries, ordering and replay from the console.
7. Assert the status vocabulary across API, dashboard and checkout: no unknown shown as failed.

**Verification.** Zero duplicates across 200 scenarios; zero false failures.

**Done when.** The drill results are published as the release evidence.

### P11-S03 — Security assessment · 2 days

**Purpose.** Look for the flaws the team cannot see.

**Step-by-step guide**
1. Extend the isolation suite to every endpoint added since P02.
2. Fuzz identifiers across tenants; check enumeration and timing leaks.
3. Scan logs, errors and exports for secrets, tokens and PII.
4. Run the dependency audit; fix criticals before sign-off.
5. Review configuration defaults: debug flags, verbose errors, open CORS.
6. Commission the external penetration test; triage findings by severity.
7. Fix severities 1 and 2; record accepted risks explicitly.

**Verification.** No open critical or high finding; scans clean.

**Done when.** Compliance countersigns the security section of the report.

### P11-S04 — Performance and recovery · 2 days

**Purpose.** Know the limits and prove you can come back from a loss.

**Step-by-step guide**
1. Model pilot volume plus headroom; run sustained load.
2. Record p50, p95, p99 for payment creation and status reads.
3. Identify the first bottleneck and document the scaling path.
4. Back up, destroy, restore into a clean environment.
5. Compare row counts and checksums after restore.
6. Measure restore time against the recovery objective.
7. Simulate an outage and have on-call follow the runbook end to end.
8. Record gaps and correct the runbook the same week.

**Verification.** Latency within target; restore verified; runbook exercised.

**Done when.** The team is willing to put three real merchants on it.

## 6. Phase acceptance

Zero duplicates; zero false failure states; no open critical findings; restore proven; report signed.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Pen test findings arrive late | Book in W20, keep W21 for remediation |
| Scope reopens | Freeze enforced through change control |
| Environment drift | Staging mirrors production configuration |

## 8. Approval

Head of Engineering and Compliance sign the release to pilot.

---

# P12 — Merchant Pilot

| Plan | Value |
|---|---|
| Duration | 9 weeks (45 working days) |
| Weeks | W22–W30 · T0+21w → T0+30w |
| Owner | Founder (commercial), Head of Engineering (technical) |
| Team | All, part time; support rota |
| Depends on | P11 sign-off; three signed merchants; permissions documented |
| Exit milestone | Pilot report with measured deltas and a go/no-go decision |
| Tracking | Actual start — · Actual end — · Status Not Started · 0 % |

## 1. Objective

Produce evidence on real merchants that the platform works and is worth paying for — measured against a baseline frozen before any routing change.

## 2. What you have at the end

Three merchants live, a baseline pack, thirty days of measured data, an incident log, and a report that management can act on.

## 3. Entry conditions

P11 signed; agreements and DPAs executed; provider credentials and webhook endpoints ready; support rota published.

## 4. Stages and time

| Stage | Purpose | Days | Week | Owner |
|---|---|---|---|---|
| P12-S01 | Onboarding | 3 | W22 | Founder |
| P12-S02 | Baseline period | 20 | W23–W26 | Head of Eng. |
| P12-S03 | Measurement period | 18 | W27–W30 | Head of Eng. |
| P12-S04 | Reporting | 4 | W30 | Founder |

## 5. Stage guides

### P12-S01 — Onboarding · 3 days

**Purpose.** Get three real merchants running without engineering heroics.

**Step-by-step guide**
1. Confirm agreement, DPA and support terms per merchant; record references.
2. Create each merchant, connect provider accounts, issue keys.
3. Register webhook endpoints and verify delivery from the merchant's side.
4. Run one controlled payment per merchant with them watching.
5. Publish the support rota and response targets.
6. Test the escalation path once with a synthetic issue.
7. Record onboarding time per merchant — target under a day.

**Verification.** Three merchants complete one payment each, with dashboards showing it.

**Done when.** Every merchant has a named contact and a working integration.

### P12-S02 — Baseline period · 20 days (4 weeks)

**Purpose.** Record how each merchant operates today, before we change anything.

**Step-by-step guide**
1. Leave routing disabled; record the configuration snapshot.
2. Confirm with each merchant that traffic reflects their normal operation.
3. Capture daily: success rate, p50 and p95 latency, cost per transaction, failure reasons.
4. Reconcile daily numbers against settlement files; backfill immediately if a day is missing.
5. Track duplicates and incorrect-status incidents from day one — the target is zero, measured, not assumed.
6. Hold a short weekly call with each merchant; log observations.
7. Freeze the baseline at the end of week four and sign it with each merchant.

**Verification.** 28 days with no gaps; baseline signed by all three merchants.

**Done when.** A fixed reference exists that nobody can reinterpret later.

### P12-S03 — Measurement period · 18 days (4 weeks)

**Purpose.** Measure the change against the frozen baseline.

**Step-by-step guide**
1. Enable orchestration per merchant, with a per-merchant rollback switch.
2. Verify the permission gate live: only permitted providers appear in decisions.
3. Run the completeness monitor daily; any gap is reported within one day.
4. Operate the queues daily: pending verification, UTR, settlement exceptions.
5. Log every incident with severity, owner and resolution.
6. Hold three weekly reviews per merchant; record decisions and requests.
7. Fix defects through the controlled release process; no feature work.
8. Track cost findings as they emerge; do not wait for the end.

**Verification.** Thirty days captured; incidents closed or explained; rollback exercised at least once in staging.

**Done when.** The dataset is complete and defensible.

### P12-S04 — Reporting · 4 days

**Purpose.** Tell the truth in a form management can decide on.

**Step-by-step guide**
1. Build the metrics pack: seven metrics, baseline versus measured, per merchant.
2. Report confidence intervals, not just averages; state sample sizes.
3. Write the cost findings narrative: what was found, what it is worth, how it was verified.
4. Separate verified savings from identified opportunity.
5. Collect merchant feedback verbatim; include the uncomfortable parts.
6. Write the go/no-go memo with conditions and open questions.
7. Circulate 48 hours before the gate meeting.

**Verification.** Report accepted by the founder and Head of Engineering.

**Done when.** A decision is possible without asking the engineering team anything.

## 6. Phase acceptance

Seven metrics every day; zero duplicates; at least one cost discrepancy explained; merchants confirm the dashboard matches reality.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Merchant churns mid-pilot | Recruit a reserve in W20 |
| No measurable gain | Report as a finding; the cost product still stands |
| Volume too low | Confidence intervals; extend measurement if needed |

## 8. Approval

Pilot report accepted; go/no-go recorded with conditions.

---

# P13 — Production Launch

| Plan | Value |
|---|---|
| Duration | 4 weeks (20 working days) |
| Weeks | W31–W34 · T0+30w → T0+34w |
| Owner | Head of Engineering + Founder |
| Team | All + DevOps |
| Depends on | Pilot report accepted; legal opinion; provider go-live approvals |
| Exit milestone | Three merchants live, monitored, with proven rollback and restore |
| Tracking | Actual start — · Actual end — · Status Not Started · 0 % |

## 1. Objective

Move from a working pilot to a reliable service: production infrastructure that is reproducible, alerts that actually fire, recovery that has been rehearsed, and onboarding one merchant at a time with a review between each.

## 2. What you have at the end

A live service, paying merchants, documented operations, and evidence that the controls work — not just that they exist.

## 3. Entry conditions

Pilot report approved; residual risks accepted in writing; legal opinion and provider approvals on file; on-call staffed.

## 4. Stages and time

| Stage | Purpose | Days | Week | Owner |
|---|---|---|---|---|
| P13-S01 | Production infrastructure | 5 | W31 | DevOps |
| P13-S02 | Controls and assurance | 5 | W31–W32 | Head of Eng. |
| P13-S03 | Go-live and gradual onboarding | 7 | W32–W34 | Founder |
| P13-S04 | Post-launch review | 3 | W34 | Head of Eng. |

## 5. Stage guides

### P13-S01 — Production infrastructure · 5 days

**Purpose.** Build production the same way as staging, minus the shortcuts.

**Step-by-step guide**
1. Provision in an India region with an isolated network, separate database and separate secret store.
2. Define everything in infrastructure-as-code; no manual console changes.
3. Record every resource in an inventory with owner and cost centre.
4. Diff production configuration against staging; justify every difference in writing.
5. Rehearse the schema migration on a production copy; record timing and lock impact.
6. Apply the migration to production inside a change window.
7. Automate the smoke suite into the deploy pipeline; a failed smoke fails the deploy.
8. Verify a rollback deployment on the same pipeline before any traffic arrives.

**Verification.** Production reproducible from code; smoke and rollback both exercised.

**Done when.** A deploy and a rollback have both been executed end to end.

### P13-S02 — Controls and assurance · 5 days

**Purpose.** Make sure a bad night is noticed and a bad day is recoverable.

**Step-by-step guide**
1. Configure alerts: success-rate drop, pending age, settlement gap, error budget burn, provider health.
2. Inject a synthetic failure per alert; confirm it reaches on-call within the target time.
3. Configure backup schedule and retention; document RTO and RPO.
4. Restore in production and compare checksums and row counts.
5. Write the incident runbook: detection, severity, escalation, communication, post-mortem.
6. Tabletop the top three scenarios; correct what the tabletop exposes.
7. Publish the status page and the merchant communication template.
8. Confirm the pen-test remediation and publish privacy and DPA documents.
9. Run an access review over production and admin consoles.

**Verification.** Every alert fires; restore passes; procedures exercised.

**Done when.** On-call can handle a provider outage without the architect present.

### P13-S03 — Go-live and gradual onboarding · 7 days

**Purpose.** Put real money through it, one merchant at a time.

**Step-by-step guide**
1. Enable live provider credentials inside a change window, with rollback ready.
2. Update permission records to match the live state; confirm evidence is stored.
3. War-room the first 48 hours with named roles: incident lead, comms, engineering.
4. Review logs, incidents and metrics daily for the first week.
5. Gate each subsequent merchant on a review: no severity-1 incident, metrics stable.
6. Onboard one merchant per week; re-run the P12-S01 checklist each time.
7. Execute a rollback in production at a quiet moment and record the time taken.
8. Update the runbook with everything the live traffic taught.

**Verification.** First merchant completes seven days without a severity-1 incident.

**Done when.** Three merchants are live and the rollback has been proven, not described.

### P13-S04 — Post-launch review · 3 days

**Purpose.** Close the loop and decide what is next with evidence.

**Step-by-step guide**
1. Produce the launch report: volume, success rate, latency, cost, incidents.
2. Compare against pilot and baseline; explain any divergence.
3. Log defects and process gaps with owners and dates.
4. Update runbooks and this plan's change log.
5. Assess Mode B (merchant-side deployment) using real merchant security feedback.
6. Draft the next-horizon roadmap: third provider, partial refunds, disputes, mobile.
7. Present to management with a recommendation.

**Verification.** Report accepted; roadmap approved.

**Done when.** The project is closed and the next phase has an owner.

## 6. Phase acceptance

Alerts fire on simulation; restore passes in production; three merchants live a week each; rollback timed; approvals on file.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Launch pressure erodes the permission gate | Gate is technical; disabling needs a Class 1 change |
| First incident damages trust | War room, proven rollback, communication template |
| Run cost exceeds plan | Track infrastructure spend weekly from W31 |

## 8. Approval

Founder, Head of Engineering and Compliance sign the launch closed.

---

# ANNEX A — Definition of delivery-ready

The product is delivery-ready when every line below is true and evidenced:

| # | Criterion | Evidence |
|---|---|---|
| 1 | Three merchants live for thirty consecutive days | Merchant records with go-live dates |
| 2 | Zero duplicate charges in that period | Drill results and production monitors |
| 3 | Zero unknown outcomes reported as failures | Status audit across API, dashboard, checkout |
| 4 | Every live provider has written permission on file | Permission registry with evidence links |
| 5 | Legal opinion on file and matched to the live model | Signed opinion plus architecture review |
| 6 | Reconciliation at or above threshold | Month-end report |
| 7 | Cost attribution within tolerance | Variance report |
| 8 | Monitoring, alerting and restore exercised in production | Alert simulation and restore logs |
| 9 | Rollback proven in production | Timed rollback record |
| 10 | Runbooks current and used by someone other than the author | Review notes |
| 11 | All P01–P13 stages marked completed with actual dates | This plan's tracking columns |
| 12 | No open severity-1 or severity-2 defects | Defect register |

# ANNEX B — Master schedule

| Phase | Weeks | Days | Cumulative week | Gate |
|---|---|---|---|---|
| P01 | 1 | 5 | W01 | Machine and CI reproducible |
| P02 | 3 | 15 | W04 | Tenant isolation proven |
| P03 | 3 | 15 | W07 | Payment contract proven |
| P04 | 2 | 10 | W09 | Real provider payment |
| P05 | 2 | 10 | W11 | First customer payment |
| P06 | 3 | 15 | W11 | Merchant self-service |
| P07 | 3 | 15 | W14 | Permission gate enforced |
| P08 | 2 | 10 | W16 | Exceptions managed |
| P09 | 2 | 10 | W18 | Operations without SQL |
| P10 | 3 | 15 | W19 | Cost tied to settlement |
| P11 | 2 | 10 | W21 | Test report signed |
| P12 | 9 | 45 | W30 | Pilot report accepted |
| P13 | 4 | 20 | W34 | Three merchants live |

# ANNEX C — Stage index

| Stage | Title | Days | Steps |
|---|---|---|---|
| P01-S01 | Ratify decisions and governance | 2 | 9 |
| P01-S02 | Repositories and standards | 1 | 8 |
| P01-S03 | CI/CD, gates and environments | 1 | 9 |
| P01-S04 | External engagements | 1 | 6 |
| P02-S01 | Config, logging, error contract | 3 | 8 |
| P02-S02 | Schema, migrations, repository layer | 4 | 9 |
| P02-S03 | Authentication, roles, isolation | 4 | 10 |
| P02-S04 | Merchant onboarding and API keys | 2 | 7 |
| P02-S05 | Frontend shell and onboarding wizard | 2 | 7 |
| P03-S01 | Contract, statuses, state machine | 3 | 9 |
| P03-S02 | Engine client and idempotency | 5 | 10 |
| P03-S03 | Webhooks and eventing | 4 | 8 |
| P03-S04 | Fake provider and concurrency proof | 3 | 7 |
| P04-S01 | Validate the provider's real behaviour | 2 | 9 |
| P04-S02 | Configure the connector safely | 3 | 8 |
| P04-S03 | Run and map a real payment | 3 | 9 |
| P04-S04 | Refunds and the onboarding runbook | 2 | 8 |
| P05-S01 | State map, copy, components | 2 | 7 |
| P05-S02 | Session and payment initiation | 3 | 7 |
| P05-S03 | Truth states and recovery | 3 | 8 |
| P05-S04 | Accessibility, performance, devices | 2 | 7 |
| P06-S01 | Design system and fixtures | 3 | 7 |
| P06-S02 | Core payment views | 5 | 10 |
| P06-S03 | Providers, keys, team | 4 | 8 |
| P06-S04 | States, roles, export | 3 | 7 |
| P07-S01 | Second provider via the runbook | 3 | 8 |
| P07-S02 | Permission registry and enforcement | 4 | 9 |
| P07-S03 | Eligibility and routing engine | 4 | 9 |
| P07-S04 | Decision ledger and explanation | 2 | 7 |
| P07-S05 | Failover and provider health | 2 | 7 |
| P08-S01 | Pending-verification queue | 3 | 8 |
| P08-S02 | Verification scheduler | 3 | 8 |
| P08-S03 | UTR review | 2 | 6 |
| P08-S04 | Error taxonomy and daily report | 2 | 6 |
| P09-S01 | Merchant administration | 2 | 6 |
| P09-S02 | Permissions and health | 3 | 7 |
| P09-S03 | Investigation and support actions | 3 | 7 |
| P09-S04 | Audit and access hardening | 2 | 6 |
| P10-S01 | Ingestion and normalisation | 4 | 9 |
| P10-S02 | Matching engine | 5 | 9 |
| P10-S03 | Cost engine | 3 | 7 |
| P10-S04 | Reporting and value statement | 3 | 8 |
| P11-S01 | End-to-end coverage | 3 | 7 |
| P11-S02 | Failure and duplicate drills | 3 | 7 |
| P11-S03 | Security assessment | 2 | 7 |
| P11-S04 | Performance and recovery | 2 | 8 |
| P12-S01 | Onboarding | 3 | 7 |
| P12-S02 | Baseline period | 20 | 7 |
| P12-S03 | Measurement period | 18 | 8 |
| P12-S04 | Reporting | 4 | 7 |
| P13-S01 | Production infrastructure | 5 | 8 |
| P13-S02 | Controls and assurance | 5 | 9 |
| P13-S03 | Go-live and gradual onboarding | 7 | 8 |
| P13-S04 | Post-launch review | 3 | 7 |
| **Total** | **54 stages** | **195** | **419** |

# ANNEX D — Responsibility matrix

| Activity | Founder | Head of Eng. | Backend | Frontend | DevOps | Compliance |
|---|---|---|---|---|---|---|
| Phase gate approval | A | R | C | C | I | C |
| Architecture decisions | C | A/R | C | I | C | I |
| Provider permission | A/R | C | I | — | — | C |
| Payment API | I | A | R | — | — | I |
| Checkout | I | A | C | R | — | — |
| Dashboards | I | A | C | R | — | — |
| Reconciliation | I | A | R | C | — | C |
| Security testing | I | A | R | C | R | C |
| Launch decision | A/R | R | C | C | C | C |

A = accountable · R = responsible · C = consulted · I = informed

# ANNEX E — Risk register

| ID | Risk | Likelihood | Impact | Mitigation | Trigger |
|---|---|---|---|---|---|
| R1 | Provider permission refused | High | High | Started W01; product survives single-provider | No written intent by W10 |
| R2 | Adverse legal opinion | Medium | High | Commissioned W01; fund-neutral by construction | Opinion by W06 |
| R3 | Connector gaps for UPI edge cases | Medium | Medium | Validate in P04; extend only with evidence | More than three unmapped statuses |
| R4 | Settlement access limited by plan tier | Medium | Medium | File-first ingest, manual upload | No report by W12 |
| R5 | Fewer than three pilot merchants | Medium | High | Recruit during P07–P09; keep a reserve | Fewer than three signed by W18 |
| R6 | Duplicate charge in production | Low | High | Idempotency, unknown-state rule, drills | Any duplicate in staging |
| R7 | Upstream engine change breaks integration | Medium | Medium | Pinned version, contract tests | Failing contract test |
| R8 | Key-person dependency | Medium | Medium | Documented stages, paired ownership | Single-owner module |
| R9 | Scope creep after freeze | Medium | Medium | Change control, Class 1 only | Request after W20 |
| R10 | Infrastructure cost overrun | Medium | Low | Weekly spend review from W31 | 20 % over forecast |

# ANNEX F — Change control

| Class | Example | Approver | Effect |
|---|---|---|---|
| 1 | New feature, provider or market | Founder + Head of Eng. | New stage; schedule re-baselined |
| 2 | Phase slips more than a week | Head of Eng. | Dates change; stage IDs do not |
| 3 | Technical substitution | Head of Eng. | ADR updated |
| 4 | Wording or task clarification | Document owner | None |

A phase cannot close with an open Class 1 change. Every change is logged with date, class, decision and approver.

# ANNEX G — Go-live checklist

| # | Check | Owner | Signed |
|---|---|---|---|
| 1 | Production deploy and rollback both exercised | DevOps | — |
| 2 | Smoke suite green after deploy | DevOps | — |
| 3 | Alerts fire on simulation | DevOps | — |
| 4 | Restore drill passed | DevOps | — |
| 5 | Live credentials active and permission records updated | Backend | — |
| 6 | Legal opinion on file | Compliance | — |
| 7 | Provider go-live approval on file | Founder | — |
| 8 | Support rota and status page live | Founder | — |
| 9 | Merchant communication template ready | Founder | — |
| 10 | On-call briefed and war-room scheduled | Head of Eng. | — |

# ANNEX H — Approval and change log

| Role | Name | Decision | Date |
|---|---|---|---|
| Founder / CEO | | Approve / Approve with changes / Reject | Pending |
| Head of Engineering | | Approve / Approve with changes / Reject | Pending |
| Head of Compliance | | Approve / Approve with changes / Reject | Pending |

| Version | Date | Change | Approver |
|---|---|---|---|
| 3.0 | 2026-12-03 | Rebuilt as stage-level build manual with explicit durations and step-by-step guides | Pending |
| 2.0 | 2026-12-02 | Restructured to phase/stage/milestone/task hierarchy | Pending |
| 1.0 | 2026-12-02 | First phase-wise plan | Pending |
