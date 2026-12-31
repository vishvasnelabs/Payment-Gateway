# Self-service signup — phase 1 delivery

Date: 2026-12-15 · commit `1ff8f3c` · screenshots in this folder

## What now works (behind `REGISTRATION_ENABLED`, live mode only)

1. **`/signup`** — full name, business email, password + confirm, Terms/Privacy acceptance. Validated on
   the page and again on the platform (`passwordProblem`: ≥10 chars, no email local part, not repeated).
2. **Verification mail** — queued in `mail_outbox` and written to a local folder (`.eml`) by the file
   transport until an SMTP/provider is configured. Link = `PUBLIC_BASE_URL/verify?token=…`.
3. **`/verify`** — single-use, hashed, 24 h token. Success → onboarding; expired/used → clear message
   with a resend option.
4. **`/onboarding`** — business details (legal/display name, type, country, email, phone, website,
   address, city/state/PIN, category, expected volume, optional GSTIN/PAN). Draft saved server-side;
   reload keeps progress.
5. **Create workspace** — merchant + first Owner + profile + activation row written in one transaction,
   idempotent on refresh/double submit, audited (`merchant.created`, `user.invited`, `session.started`).
   The owner is signed in immediately; the password they chose works for later logins, no forced change.
6. **`/get-started?welcome=1`** — five-step walkthrough (what Nelabs is / how a payment moves / roles /
   provider connection next / go-live checklist), remembered once finished or skipped; then the
   checklist: business profile ✓, team (optional), provider connection (next step), payment activation.
   Banner: **"Setup complete — live payments are not active yet."**
7. **`/api/onboarding/status`** returns real state; **Request payment activation** sets `requested` for
   owner/admin; an operator (`platform_admin`) approves/rejects through
   `POST /v1/admin/merchants/:id/activation` with a reason when rejecting — audited.

## Verified live (scratch Postgres, real console on :8786, platform on :8096)

- signup → "Check your email" (no token in the response)
- `.eml` in the outbox contained the link → opened → verified → business form
- draft saved → workspace created → tour shown ("Welcome to Nelabs") → 5 steps → checklist
  (profile Done, team Optional, provider Next step, activation not requested)
- requested activation → card shows `requested`
- logout → login with chosen password → `/get-started` without the tour
- database: `signup=completed`, `merchant=Meera Textiles`, `merchant_profile=Meera Textiles Private
  Limited / private_limited / Ahmedabad`, `console_user=owner active must_change=false`,
  `payment_activation=requested`, audit events present, outbox `verify_email sent=true`

## Tests

- Console: **251 tests / 44 files** (new: signup form validation + no token echoed; forced changes;
  tour + checklist).
- Platform: **649 tests / 67 files** (new `test/signup.test.ts`: happy path, duplicate neutral handling,
  weak password/terms/disabled registration, expired link, idempotent double submit, activation
  permissions).
- Gates: **8 passed · 0 failed · 0 blocked**.

## Bug found on the way

`/v1/admin/merchants` (list/create/suspend) required only `merchant:manage`, which a merchant Owner
holds for their own workspace — so an owner session could reach the cross-merchant operator API. Those
routes now also require role `platform_admin`; same check on activation approval.

## Not in this phase

- Real SMTP/provider delivery (file transport only; needs your creds — adapter swap, no endpoint change).
- Email-link invitations (Team still sets an initial password and hands it over).
- Operator approval queue UI (API only; the merchant side request button is built).
- Activation approval is a recorded decision; provider permissions still come from a verified provider
  connection separately.
- No CAPTCHA on signup yet (rate limits + neutral responses only).
