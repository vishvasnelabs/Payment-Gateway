# Nelabs — product vision assessment and roadmap

**Date:** 11 December 2026 · **Status:** assessment for approval, nothing implemented.
**Scope:** current Nelabs code, pinned Hyperswitch `2026.11.11.1-hotfix12` (332 connectors),
UPI Gateway `~/Desktop/UPI_Gateway_2026-12` (Laravel 12, 8,817 LOC, 24 migrations, MIT).
**Method:** read the source of all three; ran the platform and console; reused the evidence
already recorded in `docs/CAPABILITY_MAP.md` and `docs/UPI_CAPABILITY_MATRIX.md`, re-checked
where this document makes a new claim.

---

## 0 · The one-paragraph answer

Nelabs should stay **one product with one console**: our platform is the merchant's system of
record (tenancy, permissions, UTR evidence, queue, reconciliation, audit, experience), and
Hyperswitch is the payment executor behind it. The UPI Gateway should **not be deployed as a
second service** — it is a PHP/Laravel application whose value to us is four *patterns*, not a
runtime: merchant-owned VPA presentation with QR, UTR-first verification with leases, a
transactional webhook outbox, and a sandbox simulator. Its money model (merchant's own UPI ID
receives funds, gateway only verifies) is compatible with our fund-neutrality rule; its
*account-rotation* feature is not something we should surface until a provider authorises it
in writing. The immediate priority — the demo — is 80% built already: the seeded dataset,
providers, keys and deliveries exist but are unreachable without an environment switch, and
three screens are dead ends (checkout, webhooks, reconciliation).

---

## 1 · Feature comparison

Legend: **●** present and usable · **◐** present, partial or unexercised · **○** absent.

### 1.1 Payment execution

| Capability | Hyperswitch (pinned) | UPI Gateway | Nelabs today |
|---|---|---|---|
| Create / fetch payment | ● `/payments`, `/v2` | ● `POST /api/orders` | ● via engine boundary |
| Refunds | ● create/retrieve/list | ○ | ● create + list (live) |
| Payment status sync | ● `/sync` | ● per-provider verifiers | ◐ used, not scheduled |
| Connectors | ● **332** connector crates | ● 4 (Paytm Business, Paytm PG, PhonePe PG, manual VPA) | ◐ one connector configured |
| Routing (priority/volume/rule) | ● engine-owned | ○ (per-account rotation only) | ○ no UI; engine capability unused |
| 3DS / authentication | ● | ○ | ○ |
| Mandates / subscriptions | ● | ○ | ○ |
| Payment links | ● | ○ | ○ |
| Disputes | ● | ○ | ○ |
| Payouts | ● engine ships them | ○ | ○ (and we must prove we do not use them) |
| Fraud / risk (blocklist, GSM) | ● | ○ | ○ |
| Tax / surcharge | ◐ surcharge decisioning | ○ | ○ |
| **UPI collect** | ● razorpay, iatapay | ● via PG APIs | ◐ razorpay only, needs credential |
| **UPI intent** | ◐ declared for paytm/phonepe; requires **UCS** deployed | ○ | ○ |
| **UPI QR / VPA presentation** | ○ **declared nowhere** (verified matrix) | ● dynamic QR + VPA | ○ |

### 1.2 Merchant operations (the part the engine does not do)

| Capability | Hyperswitch | UPI Gateway | Nelabs today |
|---|---|---|---|
| Multi-tenant merchant model | ● organisations/profiles | ● users + accounts | ● tenants, enforced in SQL |
| Merchant-facing console | ● control centre (operator-shaped) | ● admin panels | ● our React console (12 screens) |
| Provider permission + evidence gate | ○ | ○ | ● **built**, tested |
| UTR capture as evidence | ○ | ● submit + verify | ● **built** (`utr.ts`) |
| Verification queue / escalation | ○ | ◐ leases + lease recovery | ● **built, now durable** (B10) |
| Durable audit trail | ◐ engine audit flag | ● admin audit log | ● **built** (hash chain, Postgres) |
| Settlement reconciliation | ○ (`/files` only) | ○ | ◐ upload + 3 buckets; no sample file |
| Cost / MDR visibility | ◐ surcharge config | ○ | ○ |
| Merchant notifications | ○ (webhooks only) | ◐ webhook outbox | ◐ deliveries list, no registration |
| Demo / sandbox environment | ● sandbox keys + test cards | ● sandbox checkout + simulate | ◐ 20k seeded rows, **no switch** |

---

## 2 · Reuse strategy — reuse / integrate / adapt / build

| Decision | What | Why |
|---|---|---|
| **Reuse (no work)** | Payments, refunds, connector registry, routing primitives, 3DS, mandates, links, disputes, blocklist, surcharge — all stay in the engine behind our HTTP boundary | 332 connectors and a state machine we cannot match; rebuilding is the failure mode this project already rejected once |
| **Reuse (configuration)** | Analytics screens, branding, capability discovery (`/feature_matrix`) | Engine ships them; needs OLAP / config, not code |
| **Integrate** | UPI **collect** through existing connectors (razorpay today, iatapay later); UPI **intent** only after UCS is deployed | Collect already works at the connector level; intent is declared but unexercised |
| **Adapt (patterns, not code)** | UPI Gateway's QR/VPA presentation, UTR-first verification with leases, transactional webhook outbox, sandbox simulator | PHP code cannot be dropped into TypeScript/Rust; the *designs* are what transfer, and three of the four are already half-built on our side |
| **Build (Nelabs-only)** | Demo environment switch + shared dataset, permission evidence, cost/capability-aware routing inputs, reconciliation, merchant roles, notification preferences, UPI method adapter over merchant-owned VPAs | None of this exists in either upstream, and each is the reason the product exists |
| **Explicitly not build** | A second routing engine, a second ledger, an aggregator-style UPI wallet, payouts, tax processor, direct NPCI/bank integration | Duplicates the engine; the last four are outside our licence and our fund-neutrality rule |

**On the CAPABILITY_MAP's open question** ("should we delete our payments plumbing and let the
engine be the system of record?"): **not now, and not as part of the demo.** Our ledger is the
merchant-facing projection that makes permissions, UTR, queue, reconciliation and audit
coherent in one place. Deleting it would change the payment state machine — which your
constraints forbid without an explicit decision. Revisit only with a written architecture
decision, not as a side effect.

---

## 3 · Architecture proposal — one product

```
                     ┌──────────────────────────────────────────────┐
  merchant browser   │  Nelabs console (React)  :8787               │
                     │  Home · Payments · Operations · Connectors    │
                     │  Analytics · Developers · Settings            │
                     └───────────────────┬──────────────────────────┘
                                         │ /api/* (session optional today)
                     ┌───────────────────▼──────────────────────────┐
                     │  Nelabs platform  :8091  (system of record)   │
                     │  tenancy · permissions/evidence · UTR         │
                     │  verification queue · reconciliation          │
                     │  audit chain · routing policy · demo dataset  │
                     └───────┬───────────────────────┬──────────────┘
                             │ HTTPS + idempotency   │ signed webhooks
                     ┌───────▼──────────┐   ┌────────▼──────────────┐
                     │ Hyperswitch      │   │ UPI method adapter    │
                     │ 332 connectors   │   │ (merchant-owned VPA)  │
                     │ routing · 3DS    │   │ QR render · UTR       │
                     │ refunds · apps   │   │ verifier registry     │
                     └──────────────────┘   └───────────────────────┘
```

Rules that keep it one product:

1. **One API surface for the merchant.** The console never calls the engine directly. Anything
   the console shows is served by `/v1/*` on the platform, whichever executor produced it.
2. **One ledger.** A UPI-VPA payment and an engine payment are the same row with a different
   `adapter` field. Home, Payments, Reconciliation and Analytics read one table.
3. **One permission gate.** Engine connector *and* UPI VPA both require a permission with
   evidence before they can move money. No adapter bypasses it.
4. **One queue.** Unknown outcomes from either executor land in `verification_pending`, with
   the same backoff, leases and escalation.
5. **Demo is a mode, not a fork.** One switch flips reads, writes and the badge; no second app.

The UPI adapter is deliberately **thin**: it renders a merchant-owned VPA/QR, records a UTR,
and asks a registered verifier (Paytm Business / Paytm PG / PhonePe PG, later our own engine
connector) for status. It never holds funds, never pools, never rotates accounts unless the
provider's contract says it may.

---

## 4 · Dashboard structure

Grouped the way the reference groups Connectors, but only categories we can actually serve are
listed as available; the rest are declared, not faked.

```
Home                     Command centre: status, quick actions, KPIs, attention, providers, recent

Payments
  All transactions · Pending · Failed · Take a payment · Payment links*
  Disputes* · Subscriptions*

Operations
  Refunds · Verification queue · Reconciliation · Provider permissions · UTR evidence

Connectors                                     ← category-per-purpose, searchable
  Payment processors          (engine connectors + UPI VPA accounts)
  3DS authenticators*         (engine; needs a test merchant account)
  Fraud & risk*               (blocklist/GSM; read-only first)
  Payment method authentication*
  Payout processors           declared unavailable — fund-neutrality
  Tax processor               declared unavailable — no contract

Orchestration
  Routing rules · Strategies · Provider health · Failover policy

Analytics
  Payments · Success rate · Cost* · Reports

Developers
  API keys · Webhooks · API documentation* · Events

Settings
  Merchant profile* · Team & roles* · Security* · Audit log
```

`*` = exists in the engine but not yet wired here; each ships as an **unavailable page with the
blocking reason**, never as an empty table. Duplicates already removed this cycle: the icon
rail, the second "Home", and six KPI cards that restated each other.

---

## 5 · Gap analysis

| # | Gap | Kind | Why it matters |
|---|---|---|---|
| G1 | Demo environment switch, shared dataset, reset | missing | The demo cannot show more than 2 payments today |
| G2 | Checkout form (dead end) | incomplete | "Take a payment" is a core demo action |
| G3 | Webhook registration UI | incomplete | Page promises it, has no control |
| G4 | Reconciliation without a sample file | incomplete | Only screen with no demo path |
| G5 | Provider catalogue by category | missing | The reference's clearest strength; we have one table |
| G6 | Routing rules UI | missing | Engine supports it; merchants cannot use it |
| G7 | Cost/MDR visibility | missing | Second-most-asked merchant question |
| G8 | Merchant roles & team | partial | Platform has roles; console has no management |
| G9 | UPI QR/VPA presentation | missing | The UPI Gateway's one genuinely additive capability |
| G10 | Notifications (merchant-facing) | missing | Webhooks exist; humans get nothing |
| G11 | Revoked API keys look active | incomplete | A credential that appears usable |
| G12 | Analytics screens | declared | Need OLAP decision |
| G13 | Session auth is off (temporary, at your request) | deliberate debt | Fine locally; blocks any shared link |

Duplicated / unnecessary (candidates to retire, not delete blindly):

| Item | Verdict |
|---|---|
| `failover.ts`, `breaker.ts`, `scheduler.ts` in our platform | Engine routing + our queue already cover these; keep until routing UI proves parity |
| Second "Home" nav entry and icon rail | Removed this cycle |
| Six KPI cards | Reduced to four; split moved to attention list |
| `apps/console-hs` (vendored control centre) | Keep as reference/rollback surface; it is not merchant-shaped |

---

## 6 · Demo strategy

**One dataset, one mode, real actions.**

1. **Switch** — Live / Demo in the top bar, `?env=demo`, persistent badge, `POST /api/demo/reset`
   reseeds deterministically (seed is already fixed at 20261208).
2. **Shared truth** — every screen reads the same generated ledger; a demo payment created in
   Checkout appears in Home, Payments, detail, providers, reconciliation and analytics. No
   screen invents its own numbers.
3. **Simulated providers** — `razorpay` (healthy), `paytm` (intermittent outage), `phonepe`
   (slow), `upi_vpa` (manual verification). Health and failover are *driven by the demo clock*,
   so a failover demonstration is reproducible rather than lucky.
4. **Scenarios worth scripting**: successful payment; declined
   payment with reason; timeout → verification queue → resolved; refund success and refusal;
   webhook registered → delivery → replay; reconciliation with a sample settlement file
   (matched / unmatched / mismatched); routing rule change altering the next payment's provider.
5. **Never real money** — demo writes nothing to the engine, the permission gate stays in
   force, and every response carries `source: "demo"`.
6. **Honesty** — `TEST` badge on every row, a banner on every screen, and a "what this demo
   cannot do" page listing the three externally blocked items.

---

## 7 · Implementation roadmap

**Project:** Nelabs merchant platform v1 → demo-ready, then UPI-complete.
Estimates assume one engineer and the current test discipline.

### Phase 0 · Demo (P0) — 2–3 weeks

| Stage | Milestone | Tasks |
|---|---|---|
| 0.1 Environment switch | Demo reachable in one click | env resolve in server · badge everywhere · `?env=` · reset route + tests |
| 0.2 Fixture gaps | Every screen has believable data | verification cases · reconciliation sample CSV + matched/unmatched/mismatched · UTR examples · provider latencies |
| 0.3 Dead ends | Checkout, webhooks, verification act | checkout form (blocked by permission, enabled in demo) · endpoint registration + secret-once · queue row actions |
| 0.4 Reference navigation | Connectors grouped by purpose | category pages · searchable catalogue · connection state · unavailable reasons |
| 0.5 Demo scenarios | Scripted, reproducible | failover scenario · timeout→queue→resolve · refund paths · webhook replay |
| 0.6 Integrity pass | Numbers agree everywhere | cross-screen consistency test · fresh-install walkthrough · screenshots |

### Phase 1 · Unification (P1) — 3–4 weeks

Routing rules UI backed by engine routing · cost/MDR fields and one cost screen · merchant roles
& team management (re-introduce auth first) · notification preferences · analytics slice from
our ledger (no OLAP dependency) · provider health from real signals.

### Phase 2 · UPI capability (P2) — 3–4 weeks

UPI method adapter (merchant-owned VPA, QR render, UTR, verifier registry) · permission evidence
for VPA accounts · QR presentation gated on provider authorisation · intent only after UCS
deployment · transactional outbox pattern for our webhooks.

### Phase 3 · Depth (P3) — ongoing

Disputes · payment links · mandates/subscriptions · cost optimisation · advanced routing
(success + cost weighting) · OLAP analytics · reconciliation automation.

**Definition of done for every stage:** tests written with the change, screen states
(loading/empty/error) verified, no fabricated data, demo and live paths both exercised.

---

## 8 · Priority classification

| Priority | Items |
|---|---|
| **P0** | G1 demo switch · G2 checkout · G3 webhooks · G4 reconciliation demo · G5 provider catalogue · demo integrity |
| **P1** | Auth re-enabled · G6 routing rules · G7 cost visibility · G8 roles · G10 notifications · G11 key state · G13 shared access |
| **P2** | G9 UPI QR/VPA · outbox pattern · analytics from ledger · provider health signals |
| **P3** | Disputes · links · mandates · OLAP analytics · cost optimisation · reconciliation automation |

Existing backlog B1–B10 stays as-is; **B10 is complete** (migration 012, 397 tests) and remains
in the backlog as the record of what was required. B9 (audit) is complete.

---

## 9 · Dependencies and risks

| # | Dependency / risk | Type | Mitigation |
|---|---|---|---|
| R1 | UPI QR/VPA presentation needs a **provider-authorised** channel (Paytm/PhonePe PG or a PSP-issued QR) | compliance | adapter renders only what a contracted provider permits; no self-issued merchant QR without approval |
| R2 | Account **rotation** across VPAs can look like pooling; limits are contractual | compliance | ship disabled; enable per-merchant only with written provider authorisation |
| R3 | UPI **intent** needs UCS deployed (paytm/phonepe) | technical | keep as unavailable page; no fake flow |
| R4 | Hyperswitch is Apache-2.0; vendored CC and engine must keep notices | legal | licence files preserved; no relicensing |
| R5 | UPI Gateway is MIT; we reuse **patterns**, not PHP code | legal | if code is copied, keep the MIT notice and attribute |
| R6 | Analytics needs OLAP (OpenSearch) | infra | Phase 1 ships ledger-based analytics; OLAP deferred |
| R7 | Session auth currently off by request | security | localhost-only; restore before any shared link (commit `47c5386`) |
| R8 | Engine pin `2026.11.11.1-hotfix12` | technical | no upgrade without a written decision; capabilities read at runtime |
| R9 | Demo must never touch real providers | safety | demo mode refuses mutations to the platform; tests assert it |
| R10 | Soak restarts on any non-green day (day 3 lost to Docker) | ops | watchdog now restores Docker; start Docker at login |
| R11 | One engineer, broad scope | delivery | phase gates: demo first, nothing else starts until demo is signed off |

---

## 10 · Migration and compatibility

- **No repository merge.** The UPI Gateway stays a reference on disk; nothing is deployed.
- **No deletions.** Every item marked "duplicate" above is retired only after its replacement
  passes the same tests.
- **Additive schema.** `verification_pending` (012) and `reason/actor` (010) are additive; no
  existing row was rewritten, and the correction event from 10 December is preserved.
- **Frozen surfaces.** Engine pin, permission gate, state machine, tenant SQL and the eight CI
  gates stay as they are.
- **Working functionality protected.** 397 platform tests, 108 console tests, gates 8/8; the
  demo work is additive and behind a switch.
- **Rollback.** Every phase ships behind a flag (`?env=`, route presence, feature check); turning
  it off returns the product to today's behaviour without a data migration.

---

## Decisions requested

1. **Demo first** — Phase 0 before any UPI or routing work? (recommended: yes)
2. **UPI adapter shape** — thin adapter over merchant-owned VPAs, disabled until a provider
   authorises QR, rather than deploying the Laravel gateway? (recommended: yes)
3. **Auth** — restore before the demo is shown to anyone beyond this machine? (recommended: yes,
   at least for the demo host)
4. **Payouts / tax categories** — declare them unavailable rather than hiding them? (recommended:
   declare, with the reason — it is honest and it shows the category structure)
5. **Analytics** — ledger-based now, OLAP later? (recommended: yes)
6. **Our payments plumbing** — keep as the merchant-facing projection for now, revisit only with
   a written architecture decision? (recommended: yes)
