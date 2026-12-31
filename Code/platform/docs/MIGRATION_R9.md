# R9 — Merchant console migration and rollback

Status: **parity proven, retirement not yet authorised.**
The 10-day green soak from the approved plan has not elapsed, so the old surface stays
available and reversible.

---

## 1 · What is being retired

| Surface | Where | Role today |
|---|---|---|
| `services/bff` | `:8788` | The previous merchant gateway. It fronted the vendored Hyperswitch shell, which could not hold a merchant session (see D11). |
| `apps/console` | `:8787` | The merchant console. Screens, BFF and data all live here. |

`apps/console-hs` (the Vendored control centre on `:9000`) is **not** in scope. It stays
as the internal operator tool, unchanged, per D11.

## 2 · Parity evidence

`infra/ci/check_parity.sh` is executable, not prose. For each feature it verifies the
screen route exists, the server endpoint exists, and that endpoint answers a live caller
with a real status (2xx, or a deliberate refusal such as 401/404/422 — never a 5xx).

```
17 checks · parity holds
```

| Feature | Screen | Endpoint | Result |
|---|---|---|---|
| Dashboard | `/` | `GET /api/overview` | ok |
| Transactions | `/payments` | `GET /api/payments` | ok |
| Payment detail | `/payments/:id` | `GET /api/payments/:id` | ok |
| Verify with provider | `/payments/:id` | `POST /api/payments/:id/verify` | ok |
| Submit UTR | `/payments/:id` | `POST /api/payments/:id/utr` | **added in R9** |
| Refunds list | `/refunds` | `GET /api/refunds` | ok |
| Create refund | `/refunds` | `POST /api/refunds` | ok |
| Verification queue | `/verification` | `GET /api/verification` | ok |
| Checkout | `/checkout` | `GET /api/checkout/options` | ok |
| Provider permissions | `/onboarding` | `GET /api/onboarding` | ok |
| Reconciliation | `/reconciliation` | `POST /api/reconciliation` | ok |
| Providers | `/providers` | `GET /api/providers` | ok |
| API keys | `/keys` | `GET /api/keys` | ok |
| Webhooks | `/webhooks` | `GET /api/webhooks` | ok |
| Team | `/team` | — | declared unavailable, not faked |
| Roles | `/team/roles` | — | declared unavailable, not faked |
| Settings | `/settings/merchant` | — | declared unavailable, not faked |

### Gaps found by the check, and fixed

1. **UTR submission was missing** in the new console. Added as
   `POST /api/payments/:id/utr` plus a card on payment detail for pending payments. The
   platform records the reference and states `status_unchanged: true`; the screen repeats
   that, so a merchant cannot read a UTR as a settlement.
2. **`POST /api/refunds` answered 502 for a bad request.** A missing `payment_id` is the
   caller's error; it now returns the platform's 422 with its code. A 502 told the
   merchant the server was broken when it was not.
3. **`POST /api/payments/:id/verify` answered 502 for a missing payment.** Now 404.

### Deliberate differences (not gaps)

- Team / Roles / Settings are **honest unavailable screens**: the platform has no user
  list and no settings API. Showing an empty table would be worse than saying so.
- Analytics and Orchestration decision screens remain declared-unavailable until the
  data exists; they are not part of merchant parity.
- The old surface exposed `/api/_dev/session`, an unauthenticated dev login. It is not
  carried over: the console uses the platform's `X-Api-Key` server-side and never exposes
  a session to the browser.

## 3 · Cutover

Pre-conditions (all must hold):

- [x] `check_parity.sh` exits 0
- [x] console tests green (87), platform tests green (362+)
- [x] all 8 gates green
- [ ] 10 consecutive days of the new console serving real traffic with no P1
- [ ] written approval from the sponsor (retirement is irreversible-ish)

Steps, in order:

1. Point the merchant hostname at `:8787`. Keep `:8788` running and reachable.
2. Announce: "merchant console moved; bookmarks redirect".
3. Add a redirect from the old paths (`/dashboard/*`) to the equivalent new routes. Old
   links are in emails and bookmarks; a 404 there is a support ticket.
4. Watch for 10 days: error rate, 5xx count from the BFF, and any screen the parity check
   does not cover.
5. Only then: stop the `:8788` process, remove it from `up.sh`, delete the service after a
   further backup of its config and audit trail.

## 4 · Rollback

The migration is a routing change, not a data migration. Nothing is rewritten, so
rollback is one step.

| Trigger | Action | Time to recover |
|---|---|---|
| A screen regressed badly | Point the hostname back to `:8788` | < 5 minutes |
| Parity check fails after a deploy | Do not cut over; fix forward | — |
| Data disagreement between consoles | Stop traffic to the new console, compare `GET /api/payments` on both | < 15 minutes |

Rollback holds because:

- **Same database.** Both surfaces read the platform through the same API; no schema
  change accompanies this migration.
- **No data written by the console.** The console creates payments, refunds, permissions
  and UTRs through the platform's own endpoints, under the platform's own validation. The
  old surface wrote nothing else.
- **The old process is untouched.** `services/bff` is not modified or deleted by this
  stage; it keeps running until step 5.
- **Audit trail intact.** Every write is recorded by the platform, not by whichever
  console was in front of it.

## 5 · What is explicitly not done

- The old console is **not deleted**. Deleting it now would remove the rollback path
  before the soak has run.
- No redirect is installed yet; it belongs with the cutover, not before it.
- The operator console (`:9000`) is unchanged and stays upstream-shaped.

## 6 · Approval

| Item | Owner | State |
|---|---|---|
| Parity evidence | Engineering | complete |
| 10-day soak | Engineering | pending |
| Retirement approval | Sponsor | pending |
