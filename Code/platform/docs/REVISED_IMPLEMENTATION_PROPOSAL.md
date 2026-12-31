# Revised Implementation Proposal — Nelabs on Hyperswitch

**Status:** for review and approval. Nothing implemented. No code modified, no
migration applied, engine pin unchanged (`2026.11.11.1-hotfix12`).
**Date:** 8 December 2026 · **Supersedes:** the UI direction in D10 (see §10.3)
**Companion evidence:** `docs/CAPABILITY_MAP.md`, `docs/DECISIONS.md` (D8–D10),
`docs/MILESTONES.md`, `docs/UPI_CAPABILITY_MATRIX.md`

---

## 1 · Final architecture and component responsibilities

```
customer ──► checkout (our app, mobile web)          ← Nelabs
merchant ──► Nelabs UI (rebranded control centre)    ← reused, adapted
                 │  HTTPS, session cookie
                 ▼
             Nelabs BFF  (Node/TS)                  ← Nelabs  (the only adapter)
                 │  internal API, our contract
                 ▼
             Nelabs platform  (identity · permissions · evidence ·
                               verification policy · UTR · copy · audit)
                 │  server-side engine key, never in a browser
                 ▼
             Hyperswitch engine (pinned)             ← reused, unmodified
                 │
                 ▼
             PSPs (merchant's own accounts)
```

| Component | Owns | Must never own |
|---|---|---|
| **Nelabs UI** (rebranded CC) | presentation, navigation, forms, tables, operator screens | business rules, permission checks |
| **Nelabs BFF** | translation, session, authorisation, rate limiting, response shaping | payment state decisions |
| **Nelabs platform** | identity, permissions + evidence, verification policy, UTR, copy, audit, cost intelligence | PSP protocols, card data |
| **Hyperswitch engine** | PSP connectivity, status normalisation, routing execution, vault, 3DS, retries | merchant permissions, our policy |
| **Checkout** | customer-facing payment page | anything server-side |

**Rule that holds the design together:** the browser talks only to the BFF. The
engine key exists in one process. No engine-admin endpoint is reachable from a
merchant session.

---

## 2 · Capability mapping (full table in `CAPABILITY_MAP.md`)

| Bucket | Count | Meaning | Development |
|---|---|---|---|
| **A · available as-is** | 20 capabilities | payments, refunds, sync, connectors, routing primitives, 3DS, disputes, links, mandates, blocklist, surcharge, keys, webhooks, accounts, files, operator console | none |
| **B · config/integration** | 6 | analytics (needs OLAP), branding, permission linkage, multi-tenant build, UPI via UCS, feature matrix | days |
| **C · partial, extend** | 7 | routing *inputs*, cost intelligence, roles, verification *policy*, UPI rendering, notifications, audit | 1 wk each or less |
| **D · missing, build** | 8 | UTR, verification queue, permission evidence, fund-neutrality gate, reconciliation, SMB onboarding, copy contract, Indian checkout | 4 done, 4 remaining |

---

## 3 · Existing Nelabs code — disposition

**No deletions are proposed here.** Each row is a recommendation needing approval,
with the reason and the test that proves it safe.

| Artefact | LOC | Disposition | Why / evidence |
|---|---|---|---|
| `services/payments/src/utr.ts` | ~180 | **keep** | no UTR concept in the engine |
| `queue.ts`, `scheduler.ts` | ~420 | **keep** | engine retries payments; we verify outcomes |
| `copy.ts` + tests | ~260 | **keep** | 18 codes, audience + money-at-risk tested |
| `report.ts` | ~120 | **keep** | daily verdict has no engine equivalent |
| `breaker.ts` | ~130 | **remove candidate** | engine `/v2/health` + routing health covers it |
| `failover.ts` | ~240 | **remove candidate** | engine routing + retry config covers it |
| `payments.ts` (CRUD) | ~600 | **replace** | engine is the payments system of record |
| refunds plumbing | ~200 | **replace** | `/refunds` exists |
| `engine_map.ts` | ~150 | **keep, extend** | status vocabulary still needed by the BFF |
| permission gate + evidence | ~700 | **keep** | engine has no evidence model (D8) |
| audit + tenancy | ~500 | **keep** | engine has no merchant-scoped audit |
| `apps/console` (React, 8.2) | 2,466 | **replace** by rebranded CC; retained until parity | dual-run, §8.3 |
| `apps/ui` tokens/states/fixtures | 681 | **keep** | fixtures and five-state contract outlive any UI |
| `apps/checkout` | — | **build** (8.3) | no Indian hosted checkout exists |

Net effect on our codebase: roughly **1,170 lines removed as duplicates, ~800
replaced by adapter code, ~2,400 retained as genuinely Nelabs.**

---

## 4 · UI rebranding and integration approach

**Approach:** vendor the control centre into `apps/console-hs`, pin its commit,
adapt at four documented seams.

| Seam | File | Change |
|---|---|---|
| Branding | `config/config.toml`, `config/theme.json` | `logo_url`, `favicon_url`, primary `#006DF9`, product name |
| Text | 60 quoted UI strings across 228 files | Hyperswitch → Nelabs |
| Assets | 3 hardcoded asset paths | own logo/favicon/connector placeholder |
| Runtime | `window.env.apiBaseUrl` | point at our BFF, never the engine |

**Measured feasibility (this machine, 8 Dec 2026):** `npm ci` 990 MB / 164 s
(one network retry), ReScript 4,375 modules / 20 s, webpack prod / 30 s,
14.5 MiB app bundle, running on `:9100` beside the operator instance on `:9000`.
One source patch so far: `PORT` made configurable in `src/server/Server.res`.

**Two builds, one source:**

| Build | Modules | Audience |
|---|---|---|
| `merchant` | payments, refunds, customers, payment links, analytics (read) | merchants |
| `operator` | + routing rules, connectors, vault, payouts, recon, revenue recovery | Nelabs staff only |

Module registry (`FeatureFlag`) drives the build; the *merchant* build must not
contain the operator modules at all — hidden UI is not a control.

**Upgrade cadence:** pin CC commit; upgrade deliberately with the same rehearsal
discipline as the engine pin (`infra/engine/upgrade_rehearsal.sh` pattern).

---

## 5 · Authentication, roles, permissions, tenant isolation

| Concern | Decision |
|---|---|
| **Identity** | Nelabs is authoritative. The BFF authenticates against our platform and issues its own session cookie (HttpOnly, SameSite=Lax, Secure) |
| **Engine credentials** | held only in the BFF; merchants never receive an engine key |
| **Merchant roles** | `admin` (keys, webhooks, team) · `operator` (payments, refunds, verification) · `viewer` (read-only) — enforced in the BFF on every route |
| **Permission evidence** | D8 model unchanged: merchant authorisation + captured provider terms; fail-closed gate |
| **Tenant isolation** | every BFF query carries tenant scope from the session, never from a request parameter; contract test asserts cross-tenant reads fail |
| **Admin surfaces** | routed to the operator build only; also refused by the BFF even if the UI is reached directly |
| **Audit** | every state change carries actor, tenant, before/after; append-only, asserted by a test that refuses UPDATE |

The control centre's own user system is **not** used for merchants. It remains
available for Nelabs operators in the operator build.

---

## 6 · Backend integration and API adapter

The BFF is the only contract the UI knows. Per screen:

| UI screen | Calls (engine shape) | BFF answers from | Notes |
|---|---|---|---|
| Payments list | `GET /payments/list` | our `/v1/payments` | paging translated; filters mapped (status, provider, date) |
| Payment detail | `GET /payments/{id}` + attempts | our `/v1/payments/{id}` + decision record | attempts synthesised from our lifecycle |
| Refunds | `/refunds/list` | our `/v1/refunds` | same shape |
| Connectors | `/accounts/{id}/connectors` | our `/v1/providers` | **read-only** for merchants |
| Analytics | OLAP queries | our aggregates (currently console-side) | needs OLAP (§2 B) |
| API keys | `/api_keys/list` | our keys | create/revoke proxied, scoped |
| Webhooks | `/webhooks` | our `/v1/webhooks/*` | replay proxied |

**Adapter requirements, non-negotiable:**
1. **No direct engine calls from the browser** — enforced by a CSP that forbids
   the engine origin, plus a test that greps the bundle for the engine URL.
2. **Error normalisation** — engine errors → our taxonomy → `copy.ts` strings;
   an unknown engine error never becomes "failed".
3. **Time and money** — engine minor units and UTC in, our display formats out;
   one conversion point, tested.
4. **Contract tests** — every adapter route has a fixture of the engine-shaped
   response we must produce, so a shape change fails a test rather than a screen.

---

## 7 · UPI Gateway-specific gaps

| Gap | Status | Plan |
|---|---|---|
| UPI Intent rendering (paytm, phonepe, iatapay) | built, capability fail-closed | expose in checkout and detail screen |
| **UPI QR** | **no connector declares it** | not buildable here; recorded as blocked (matrix) |
| UTR capture + evidence | built | surface in verification screen |
| Verification queue, escalation | built | new screen in the CC fork |
| Settlement reconciliation | not built | needs a real settlement file first |
| Cost intelligence (per provider, per merchant) | partial | BFF aggregate + KPI tiles |
| UPI capability truth | three-source matrix | keep; refresh on every engine bump |

Two claims stay unproven and are labelled as such: intent flows need UCS or
iatapay onboarding; QR is unavailable in this deployment.

---

## 8 · Testing, migration risk, rollback

### 8.1 Testing
| Layer | What | Gate |
|---|---|---|
| Unit | retained Nelabs modules (UTR, queue, copy, policy) | existing 307 tests |
| Adapter contract | engine-shaped responses from our API | new, per route |
| Authorisation | cross-tenant, role matrix, admin endpoint refusal | new, mandatory |
| UI | five-state contract on every screen (loading/empty/error/partial/full) | existing `states.ts` |
| Browser | gecko + chromium smoke, 8 screens, 0 console errors | existing script |
| Regression | screenshots against baselines | new |

### 8.2 Migration risks
| Risk | Impact | Mitigation |
|---|---|---|
| Adapter drift on CC upgrade | screens break silently | pinned commit + contract tests |
| Merchant reaching an admin endpoint | **security incident** | two builds + BFF refusal + CSP + test |
| Engine as payments record removes our safety net | unknown outcomes mishandled | `engine_map.ts` + verification policy stay ours |
| 14.5 MiB bundle | slow first load on Indian mobile networks | code-split, CDN, measured budget |
| ReScript skill concentration | bus factor | no core-only changes; keep our logic in TS |

### 8.3 Rollback
Both consoles run in parallel until parity is proven:

1. Our React console stays deployed and functional.
2. Merchant traffic switches by feature flag at the BFF.
3. Rollback = flip the flag; no data migration is involved, because **no
   database change is proposed in this phase**.
4. Exit criteria for removing the React console: all §8.1 gates green on the
   fork for 10 consecutive working days.

---

## 9 · Revised phases, tasks, timeline

Assumes a 5-day week from 9 Dec 2026. Durations are engineering estimates, not
commitments of calendar.

| Phase | Tasks | Duration | Depends on | Exit criteria |
|---|---|---|---|---|
| **R1 · Rebrand** | vendor CC, `VENDOR.md` pin, 60 strings, logo/theme, `PORT`, two-build flags | 1 wk | approval | Nelabs-branded app builds and runs; screenshot review |
| **R2 · Identity + adapter skeleton** | BFF session, our auth, payments list + detail adapted, CSP, contract tests | 2 wk | R1 | merchant logs into Nelabs UI with our identity and sees real payments |
| **R3 · Authorisation** | role matrix, tenant scope, admin refusal, operator build split | 1 wk | R2 | cross-tenant and admin-endpoint tests fail closed |
| **R4 · Remaining screens** | refunds, providers read-only, keys, webhooks, customers | 2 wk | R2 | five-state contract passes on each |
| **R5 · Nelabs features** | verification queue UI, UTR screen, routing inputs, cost KPIs | 2 wk | R3, R4 | a payment can be verified end-to-end in the forked UI |
| **R6 · Checkout (8.3)** | 7 states, UPI intent handoff, server-confirmed success | 1 wk | R2 | success only after server read; browser never calls a PSP |
| **R7 · Phone screens** | payments + verification at 390 px | 1 wk | R5 | one-handed check and verify |
| **R8 · Reconciliation** | settlement file ingest, match, exceptions | 2 wk | a provider file exists | match rate measured on a real file |
| **R9 · Parity + retire old console** | 10-day green soak, then flag off | 1 wk | R2–R8 | old console removed with approval |

**Critical path: 13 weeks to R9** (≈ 9 Mar 2027), assuming no scope additions.

### Dependencies and constraints
- R2 blocks everything; the adapter is the project's real risk.
- R8 is blocked until a provider settlement file is available.
- Analytics screens stay empty until OLAP is deployed — a separate decision.
- Engine pin stays `2026.11.11.1-hotfix12`; upgrades only via rehearsal.

---

## 10 · Comparison with the approved plan

### 10.1 What changes

| Area | Approved plan | Revised |
|---|---|---|
| UI | build `apps/console` (React) as the merchant console | **rebrand and adapt the Hyperswitch control centre** |
| Payments system of record | our `services/payments` | **the engine**, with our policy layer above it |
| Duplicate logic | our failover/retry/breaker | **deleted**, engine owns them |
| New work | features first | **adapter first**, features second |
| Phase order | 8.3 checkout → 8.4 docs → P9–P11 | **R1–R9**; checkout moves to R6 |
| Timeline | M12 at W40 (Sep 2027) | **+10 weeks**, M12 ≈ late Nov 2027 — unless scope is cut |
| Risk profile | build risk | **integration + upgrade risk** (new class) |

### 10.2 What stays unchanged

- **Fund neutrality** and the CI gate that proves it.
- **Permission evidence model (D8)** — merchant authorisation + captured terms, fail-closed.
- **Verification semantics** — unknown → read again, never reroute, never "failed".
- **UTR is evidence, never proof.**
- **Customer copy contract** and its tests.
- **Frozen API contract** — 15 operations, unchanged by this proposal.
- **Engine pin** and its rehearsal procedure.
- **D9 platform verdict** — web, desktop-first, no native app.
- **Gates**: compose, secrets, contract, hygiene, env, tests, fund-neutrality, engine-pin.

### 10.3 Decisions this proposal would supersede

| Decision | Effect |
|---|---|
| **D10** (do not fork the CC) | **superseded for the UI.** The security rationale is retained and answered by the two-build split + BFF authorisation; it is not waved away |
| (unchanged) D9 | stands |
| (unchanged) D8 | stands |

D10's component-library measurement still applies: we use their **screens**, not
their npm components inside our own code.

---

## 11 · Approval required

| # | Question | Recommendation |
|---|---|---|
| 1 | Accept the reversed payments-record ownership (engine as record) | **Yes** — it is the only consistent reading of "do not duplicate" |
| 2 | Accept the two-build split as a security control | **Yes** — non-negotiable in my view |
| 3 | Accept +10 weeks on the critical path, or cut scope (R8 reconciliation, R4 screens) | Sponsor's call |
| 4 | Approve deleting 1,170 lines of now-duplicate code (R5, after parity) | Deferred until R5 |
| 5 | Confirm settlement-file source for R8 | Needed before R8 starts |

| Approver | Date | Decision |
|---|---|---|
| Sponsor | | |

---

## 12 · Decisions taken 8 December 2026

Recorded verbatim from the sponsor, with the conditions each one needs so it can
be verified rather than remembered.

| # | Sponsor's decision | Condition attached on review |
|---|---|---|
| **1** | Engine is the payments system of record; Nelabs retains merchant, permission, UTR and business records | Nelabs also keeps an **append-only log of observed payment state** (what we read, and when). Without it, "we verified this payment" is unprovable after the fact |
| **2** | Two-build split agreed, **subject to server-side security** | "Server-side" is defined as four tests: every BFF route declares a required role and unlisted routes are denied by default; tenant scope comes from the session only, asserted by a cross-tenant test; admin paths refuse direct calls; CSP forbids the engine origin and a bundle grep proves no engine URL ships. D2 is met when all four are green |
| **3** | Do not cut features or approve the new timeline until the revised scope is compared with the business requirements | **R1 and R2 are unblocked** — the rebrand and the adapter are required under every scope. **R4, R5 and R8 remain held** pending the scope review |
| **4** | Do not delete code until equivalent functionality is proven | "Proven" = the routing spike reproduces `failover.test.ts` behaviour **and** the replacement passes the same tests **and** 10 working days green. Removal then proceeds with approval, not automatically |
| **5** | Choose the provider after confirming access to its actual settlement file | Design proceeds against a synthetic file in the engine's `/files` format; the real file validates the matcher, it does not gate its design |

**Status.** Scope and timeline (R3 onward) not approved. Implementation not started.
No code modified, no migration applied, engine pin unchanged.
