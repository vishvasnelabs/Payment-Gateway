# Nelabs console

Desktop-first merchant dashboard for the Nelabs payment platform. Stage 8.2.

## Run it

**The app** — one process, one port, built bundle:

```bash
cd apps/console
npm install          # first time only
npm run app
```

Open **http://localhost:8787** in Zen Browser.

**While editing** — two processes, hot reload:

```bash
npm run dev          # http://localhost:5273
```

### Zen Browser

Zen is a Firefox fork, so the app is verified in Gecko, not Chromium:
`node scripts/gecko-smoke.mjs` drives Firefox through every screen and fails on
console errors or horizontal overflow. Last run: 4 screens, 0 errors, no overflow
at 1440px or 820px.

To make it feel like an application rather than a page, add
`http://localhost:8787` to Zen's **Essentials** (the sidebar) — it stays pinned as
an always-available app tab. If your Zen build offers an install/app option for
the site, that works too; nothing in the app needs a packaged runtime, so there is
no Electron or Tauri shell to maintain.

No login is required in demo mode. The console is a local operator tool; tenant
authentication for the console itself arrives with the deployment work in P11.

## Demo mode vs live mode

| | |
|---|---|
| **Demo** (default) | No credentials needed. Figures are generated locally from the seeded fixture set. Every screen carries a **DEMO** badge and a banner saying the data is not real. |
| **Live** | Set `PLATFORM_API_URL` and `PLATFORM_API_KEY` before `npm run dev`. Every read then goes to the platform API and the badge reads **LIVE**. |

```bash
PLATFORM_API_URL=http://localhost:8080 \
PLATFORM_API_KEY=<merchant API key> \
PLATFORM_TENANT=tnt_demo \
npm run dev
```

Live mode uses `GET /v1/payments` and `GET /v1/payments/:id` from the frozen
contract. Refunds and verification call `POST /v1/refunds` and
`POST /v1/payments/:id/verify` — both need an engine, so in demo mode they refuse
with an explanation rather than pretending.

### The API key never reaches the browser

The platform API is key-authenticated. An API key in a bundle is an API key
published to every user, so the browser talks to the BFF on `:8787`, and the BFF
holds the credential. Nothing that leaves the BFF contains it.

```
browser (:5273)  ──/api/*──▶  BFF (:8787)  ──X-Api-Key──▶  platform (:8080)
```

## What is built

| Screen | Route | State |
|---|---|---|
| Overview | `/` | Volume, transactions, succeeded, failed, pending, success rate — every tile drills to a filtered list; refund summary; daily volume chart; provider performance; recent payments |
| Payments | `/payments` | Search, status/provider/method filters, date range, sort, pagination, drill to detail |
| Payment detail | `/payments/:id` | Summary, payment information, routing decision, lifecycle timeline, verification history, refunds |

Every screen implements **all five states** — empty, loading, error, partial, full
— against the contract in `apps/ui/src/states.ts`. Two rules are enforced by
tests, not review:

- a loading screen never renders a zero (a zero is read as fact);
- a failed request never renders as an empty table ("no payments" is a claim).

### Not built yet

Refunds, Providers, API keys, Webhooks and Team are routed and say plainly that
they are not built, rather than showing an empty table that implies "nothing here".

Team has a real blocker: the platform has `POST /v1/users` but **no list
endpoint**, so a team screen cannot show who exists without a contract change.

## Tests

```bash
npm test          # 18 tests: five states per screen, drill-down, verify refusal
```

Tests stub `fetch`; they never touch the network.

## Notes for the next slice

- Paging and filtering happen in the BFF over the list endpoint. The frozen
  contract has no server-side paging; when it gains one, this moves and the
  console gets simpler.
- The lifecycle timeline is built from fields the payment record actually holds.
  It is not an event log; the audit endpoint is, and wiring it in is part of the
  detail-screen follow-up.

## Surfaces (D9)

This console is the **desktop-first web** surface: reconciliation, provider
comparison and routing decisions are desk work on wide tables.

Two further surfaces are specified and not yet built:

- **Phone-sized payments + verification** — for the SMB owner checking a payment
  from a phone. Two screens, not a mobile port of the whole console. This is the
  gap D9 accepts and closes cheaply.
- **Checkout** (`apps/checkout`, P8 8.3) — a separate mobile-web app. It must stay
  separate: UPI Intent hands off to GPay/PhonePe on the same device, and the
  audience, device and threat model all differ from this console.

No native app, no Electron/Tauri wrapper. See `docs/DECISIONS.md` · D9 for the
reasoning, the accepted consequences and the triggers that would overturn it.
