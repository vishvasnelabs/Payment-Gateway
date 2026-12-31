# UPI GATEWAY — TECHNICAL ASSESSMENT

**Inspected:** `~/Desktop/UPI_Gateway_2026-12/Code/upi-gateway`, commit `0983140`, 2026-11-24, tag `latest-main`. Built and run locally (PHP 8.3 container, MySQL 8, migrations applied).

## 1. Identity

| Fact | Value | How observed |
|---|---|---|
| Licence | MIT | `LICENSE` |
| Version | v1.1.0 release candidate; no published tag/release | README, `git describe` |
| Stack | Laravel 12.69.2, PHP 8.3, MySQL, Blade + Vite | `composer.json`, runtime |
| Migrations | 24 → 19 tables | `php artisan migrate` |
| Domain models | 8 | `app/Models` |
| Verifiers | 7 implementations | `app/Services/Verifiers` |
| API endpoints | 3 | `routes/api.php` |
| Web routes | 62 | `routes/web.php` |
| Tests | 525 test methods | `grep -rc 'public function test' tests` |
| Tenancy | Single deployment per merchant | Schema inspection |

## 2. What it does well

| Capability | Observation | Value |
|---|---|---|
| Verifier contract | `check(Order): VerificationResult`; "not paid yet" returns `pending()`, never throws | The best idea in the repository — adopt the shape |
| UTR review | Customer submits a UTR; a human decides | Adopt the workflow |
| Account rotation | Multiple UPI accounts per merchant, daily limits | Concept sound; unverified at scale |
| Webhook outbox | Event id + sequence, HMAC with timestamp window | Better than most commercial implementations |
| Audit | `AdminAuditLog`, lease-recovery audit | Confirms our audit design |

## 3. What it does not do

Single-tenant by schema; three API endpoints against sixty-two UI routes (a hosted product, not an API product); PHP/Laravel — a second runtime to hire for and secure; no reconciliation from settlement files; no permission model; one unofficial verifier.

## 4. The unofficial verifier

One implementation scrapes a consumer "Paytm for Business" surface rather than calling a documented API. **VERIFIED:** it exists and executes in our local build. **UNVERIFIED:** that its use is permitted, stable, or correct under load.

**Recommendation — do not ship.** Payment status must come from a documented API or a signed webhook. A scraper that changes shape silently is a duplicate-charge and false-success risk, the two failures this product cannot absorb.

## 5. Capability classification

| Capability | Verdict | Reasoning | Phase |
|---|---|---|---|
| Verifier state contract | **Adapt/port** (pattern) | `pending` as a state is correct; code is PHP-specific | P7 |
| UTR review workflow | **Adapt/port** (pattern) | Evidence-not-proof is the right rule | P7 |
| Webhook signing + sequencing | **Adapt/port** (pattern) | Informs merchant webhook design | P6 |
| Verification lease + attempt cap | **Adapt/port** (pattern) | Prevents duplicate checks | P7 |
| Account rotation and limits | **Reject for v1** | Useful later; not pilot scope | post-v1 |
| Dynamic QR generation | **Reject** | QR must be payee-PSP issued | — |
| Paytm business scraper | **Reject** | Unofficial, unstable, unpermitted | — |
| Laravel application as a service | **Reject** | Second stack, single tenant, duplicate merchant model | — |
| Test suite as code | **Reject as code** | Proves the author's flows; not transferable | — |

## 6. If we did deploy it

Two stacks to patch, monitor and staff; two merchant models to reconcile; an unofficial integration in the money path; a shared-secret surface we did not design. The only argument for deploying is speed on UPI intent and QR — worth roughly three weeks in our own layer (P7), which is cheaper than a permanent second stack.

## 7. Repository risks

| Risk | Impact | Handling |
|---|---|---|
| Unofficial verifier normalised into our system | High | Explicit rejection; test asserting no scraping path exists |
| Attractive features (rotation) pulled forward | Medium | Deferred with a written reason |
| Licence obligations on copied snippets | Low | Patterns only; no code copied; attribution if any is |

## 8. Verdict

**Do not deploy. Use as a design reference for four behaviours, with attribution.** It is a competent single-merchant UPI tool; it is not a multi-tenant payment platform, and its most convenient feature is the one we cannot responsibly use.
