# Provider credentials — merchant-owned, verified by the provider

**Status:** implemented 2026-12-10. Sandbox and live both supported; a test key can never
open live payments.

## The problem this replaces

The permission registry used to demand evidence a human typed: a terms version and a
reference number. That is only as trustworthy as the typing, and it created friction —
chasing clauses and ticket ids before a single test payment could run.

A merchant-owned credential is stronger evidence, because the provider itself answers.

## How it works

1. Merchant enters their own keys on **Provider permissions → Connect your provider account**.
2. `POST /api/providers/verify-credentials` → platform `POST /v1/providers/:provider/verify-credentials`.
3. The platform calls the provider (Razorpay) with those keys — a **read** of one payment,
   never a charge — and learns three things: do the keys work, which environment, which account.
4. On success the platform writes `provider_verification` and creates the `create` permission
   for the chosen method, with `evidence_kind: provider_verification` and mode `test` or `live`.
5. Checkout opens for that mode only.

Nothing is typed, so nothing can be invented. If the provider cannot confirm, no permission
exists and checkout stays closed.

## What is stored

| Data | Where |
|---|---|
| Secret | **nowhere**. Forwarded to the provider call, then discarded. Never logged, never returned. |
| Key fingerprint | `provider_verification.account_ref` — SHA-256 of the key id, first 12 chars |
| Mode, account ref, verified_at | `provider_verification` (one row per merchant + provider + mode) |

## Environment separation

| Key prefix | Mode | Effect |
|---|---|---|
| `rzp_test_…` | `test` | permission `mode: test` — checkout allowed in test mode only |
| `rzp_live_…` | `live` | permission `mode: live` — checkout allowed for real money |
| anything else | rejected | `malformed_credentials` — environment cannot be guessed |

`PermissionGate.isPermitted(..., mode)` refuses a test permission for a live charge and
does not require a live permission to run a sandbox one.

## Failure behaviour (verified against the live provider API)

| Case | Response | Effect |
|---|---|---|
| Provider rejects keys | `422 invalid_credentials` | any earlier verification for that mode is **deleted** |
| Provider unreachable | `503 unreachable` | no verification, no permission — never "assume ok" |
| Malformed key id | `422 malformed_credentials` | refused before any network call |
| Provider unsupported here | `422 unsupported_provider` | only `razorpay` has a direct verifier today |

Live proof, 2026-12-10: bogus `rzp_test_…` keys returned `422 Razorpay rejected these keys`;
`provider_verification` stayed at 0 rows; the secret string did not appear in any log.

## Gate against self-declared evidence

`POST /v1/permissions` with `evidence_kind: provider_verification` is **rejected**
(`422 verification_required`) unless a matching verified row exists. A caller cannot claim
provider verification; only a real provider response can create it.

## Tests

`services/payments/test/provider_verify.test.ts` — 8 tests: rejection, test-vs-live mode,
malformed key, unreachable provider, unsupported provider, test permission cannot authorise
live money, and no evidence means no permission.
