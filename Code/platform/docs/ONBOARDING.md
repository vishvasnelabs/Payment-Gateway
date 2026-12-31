# Onboarding and sign-in, end to end

Everything below is implemented and exercised against a throwaway Postgres database; the evidence is in
`Reports/onboarding_flow_2026-12-15/` (29 automated checks) and the console login/forced-change screenshots.

## Who exists, and how they are made

| Person | Created by | Password |
|---|---|---|
| **Platform admin** | `PLATFORM_ADMIN_KEY` environment variable, seeded as an API key (`platform_admin` role). Cannot create payments; can create/suspend merchants. | Not a person who signs in — it is an operator credential. |
| **First owner of a fresh deployment** | `npm run bootstrap:owner` (see `docs/FIRST_OWNER.md`) | Operator supplies it; the owner must replace it at first sign-in. |
| **First owner of a new merchant** | Settings → Merchants → Add a merchant, or `POST /v1/admin/merchants` with `ownerEmail` + `ownerPassword` | Owner supplied by the operator; must be replaced at first sign-in. |
| **Admin / Operator / Viewer / another Owner** | Team → Invite member (owner only for owner/admin) | Inviter sets it; member must replace it at first sign-in. |

There is **no public sign-up**. The login page says so, and no signup route exists.

## First sign-in, and why it stops at the password screen

A password somebody else chose is a way in, not a settled password. `console_user.must_change_password`
is set by bootstrap, invite and reset, and cleared only by `PUT /v1/me/password`. While it is set:

- login returns `mustChangePassword: true`;
- the console shows **Set your own password** and nothing else;
- every other `/api` route answers `403 must_change_password`, so the rule survives a stale tab or a
  direct API call.

Changing the password requires the current one, clears the flag, audits `password.changed`, and the old
password stops working immediately.

## Sign-in mechanics

- `POST /v1/auth/login` with email + password; one message and the same work for unknown email and wrong
  password; throttled after five failures per email in a minute.
- Statuses: an invited person is accepted and their invitation becomes active; a suspended person is
  refused (`account_suspended`); a suspended workspace is refused with `workspace_suspended`; an archived
  workspace with `workspace_archived`.
- A 12-hour session is written to `console_session` and handed to the browser only as an **HttpOnly,
  SameSite=Lax** cookie (Secure when served over TLS). The console BFF checks it on every request.
- Sessions survive an API restart (they are rows). Logout revokes the row, and a switched workspace
  revokes the previous token.
- One person may belong to several merchants. Signing in opens the workspace whose password was used;
  the switcher lists every active membership, and switching issues a token scoped to that merchant's role.

## Roles

Owner / Admin / Operator / Viewer, unchanged. The backend enforces every action independently
(`403 forbidden_role` where applicable); the UI additionally hides or disables what a role cannot use and
refuses restricted pages by URL. An admin cannot reset an owner's password, because a reset is issuing a
credential. Passwords are per membership, so an owner in one merchant cannot change the password another
merchant's login depends on.

## Consistency rules

- Merchant + first owner: if the owner insert fails, the merchant row is removed again. Bootstrap writes
  merchant and owner in one transaction.
- Duplicate first owner: bootstrap refuses once an owner with a password exists; duplicate merchant ids
  return `409`.
- Passwords: scrypt with per-row salt; never returned, never logged, never audited in plaintext.

## Remaining limitations (stated, not hidden)

- **MFA is not in the login flow.** TOTP endpoints (`POST /v1/session`, `/v1/auth/mfa/verify`) and the
  enrolment secret still exist, but nothing prompts for a code.
- **No email delivery**: no self-service reset link; an owner/admin resets the password and hands it over.
- **Login throttling is in memory**: per-email five-per-minute; it resets when the API restarts.
- **Demo mode** has no real multi-tenant database; the console's demo API serves read-only demo data to any
  signed-in user. Live mode is enforced by the platform.
- Sessions are 12-hour absolute with no refresh; there is no "remember me".

## Self-service registration (phase 1, behind `REGISTRATION_ENABLED`)

Off by default; live mode only (the console's demo mode never registers anyone). Enabled when the platform
has `REGISTRATION_ENABLED=true` and the console has the same variable set.

Flow: `/signup` (name, business email, password, Terms) → verification link mailed → `/verify` →
`/onboarding` business form (draft saved server-side) → `POST /v1/signup/complete` creates **merchant +
first Owner in one transaction** → the owner is signed in and lands on `/get-started?welcome=1`: a short
platform tour followed by the go-live checklist.

- A signup is a staged identity in `signup` (migration 034) until business details are complete; the
  merchant and owner are then written atomically, idempotently, and audited (`merchant.created`,
  `user.invited`, `session.started` with `via: self_signup`/`signup`).
- Verification tokens are random, stored as SHA-256 hashes, single-use, 24 h expiry. Resend is throttled
  (60 s). A duplicate signup always answers 202; for an existing account the only mail is "you already
  have an account — sign in".
- Business fields: legal name, display name, type, country, business email, phone, website (optional),
  registered address, city/state/PIN, category, expected volume, GSTIN/PAN (optional now, required for
  activation; format-validated).
- Provider connection and payment activation are deliberately **separate**: nothing in signup creates a
  provider permission. The checklist shows "Setup complete — live payments are not active yet" until a
  Nelabs operator approves activation (`POST /v1/admin/merchants/:id/activation`, platform_admin only;
  owner may only request via `POST /v1/activation/request`).
- Merchant cross-tenant admin routes now also check the caller is `platform_admin` — previously a
  merchant Owner holding `merchant:manage` could reach `/v1/admin/merchants` (found during this work).
- Mail is queued in `mail_outbox`; the current transport is **file** (`MAIL_OUTBOX_DIR`, default
  `.mail-outbox`) with `PUBLIC_BASE_URL` used for links. SMTP/provider transport is the next step once
  credentials exist; endpoints do not change.

Not built yet in this phase: real SMTP delivery; email-link invitations (Team still uses handover
passwords); operator approval queue UI (approval is API-only today); activation approval does not itself
create provider permissions (those still come from a verified provider connection); no CAPTCHA on signup.
