# Nelabs merchant console — full review, 2026-12-10

Scope: every screen in `apps/console` (Home, Payments, Payment detail, Refunds, Verification,
Reconciliation, Provider permissions/Onboarding, Providers, Checkout, Keys, Webhooks,
Analytics/Team/Settings placeholders), the console's `/api/*` layer, and the demo dataset
inside `apps/console/server`.

Method: navigated all 14 routes with real clicks, exercised the mutating controls
(create key, revoke key, refund, verify-with-provider, reconciliation upload), read the live
payloads of every endpoint, and cross-checked the same fact on more than one page. Nothing
was changed; findings below are what the running system actually returned.

Environment reviewed: console :8787 (live mode, tenant `tnt_a`), payments :8091, 2 payments,
0 refunds, 0 verification items, 0 providers, 5 API keys.

---

## What already works (leave alone)

- Home command centre: 4 KPIs, quick actions, 4 attention queues, all figures matched their
  APIs (payments 2=2, decided 1=1, failed 1=1, undecided 1=1).
- Payments list: server-side filtering (including DECIDED/UNDECIDED), sorting, pagination,
  date range in the URL.
- Payment detail: state timeline, UTR submission, refund, verify-with-provider — all answer.
- Refunds: create form validates ("payment is FAILED; only a SUCCEEDED payment can be refunded").
- Keys: create returns the secret exactly once; revoke writes `revokedAt` (verified in the API).
- Empty/loading/error states exist on every data screen; the error state never shows zeros.
- Tenant isolation holds: `key_tenant_b` reads 0 rows, never `tnt_a`'s.
- No horizontal overflow at 1536/1024/768/390 on Home; 108 console tests, gates 8/8.

---

## P0 — Critical

| # | Page / feature | Problem (evidence) | Proposed solution | Deps | How it is tested |
|---|---|---|---|---|---|
| P0-1 | Console, all `/api/*` | **No authentication or authorisation.** `server/index.ts` has no auth middleware. From a plain unauthenticated browser session I created an admin-capable key (`POST /api/keys` → 201) and revoked one (`DELETE /api/keys/:id` → 204). Anyone who can reach :8787 can read every payment, mint keys and issue refunds. The rollback console on :8788 has the same gap. | Session auth at the console boundary (BFF already has `SESSION_SECRET`), role checks per route (viewer/operator/admin), and bind to 127.0.0.1 until auth lands. | Existing BFF session store; no DB change | `curl` with no cookie → 401 on every `/api/*`; viewer cannot POST refunds; operator cannot create keys; admin can. |
| P0-2 | Payment detail → "Verify with provider" | **Asserts a provider answer that never happened.** With `/api/providers` empty and no permission row, the action returns "Provider answered: FAILED." There is no connection to answer. A merchant reading that believes a provider declined a real attempt. | Only record a verification when a provider call actually occurred; with no connection return "No provider connected — status unchanged" and write nothing. | Provider verification (P11) already exists | With zero providers: action must not change status and must say so. With a verified credential: real read, real message. |

## P1 — High

| # | Page / feature | Problem | Solution | Deps | Test |
|---|---|---|---|---|---|
| P1-1 | Checkout | **Dead end in sandbox.** The page renders no form at all; it says "Partially loaded. No provider permission is in force…". A merchant cannot see or try checkout without a live provider. | Render the form always; keep submit blocked with the reason, or allow a TEST-only checkout in demo mode that writes a TEST payment through the existing state machine. | Demo mode (P1-3); no engine change | Page contains amount + submit; blocked submit explains why; demo submit creates a `TEST` payment that Home then counts. |
| P1-2 | Webhooks | **Promises a control it does not have.** Copy says "Register an https endpoint", the page has zero inputs and zero buttons, and the console exposes no `POST /api/webhooks`. Endpoint creation exists only on the platform API. | Add endpoint registration (URL + events), show the signing secret once, list deliveries, allow replay. | Platform `POST /v1/webhooks/endpoints` | Create an endpoint → appears in table; a delivery row replays; secret shown once. |
| P1-3 | Demo/sandbox | **A full demo dataset already exists but cannot be reached.** `server/index.ts` generates 20,000 payments (seeded), refunds, keys, endpoints, deliveries, plus demo branches for overview/payments/refunds/verification/providers/onboarding/checkout. It switches only by unsetting `PLATFORM_API_KEY`. | Surface it: environment switch (Live / Demo) in the top bar, `?env=demo` in the URL, a persistent DEMO banner on every screen, and `POST /api/demo/reset` to reseed deterministically. Do not rebuild fixtures that exist. | None (fixtures exist) | Switch keeps the current page; every number labelled DEMO; reset returns identical data for the same seed; live data untouched. |
| P1-4 | Home provider table vs Providers page | **Two answers to one question.** Home lists `unrouted` as a provider row (volume ₹2,500) while Providers says "no providers". `unrouted` means the payment never reached a provider. | Keep `unrouted` out of provider performance; surface it as "1 payment has no provider" in the attention list with a link to that filter. | None | Provider table names ⊆ `/api/providers`; unrouted appears as a separate, labelled item. |
| P1-5 | Verification queue | **Cannot act from the page that owns the queue.** Zero inputs, zero actions; verification is only possible from a payment's detail page. The API also returns age buckets that the page never shows. | Row action "Verify with provider" + a UTR submit dialog reusing the detail handler; show the 0-15m/15m-1h/1-6h/6-24h/>24h split. | P0-2 fix | Verifying from the queue updates the row without a manual reload; buckets match the API. |
| P1-6 | Keys | **A revoked credential looks active.** After revoke, the row stays in the table with no status column and no badge; `revokedAt` is in the payload but not rendered. | Add a Status column (Active/Revoked + when), dim revoked rows, and let revoke be undoable only by creating a new key. | None | Revoke → row shows Revoked at HH:MM; a revoked key fails auth (platform side). |
| P1-7 | Reconciliation | **The one screen with no demo path.** No demo branch, no sample file, POST-only endpoint — Home's "unmatched transactions" promise cannot be fulfilled without a real settlement file. | Ship a downloadable sample settlement CSV (matching `COLUMN_ALIASES`) and a canned demo report with matched/unmatched/mismatched; keep the real parser untouched. | Demo mode | Upload sample → three buckets with counts; demo report numbers equal what Home shows. |

## P2 — Medium

| # | Page | Problem | Solution | Deps | Test |
|---|---|---|---|---|---|
| P2-1 | Global | Single hardcoded tenant (`PLATFORM_TENANT`); no merchant/environment switcher, so multi-merchant review needs a restart. | Tenant switcher backed by server-issued sessions once P0-1 lands. | P0-1 | Switch tenant → every screen refetches; no cross-tenant rows. |
| P2-2 | Refunds | List has no status filter or date range; only create + table. | Reuse the Payments filter primitives. | None | Filter refused/pending/ambiguous; URL carries state. |
| P2-3 | Verification | Age buckets from the API are unused; no filters. | Bucket chips + filter by age. | P1-5 | Chips filter rows; counts match API buckets. |
| P2-4 | Header search | Only routes to `/payments?q=`; refunds, verification and webhooks are unsearchable. | Search across payments + refunds, or label the box "Search payments". | None | Arbitrary query hits the right entity or the label is honest. |
| P2-5 | Payment detail | After verify, the page says "Reload to see the new state." | Refetch in place and show the new state + timeline entry. | None | State and timeline update without a manual reload. |
| P2-6 | Analytics / Team / Settings | Navigable placeholders marked SOON; clicking gives a page that cannot do anything. | Keep them but state exactly what will live there, or hide from nav until built. | None | Nav item either opens useful content or is not listed. |

## P3 — Low

| # | Page | Problem | Solution | Test |
|---|---|---|---|---|
| P3-1 | Tables | Only Payments is sortable; refunds, verification, providers are not. | Shared sortable header. | Click header → order changes, URL reflects it. |
| P3-2 | Empty states | Empty Refunds/Webhooks tell you there is nothing but not that demo data exists. | Empty state offers "Explore with demo data". | CTA switches to demo mode. |
| P3-3 | Currency | `moneyCompact` shortens (₹2.5K); tables show exact. Acceptable, but not stated anywhere. | Tooltip with the exact figure. | Hover shows full amount. |

---

## Demo-data plan (answers section 3 of the brief)

Do not build a second fixture generator. The seed-based generator already produces realistic
spread; what is missing is visibility and a few record types.

1. **Switch, not duplicate** — Live/Demo in the top bar; `?env=demo`; DEMO banner everywhere.
2. **Label at the row level too** — payments/refunds created in demo carry `TEST` badges, and
   every total says "demo" in its caption.
3. **Fill the three gaps** — reconciliation (P1-7), verification cases with UTR examples
   (generated from failing/undecided demo payments), webhook deliveries already exist.
4. **Reset** — `POST /api/demo/reset?seed=` reseeds deterministically; the response reports the
   row counts so the UI can confirm what was regenerated.
5. **Never mix** — demo responses keep `source: "demo"`; the console refuses to post mutations
   to the platform while in demo mode (it already returns 409 `demo_mode`).
6. **Never fake money** — demo checkout writes nothing to the platform; it renders the state
   machine locally only.

---

## Sequence and dependencies

1. **P0-1 auth** — nothing else is safe to expose until this lands.
2. **P0-2 honest verification** — small, and it stops one false financial claim.
3. **P1-3 demo switch** — unlocks review of every other screen, so do it early.
4. **P1-7 reconciliation demo, P1-1 checkout form, P1-2 webhooks UI** — the three dead ends.
5. **P1-4 / P1-5 / P1-6** — consistency, queue actions, credential state.
6. P2 then P3.

## Test strategy per change

- Auth: request-level tests (401/403 matrix per role) + one browser pass per role.
- Verification honesty: unit test with zero providers asserting no state write and the exact copy.
- Demo: deterministic reseed test (same seed → identical counts) + a test that demo never calls
  the platform client.
- Reconciliation: fixture CSV through the real parser, asserting matched/unmatched/mismatched.
- Every UI change: the existing 108 console tests plus Playwright-level checks at 1536/1024/390.

## Not touched

No code, schema, engine pin, payment logic or security rule was changed while producing this
review. One key was created and revoked during the keys test (`audit key`, revoked at
2026-12-10T06:35Z); it remains visible in the table because of P1-6.
