# UPI GATEWAY — TECHNICAL ASSESSMENT

**Inspected:** `~/Desktop/UPI_Gateway_2026-12/Code/upi-gateway` at commit `0983140`, 2026-11-24, tag `latest-main` · **Document version:** 1.0 · 2026-12-03
Built and run locally during research (PHP 8.3 container, MySQL 8, migrations applied).

## 1. Identity and health

| Fact | Value | Source |
|---|---|---|
| Licence | MIT | `LICENSE` |
| Version | v1.1.0 release candidate; no published Git tag/release | README, `git describe` |
| Last commit | `0983140`, 2026-11-24 | `git log -1` |
| Stack | Laravel 12.69.2, PHP 8.3, MySQL, Blade + Vite | `composer.json`, runtime |
| Size | 24 migrations → 19 tables | `php artisan migrate` output |
| Domain models | 8 (`Order`, `PaymentAccount`, `User`, `WebhookLog`, `WebhookOutbox`, `VerificationNode`, `AdminAuditLog`, `VerificationLeaseRecoveryAudit`) | `app/Models` |
| Services | 9, including 7 verifier implementations | `app/Services` |
| API surface | 3 API endpoints (`POST /orders`, `GET /orders/{id}`, `GET /accounts`) | `routes/api.php` |
| UI surface | 62 web routes (checkout, merchant, admin) | `routes/web.php` |
| Tests | 525 test methods, heavy feature coverage | `grep -rc 'public function test' tests` |
| Tenancy | Single deployment per merchant; no tenant isolation layer | Schema inspection |

## 2. What it does well

| Capability | Observation | Value to us |
|---|---|---|
| Verifier contract | `check(Order): VerificationResult`; "not paid yet" returns `pending()`, never throws | **The single best idea in the repository.** Adopt the shape |
| UTR review queue | Customer submits UTR as evidence; a human decides | Adopt the workflow, not the code |
| Account rotation | Multiple UPI accounts per merchant with daily limits and rotation modes | Concept is sound; unverified at scale |
| Webhook outbox | Event id plus sequence, HMAC signature with timestamp window | Better than most commercial implementations |
| Audit trail | `AdminAuditLog` plus a lease-recovery audit table | Confirms the pattern we planned |

## 3. What it does not do

| Gap | Consequence for us |
|---|---|
| Single-tenant by design | Cannot be our merchant platform without a rewrite |
| Three API endpoints vs 62 UI routes | It is a hosted product, not an API product |
| PHP/Laravel stack | A second runtime to operate, secure and hire for |
| No reconciliation from settlement files | Money truth is out of scope in that codebase |
| No provider permission model | Its commercial model assumes direct merchant use of their own accounts |
| Unofficial verifier | See below |

## 4. The unofficial verification problem

One verifier scrapes a consumer "Paytm for Business" surface rather than calling a documented API. It is reported as working by the author, and it appeared functional in our local build. **VERIFIED:** it exists and executes. **UNVERIFIED:** that its use is permitted, stable, or correct under load.

**RECOMMENDATION — do not ship it.** Verification of payment status must come from a documented provider API or a signed webhook. A scraper that silently changes shape is a duplicate-charge and false-success risk, which is the one failure this product cannot afford.

## 5. Reusability verdict, capability by capability

| Capability | Verdict | Rationale |
|---|---|---|
| Verifier state contract (`pending` is a state) | **Adopt as a pattern** | Directly shapes our UPI ops module |
| UTR review workflow | **Adopt as a pattern** | Evidence-not-proof is the correct rule |
| Webhook signing and sequencing | **Adopt as a pattern** | Informs our merchant webhook design |
| Account rotation and daily limits | **Adapt, later** | Useful for merchants with multiple VPAs; not v1 |
| Dynamic QR generation | **Reject as code** | QR must be payee-PSP issued; we must not issue |
| Paytm business scraper | **Reject** | Unofficial, unstable, unpermitted |
| Laravel application as a service | **Reject** | Second stack, single-tenant, duplicate merchant model |
| Tests as a suite | **Reject as code, respect as evidence** | They prove the author's flows work; they are not our tests |

## 6. If we did deploy it

For completeness, the case against: two stacks to patch and monitor, two merchant models to reconcile, a PHP runtime added to a small team, an unofficial integration in the money path, and a shared-secret surface we did not design. The only argument for it is speed on UPI intent and QR, and that work is roughly three weeks in our own layer (P7) — cheaper than a permanent second stack.

## 7. Verdict

**Do not deploy. Use as a design reference for four behaviours, with attribution.** It is a competent single-merchant UPI tool; it is not a multi-tenant payment platform, and its most convenient feature is the one we cannot responsibly use.
