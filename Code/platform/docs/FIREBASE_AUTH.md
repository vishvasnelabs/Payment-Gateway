# Firebase Authentication — configuration, phase 1

Nelabs remains the source of truth for people, merchants, roles, permissions, sessions and audit.
Firebase is the **identity provider only**: credentials, email verification and password reset. The
browser never holds a Firebase token; the console keeps its existing 12-hour HttpOnly session.

## Phase 1 (this commit)

- `firebase-admin` installed; server-side configuration and **ID-token verification** implemented
  (`src/firebase.ts`): signature + expiry + revocation checked with `verifyIdToken(token, true)`, then the
  user record is read for `disabled` and `emailVerified`.
- Identity Toolkit helpers (sign-up, sign-in, verification mail, password reset) implemented for the next
  phase; none are wired into the login form yet.
- `GET /v1/auth/config` reports the mode and readiness **without any key material**; the console exposes it
  at `GET /api/auth/config` (public — it only says which method the deployment uses).
- `npm run firebase:check` proves the service account reaches the project.
- Migration for `firebase_identity`, `auth_provider`, `signup.firebase_uid` is **not applied yet** — it lands
  with phase 2/3, and production needs your explicit approval plus a backup.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT_FILE` | one of this or the three below | Path to the Admin SDK service-account JSON (outside Git) |
| `FIREBASE_PROJECT_ID` | with inline creds | Project ID (not the display name) |
| `FIREBASE_CLIENT_EMAIL` | with inline creds | Service-account email |
| `FIREBASE_PRIVATE_KEY` | with inline creds | Private key; newlines as `\n` |
| `FIREBASE_WEB_API_KEY` | yes, to sign up/in/send mail | Identity Toolkit key, used **server-side only** |
| `FIREBASE_AUTH_MODE` | yes | `legacy` (default) · `hybrid` (migration) · `firebase` |
| `FIREBASE_CONTINUE_URL` | recommended | Where verification links return (`…/verify`) |

The Web API key is not a secret in Firebase's model, but it never goes to the browser here — all Identity
Toolkit calls are made by the platform.

## Firebase console setup

1. Authentication → Sign-in method → **Email/Password: enabled** (Google Sign-In stays off).
2. Authentication → Settings → **Authorized domains**: add `localhost` and the console's domain.
3. Authentication → Templates: edit the verification and reset emails (sender name, subject, body); for
   production set a custom SMTP/domain — the default sender often lands in spam.
4. Project settings → **Service accounts** → Generate new private key → store it outside the repo.
5. Project settings → General → copy the **Project ID** and **Web API key**.

## Verify the project from the server

```bash
cd services/payments
FIREBASE_SERVICE_ACCOUNT_FILE=/secure/path/service-account.json \
FIREBASE_WEB_API_KEY=… FIREBASE_AUTH_MODE=hybrid \
npm run firebase:check
```

Expected: `Firebase Admin reachable — project <id>` and `users sampled: N`. If the credentials are wrong
or the file is unreadable the command exits non-zero with a named reason.

Also check the capability endpoint: `curl localhost:8091/v1/auth/config` →
`{"mode":"hybrid","passwordLogin":true,"firebase":{"ready":true,…}}`.

## Planned phases (approved plan)

2. Firebase signup + verification gate on onboarding (migration 035).
3. Firebase login issuing the existing Nelabs session.
4. Forgot/reset + revocation of Nelabs sessions and Firebase refresh tokens.
5. Link existing users only when Firebase reports `email_verified` and exactly one local identity matches;
   after linking, local-password login for that account is refused.
6. Sandbox unaffected; regression suites + gates.

## Rollback

- Set `FIREBASE_AUTH_MODE=legacy` and restart: no Firebase route is used; existing password login works as
  before. Linked accounts keep their `password_hash` in the database (never deleted), so recovery is:
  set the mode to `legacy`, then either reset the password locally or re-link later.
- No production migration is applied in phase 1, so rollback is configuration-only.

## Known limitations

- MFA is not implemented.
- Firebase email templates and deliverability are controlled in the Firebase console, not in this repo.
- Team invitations remain separate (email + password handover) until their own link flow is built.

## Phase 2 delivered (local dev only)

- Migration **035** (applied to the local dev database only): `firebase_identity(uid,email)`,
  `console_user.auth_provider`, `signup.firebase_uid`, `signup.pending_token_hash/expires`, and
  `signup.password_hash` now nullable (Firebase holds the credential; no local hash for new users).
- `POST /v1/signup` in `hybrid`/`firebase` mode creates the Firebase user, sends Firebase's verification
  email (continue URL `…/verify?source=firebase`), and stores a **staged signup with no password hash**.
  The one-time pending token lives in an HttpOnly cookie.
- `POST /v1/signup/firebase/confirm` asks the Admin SDK whether that UID is verified. Unverified →
  `409 email_unverified`; verified → the existing onboarding token is issued. Onboarding endpoints were
  already gated on `email_verified`, so an unverified person cannot fill or complete onboarding.
- Completing onboarding creates the merchant + first Owner with `auth_provider='firebase'`,
  `password_hash = NULL`, and an `firebase_identity` row. Audited as before.
- The console's `/verify` page handles both flows: Firebase (`mode=verifyEmail`/`source=firebase` →
  server-confirmed) and the legacy local token.

**Phase 2 gap closed by phase 3:** Firebase signup ended with a Nelabs session, but the login route used to
authenticate local passwords only. Firebase login and existing-user linking are now implemented below.

Verified against the real project `payment-gateway-35319`: real Firebase user created, unverified confirm
refused (409), Admin-verified confirm accepted, business form saved, merchant + Owner created
(`auth_provider=firebase`, no password hash, identity row), tour/checklist shown. Test users were deleted
afterwards; scratch DB only.

## Troubleshooting: "the verification email never arrived"

1. **Is the console live or demo?** A console running in demo/sandbox mode (started without
   `PLATFORM_API_URL`) deliberately sends **no email**; it shows an "Open demo verification link" button.
   Real verification email only comes from the live console
   (port 8787 in this setup — the merchant console on `:8787` backed by the platform on `:8091`), with
   `FIREBASE_AUTH_MODE=hybrid` and Firebase configured. These settings live in the repo `.env`, and the
   soak watchdog sources that file when it restarts the stack so a restart no longer falls back to legacy
   auth with registration disabled.
2. **Does the account exist in Firebase?** `npm run firebase:check` shows the project; operators can list
   users in the Firebase console. If the address is absent, no verification request was ever made — the
   signup did not reach the live platform (wrong instance, rejected input or a failed request).
3. **Check Spam/Promotions.** Firebase's default sender is `noreply@<project-id>.firebaseapp.com`; it is
   frequently filtered. Custom SMTP/domain in Firebase Authentication → Templates improves delivery.
4. **Rate limit.** Firebase answers `TOO_MANY_ATTEMPTS_TRY_LATER` when asked for verification mail/link too
   often. The platform now waits 60 seconds between requests and reports that instead of claiming success.
5. **Generate a link as support** (single-use, treat like the email):
   `npm run firebase:verify-link -- owner@example.com`
   Open it in a browser; Firebase verifies the address, then the console's `/verify` confirms it
   server-side using the pending HttpOnly cookie.
6. If the link is generated but the browser complains, make sure the console domain and `localhost` are in
   Firebase Authentication → Settings → **Authorized domains**, and that `FIREBASE_CONTINUE_URL` points at
   `/verify?source=firebase`.


## Phase 3 delivered (local dev only)

- **Firebase login.** While `FIREBASE_AUTH_MODE` is `hybrid` or `firebase` and Firebase is configured, `POST
  /v1/auth/login` signs the email/password in through Identity Toolkit, verifies the returned ID token with
  the Admin SDK (signature, expiry, revocation), and refuses `disabled` accounts and unverified Firebase
  emails. A verified login issues the existing 12-hour HttpOnly Nelabs session (`via: "firebase"` in audit).
- **Existing-user linking.** The first verified Firebase login for an email that already has Nelabs
  memberships writes `firebase_identity(firebase_uid, email, linked_by='login')` and sets
  `auth_provider='firebase'` on every membership of that email. It never overwrites a different link: an
  existing UID/email mismatch answers `409 identity_conflict`. The local `password_hash` is kept only for
  rollback, never deleted.
- **Old local password disabled after linking.** While Firebase is active, a linked account cannot sign in
  with its local password. Set `FIREBASE_AUTH_MODE=legacy` to roll back; the retained hash then works again.
  In `hybrid`, unlinked local accounts keep working if Firebase is not yet linked or unavailable, so the
  migration is reversible. `firebase` mode has no local fallback.
- **Connect an existing account to Firebase.** `POST /v1/auth/firebase/start-link` (console BFF
  `POST /api/me/firebase/start-link`, UI: Settings -> Access & security -> Firebase sign-in) requires the
  signed-in person's current password, creates their Firebase credential with that password, and asks
  Firebase to send its verification email (continue URL `/login?firebase=verified`). It only audits
  `user.firebase_link_requested`; the link is still written only by a later login once Firebase reports
  `email_verified`. An existing unlinked Firebase account answers `409 firebase_account_exists`.
- **Visibility.** `/v1/whoami`, `/api/auth/me` and Settings carry `authProvider` and `firebaseLinked`. The
  Settings password panel says Firebase manages the password once linked and points to the sign-in page's
  Forgot-password flow (phase 4 below). The login page shows a note when returning from Firebase verification.
- Verified against the real project `payment-gateway-35319` on a throwaway database: a verified Firebase
  login linked an existing local owner and the old local password then returned 401; `start-link` created
  an unverified Firebase user, kept local login working in hybrid, and linked after verification. Test users
  and the scratch database were removed. Automated suites: **665 platform tests / 70 files**, **251 console
  tests / 44 files**.

## Phase 4 delivered (local dev only)

- **Forgot password.** The login page shows **Forgotten your password? Reset it** only when
  `/api/auth/config` reports `passwordResetEnabled` (Firebase mode `hybrid` or `firebase`, configured and
  ready; never in sandbox/legacy). `/forgot-password` posts to the public BFF route
  `POST /api/auth/forgot-password` → platform `POST /v1/auth/forgot-password`.
  - The endpoint validates the address, rate-limits by email (5 requests per 15 minutes), and always
    answers `202` with the same generic message for every valid address — unknown, local-only and linked
    accounts cannot be told apart. Invalid addresses answer `422 invalid_email`; legacy mode answers
    `409 password_reset_unavailable` without calling Firebase.
  - Only an email with a `firebase_identity` row **and** an existing Nelabs membership causes Firebase
    to send its own reset email (`sendPasswordReset`, continue URL `/login?reset=done`). Linked requests
    are audited as `user.password_reset_requested`; local-password accounts keep the owner/admin reset path
    and receive no mail. A Firebase failure is logged by code only and never changes the public answer.
  - The login page shows “Password changed. Sign in with your new password.” when returning with
    `?reset=done`. There is no Nelabs reset form consuming an oobCode; Firebase's action page owns the
    password entry.
- **Session revocation.** Migration `038_firebase_reset_revocation.sql` adds
  `firebase_identity.tokens_valid_after`. The first Firebase login (or first session check) records
  Firebase's `tokensValidAfterTime` baseline; when Firebase later reports a newer value after a password
  reset or explicit token revocation, Nelabs revokes every live `console_session` row for that email
  (`user.password_reset_sessions_revoked`), answers the old session `401 session_expired`, and updates the
  baseline. The first login after a reset also ends older sessions before issuing the new one. Linked
  sessions re-check Firebase at most once per 15 seconds (`firebaseResetCheckMs`); a Firebase Admin read
  failure never locks a session out by itself. Firebase itself invalidates refresh tokens on password
  change.
- **Verified against real project `payment-gateway-35319` on a throwaway database**: linked an existing
  local owner through Firebase login; a linked forgot-password request returned the generic `202` and
  called Firebase (the unknown-address request made no Firebase call and got the identical message);
  changing the test user's password moved `tokensValidAfterTime`, the old session then answered `401` and
  its `console_session` row was revoked, the old password answered `401`, and the new password signed in
  with a working session. Audit rows recorded both `user.password_reset_requested` and
  `user.password_reset_sessions_revoked`. The test Firebase user and scratch database were removed.
  Automated suites: platform **678 tests / 71 files**, console **266 tests / 48 files**; CI gates **8/8**.
- **Not verified live:** actual reset-email inbox delivery (the request was accepted by Firebase, no
  mailbox was opened). Unlinked local accounts still need an owner/admin reset — self-service reset is
  only for Firebase-linked accounts.
- **Rollback:** set `FIREBASE_AUTH_MODE=legacy` and restart; login/reset routes use the legacy path,
  local password hashes remain, and the migration is additive (nullable column). Production migrations
  and deployment remain separately unapproved.

## Phase 4 follow-up — reset for registered local-password accounts and login polish

The original phase-4 endpoint only sent Firebase reset mail for accounts that already had a
`firebase_identity` row, so the live Nelabs owner (a local-password account) received no email.
The follow-up keeps the same rate limit, generic answer, session revocation and linking rules:

- **Forgot password (`POST /v1/auth/forgot-password`).** For any address with a `console_user`
  membership, the platform prepares a Firebase identity if one does not exist (passwordless, unverified)
  and asks Firebase to send its reset email with `continueUrl=/login?reset=done`. Existing Firebase users
  are left untouched; requesting a reset changes no credential. Unknown addresses make no Firebase call
  and receive the identical `202` message.
- **Completing the reset.** Firebase's reset link sets the new password and marks the email verified.
  The next login authenticates through Firebase, links the existing Nelabs identity (`auth_provider =
  'firebase'`, `firebase_identity.linked_by = 'login'`), revokes every older Nelabs session for the
  person, and issues the new session. The old local password is then refused because linked accounts
  only authenticate through Firebase. Rollback remains `FIREBASE_AUTH_MODE=legacy` (the old hash is kept).
- **Login page.** `/login` always shows a prominent **Create an account** link when registration is
  enabled and a clickable **Forgot your password?** link (also after a failed sign-in). The Owner,
  Operator and Viewer sandbox cards now share one card design (Viewer spans the full row below); sandbox
  cards still sign in directly by role, and the shared sandbox password is no longer rendered on the page.
  `/forgot-password` asks for the registered email, shows success/error states and points back to sign in.
- **Verified against real project `payment-gateway-35319` on a throwaway database and throwaway Firebase
  user (both removed afterwards):** local-password login 200 → forgot-password 202 → passwordless Firebase
  user created → Firebase reset link completed (`emailVerified=true`) → new password login 200 via Firebase
  (`authProvider=firebase`, `firebaseLinked=true`) → pre-reset session 401 → old local password 401 →
  new session 200. Audit rows record request/link/revocation. Automated tests cover the same path with a
  fake Firebase; actual Gmail inbox delivery was not opened here (the live reset email is sent by Firebase).

## Verification-link handoff hardening

- The Firebase verification continue URL now embeds the one-time signup capability (`signup=<token>`), so opening the verification link on a different browser/device still resumes onboarding instead of requiring the original pending HttpOnly cookie. The `/verify` page forwards that capability to `/api/signup/firebase/confirm`; the BFF accepts either the HttpOnly cookie or the link capability, and the platform still requires Firebase to report `email_verified` before issuing the onboarding session.
- Resend rotates the pending capability, updates its 24-hour expiry, and builds a fresh Firebase verification link carrying the new capability before queueing the email.
- Link copy now says the link works once, can be opened on any device, and expires automatically rather than promising a fixed 24-hour Firebase expiry.
- Note: the initial signup email is sent by Firebase's own Identity Toolkit mailer. The fallback Nelabs mailer writes to the configured outbox (`MAIL_OUTBOX_DIR`) unless an SMTP transport is added; production branded delivery still needs an SMTP/provider and authorized sender domain.

## MFA and Google sign-in

### Two-factor authentication (TOTP)
- Self-service enrolment is on **Settings → Access & security → Two-factor authentication** for live accounts.
- Enrolment: `POST /v1/me/mfa/start` (BFF `/api/me/mfa/start`) returns a TOTP secret/`otpauth://` URI; the console renders a QR code. `POST /v1/me/mfa/confirm` verifies a 6-digit code and returns **10 single-use recovery codes** once.
- Secrets are encrypted at rest with AES-256-GCM. Set `MFA_ENCRYPTION_KEY` in production; local fallback derives a key from the platform admin/engine key. Recovery codes are stored as SHA-256 hashes; each is consumed once.
- Login: after password/Firebase password verification (or Google sign-in), if MFA is enabled the platform returns `{ mfaRequired: true, challengeToken, methods }` without issuing a console session. The BFF stores the challenge in an HttpOnly `nlabs_mfa` cookie (5 minutes); `POST /api/auth/mfa/verify` verifies TOTP or a recovery code, consumes the challenge and only then issues the existing 12-hour session. Challenges are single-use; 5 failures or 8 factor failures lock the challenge/account window.
- Disable/regenerate: `POST /api/me/mfa/disable` and `/api/me/mfa/recovery-codes` require a current TOTP or recovery code.
- Sandbox accounts keep the fixed demo sign-in and do not use MFA. MFA applies to live accounts across all memberships of the same email.

### Google sign-in (server-side OAuth 2.0 code flow)
- Architecture: browser → `/api/auth/google/start` (BFF) → platform creates Google authorization URL + single-use state (`google_oauth_state`, 10 min) → Google consent → `/api/auth/google/callback` (BFF) → platform exchanges code at `oauth2.googleapis.com/token`, verifies the Google identity through Firebase `accounts:signInWithIdp` + Admin `verifyIdToken`, then issues the normal Nelabs cookie session.
- Required environment variables:
  - `GOOGLE_OAUTH_CLIENT_ID`
  - `GOOGLE_OAUTH_CLIENT_SECRET`
  - `GOOGLE_OAUTH_REDIRECT_URI` (default `PUBLIC_BASE_URL/api/auth/google/callback`)
- Google Cloud / Firebase console setup: enable **Google** provider in Firebase Authentication; configure OAuth consent screen; create a Web OAuth client with redirect URI `http://localhost:8787/api/auth/google/callback` (and production equivalent); add `localhost`/production console domain to authorized origins/redirect URIs.
- Account rules: verified Google email only; existing Nelabs user is linked (`firebase_identity.linked_by='google'`, `auth_provider='firebase'`) and audited (`user.google_linked`), older sessions revoked; conflict with another UID → `google_identity_conflict`; new Google user gets a staged `email_verified` signup and is sent to `/onboarding` to create the workspace (no local password). Suspended/archived/disabled accounts are refused. If MFA is enabled, Google sign-in redirects to the MFA code step (`/login?mfa=1`) before any session is issued.
- Capability endpoint `GET /v1/auth/config` (BFF `/api/auth/config`) reports `google.enabled`, `clientConfigured`, `redirectUri`, `problem` (no secrets). Login/Signup show **Continue with Google** only when `google.enabled` is true.
- Google sign-in is disabled until the three Google env vars are configured; `.env` has commented placeholders.
