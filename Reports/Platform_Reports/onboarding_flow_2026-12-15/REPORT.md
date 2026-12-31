# Nelabs onboarding & sign-in — audit and delivery

Date: 2026-12-15 · commit: `HEAD` (see `git log -1`) · evidence: this folder

## What the spec asked vs what existed

| Requirement | Before | Now |
|---|---|---|
| First owner on a fresh deployment | No way in at all: no bootstrap, no console user | `npm run bootstrap:owner` creates merchant + owner atomically, validates, audits, refuses a second run |
| Merchant + first owner creation | Merchant could be created with an owner that had no password (unusable) | Owner email requires a first password; failure removes the merchant again; owner can sign in immediately |
| Login | Worked | Same, plus: suspended vs archived workspace answered separately; every sign-in lists all memberships |
| First-login password lifecycle | Initial passwords worked forever; no change requirement | `must_change_password` set by bootstrap/invite/reset; console shows only "Set your own password"; all other `/api` routes 403 until changed |
| Password reset permissions | An admin could reset an **owner's** password (credential escalation) | Only an owner can reset an owner; reset audited (`user.password_reset`) |
| Multiple workspaces | List only showed `active` rows; an invited second membership never appeared | A successful sign-in accepts every invitation in active workspaces; switching issues a new token and revokes the old one |
| Password scope | Same email could have different passwords per membership but login checked one arbitrary row | Login verifies against the membership whose password was used; passwords and resets are per membership (no cross-tenant password change) |
| Cookies/CSRF | HttpOnly, SameSite=Lax; no Secure, no origin check | `Secure` added when served over TLS; state-changing requests from another Origin are refused |
| Bootstrap atomicity | Merchant and owner inserted separately | Merchant + owner in one transaction |
| Documentation | None | `docs/FIRST_OWNER.md`, `docs/ONBOARDING.md` |
| MFA | Endpoints exist, not in the login flow | Unchanged; documented as incomplete |

## Automated end-to-end run (throwaway Postgres)

`e2e_platform.py` — **29/29 checks passed** (`e2e_results.json`):

1. Bootstrap owner signs in · handover password flagged · whoami agrees · owner sets own password · old one rejected · new one accepted.
2. Admin creates merchant + first owner · owner-without-password refused · duplicate merchant id refused · first owner signs in immediately and is flagged for change.
3–5. Invites Admin, Operator, Viewer; each signs in with their own role and is flagged; changes password.
6. Viewer refund 403 · viewer member list 403 · operator invite 403.
7. Merchant suspended → sign-in refused with `workspace_suspended`.
8. Logout revokes; old token 401.
9. Same person in two workspaces → both listed → switch returns `tnt_nova_ws` token → previous token 401.
10. Unknown API key 401.
11. Duplicate bootstrap refused.
12. API restart → existing session still valid (200).

Also verified: `must_change_password` blocks `/api/payments` with 403 until the password is replaced, then 200 (console BFF, demo).

## Tests and gates

- Console: **248 passed / 43 files** (new: forced password screen, operator/viewer guards, invite-with-password).
- Payments: **644 passed / 66 files** (new: handover-password lifecycle, admin-reset-owner refusal, suspended workspace message, first-owner password rules).
- `infra/ci/run_all.sh`: **8 passed · 0 failed · 0 blocked**.

## Screenshots

- `login_success_owner.png` — successful sign-in (desktop 1440×900)
- `login_failed.png` — wrong password, generic message
- `first_login_must_change.png` — invited member's first sign-in lands on "Set your own password"
- `after_first_password_change.png` — same session continues into the console
- `login_mobile_390.png` — mobile 390×844, no horizontal overflow
- earlier role screenshots in `../role_differences_2026-12-15/` and `../role_access_review_2026-12-15/`

## Limitations (unchanged, documented)

- MFA is not part of the login flow (TOTP infrastructure preserved).
- No email delivery: no self-service reset link; owner/admin resets and hands over.
- Login throttling is in-memory, per email, resets on API restart.
- Demo mode has no real tenant database; its read-only API is open to any signed-in user (live is enforced by the platform).
- 12-hour absolute sessions, no refresh/remember-me.
- Migration `033_must_change_password.sql` was applied to the **local development** database only; production
  still needs a backup and explicit approval before it runs.
