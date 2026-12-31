# Nelabs Revised Implementation Plan

> This document is a proposal. No code has been modified, no functionality deleted,
> no database migration applied, and the pinned engine version is untouched.

## Document control

### Document identification

| Item | Value |
|---|---|
| Document | NELABS_REVISED_IMPLEMENTATION_PLAN |
| Supersedes | UI direction of D10, and the phase order of the approved P8 to P11 plan |
| Baseline | Approved project plan, contract pack at M2, `docs/MILESTONES.md`, Decisions D8 to D10 |
| Owner | Sponsor |
| Prepared by | Engineering |
| Engine pin | `2026.11.11.1-hotfix12`, unchanged by this document |
| Traceability | `docs/CAPABILITY_MAP.md`, `docs/REVISED_IMPLEMENTATION_PROPOSAL.md` |

### Purpose

This plan sets out how Nelabs will be delivered on top of Hyperswitch: reusing its
payment execution, its screens and its components, and building only the
capabilities Hyperswitch does not provide. It replaces the earlier direction in
which the merchant console was to be built from scratch.

### Scope of this document

It covers architecture, capability mapping, disposition of existing code,
rebranding and integration, security, the nine delivery stages R1–R9, the revised
timeline, the five agreed decisions and their conditions, first-release scope, and
the questions still open.

It does not authorise implementation. Signatures are required in Section 15.

### Reading guide

| If you want to know | Read |
|---|---|
| Why the direction changed | Section 2 |
| Who owns what | Section 3 |
| What Hyperswitch already does | Section 4 |
| What happens to code we already wrote | Section 5 |
| How merchants are protected | Section 6 and Section 7 |
| What gets built, in what order | Section 10 |
| What it costs in calendar | Section 11 |
| What is decided and what is not | Sections 12, 13, 15 |

### Evidence basis

Every capability claim in this document was read from source, not recalled:

| Source | Location |
|---|---|
| Payment engine | `~/hyperswitch` at `2026.11.11.1-hotfix12` |
| Control-centre UI | `juspay/hyperswitch-control-center`, HEAD 8 December 2026 |
| Our platform | `Code/platform` at `bde0462` |
| Our contract | `contracts/openapi.yaml`, 15 operations |
| Capability assessment | `docs/CAPABILITY_MAP.md` |
| Decisions | `docs/DECISIONS.md` (D8, D9, D10) |

Where a capability is declared but was never exercised in this deployment, the
document says so explicitly rather than implying it works.

## Executive summary

Nelabs becomes a **product built on Hyperswitch**, not a parallel payments
platform.

Three findings drive the plan.

**First, Hyperswitch already provides most of the payment surface.** Payments,
refunds, status synchronisation, connector onboarding, routing primitives, 3-D
Secure, disputes, payment links, mandates, blocklists, surcharge decisioning, API
keys, webhooks and merchant accounts are all present, and the control centre
already presents them in roughly forty-five screens. Its build was verified on
this machine: dependencies in 164 seconds, ReScript in 20 seconds, production
bundle in 30 seconds.

Second, **the missing capabilities are what make Nelabs a product.** There is no UTR concept in the engine, no
verification queue with escalation, no permission-evidence model, no
fund-neutrality guarantee and no settlement reconciliation. These are ours, and
most are already built and tested.

**Third, "do not duplicate" has a cost we must accept openly.** Our payments
service, failover logic and circuit breaker reproduce engine behaviour. Under
this direction they become redundant. This document proposes removing them only
after equivalence is proven, and never as an unannounced deletion.

The result is approximately **eight to ten weeks** of genuinely Nelabs-specific work, delivered in nine stages across roughly thirteen weeks of critical path,
with a merchant console that inherits a mature interface instead of one we build
ourselves.

### What this changes

| Area | Previously approved | Now proposed |
|---|---|---|
| Merchant interface | build `apps/console` in React | rebrand and adapt the Hyperswitch control centre |
| Payments system of record | our payments service | the Hyperswitch engine |
| Duplicate logic | ours to maintain | removed after proof |
| Delivery order | features first | adapter first, features second |
| Risk class | build risk | integration and upgrade risk |

### What does not change

Fund neutrality and the CI gate that enforces it. The permission-evidence model
from D8. The rule that an unknown outcome is verified by reading and never
rerouted or marked failed. That a UTR is evidence, never proof. The customer-copy
contract and its tests. The frozen fifteen-operation API contract. The engine pin
and its rehearsal procedure. The platform decision in D9. All eight CI gates.

## Final architecture

### Structure

```
customer ──► checkout (Nelabs app, mobile web)
merchant ──► Nelabs interface (rebranded control centre)
                  │  HTTPS, session cookie
                  ▼
             Nelabs BFF (Node/TypeScript)
                  │  internal contract
                  ▼
             Nelabs platform
             identity · permissions · evidence · verification policy
             UTR · customer copy · audit · cost intelligence
                  │  engine credential held server-side only
                  ▼
             Hyperswitch engine (pinned, unmodified)
                  │
                  ▼
             Payment providers (the merchant's own accounts)
```

### Component responsibilities

| Component | Owns | Must never own |
|---|---|---|
| Nelabs interface | presentation, navigation, forms, tables, operator screens | business rules, permission decisions |
| Nelabs BFF | translation, session, authorisation, rate limiting, response shaping | payment state decisions |
| Nelabs platform | identity, permissions and evidence, verification policy, UTR, copy, audit, cost intelligence | provider protocols, card data |
| Hyperswitch engine | provider connectivity, status normalisation, routing execution, vault, 3-D Secure, retries | merchant permissions, Nelabs policy |
| Checkout | customer payment page | anything server-side |

### The three invariants that hold the design together

**One.** The browser speaks only to the BFF. The engine credential exists in a
single server process and is never issued to a browser.

**Two.** No engine administration endpoint is reachable from a merchant session.
This is enforced by the BFF, not by hiding buttons.

**Three.** Merchant identity, permissions and business records belong to Nelabs.
The engine is authoritative for payment state; Nelabs is authoritative for who may
do what, and why they were permitted to.

### Data ownership

| Data | Authoritative owner | Nelabs copy |
|---|---|---|
| Payment status, attempts, provider references | engine | observed-state log (Section 6) |
| Refunds | engine | reference only |
| Merchant accounts, profiles | Nelabs (presented to engine) | full |
| Permission evidence, provider terms | Nelabs | full |
| UTR submissions | Nelabs | full |
| Verification queue and escalation | Nelabs | full |
| Cost and fee intelligence | Nelabs | full |
| Audit trail | Nelabs | full |

## Hyperswitch versus Nelabs capability mapping

Capabilities are classified in four buckets. The full evidence table, naming the
source file for each row, is in `docs/CAPABILITY_MAP.md`.

| Bucket | Meaning | Count | Development |
|---|---|---|---|
| A | available as-is | 20 | none |
| B | available, needs configuration or integration | 6 | days |
| C | partial, needs extension | 7 | 1 week or less each |
| D | missing, Nelabs must build | 8 | 4 done, 4 remaining |

### A — Available as-is

| Capability | Evidence |
|---|---|
| Create and retrieve payment | `/payments`, `/v2/payments` route scopes |
| Read provider state again | `/payments/{id}/sync` |
| Refunds: create, retrieve, list | `/refunds`, `/v2/refunds` |
| Connector configuration and onboarding | `/connector_onboarding`, control-centre Connectors |
| Merchant accounts, profiles, organisations | `/v2/merchant-accounts`, `/v2/profiles`, `/v2/organizations` |
| API keys | `/v2/api-keys`, `/key` |
| Webhooks and relay | `/webhooks`, `/webhooks/relay`, `/v2/webhooks` |
| Routing: single, priority, volume split, advanced rules | `/routing`, `/v2/routing-algorithms` |
| Success-based routing | `/success_based` |
| 3-D Secure, authentication, exemptions | `/authentication`, `/three_ds_decision` |
| Disputes | `/disputes` |
| Payment links | `/payment_link` |
| Mandates and subscriptions | `/mandates`, `/subscriptions` |
| Blocklist, GSM, fraud signals | `/blocklist`, `/gsm`, `/v2/gsm` |
| Surcharge and fee decisioning | `core/surcharge_decision_config.rs` |
| File upload for settlement and reports | `/files` |
| Operator console covering the above | 45 screen modules |
| Status vocabulary and normalisation | `engine_map` equivalent in engine |
| Capability discovery at runtime | `/feature_matrix` |
| Audit flag on payment operations | engine audit configuration |

### B — Available with configuration or integration

| Capability | What is required | Owner |
|---|---|---|
| Branding | `config.toml` logo and favicon, `theme.json` colours | Engineering |
| Analytics screens | deploy OLAP (OpenSearch) and populate it | Engineering |
| Merchant–provider permission linkage | our evidence rows reference engine account identifiers | Engineering |
| Multi-tenant console builds | module flags per build | Engineering |
| UPI Intent on paytm and phonepe | deploy Unified Connector Service, then verify | Engineering |
| Runtime capability truth | refresh three-source matrix per engine bump | Engineering |

### C — Partial, needs extension

| Capability | Already present | What Nelabs adds |
|---|---|---|
| Intelligent routing | rule-based, volume, priority, success-based algorithms | permission gate, capability checks, cost weighting as rule inputs |
| Cost intelligence | surcharge decisioning, fee fields | per-provider and per-merchant cost, effective rate, savings |
| Roles and permissions | engine roles and user management | merchant-scoped roles, evidence, immutable audit |
| Verification semantics | `/sync` reads provider state | queue, cadence, never-reroute policy, escalation, copy |
| UPI intent rendering | connector declarations | fail-closed capability checks, placeholder refusal, expiry |
| Notifications | engine webhooks | merchant preferences and replay interface |
| Audit trail | engine audit flag | merchant-facing immutable record of permission and status change |

### D — Missing, Nelabs must build

| Capability | Why the engine cannot provide it | Status |
|---|---|---|
| UTR capture and evidence rules | no UTR concept exists in the engine | built and tested |
| Verification queue and escalation | engine retries payments; we verify outcomes | built and tested |
| Provider permission and compliance gate | no evidence model | built and tested |
| Fund-neutrality enforcement | engine ships payouts and settlement | built as a CI gate |
| Settlement reconciliation | `/files` accepts uploads, nothing reconciles | not built |
| Indian SMB onboarding | engine onboarding is engineer-facing | partial |
| Customer-copy contract | none | built, 18 codes tested |
| Indian checkout | no hosted Indian checkout | not built |

### Conclusion of the mapping

The engine is the payments system. Nelabs is the permission, evidence,
verification and commercial layer. Anything that computes a payment's state is
the engine's; anything that decides whether a merchant may act, or explains the
outcome to a customer, is ours.
## Existing code: disposition

No code is deleted by this plan. Each row is a recommendation that requires
approval, with the evidence that makes it safe.

| Artefact | Approx. lines | Disposition | Reason |
|---|---|---|---|
| `utr.ts` | 180 | Keep | no UTR concept in the engine |
| `queue.ts`, `scheduler.ts` | 420 | Keep | engine retries payments; we verify outcomes |
| `copy.ts` and its tests | 260 | Keep | 18 codes with audience and money-at-risk |
| `report.ts` | 120 | Keep | daily verdict has no engine equivalent |
| `engine_map.ts` | 150 | Keep and extend | status vocabulary still required by the BFF |
| Permission gate and evidence | 700 | Keep | engine has no evidence model (D8) |
| Audit and tenancy | 500 | Keep | engine has no merchant-scoped audit |
| `breaker.ts` | 130 | Removal candidate | engine health endpoints and routing cover it |
| `failover.ts` | 240 | Removal candidate | engine routing and retry configuration cover it |
| `payments.ts` (create, retrieve) | 600 | Replace | engine is the payments system of record |
| Refund plumbing | 200 | Replace | `/refunds` already exists |
| `apps/console` (React, stage 8.2) | 2,466 | Replace, retained until parity | superseded by the rebranded interface |
| `apps/ui` tokens, states, fixtures | 681 | Keep | fixtures and the five-state contract outlive any interface |
| `apps/checkout` | — | Build | no Indian hosted checkout exists |

### Net effect

| Category | Lines |
|---|---|
| Removed as duplicates (after proof) | approximately 370 |
| Replaced by adapter code | approximately 800 |
| Retained as genuinely Nelabs | approximately 2,400 |

### Conditions attached to any removal

Removal happens only when all three conditions are satisfied, and only with
written approval:

1. The routing spike reproduces the behaviour asserted in `test/failover.test.ts`.
2. The replacement passes the same test suite.
3. Ten consecutive working days of green operation.

Until then the code stays, dormant, with a comment naming this plan.

## Authentication, security and tenant isolation

### Identity

Nelabs is the identity authority. The BFF authenticates a merchant user against
the Nelabs platform and issues its own session:

| Attribute | Requirement |
|---|---|
| Cookie | HttpOnly, Secure, SameSite=Lax |
| Lifetime | 30 minutes idle, 12 hours absolute |
| Storage | server-side session, no tokens in browser storage |
| Rotation | session identifier rotated on privilege change |
| Logout | destroys server session and revokes the cookie |

The control centre's own user system is not used for merchants. It remains
available to Nelabs operators in the operator build only.

### Engine credentials

The engine credential is held by the BFF only. It is never issued to a browser,
never embedded in a bundle, and never written to a log. A build-time test greps
the bundle for the engine origin and fails the build if it appears.

### Merchant roles

| Role | May do | May not do |
|---|---|---|
| Admin | manage API keys, webhooks, team, profile | change routing rules, see connector credentials |
| Operator | create refunds, verify payments, submit UTR, read all payment data | manage keys, manage team |
| Viewer | read payments, refunds and reports | any write operation |

Roles are enforced on every BFF route. A route without a declared role is denied
by default; this is a test, not a convention.

### Tenant isolation

Every query is scoped by the tenant carried in the session. A tenant identifier
arriving in a request parameter is ignored. A cross-tenant read test is mandatory
for every adapter route.

### The four security acceptance tests for Decision 2

Decision 2 was agreed "subject to server-side security". Server-side is defined
as these tests, all of which must pass before stage R3 is accepted:

| Test | Asserts |
|---|---|
| Route authorisation | every BFF route declares a role; undeclared routes return 403 |
| Tenant scoping | a session for tenant A cannot read tenant B data by any parameter |
| Admin refusal | merchant session calling an admin path is refused at the BFF, not only hidden in the UI |
| No engine exposure | the built bundle contains no engine origin, and CSP forbids it at runtime |

### Audit and observed state

Decision 1 makes the engine the payments record. That creates one obligation: a
dropped webhook would otherwise leave an unprovable gap. Nelabs therefore keeps an
**append-only log of observed payment state** — what was read, when, by which
process, and what changed. It is not a duplicate payment record; it is the
evidence that a verification actually happened.

| Property | Requirement |
|---|---|
| Append-only | UPDATE and DELETE refused at the database role level |
| Content | payment reference, observed status, source (webhook, sync, manual), timestamp, actor |
| Retention | aligned with the merchant agreement and applicable regulation |
| Access | merchant-visible for their own tenant; immutable in every case |

## Interface rebranding and integration

### Approach

The control centre is vendored into the repository as `apps/console-hs`, its
upstream commit pinned in a `VENDOR.md`, and adapted at four documented seams.

| Seam | File | Change | Effort |
|---|---|---|---|
| Branding | `config/config.toml`, `config/theme.json` | logo, favicon, primary colour `#006DF9`, product name | hours |
| Text | 60 quoted strings across 228 files | Hyperswitch becomes Nelabs | 1 day |
| Assets | 3 hardcoded asset paths | own logo, favicon, connector placeholder | hours |
| Runtime | `window.env.apiBaseUrl` | point at the Nelabs BFF, never the engine | hours |

### Feasibility, measured on this machine on 8 December 2026

| Step | Result |
|---|---|
| Dependency install | 990 MB, 164 seconds, one network retry required |
| ReScript compile | 4,375 modules, 20 seconds |
| Production bundle | 30 seconds, 14.5 MiB application bundle |
| Running beside the operator instance | yes, on port 9100 after making `PORT` configurable |
| Rebrand attempted | theme and title applied; logo path still hardcoded, one string fix outstanding |

### Two builds from one source

| Build | Modules included | Audience |
|---|---|---|
| `merchant` | payments, refunds, customers, payment links, read-only analytics | merchants |
| `operator` | all of the above plus routing rules, connectors, vault, payouts, reconciliation, revenue recovery | Nelabs staff only |

The merchant build must not contain the operator modules at all. Hidden interface
elements are not a security control; absence is.

### Module registry

A single module registry drives both the navigation and the build. Adding a Nelabs
screen means registering it once, with the roles permitted to see it. The BFF
enforces the same registry on the corresponding endpoints so that a mismatch
between interface and service cannot grant access.

### Upgrade discipline

The control centre is pinned by commit, exactly like the engine. Upgrades follow
the rehearsal pattern already used for the engine: baseline, apply, run gates,
compare behaviour, then merge. Adapter contract tests are the safety net — an
upstream change that alters a response shape fails a test rather than a screen.

## Backend integration and API adapter

The BFF is the only contract the interface knows. For each screen we translate
engine-shaped requests into our platform's operations.

| Interface screen | Engine-shaped call | The BFF answers from | Notes |
|---|---|---|---|
| Payments list | `/payments/list` | `/v1/payments` | paging and filters translated |
| Payment detail | `/payments/{id}` plus attempts | `/v1/payments/{id}` and decision record | attempts synthesised from lifecycle |
| Refunds | `/refunds/list` | `/v1/refunds` | same shape |
| Connectors | `/accounts/{id}/connectors` | `/v1/providers` | read-only for merchants |
| Analytics | OLAP queries | Nelabs aggregates | requires OLAP for engine-sourced series |
| API keys | `/api_keys/list` | Nelabs keys | create and revoke proxied and scoped |
| Webhooks | `/webhooks` | `/v1/webhooks/*` | replay proxied |
| Verification | — | Nelabs queue | new screen, Nelabs-specific |
| UTR | — | Nelabs UTR store | new screen, Nelabs-specific |

### Adapter requirements

| # | Requirement | How it is verified |
|---|---|---|
| 1 | No browser to engine calls | CSP forbids the origin; bundle grep test |
| 2 | Error normalisation | engine errors map to Nelabs taxonomy; unknown never becomes failed |
| 3 | Single money and time conversion point | unit test on each direction |
| 4 | Contract fixtures per route | engine-shaped response fixture committed and asserted |
| 5 | No adapter route without a role | authorisation test |
| 6 | No adapter route without tenant scope | cross-tenant test |

### Error and unknown-outcome handling

The most important behaviour in the adapter is what it does when it does not know.
An engine timeout, a 5xx response, or an unreadable status becomes an unknown
outcome in Nelabs terms, which routes to verification. It never becomes a failure,
and it never triggers a reroute or a retry at a provider. This mirrors the rule
already enforced in the payments service and tested adversarially.

## UPI Gateway-specific gaps

| Gap | Present state | Plan |
|---|---|---|
| UPI Intent rendering for paytm and phonepe | built, capability fail-closed | expose in checkout and payment detail |
| UPI Intent for iatapay | declared in connector schema | requires IATA Pay onboarding before it can be proven |
| UPI QR | declared by no connector in matrix or configuration | blocked; recorded, not promised |
| UTR capture and evidence | built | surface in the verification screen |
| Verification queue and escalation | built | new screen in the rebranded interface |
| Settlement reconciliation | not built | needs a real provider settlement file |
| Cost intelligence | partial | BFF aggregate and KPI tiles |
| Capability truth | three-source matrix maintained | refresh on every engine bump |

Two claims remain unproven and are labelled as such wherever they appear in the
product: UPI Intent has never been exercised end to end in this deployment, and
UPI QR cannot be served by any connector currently configured.
## Delivery stages R1 to R9

Each stage has objective, tasks, deliverables, dependencies, timeline, acceptance
criteria and risks. A stage is complete only when its acceptance criteria pass and
the eight CI gates remain green. Task identifiers are stable and may be cited in
reviews.

**Status of every stage in this document: not started.**

### R1 · Vendor and rebrand the interface

**Objective.** Produce a Nelabs-branded interface that builds reproducibly on this
machine, with no functional change to the platform.

**Description.** The control centre is vendored into the repository, its upstream
commit pinned, and its branding seams applied. Nothing is wired to Nelabs data
yet; the purpose is to prove the toolchain, the build and the rebrand before any
integration work depends on them.

| ID | Task | Estimate |
|---|---|---|
| R1.1 | Vendor control centre into `apps/console-hs`, exclude `node_modules` and `dist` | 0.5 day |
| R1.2 | Write `VENDOR.md` recording upstream commit, version and local patches | 0.25 day |
| R1.3 | Make server `PORT` configurable so two instances can coexist | 0.25 day |
| R1.4 | Apply branding: logo, favicon, primary colour, product name | 0.5 day |
| R1.5 | Replace the 60 quoted Hyperswitch strings with Nelabs wording | 1 day |
| R1.6 | Fix hardcoded asset paths, including the login logo | 0.25 day |
| R1.7 | Add module registry skeleton with merchant and operator builds | 0.5 day |
| R1.8 | Document build and run commands in the repository README | 0.25 day |

**Deliverables.**
A vendored, buildable interface. A `VENDOR.md` pin. A brand pack of logo, favicon
and theme. Two build definitions. Updated README.

**Dependencies.** Approval of this plan. Network access to the npm registry, which
failed once during assessment and required a retry.

**Timeline.** 9 to 15 December 2026, one week.

**Testing and acceptance criteria.**
1. `npm ci`, ReScript compile and production build succeed from a clean checkout.
2. The application runs on a port that does not collide with the operator instance.
3. No visible occurrence of the upstream brand remains in rendered screens,
   asserted by a text search of the built output.
4. Logo and favicon render on login and inside the application.
5. The eight CI gates remain green.
6. Screenshots of login, home and payments list are captured for review.

**Risks and conditions.**
Dependency install is slow and network sensitive; one retry was required during
assessment. ReScript is a specialised language, so any deeper change is deferred
to later stages where it can be scoped and reviewed. Branding is cosmetic and must
not be presented as integration.

### R2 · Identity and payments adapter

**Objective.** A merchant logs into the Nelabs interface with Nelabs identity and
sees their real payments.

**Description.** The first integration stage and the highest-risk part of the
programme. The BFF is created, session handling implemented, and the payments list
and detail screens are adapted from engine shapes to Nelabs data. Everything after
this stage follows the same adapter pattern.

| ID | Task | Estimate |
|---|---|---|
| R2.1 | Create BFF service with health, configuration and structured logging | 1 day |
| R2.2 | Implement Nelabs session: login, logout, idle and absolute expiry, rotation | 2 days |
| R2.3 | Point the interface at the BFF and remove all direct engine calls | 0.5 day |
| R2.4 | Adapter: payments list, including paging, filters and sorting | 2 days |
| R2.5 | Adapter: payment detail, including routing decision and lifecycle | 2 days |
| R2.6 | Commit engine-shaped response fixtures and contract tests | 1 day |
| R2.7 | Content-security policy forbidding the engine origin; bundle grep test | 0.5 day |
| R2.8 | Money and time conversion point with unit tests | 0.5 day |

**Deliverables.**
A BFF service. Session handling. Working payments list and detail screens against
Nelabs data. Contract fixtures. CSP and bundle tests.

**Dependencies.** R1 complete. Platform API reachable. A demo or sandbox tenant
with representative data.

**Timeline.** 16 to 29 December 2026, two weeks.

**Testing and acceptance criteria.**
1. A merchant can log in with Nelabs credentials and reach the payments list.
2. The list shows Nelabs data with correct counts and amounts, reconciled against
   the platform API for the same range.
3. Payment detail shows status, provider, method and lifecycle consistent with the
   platform record.
4. No request from the browser reaches the engine, proven by CSP and by the bundle
   grep test.
5. Contract tests fail if an engine-shaped response changes shape.
6. Idle and absolute session expiry both behave as specified.

**Risks and conditions.**
This is where such programmes usually stall: each screen has its own data shape
and its own edge cases. Mitigation is the fixture-per-route discipline and using
the payments screens to establish the pattern before repeating it. If this stage
overruns, the fallback is explicitly kept open: the existing React console remains
functional and the interface work does not block platform delivery.

### R3 · Authorisation, roles and tenant isolation

**Objective.** Prove that a merchant cannot see or do anything that is not theirs,
regardless of what the interface shows.

**Description.** The four Decision 2 tests are implemented and made mandatory.
Admin surfaces are removed from the merchant build and refused by the BFF.

| ID | Task | Estimate |
|---|---|---|
| R3.1 | Role model: admin, operator, viewer, with a route-to-role map | 1 day |
| R3.2 | Default-deny middleware: undeclared routes return 403 | 0.5 day |
| R3.3 | Tenant scoping from session only, with cross-tenant test | 1 day |
| R3.4 | Admin path refusal at the BFF, independent of interface | 1 day |
| R3.5 | Split merchant and operator builds through the module registry | 1 day |
| R3.6 | Audit write on every state change, with immutability test | 0.5 day |

**Deliverables.**
Role enforcement. Default-deny routing. Cross-tenant protection. Two builds. Audit
entries with an immutability assertion.

**Dependencies.** R2 complete.

**Timeline.** 30 December 2026 to 5 January 2027, one week.

**Testing and acceptance criteria.**
1. Undeclared route returns 403 and is named in the failure message.
2. Cross-tenant read attempt fails for every adapter route.
3. Admin endpoint called with a merchant session is refused at the BFF.
4. The merchant build does not contain operator modules; verified by scanning the
   built output, not by reading the menu.
5. Audit rows cannot be updated or deleted; the database refuses it.

**Risks and conditions.**
Interface-level hiding will be requested as a shortcut. It is not a control and
must not be accepted as evidence. This stage is the security gate for the whole
interface direction.

### R4 · Remaining screens

**Objective.** Bring the remaining merchant-relevant screens to the same standard
as payments.

**Description.** Refunds, providers (read-only), API keys, webhooks and customers
are adapted. Each must honour the five-state contract: loading, empty, error,
partial and full.

| ID | Task | Estimate |
|---|---|---|
| R4.1 | Adapter: refunds, list and detail | 1.5 days |
| R4.2 | Adapter: providers, read-only, with capability and status | 1.5 days |
| R4.3 | Adapter: API keys, scoped create and revoke | 1.5 days |
| R4.4 | Adapter: webhooks and delivery replay | 1.5 days |
| R4.5 | Adapter: customers where the platform supports it | 1 day |
| R4.6 | Five-state verification on every adapted screen | 1 day |
| R4.7 | Responsive check at 1280, 1024 and 820 pixels | 1 day |

**Deliverables.**
Five adapted screens. Five-state evidence per screen. Responsive screenshots.

**Dependencies.** R2 and R3 complete. Scope confirmation from Section 13.

**Timeline.** 6 to 19 January 2027, two weeks. **Held pending scope review.**

**Testing and acceptance criteria.**
1. Every screen renders all five states with fixtures.
2. An error state never appears as an empty table.
3. A partial state names what is missing and keeps complete totals.
4. No screen exposes a mutation the role does not permit.
5. Screens remain usable at 820 pixels without horizontal scrolling of primary
   content.

**Risks and conditions.**
Scope creep is the main risk: the upstream interface has forty-five screens and
merchants need perhaps six. Each additional screen must be justified by a named
merchant task, not by availability.

### R5 · Nelabs-specific capabilities in the interface

**Objective.** Surface the capabilities that make Nelabs a product: verification,
UTR, routing inputs and cost intelligence.

**Description.** These screens exist nowhere upstream and are the reason the
platform is more than a wrapper. The logic behind them is already built and tested;
this stage gives it a face.

| ID | Task | Estimate |
|---|---|---|
| R5.1 | Verification queue screen: age buckets, attempt count, next check | 1.5 days |
| R5.2 | Verification action: read provider, record observation, never reroute | 1 day |
| R5.3 | UTR capture screen with amount and reference validation | 1 day |
| R5.4 | UTR outcome display: evidence, never proof, with explicit wording | 0.5 day |
| R5.5 | Routing inputs: permission status and capability shown per merchant | 1.5 days |
| R5.6 | Cost intelligence tiles: cost per provider, effective rate, savings | 1.5 days |
| R5.7 | Escalation visibility: payments nearing the attempt limit | 0.5 day |

**Deliverables.**
A verification queue with working actions. UTR capture and outcome. A routing
input view. Cost tiles. Escalation visibility.

**Dependencies.** R3 and R4 complete.

**Timeline.** 20 January to 2 February 2027, two weeks. **Held pending scope review.**

**Testing and acceptance criteria.**
1. A pending payment can be verified end to end from the interface, with the
   observation recorded in the append-only log.
2. Verification never changes a payment to succeeded on its own authority; only a
   read of the provider can do that.
3. UTR submission is stored as evidence and cannot produce a succeeded status; an
   adversarial test asserts this.
4. Escalation appears before the attempt limit is reached, not after.
5. Cost figures reconcile with the underlying payment rows.

**Risks and conditions.**
The temptation is to let verification "just complete" a payment when a customer
says it worked. That is the exact failure this product exists to prevent, and the
tests are written to refuse it.
### R6 · Checkout for Indian payment methods

**Objective.** A mobile-web checkout that a customer can complete with UPI, and
that never claims success before the platform has read it from the provider.

**Description.** A separate application, not a route inside the console. Seven
states are designed before any is built. UPI Intent is rendered with the existing
capability checks, and the return from a payment application is treated as a
hint, never as proof.

| ID | Task | Estimate |
|---|---|---|
| R6.1 | Session token contract: single use, expiring, tenant-scoped | 0.5 day |
| R6.2 | Checkout state machine with illegal transitions refused | 1 day |
| R6.3 | Seven screens: loading, method, action, processing, succeeded, failed, unknown | 2 days |
| R6.4 | UPI Intent handoff with capability and expiry checks | 1 day |
| R6.5 | Polling the platform, with a 30-second unknown outcome | 0.5 day |
| R6.6 | Copy from the customer-copy contract, no new prose | 0.5 day |
| R6.7 | Accessibility and contrast verification | 0.5 day |

**Deliverables.**
A checkout application. A state machine with tests. Seven screens. Intent handoff.
Polling with honest unknown handling.

**Dependencies.** R2 complete, for the platform session and payment creation.

**Timeline.** 3 to 9 February 2027, one week.

**Testing and acceptance criteria.**
1. Success is displayed only after the platform reads a succeeded status.
2. A return from a payment application shows processing, never paid.
3. A timeout shows an honest unknown state with a route to check later.
4. The browser makes no request to a payment provider; asserted in a test.
5. Intent links are refused when the capability is absent or the window expired.
6. All seven states are reachable with fixtures.

**Risks and conditions.**
UPI Intent cannot be proven live in this deployment. The stage delivers a tested
rendering path and records the gap; it does not claim live verification.

### R7 · Phone-sized payments and verification

**Objective.** An SMB owner can check and verify a payment one-handed, at 390
pixels, without a desktop.

**Description.** Two screens, not a mobile port of the console. Decision D9 records
this as the honest gap of a desktop-first product.

| ID | Task | Estimate |
|---|---|---|
| R7.1 | Phone payments list with status, amount, provider and time | 1.5 days |
| R7.2 | Phone verification screen with a single primary action | 1.5 days |
| R7.3 | Narrow-screen entry point with a route back to the desktop view | 0.5 day |
| R7.4 | Touch target, contrast and keyboard verification | 1 day |

**Deliverables.**
Two phone screens. An entry point. Accessibility evidence.

**Dependencies.** R5 complete.

**Timeline.** 10 to 16 February 2027, one week.

**Testing and acceptance criteria.**
1. A payment can be found and verified at 390 pixels without horizontal scrolling.
2. Touch targets meet minimum size requirements.
3. The desktop experience is unchanged.

**Risks and conditions.**
The risk is building a third interface. These screens reuse the same API and
components as the console; they are a view, not a product.

### R8 · Settlement reconciliation

**Objective.** Compare what providers say they settled with what Nelabs recorded.

**Description.** Ingestion of a provider settlement file, matching against our
records, and an exception list. Design proceeds against a synthetic file in the
engine's upload format; the real file validates the matcher when available.

| ID | Task | Estimate |
|---|---|---|
| R8.1 | Define the settlement file schema we accept, per provider | 1 day |
| R8.2 | Ingestion and normalisation, with rejection reporting | 2 days |
| R8.3 | Matching engine: exact, tolerant and unmatched | 2 days |
| R8.4 | Exception screen with reason codes | 1 day |
| R8.5 | Reconciliation report with a measured match rate | 1 day |
| R8.6 | Synthetic fixture in the engine's format, for design and testing | 1 day |

**Deliverables.**
Ingestion. A matching engine. An exception screen. A report with measured match
rate. A synthetic fixture.

**Dependencies.** A real settlement file from at least one provider, or approval to
proceed on synthetic data until one exists.

**Timeline.** 17 February to 2 March 2027, two weeks. **Held pending scope and provider file.**

**Testing and acceptance criteria.**
1. Reconciling a settlement file against a known payment set produces a stated
   match rate, not an assertion of correctness.
2. Every unmatched row carries a reason code.
3. Duplicate file ingestion is detected and refused.
4. The report reconciles arithmetic: settled equals matched plus unmatched.

**Risks and conditions.**
Without a real file this stage measures our fixture, not reality. It must be
labelled accordingly and not presented to merchants as reconciliation.

### R9 · Parity, soak and retirement of the previous console

**Objective.** Retire the React console only after the rebranded interface has
proven itself in continuous operation.

**Description.** A ten-working-day soak with both consoles available, then traffic
switching by feature flag, then removal with approval. Because no database change
is proposed, rollback remains a flag flip.

| ID | Task | Estimate |
|---|---|---|
| R9.1 | Run both consoles in parallel; compare figures daily | 5 days |
| R9.2 | Resolve discrepancies; each one recorded with cause | 3 days |
| R9.3 | Switch merchant traffic by feature flag | 0.5 day |
| R9.4 | Confirm rollback works, then document it | 0.5 day |
| R9.5 | Remove superseded code with written approval | 1 day |

**Deliverables.**
A soak record. A discrepancy log. Traffic switched. A tested rollback. Removal
completed only with approval.

**Dependencies.** R2 through R8 complete.

**Timeline.** 3 to 9 March 2027, one week plus the soak.

**Testing and acceptance criteria.**
1. Ten consecutive working days with all gates green and no unresolved
   discrepancy.
2. Figures on both consoles agree for the same range, to the rupee.
3. Rollback demonstrated, timed and documented.
4. Any removal is approved in writing and covered by the equivalence proof in
   Section 5.

**Risks and conditions.**
Deleting the old console is the point of no easy return. It happens last, with
approval, and never as housekeeping during another stage.

## Revised timeline and milestones

### Stage schedule

| Stage | Start | End | Duration | Status | Held reason |
|---|---|---|---|---|---|
| R1 Rebrand | 9 Dec 2026 | 15 Dec 2026 | 1 week | Ready | — |
| R2 Identity and adapter | 16 Dec 2026 | 29 Dec 2026 | 2 weeks | Ready | — |
| R3 Authorisation | 30 Dec 2026 | 5 Jan 2027 | 1 week | Not started | follows R2 |
| R4 Remaining screens | 6 Jan 2027 | 19 Jan 2027 | 2 weeks | Held | scope review |
| R5 Nelabs capabilities | 20 Jan 2027 | 2 Feb 2027 | 2 weeks | Held | scope review |
| R6 Checkout | 3 Feb 2027 | 9 Feb 2027 | 1 week | Not started | follows R2 |
| R7 Phone screens | 10 Feb 2027 | 16 Feb 2027 | 1 week | Not started | follows R5 |
| R8 Reconciliation | 17 Feb 2027 | 2 Mar 2027 | 2 weeks | Held | scope and provider file |
| R9 Parity and retire | 3 Mar 2027 | 9 Mar 2027 | 1 week | Not started | follows R2 to R8 |

**Critical path: thirteen weeks to R9 completion, approximately 9 March 2027.**

### Milestones

| Milestone | At | Definition of done |
|---|---|---|
| MR1 | End of R2 | A merchant logs in with Nelabs identity and sees real payments |
| MR2 | End of R3 | Authorisation proven; merchant build contains no operator module |
| MR3 | End of R5 | Verification and UTR usable end to end; cost figures reconcile |
| MR4 | End of R8 | Reconciliation measured on a real file, or explicitly labelled synthetic |
| MR5 | End of R9 | Soak complete; previous console retired with approval |

### Effect on the approved programme

The approved plan placed M12, the production baseline, at week 40, around
September 2027. The revised path adds approximately ten weeks of integration
before feature parity, which moves M12 to approximately late November 2027.

Three ways to recover time, for decision rather than assumption:

| Option | Saves | Costs |
|---|---|---|
| Defer R8 reconciliation beyond first release | 2 weeks | merchants reconcile manually until delivered |
| Reduce R4 to payments, refunds and providers only | 1 week | API key and webhook management stay in the old console |
| Defer R7 phone screens | 1 week | the SMB-on-phone gap stays open |

No option is recommended here; each trades a merchant capability for calendar and
that is a sponsor decision, not an engineering one.
## Agreed decisions and their conditions

The sponsor recorded five decisions on 8 December 2026. Each carries a condition so
that compliance can be tested rather than remembered.

| # | Decision | Condition attached | Verification |
|---|---|---|---|
| 1 | The engine is the payments system of record; Nelabs retains merchant, permission, UTR and business records | Nelabs also keeps an append-only log of observed payment state, recording what was read and when | log exists, is append-only, and is written on every verification |
| 2 | Two-build split accepted, subject to server-side security | Server-side is defined as four named tests: route authorisation, tenant scoping, admin refusal, no engine exposure | all four tests green before R3 acceptance |
| 3 | Do not cut features or approve the timeline until revised scope is compared with business requirements | R1 and R2 are unblocked because they are required under every scope; R4, R5 and R8 remain held | held stages do not start until scope is signed |
| 4 | Do not delete code until equivalent functionality is proven | Proven means the routing spike reproduces existing behaviour, the replacement passes the same tests, and ten working days are green | removal only with written approval after all three |
| 5 | Choose the provider after confirming access to its actual settlement file | Design proceeds against a synthetic file in the engine's upload format | ingestion tested on synthetic, matcher validated on real |

### What each decision protects against

**Decision 1** protects against two failures at once: losing our safety net, and
being unable to prove a verification happened. The observed-state log is the
mechanism for the second.

**Decision 2** protects against the most likely serious incident in this direction:
a merchant reaching an engine administration endpoint. Interface hiding is not
proof; the four tests are.

**Decision 3** protects the business from a technically driven scope. It is why
this document asks for approval of direction, not of budget.

**Decision 4** protects working behaviour. It also prevents indefinite retention of
duplicate code by naming what "proven" means.

**Decision 5** protects against designing reconciliation for a file format no
provider actually sends.

## First-release scope and deferred features

### In first release

| Capability | Reason |
|---|---|
| Merchant login with Nelabs identity | entry point for everything |
| Payments list and detail | the core daily task |
| Refunds | required before merchants trust the console |
| Providers, read-only | merchants must see where payments go |
| Verification queue and UTR | the product's differentiator |
| Checkout with UPI | merchants cannot take payments without it |
| Cost intelligence, basic | answers "what am I paying" |
| Authorisation and audit | non-negotiable |

### Deferred, with reasons

| Feature | Deferred because |
|---|---|
| Settlement reconciliation | needs a real provider file |
| Analytics beyond basic KPIs | requires OLAP deployment |
| API key and webhook self-service | lower urgency; available in the operator build meanwhile |
| Team and role management screens | contract changes required; roles enforced regardless |
| UPI QR | no connector declares it in this deployment |
| Routing rule editing by merchants | deliberately refused: it is an operator function |
| Payouts, revenue recovery, reconciliation engine screens | outside fund-neutral scope |
| Native mobile application | Decision D9: web platform, two phone screens instead |

## Comparison with the approved plan

### What changes

| Area | Approved plan | Revised plan |
|---|---|---|
| Merchant interface | build React console (stage 8.2 complete) | rebrand and adapt the control centre |
| Payments record | Nelabs payments service | Hyperswitch engine |
| Duplicate logic | maintained by Nelabs | removed after equivalence proof |
| Order of work | features first, then integration | adapter first, features second |
| Stage naming | P8.1 to P11 | R1 to R9 |
| Critical path | shorter, build-dominated | plus ten weeks, integration-dominated |
| Principal risk | building the wrong thing | adapter drift and upgrade coupling |
| Console stack | React and TypeScript | ReScript and Svelte for interface work |

### What remains unchanged

| Item | Status |
|---|---|
| Fund neutrality and its CI gate | unchanged, still enforced |
| Permission evidence model (D8) | unchanged |
| Unknown outcomes verified, never rerouted | unchanged |
| UTR is evidence, never proof | unchanged |
| Customer-copy contract, 18 codes tested | unchanged |
| Frozen API contract, 15 operations | unchanged |
| Engine pin and rehearsal procedure | unchanged |
| Platform decision (D9): web, desktop-first, no native app | unchanged |
| Eight CI gates | unchanged and extended, never relaxed |

### Decisions superseded

**D10 (do not fork the control centre)** is superseded for the interface. Its
security reasoning is not discarded: it is answered by the two-build split, the BFF
authorisation model, and the four tests in Decision 2. Its measurement of the
component library still applies, and we continue to use their screens rather than
their npm components inside our own code.

## Risk register

| # | Risk | Likelihood | Impact | Mitigation | Owner |
|---|---|---|---|---|---|
| 1 | Adapter drift on interface upgrade | High | High | pinned commit, contract fixtures, planned upgrades | Engineering |
| 2 | Merchant reaches an admin endpoint | Medium | Severe | two builds, BFF refusal, CSP, four tests | Engineering |
| 3 | Integration overruns like most UI forks | Medium | High | fixture-per-route, fallback to existing console | Engineering |
| 4 | ReScript knowledge concentrated in few people | High | Medium | keep business logic in TypeScript; no core-only modifications | Engineering |
| 5 | Bundle size harms first load on mobile networks | Medium | Medium | code splitting, CDN, measured budget | Engineering |
| 6 | UPI Intent cannot be proven live | High | Medium | label as unproven; UCS or iatapay onboarding required | Sponsor |
| 7 | Settlement file never obtained | Medium | Medium | synthetic design; reconciliation labelled | Sponsor |
| 8 | Scope grows because 45 screens exist | High | Medium | named merchant task required per screen | Sponsor |
| 9 | Timeline slippage pushes M12 beyond plan | High | Medium | options in Section 11 with explicit trade-offs | Sponsor |

## Open questions and pending approvals

### Open questions

| # | Question | Blocks | Who answers |
|---|---|---|---|
| 1 | Which screens do merchants genuinely need at launch? | R4 scope | Sponsor |
| 2 | Is OLAP deployment in scope for first release? | analytics screens | Sponsor |
| 3 | Which provider gives us a settlement file first? | R8 | Sponsor |
| 4 | Content of the merchant agreement governing the observed-state log | retention design | Sponsor with counsel |
| 5 | Does the operator build remain internal-only, and on what network? | operator deployment | Sponsor |

### Pending approvals

| # | Approval | Recommended |
|---|---|---|
| 1 | Direction: build on Hyperswitch, reuse its interface | Approve |
| 2 | Two-build split as a security control | Approve, non-negotiable |
| 3 | Observed-state log added to Decision 1 | Approve |
| 4 | R1 and R2 start immediately; R4, R5, R8 held | Approve |
| 5 | Timeline impact of ten weeks, or apply Section 11 options | Sponsor's call |
| 6 | Removal of approximately 370 duplicate lines, after proof | Defer to R9 |

### Signature

| Role | Name | Decision | Date |
|---|---|---|---|
| Sponsor | | | |
| Engineering lead | | | |
| Security reviewer | | | |

## Appendix A — Verification basis

Every claim in this plan is traceable to a source in the repository or to a
measurement performed on this machine.

| Claim | Source |
|---|---|
| Engine capabilities and route scopes | `~/hyperswitch/crates/router/src/routes/app.rs` |
| Status sync endpoint | `web::resource("/sync")` in the same file |
| Routing algorithms | `RoutingAlgorithm::{Single, Priority, VolumeSplit, Advanced}` |
| No UTR concept | search of `crates/api_models` returned no UTR type |
| Surcharge decisioning | `crates/router/src/core/surcharge_decision_config.rs` |
| Control-centre screens | `src/screens/` — 45 modules |
| Branding seams | `config/config.toml`, `config/theme.json` |
| Brand strings | 60 quoted strings across 228 files |
| Build feasibility | npm install 164 s, ReScript 20 s, webpack 30 s |
| Bundle size | 14.5 MiB application entry |
| Our code volume | 13,064 lines across services and applications |
| Our tests | 437 passing |
| Contract surface | `contracts/openapi.yaml`, 15 operations |
| Gates | `infra/ci/run_all.sh`, eight gates |

## Appendix B — The eight CI gates

| Gate | Asserts |
|---|---|
| compose | infrastructure definition is valid |
| secrets | no secret-shaped string in the repository |
| contract | the API contract lints clean |
| hygiene | every relative markdown link resolves |
| env | every compose variable is declared |
| tests | all test suites pass |
| fund-neutrality | no fund-movement vocabulary in source trees |
| engine-pin | the engine is at the pinned version with approved hunks only |

These gates are not relaxed by this plan. Any stage that cannot pass them is not
complete, regardless of what the interface shows.

## Appendix C — Glossary

| Term | Meaning |
|---|---|
| BFF | backend for frontend: the server that adapts our platform to the interface |
| Engine | the pinned Hyperswitch instance that executes payments |
| UTR | Unique Transaction Reference: bank evidence of a transfer, never proof of success |
| Verification | reading a provider again to learn an unknown outcome; never a retry |
| Observed-state log | append-only record of what Nelabs read and when |
| Operator build | the interface build for Nelabs staff, containing administration modules |
| Merchant build | the interface build for merchants, containing no administration modules |
| Soak | a period of continuous operation before retiring the previous system |

---

**End of document.** Prepared for review and approval. No implementation has begun,
no code has been modified, no database migration has been applied, and the pinned
engine version remains `2026.11.11.1-hotfix12`.
