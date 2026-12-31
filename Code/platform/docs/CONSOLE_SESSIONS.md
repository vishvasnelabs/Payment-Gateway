# Console access — authentication is currently OFF

Status: **authentication removed on request, 2026-12-10.** This file records what that
means, what still protects what, and how to put it back.

## What the console does now

- Opens directly. No login screen, no session cookie, no `/api/session` route.
- Every `/api/*` route is reachable by anything that can connect to the port.
- The service still binds to **`127.0.0.1`**, so reachability is limited to this machine.
- It still holds one merchant's key (`PLATFORM_API_KEY`) and reads only that merchant's
  data. Tenant isolation in the data is unchanged; the *door* is what is open.

## What is still enforced

| Layer | State |
|---|---|
| Platform API (`:8091`) | Unchanged. Every route still needs a valid `X-Api-Key` and role. |
| Platform actions | Unchanged role matrix; the console's key is the merchant's own. |
| Tenant isolation | Unchanged: the console can only read the tenant its key belongs to. |
| Verification | Unchanged: no provider connected means `409 no_provider`, nothing written. |
| Audit trail | Unchanged: durable, append-only, hash-chained. |
| Console binding | `127.0.0.1` only — do not expose this port or publish it through a tunnel. |

## The risk, stated plainly

Anyone with access to this machine — or to anything that forwards to `localhost:8787` — can
read the merchant's payments and can **issue refunds, create API keys and record provider
permissions** through the console's API. That is acceptable only while this is a local
review surface. Do not put it behind a shared hostname or a reverse proxy in this state.

## Restoring authentication

The implementation is in git, not lost:

- Commit `47c5386` — the full P0-1 work: `server/auth.ts`, session routes, the `/api` gate,
  the login screen, sign-out, and the 401 escalation in `src/api.ts`.
- Commit `1a48687` — the session-revocation limitation that shipped with it: sessions are
  stateless, so revoking one key does not end its sessions.

To restore, revert that range (or copy the files back) and set `SESSION_SECRET` and
`PLATFORM_TENANT`. The platform side needs nothing: `GET /v1/whoami` is still there and still
answers tenant + role for a key.
