# Checkout Theme Builder — Implementation Plan v1.0

Date: 2026-12-24
Status: **For approval — no implementation started**
Scope owner: Nelabs Checkout Studio
Repo: `Payment_Orchestration_Platform_2026-12/Code/platform`

> This document is a proposal only. No code, database schema, migration, configuration or running service has been changed for this plan.

## 1. Current implementation assessment

### 1.1 What exists today (verified from repository and live state)

| Area | Current state | Evidence / boundary |
|---|---|---|
| Checkout Studio UI | `/checkout-studio` React screen, guarded by `provider:manage`, with live and demo modes, setup cards, checkout preview, performance/provider/comparison/history tabs, provider directory, Change options and UPI routing policy panel. Recent lifecycle/branding UI controls were removed from this screen; related backend APIs remain. | `apps/console/src/screens/CheckoutStudio.tsx`, `apps/console/App.tsx`, live `/checkout-studio` |
| Payment setup config | Per-merchant JSON document in `checkout_configuration.state` (`merchant_id`, `state jsonb`, `updated_by`, `updated_at`), max 200 KB. Contains `activeSetupKey`, `setups[]` with selected option keys, option snapshots and setup-level history, plus legacy `branding`. | Migration `046_checkout_configuration.sql`; `services/payments/src/checkout_configuration.ts`; `apps/console/server/configuration_live.ts` |
| Branding today | Four fields only: `brandName`, `accentColor`, `headerNote`, `footerNote`, normalised in console and platform. Existing state has merchant branding; the legacy save endpoint `POST /api/configuration/branding` still exists. | `configuration_live.ts` (`LiveBranding`, `normalizeLiveBranding`); `checkout_configuration.ts`; `apps/console/server/index.ts` |
| Payment setup history | Per-setup option-version history inside `checkout_configuration.state`. Not a theme history, no draft/publish lifecycle. | `configuration_live.ts`; `CheckoutStudio.tsx` setup history |
| Hosted checkout page | Server-rendered HTML at `/pay/:token` from `apps/console/server/pay_page.ts`. HMAC-signed token (`pay_token.ts` / `pay_page.ts`) carries a payment snapshot and legacy branding fields. Page uses inline CSS only, no scripts, no external assets, CSP `default-src 'none'; style-src 'unsafe-inline'`. | `apps/console/server/pay_page.ts`; console routes `/pay/:token` and `/pay/:token/utr`; `pay_page.test.ts` |
| Hosted URL creation | Platform builds `checkout_url` in `hostedCheckoutUrl()` at payment-request time from `activeLiveSetup()` and legacy branding in `checkout_configuration.state`. Console BFF has `makePayPageUrl()` for own-UPI links/collect flows. | `services/payments/src/app.ts:278-330, ~730`; `services/payments/src/checkout_configuration.ts`; `apps/console/server/index.ts:123` |
| Hosted page content today | Brand mark, brand/studio subtitle, amount, UPI ID, method, reference, request ID, valid-until, QR, Open in UPI app, status/UTR section, optional return link, footer note, Powered by Nelabs. No logo, templates, themes, layout choices, order line items, product images, support/terms/privacy links, typography/button/input styling. | `pay_page.ts` renderPayPage |
| Hosted token compatibility | Token is a signed snapshot. Existing tokens keep old branding after merchant changes. Token max length is 4,096 bytes; full theme config must not be embedded in the URL token. | `pay_token.ts`, `pay_page.ts` |
| Live payment capabilities | Live option catalogue is driven by connected providers, permissions, own-UPI VPA with evidence and declared fees. Card/netbanking and provider-hosted options are unavailable live where engine/adapters do not support them. No fake methods may be added. | `configuration_live.ts`; `services/payments/src/app.ts`; existing tests |
| Demo/live separation | Console cookie `nlbs_env`, BFF `isLive(req)`, token `env: live|demo`, live-only routes return 409 in demo. Demo hosted pages are labelled previews, not real checkout. | `apps/console/server/index.ts`; `pay_page.ts` |
| Asset storage/upload | No tenant asset table or upload API. Public brand logos are static files under `apps/console/public/logos`; BFF JSON body limit is 256 KB; platform limit is 8 MB for JSON. No multipart upload dependency exists in the console. | `apps/console/server/index.ts`; `services/payments/src/app.ts`; `apps/console/public` |
| Order/product data | Payment records and hosted tokens carry amount/reference/currency only. There are no line items, product descriptions/images, shipping or tax fields. | `PayPagePayload`; payments schema/repo |
| Database | Latest migration is `053_business_profiles.sql`. Tenant tables are checked by `db.test.ts`; new tables must be added to `truncateAll()` and the schema inventory test deliberately. | `services/payments/migrations/`; `services/payments/src/db.ts`; `services/payments/test/db.test.ts` |

### 1.2 What is missing today

- No theme data model, theme validator, templates, theme drafts, published theme versions, theme history or restore-to-draft flow.
- No theme-aware hosted renderer; hosted page styling is fixed CSS with four legacy branding fields.
- No logo/product image asset upload, validation, tenant isolation or public asset serving.
- No order-summary payload, line-item model or image support in hosted checkout.
- No interactive desktop/tablet/mobile theme preview; current `CheckoutPreview` is a fixed React sample preview.
- No top toolbar/template/device/save-draft/publish workflow; Checkout Studio is still a long configuration workspace.
- No server-side validation of future theme fields against current live payment options; no theme publish concurrency/locking.

## 2. Architecture and reusable components

### 2.1 Reuse as-is or extend

| Component | Decision | How |
|---|---|---|
| `CheckoutStudio` page shell and setup workspace | **Extend** | Keep existing payment setup workspace, performance/provider/comparison/history and provider directory. Add a **Design** workspace using the requested left-panel / centre-preview / top-toolbar layout; preserve existing setup management as a tab or secondary workspace so no working feature is lost. |
| `CheckoutPreview` React component | **Adapt** | Extract the visual preview into a reusable theme-aware preview component; keep sample-order labels explicit. Use it for desktop/tablet/mobile live preview. |
| `checkout_configuration.state` | **Reuse, do not overload** | Continue owning payment setup selection, setup history and legacy branding. Do **not** store large theme drafts/versions inside this 200 KB document; a new versioned theme store is cleaner and keeps payment setup and design concerns separate. |
| `configuration_live.ts` option catalogue/validation | **Reuse** | Reuse `GET /api/configuration` / live option catalogue and active setup selected options to validate theme payment-method order/visibility. Never read provider availability from theme config. |
| `renderPayPage()` server template | **Extend / wrap** | Refactor into a shared token/theme style serializer + themed renderer. Keep old path as fallback for legacy tokens without theme version. No scripts; server-rendered HTML remains CSP-friendly. |
| Signed pay token (`pay_token.ts`, `pay_page.ts`) | **Extend compatibly** | Add optional fields (`themeVersionId`, optional hosted session/order snapshot reference). Keep `v: 1`, existing fields and old-token validation working. Do not put full theme JSON in the token. |
| `hostedCheckoutUrl()` and `makePayPageUrl()` | **Extend** | At new hosted link creation, resolve the merchant’s currently published theme version and attach its immutable theme reference. Existing links keep the version they were created with. |
| Auth `requirePerm`, console `route_actions.ts`, tenant-scoped `query()` | **Reuse** | New theme mutations use existing console session + `provider:manage` (or a deliberately approved new action only if necessary). All database queries include merchant scope. Existing auth APIs/session handling unchanged. |
| `audit.ts` action union | **Extend** | Add theme draft/publish/restore/asset audit actions. |
| `db.ts` / `db.test.ts` inventory | **Extend** | Add new tenant tables to truncation and inventory test in the same migration commit. |

### 2.2 Proposed theme architecture

```text
Console UI (Checkout Studio — Design workspace)
  ├─ GET /api/checkout-themes → draft + published version metadata + versions + options + assets
  ├─ PUT /api/checkout-themes/draft → normalise/validate draft; optimistic version check
  ├─ POST /api/checkout-themes/publish → validate against active setup options; immutable version
  ├─ POST /api/checkout-themes/versions/:n/restore → copy old version into draft (no silent publish)
  ├─ POST /api/checkout-themes/preview → server-rendered preview HTML of draft (auth)
  └─ POST /api/checkout-themes/assets → validated logo/product asset upload
        │
        ▼
Platform services/payments
  ├─ checkout_theme (per-merchant draft + active published pointer)
  ├─ checkout_theme_version (immutable published snapshots)
  ├─ checkout_theme_asset (tenant-scoped bytes + metadata)
  └─ hosted_checkout_session (optional compact snapshot reference for new hosted links)
        │
        ├── existing checkout_configuration: payment options/setup (unchanged)
        ├── existing payment ledger/routing/permissions (unchanged)
        └── public hosted page /pay/:token (server-side renderer + pinned theme/order snapshot)

Shared pure module: theme schema, defaults, templates, normaliser, validator, CSS token generator
```

### 2.3 One schema, two renderers (avoid preview/hosted drift)

A single validated theme document must drive both:

1. **Console preview** (React) — interactive controls update the same normalised draft object and immediately re-render.
2. **Hosted page** (server-rendered HTML/CSS) — receives the published immutable theme snapshot (or legacy fallback) and renders the same CSS variables, spacing scale, layout classes, typography and content blocks.

Recommended implementation: a small shared pure package/contract (for example `contracts/checkout_theme` or a shared package) with:

- TypeScript types and runtime JSON Schema validator;
- `DEFAULT_THEME`, four templates (`minimal`, `modern`, `premium`, `dark`);
- `normalizeTheme(input)` and `validateTheme(input, context)`;
- `themeToCssVars(theme)` and safe class/block selectors;
- shared sample preview data (explicitly labelled sample order, never a real payment).

If workspace packaging is not changed, the same JSON schema/version is duplicated behind one contract test. Do not let the console and hosted page maintain two unrelated theme schemas.

## 3. Missing backend, frontend and database capabilities

### Backend (platform)

- New theme CRUD/draft/publish/version/asset APIs, tenant-scoped, auth permission `provider:manage` (or approved equivalent).
- Theme validation: allowed fields/enums only; lengths; colour hex; URL allowlist; total document size; contrast checks; payment-method keys validated against the merchant’s current active setup and live option catalogue.
- Immutable versioning + transactional publish + optimistic concurrency for draft saves.
- Asset ingestion with magic-byte/content validation, size/dimension caps, SHA-256 dedupe, bytea storage, tenant isolation and public serving metadata.
- Extend public pay-page context endpoint used by BFF (or add `/v1/public/pay-page/theme`-style endpoint) to return the pinned theme/order snapshot for a verified signed token; never return drafts.
- Extend `hostedCheckoutUrl()` / payment-request response path to resolve the merchant’s active published theme version and create a compact hosted session/theme reference.
- Audit events for theme draft save, publish, restore, asset upload/delete.

### Backend (console BFF)

- `/api/checkout-themes*` proxy routes, live-only guard where appropriate; demo implementation local and labelled.
- `/api/checkout-themes/assets` upload route with route-scoped body limit (currently global JSON 256 KB is too small for an image) and validation.
- `/pay-assets/:assetId/:digest` public asset route: only published theme assets for live hosted pages; immutable cache headers; `nosniff`; no SVG; bounded responses.
- Renderer update in `pay_page.ts` to output theme variables/layout/logo/order summary/footer from a pinned theme; keep no `<script>`; update CSP only as needed (`img-src 'self'` and font policy; no external assets).
- Preview endpoint returning draft HTML with sample order (auth-only, no public URL).

### Frontend (console)

- New **Design** workspace in Checkout Studio with exactly requested three-pane editor:
  - Top toolbar: template selector (Minimal/Modern/Premium/Dark), device toggle (Desktop/Tablet/Mobile), Save draft, Publish, status/published version indicator, unsaved changes state.
  - Left panel: Branding, Appearance, Layout, Payment section, Order summary, Footer & trust controls.
  - Centre: live interactive preview with desktop/tablet/mobile frames, immediate updates, error/validation messages, asset preview.
- Draft/publish/version history drawer/panel with View version, Restore to draft, and published version label; no editing of published versions.
- Payment section: display order and appearance of **only** methods in the active setup that are currently live-eligible; UI refuses stale option keys after setup changes; no method enablement here.
- Order summary preview uses explicitly labelled sample order; real hosted page only shows fields supplied in a validated order snapshot.
- Preserve existing setup workspace, performance tabs, provider directory, Change options and UPI routing policy panel (reuse existing components/tests).
- Demo builder: either local demo-only draft with clear `DEMO` labels and no hosted public page (recommended), or live-only; approval needed.

### Database

New tenant-scoped tables (next migration number ~054+; exact number assigned at implementation time):

1. `checkout_theme` — one row per merchant:
   - `merchant_id` PK REFERENCES merchant,
   - `draft` jsonb NOT NULL, `draft_version` integer NOT NULL DEFAULT 1,
   - `published_version_id` text NULL REFERENCES `checkout_theme_version(id)`,
   - `updated_by`, `updated_at`.
2. `checkout_theme_version` — immutable published snapshots:
   - `id` text PK, `merchant_id` NOT NULL, `version_number` integer NOT NULL,
   - `config` jsonb NOT NULL, `schema_version` integer NOT NULL,
   - `template` text NOT NULL, `created_by`, `created_at`, `published_by`, `published_at`,
   - unique `(merchant_id, version_number)`, no update/delete endpoint; only append.
3. `checkout_theme_asset` — tenant-scoped uploaded bytes:
   - `id` text PK, `merchant_id` NOT NULL, `sha256` text NOT NULL, `mime` text NOT NULL,
   - `bytes` bytea NOT NULL, `width` int, `height` int, `byte_size` int NOT NULL,
   - `kind` (`logo` / `product`), `created_by`, `created_at`, `status` (`active` / `unreferenced` perhaps),
   - unique `(merchant_id, sha256, mime)` optional, index on merchant/id.
4. Optional `hosted_checkout_session` — only if needed for order/theme snapshot:
   - `id` text PK (random, unguessable), `merchant_id`, `payment_id`, `theme_version_id`,
   - `order_snapshot` jsonb NULL, `expires_at`, `created_at`,
   - token stores session id/theme version; public endpoint validates signed token and returns only this snapshot.
   - Alternative if order summary scope is deferred: keep order data out of v1 and render amount-only; final decision requested.

Update `truncateAll()` and `db.test.ts` expected tenant-table list. No existing table columns need destructive change. Legacy `checkout_configuration.state.branding` remains readable for old tokens and as migration/fallback source; new theme data lives in new tables.

## 4. Proposed database and API changes (contract draft)

### Platform API (auth required: existing console session/API key; new writes `provider:manage`)

| Method / path | Purpose | Validation / notes |
|---|---|---|
| `GET /v1/checkout-themes/current` | Current draft, published pointer, published version metadata, versions summary, legacy branding seed if no theme yet. | Tenant-scoped; returns source live. |
| `PUT /v1/checkout-themes/draft` | Save normalised theme draft. | Full JSON schema validation; `draft_version` optimistic lock → 409 `draft_conflict`; max e.g. 64 KB; audit. |
| `POST /v1/checkout-themes/publish` | Validate draft against current live catalogue + active setup selected/eligible options; append version; update pointer atomically. | Refuse unavailable/unknown method, hidden-all-methods, invalid colour/contrast/URL/asset; 422 named codes; audit; returns new version. |
| `GET /v1/checkout-themes/versions` | List published version history. | No draft/published secrets; paginated/bounded. |
| `GET /v1/checkout-themes/versions/:id` | Read immutable version. | Tenant-scoped; 404 other merchant. |
| `POST /v1/checkout-themes/versions/:id/restore` | Copy version into draft (recommended; does not silently change live). | Audit; draft optimistic bump; never mutates version row. |
| `POST /v1/checkout-themes/assets` | Store validated image bytes. | JSON base64 or multipart; PNG/JPEG/WebP only; max 512 KB; dimensions max 2000 px; magic bytes; SHA-256; tenant; audit. |
| `GET /v1/public/pay-assets/:assetId/:digest` (public, via BFF) | Serve published-theme asset bytes. | Only if asset referenced by a published version; validate digest; immutable cache; `nosniff`; no SVG. |
| `POST /v1/public/pay-page/context` (or extend existing public inspect) | Return pinned theme/order snapshot for verified signed pay token. | Token signature + expiry; never returns draft or arbitrary merchant data. |
| Existing `/v1/checkout-configuration` | **Unchanged contract** | Payment setup/legacy branding only; theme builder does not alter this API. |

### Console BFF API

- `GET /api/checkout-themes` — current draft + published versions + theme assets + live option catalogue from existing `/api/configuration`.
- `PUT /api/checkout-themes/draft`, `POST /api/checkout-themes/publish`, `POST /api/checkout-themes/versions/:n/restore` — proxy with `provider:manage` route actions; live-only for writes or demo-local labelled path.
- `POST /api/checkout-themes/assets`, `GET /api/checkout-themes/assets/:id` — authenticated upload/read; preview route authenticated.
- `POST /api/checkout-themes/preview` — render draft preview HTML for authenticated console; never public.
- `GET /pay-assets/:assetId/:digest` — public asset route.
- Existing `/api/configuration*` routes remain compatible. `CheckoutStudio.tsx` keeps setup workspace; Design uses new routes.

### Proposed theme document (schemas bounded; no raw CSS/HTML/JS)

```json
{
  "schemaVersion": 1,
  "template": "modern",
  "branding": {
    "logoAssetId": "cta_...",
    "brandName": "Kapi & Co.",
    "primaryColor": "#B45309",
    "secondaryColor": "#0F172A",
    "backgroundColor": "#FFFFFF",
    "surfaceColor": "#F8FAFC",
    "textColor": "#0F172A",
    "headerMessage": "Thanks for shopping with us",
    "footerMessage": "Questions? support@example.com"
  },
  "appearance": {
    "mode": "light",
    "fontFamily": "system",
    "fontScale": "standard",
    "buttonStyle": "solid",
    "buttonRadius": 10,
    "inputStyle": "outline",
    "inputRadius": 8,
    "borderStyle": "solid",
    "borderRadius": 16,
    "spacing": "comfortable"
  },
  "layout": {
    "layout": "summary-right",
    "maxWidth": 1100,
    "contentPosition": "center",
    "responsive": true
  },
  "payment": {
    "methodKeys": ["method:upi"],
    "optionLayout": "list",
    "showDescriptions": true,
    "showLogos": true
  },
  "orderSummary": {
    "showItems": true,
    "showDescriptions": true,
    "showImages": true,
    "showSubtotal": true,
    "showShipping": true,
    "showTax": true,
    "showTotal": true
  },
  "footer": {
    "supportEmail": "support@example.com",
    "supportPhone": "",
    "supportHours": "",
    "termsUrl": "https://example.com/terms",
    "privacyUrl": "https://example.com/privacy",
    "customMessage": "",
    "trustNote": "Secure payment powered by Nelabs"
  }
}
```

Rules:

- Every field has a whitelist, length limit and enum or validated format; unknown fields rejected or stripped with explicit validation errors.
- Colors only `#RRGGBB`; contrast ratio computed for text/background and button text/button background (reject or warn; publish must reject below WCAG AA 4.5:1 for normal text).
- URLs only `https://` (optionally `http://localhost` only in local/dev if required) and never `javascript:`; do not fetch/embed arbitrary merchant scripts.
- No raw CSS, no HTML strings, no JS, no iframes, no external fonts; typography limited to local/system fonts and bundled Nelabs fonts served from same origin.
- `payment.methodKeys` must be a non-empty subset of the active live setup’s selected + currently available option keys, in the order chosen. Theme cannot add a method, change routing binding, call a provider, or bypass permission gates. If the active setup later loses a method, publish/render uses the intersection and surfaces a warning rather than showing an unsupported method.
- Templates are fixed presets (`minimal`, `modern`, `premium`, `dark`) that fill default token values; merchant customisations remain overrides. Template selection itself is versioned.

## 5. Implementation phases, tasks and acceptance criteria

Estimates are person-days for one full-stack engineer, excluding review/soak; see §8. Task IDs are proposed and never reused.

### Phase P1 — Theme contract, schema and database foundation (3–4 d)

| ID | Task | Acceptance criteria |
|---|---|---|
| P1-T01 | Define shared theme schema, types, defaults, templates and normaliser | TypeScript compile; schema validates all templates; unit tests cover unknown keys, limits, colours, URLs, payment keys; contract doc exists. |
| P1-T02 | Add migrations for `checkout_theme`, `checkout_theme_version`, `checkout_theme_asset` (and optional `hosted_checkout_session`) | Fresh and existing local DB migration succeeds; tenant columns `NOT NULL`; unique constraints/indexes; rollback/forward plan reviewed. |
| P1-T03 | Seed/normalise existing legacy branding into theme draft/published fallback | Existing live merchant gets a valid theme from legacy branding or explicit default without changing `checkout_configuration`; old state untouched; test covers merchant with no config. |
| P1-T04 | Update DB truncation/inventory tests and migration docs | `db.test.ts` lists new tables deliberately; all DB tests pass; no lost data path. |

**Gate G1:** schema/contract review approved by owner; migrations tested on a disposable DB; no API/UI change yet.

### Phase P2 — Theme APIs, validation, versioning and assets (4–6 d)

| ID | Task | Acceptance criteria |
|---|---|---|
| P2-T01 | Implement platform theme store (draft, publish, versions, restore) with tenant scoping | Integration tests: draft save, optimistic conflict, publish increments immutable version, restore copies to draft, other merchant gets 404, audit rows written. |
| P2-T02 | Implement publish validation against active live setup/options | Tests: unknown/unavailable method rejected 422; all-methods-hidden rejected; valid UPI-only theme publishes; setup change later does not expose unavailable method. |
| P2-T03 | Implement asset upload/store validation and public serving | Tests: PNG/JPEG/WebP accepted; SVG disguised/HTML rejected; >512 KB rejected 413; bad magic bytes rejected; cross-tenant asset 404; digest mismatch 404; published-only public rule proven. |
| P2-T04 | Add BFF theme proxy routes and `route_actions` guards | Existing auth unchanged; viewer refused 403; owner/admin allowed per existing `provider:manage`; live/demo separation tests; old `/api/configuration` contracts unchanged. |
| P2-T05 | Add preview render endpoint/context contract and API tests | Auth preview returns draft HTML with sample labels; public endpoint only returns pinned token context; no draft leakage. |

**Gate G2:** all theme/asset API tests and route-action tests pass; no hosted page or UI change yet; legacy operations unaffected.

### Phase P3 — Hosted checkout renderer and pinned theme consumption (5–7 d)

| ID | Task | Acceptance criteria |
|---|---|---|
| P3-T01 | Build shared CSS/token generator and CSS-only themed renderer | Renders all four templates and light/dark; mobile CSS; no `<script>`; all merchant strings escaped; snapshot tests. |
| P3-T02 | Extend signed token + hosted session/context for pinned published theme and optional order snapshot | New hosted URL carries theme version/session reference; existing legacy tokens render old page unchanged; token limit respected; tampered/expired tokens refuse; new publish does not change already-issued links. |
| P3-T03 | Add logo/theme assets and footer/trust links to hosted page | Logo uses same-origin `/pay-assets/...`; CSP updated minimally with `img-src 'self'`; terms/privacy links validate; no external assets/scripts; old CSP tests extended. |
| P3-T04 | Add optional order summary renderer (items/images/subtotal/shipping/tax/total) with validated totals | Valid order snapshot renders exact figures; mismatched arithmetic rejected; missing/partial order falls back to amount-only with no invented lines; sample preview clearly labelled; no order data => no fake items. |
| P3-T05 | Payment method section renders configured order/appearance only for live-eligible selected methods | Renders UPI-only live example; hidden/reordered allowed methods respected; unavailable method never rendered; payment execution/status/routing untouched; existing platform payment tests pass. |
| P3-T06 | Browser verification of hosted page across desktop/tablet/mobile | Real live token shows correct theme, logo, layout, links, QR, status/UTR; no horizontal overflow; existing pay page tests + new snapshots pass. |

**Gate G3:** security review of renderer/CSP/assets; hosted page backward compatibility proven with old token; payment creation and UPI flows unchanged.

### Phase P4 — Checkout Studio Design workspace (6–8 d)

| ID | Task | Acceptance criteria |
|---|---|---|
| P4-T01 | Add Design workspace shell to Checkout Studio with three-pane layout and top toolbar | Desktop/tablet/mobile responsive; left controls, centre preview, top toolbar; existing setup workspace reachable via tab/route; existing tests updated without losing features. |
| P4-T02 | Build Branding, Appearance, Layout controls with immediate live preview | Changing each control updates preview immediately without network; validation messages for invalid hex/contrast/URL; device toggle switches desktop/tablet/mobile; accessible labels/tests. |
| P4-T03 | Build Payment section, Order summary and Footer & trust controls | Payment list only shows active setup eligible options; order summary toggles update preview; footer links validated; unsupported settings disabled/validated, never fake options. |
| P4-T04 | Add Save Draft, Publish, dirty-state and version history/restore UI | Save sends validated draft; Publish reflects version in UI; conflict 409 shown clearly; restore loads to draft and requires Publish; published version read-only; unsaved navigation warning. |
| P4-T05 | Add logo upload UI with preview/remove and safe error handling | Upload shows preview, rejects bad type/size with named message, stores asset; draft preview uses it; published page only after publish. |
| P4-T06 | UI + accessibility + regression tests and browser audit | Component tests cover all panels/toolbar; 1440/1024/768/390 overflow 0; keyboard/tabs/aria; full console suite passes; no change to existing setup workspace behaviour. |

**Gate G4:** live browser review by owner: left/centre/top layout, immediate preview, save/draft/publish/restore workflow, no regression to payment setup/performance screens.

### Phase P5 — Order snapshot source and method ordering integration (3–4 d)

| ID | Task | Acceptance criteria |
|---|---|---|
| P5-T01 | Define optional bounded `order` contract for hosted checkout creation (items, descriptions, images, subtotal, shipping, tax, total) and validate arithmetic/URLs/limits | API accepts valid order; malformed totals/types/too many items rejected 422; existing payment requests without order remain valid. |
| P5-T02 | Persist/attach order snapshot to new hosted session/reference and return in signed token context | Hosted page shows order only when snapshot valid; old payments unaffected; no product catalog assumed; tests cover legacy/new path. |
| P5-T03 | Wire payment method display order/appearance to active setup + theme publish validation; update Checkout Studio preview/sample data | Theme references only eligible keys; reordering changes display order in preview/hosted page without modifying routing; unavailable methods omitted with warning; routing/engine tests unchanged. |

**Gate G5:** contract review of order payload and provider-method boundary; live test payment with order snapshot renders correctly and remains unpaid until verified.

### Phase P6 — Hardening, migration rollout, documentation and regression (3–4 d)

| ID | Task | Acceptance criteria |
|---|---|---|
| P6-T01 | Security/abuse tests (XSS, CSS injection, SVG/HTML upload, URL bypass, cross-tenant, draft leakage, CSP) | Negative tests all fail closed with named codes; no script in hosted page; CSP headers asserted; audit trail complete. |
| P6-T02 | Accessibility/contrast + visual browser matrix + responsive audit | Contrast checks pass; keyboard focus; 390/768/1024/1440 zero overflow; screenshots stored under Reports. |
| P6-T03 | Docs/API contract/skill update + operational runbook (asset retention, theme rollback, token compatibility) | Docs list new endpoints, schema version, migration/rollback and support notes; skill reference updated; no secrets in docs. |
| P6-T04 | Full regression + soak verification on live stack | Console and platform full tests pass; existing payment creation/hosted page/status flows pass; migration re-run idempotent; soak watchdog green after deployment. |

**Gate G6:** owner sign-off of acceptance checklist and production readiness; no rollout to production without explicit approval.

## 6. Security, compatibility and regression risks

| Risk | Severity | Mitigation / decision |
|---|---|---|
| CSS/HTML injection through custom text, colours, URLs or templates | High | Strict schema/enums, no raw CSS/HTML/JS, escape all strings, hex/URL validators, contrast check, CSP remains script-free. |
| SVG/HTML upload XSS or oversized/decompression image attacks | High | Accept only PNG/JPEG/WebP; inspect magic bytes and dimensions; cap bytes/dimensions; reject SVG and HTML; store bytea; serve `nosniff`; no server-side image execution. |
| Tenant data leakage via asset/theme/public context | High | Every query/asset/version scoped by merchant; random IDs + digest; public endpoints require valid signed token; drafts never public; cross-tenant tests mandatory. |
| Draft/publish race overwriting edits | Medium | Optimistic `draft_version` check (409 `draft_conflict`); publish transaction; UI asks reload/discard. |
| Old hosted links break because of new theme/fields | High | `v:1` token remains valid; legacy tokens fall back to current page/branding; new fields optional; snapshot tests for old tokens. |
| Publishing affects live links unpredictably | Medium | Pin theme version at link/session creation; new links use newly published version; existing links keep old version. User must approve this semantic. |
| Theme hides all payment methods or references unavailable method | High | Publish validation against active setup + live option catalogue; non-empty intersection; hosted renderer clamps/refuses rather than showing fake methods; payment permissions/routing untouched. |
| Order totals miscomputed or fake product data | High | Server validates arithmetic; renderer only displays supplied snapshot; sample preview labelled; never invent products or shipping/tax; totals shown exactly from validated integers. |
| Route permission expansion / auth regression | Medium | Reuse existing `provider:manage` + route_actions; add negative viewer tests; no auth API/session changes. |
| BFF body limit blocks logo upload or allows DoS | Medium | Route-scoped bounded parser; max 512 KB image; rate limit/size tests; keep global 256 KB for normal JSON. |
| Preview drifts from hosted page | Medium | Shared theme normaliser/CSS generator and snapshot parity tests; preview uses same React token map; server preview endpoint uses same renderer. |
| Database migration/inventory failures | Medium | Additive migrations only; update `truncateAll`/`db.test` in same commit; migration idempotency and existing-data preservation test. |
| Performance/size: theme JSON in every token/URL | Medium | Keep token compact with version/session reference; bounded theme document (e.g. 64 KB); no asset bytes in JSON; paginate versions. |
| Demo/live mixing | High | `isLive(req)` gates live theme APIs; demo theme state separate/local and labelled; no live theme version used in demo or vice versa. |
| External fonts/images privacy/SSRF | Medium | No external fonts/scripts; local/system fonts; logo bytes same-origin; if product images external later, allowlist https merchant domains and never fetch server-side; otherwise asset IDs only. |
| Regression to existing Checkout Studio setup workspace | Medium | Keep existing components/tabs and API contracts; route-action tests; existing tests updated only for intentional layout/tabs changes; preserve 404 console suite. |

## 7. Testing strategy

1. **Pure unit tests** — schema normalise/validate for every field, template defaults, colour/contrast, URL allowlist, text escaping, method-key subset validation, CSS token map, draft/version state machine.
2. **Platform integration tests** — tenant isolation, draft optimistic lock, publish transaction/immutability, restore-to-draft, asset magic/size/digest/public visibility, audit rows, schema inventory/truncate, existing `/v1/checkout-configuration` and payment tests untouched.
3. **BFF/API contract tests** — route_actions permissions (viewer 403, owner/admin allowed), live-only behavior, demo separation, upload limit/error codes, preview endpoint doesn't leak drafts, old endpoints unchanged.
4. **Hosted renderer tests** — HTML snapshots for Minimal/Modern/Premium/Dark × light/dark, desktop/tablet/mobile CSS, legacy token fallback, pinned version after new publish, logo/asset URLs, order-summary arithmetic and escaping, CSP header assertions, explicit no `<script>` and no external asset test.
5. **UI tests** — left/centre/top toolbar, immediate preview updates via input events, template/device buttons, validation/disable rules, save/draft conflict, publish/restore/version read-only state, payment-method restriction, logo upload errors, keyboard/accessibility; update/add tests around preserved setup workspace.
6. **Browser verification (live)** — real owner session path in `vishvasnelabs@gmail.com` workspace; live UPI-only hosted payment link rendered with each template; desktop/tablet/mobile widths; overflow 0; upload logo; publish then create a new link to prove new version used; confirm old link keeps old version; existing Checkout Studio setup controls still work.
7. **Regression / gates** — run full console suite (currently 68 files / 404 tests), full platform suite (baseline recorded before implementation), build/tsc, `verify.sh`, pay_page/payment/UPI suites, migration idempotency, soak watchdog after deployment. No existing data deleted; rollback = keep old renderer/token path and revert migration release only with backup.

## 8. Dependencies, effort and decisions required

### Dependencies

- No new payment provider or credentials needed. No Hyperswitch engine changes. No auth API/session changes.
- Existing `checkout_configuration` API and payment ledger must remain stable; merchant must already have live own-UPI setup for live hosted page (current behavior).
- Asset delivery depends on console public route and CSP update; storage in Postgres bytea avoids new file-service/S3 dependency.
- Order summary depends on merchant supplying an optional order snapshot at hosted link/session creation; without it hosted page shows amount-only, never fabricated line items.
- Owner decisions below are prerequisites for Phases P3/P5.

### Delivery estimate (indicative, one engineer; exclude review/soak calendar)

| Scenario | Assumption | Estimate |
|---|---|---:|
| Optimistic | Schema/API first time, no UI rework, no order image requirement in v1 | 16–20 person-days |
| Expected | Full scope including asset upload, preview, draft/publish/restore, live hosted renderer, responsive UI and tests | **24–30 person-days** |
| Conservative | Order snapshot + product images + browser/a11y fixes + regression/rollout coordination | 32–40 person-days |

Parallelisation: after P1, platform API (P2) and renderer contract (P3) can overlap; P4 UI depends on P2/P3; P5 order contract can start after P1 decision. With two engineers, expected wall-clock ~3–4 weeks; one engineer ~5–6 weeks. Calendar gate/approval waits are separate.

### Decisions requested before implementation

1. **Publishing semantics:** new hosted links/sessions pin the currently published theme version; already-issued links keep their version (recommended). Confirm.
2. **Order data source:** add an optional validated `order` snapshot to hosted checkout creation (recommended) rather than building a product catalog; product images via tenant-uploaded assets or allow-listed HTTPS domains. Confirm v1 scope.
3. **Logo assets:** store PNG/JPEG/WebP in Postgres (`bytea`), max 512 KB, no SVG, served same-origin; confirm no S3/file storage.
4. **Payment section boundary:** theme may only reorder/style/hide methods already selected and live-eligible in the active setup; it cannot enable methods or change routing/permissions. Confirm.
5. **Existing Checkout Studio:** keep the existing payment-setup/performance workspace as a tab under the new Design workspace rather than removing it. Confirm.
6. **Demo builder scope:** builder available in demo with clearly labelled local demo draft and no real hosted page (recommended), or live-only. Confirm.
7. **Approval gate:** implementation starts only after explicit approval of this plan and decisions 1–6. No code/schema/config/service changes until then.
