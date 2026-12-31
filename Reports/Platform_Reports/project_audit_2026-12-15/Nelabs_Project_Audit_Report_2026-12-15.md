# Nelabs Payment Orchestration Platform — Project Audit Report

This report records the state of the Nelabs platform as observed on 15 December 2026. It separates what was demonstrated with evidence from what remains open or unverified. It is an internal engineering audit, not a certification, and it carries no reviewer signature.

## 1. Executive summary

The project has a substantial, working local implementation: a merchant-owned React console, a TypeScript platform service that owns identity, tenancy, roles, permissions and verification policy, a pinned Hyperswitch engine for payment execution, an append-only audit trail, and a broad regression suite. The platform remains fund-neutral: it does not hold or settle merchant funds, outbound disbursement has been removed, and Hyperswitch branding is absent from the merchant console.

The project is **not yet ready for production go-live**. The remaining blockers are specific and identifiable rather than architectural:

- Firebase authentication is only half wired: registration (phase 2) works, but Firebase login, existing-user linking and password reset (phases 3 to 5) are not implemented. A Firebase-registered owner cannot sign back in after logout.
- Transactional email uses a local file outbox. No SMTP or email-provider transport is configured, and Firebase's default verification email has not been confirmed to reach a real Gmail inbox in this environment.
- The real provider path is unexercised: no provider permission with real evidence has been granted, and no end-to-end payment through a connected provider has been verified with live or test merchant credentials.
- Payment activation is recorded but does not gate payment creation in code. The operator approval dashboard is postponed, so an approval workflow is not yet enforced by the platform.
- No production deployment, production migration run or production backup has been evidenced. Recently added migrations exist only on local scratch databases.

### Scorecard

| Area | Verdict | Basis |
|---|---|---|
| Architecture and tenant isolation | Strong | Server-side tenant scoping from credentials; nine cross-tenant isolation tests; platform owns memberships and policy |
| Authentication and sessions | Partial | Local password login, scrypt hashes, throttling, 12-hour HttpOnly cookies and revocation work; Firebase phases 3 to 5 are pending |
| Roles and permissions | Strong for local scope | Server-side action matrix (31 allowed actions); default-deny route map; owner/admin/operator/viewer differences verified in browser |
| Registration and onboarding | Working locally, delivery gap | Signup, verification gate, business onboarding, first-owner workspace, tour and checklist verified; email delivery not proven |
| Merchant and workspace administration | Strong | Bootstrap first owner, create merchant with owner, suspend/archive, workspace switcher, 29/29 end-to-end checks |
| Payments, refunds and verification | Strong locally, unverified with providers | Engine integration, hostile suites, idempotency, manual review never settles; no live provider transaction in this window |
| Provider connections and UPI | Partial | Connection wizard, capability refusal and PayU sandbox connect work; real credential verification and verifier adapters are unexercised |
| Reconciliation and cost | Working, evidence-limited | CSV reconciliation with human-approved proposals; declared-rate cost estimates labelled; no measured fees |
| Audit, security and privacy | Good foundation, open items | Append-only hash-chained audit, suspend moves keys, no PAN/CVV storage, fund neutrality gate; MFA, CAPTCHA and production secret operations incomplete |
| Operations and documentation | Needs work | Email transport is a file outbox; production deployment/migrations unproven; README and capability map are stale |

### Recommendation

Do not authorise production cutover yet. Close the five P0 items in Section 7 first: Firebase login/linking/reset, a real email transport with delivery proof, real provider certification with permission evidence, a production migration and backup plan, and an explicit decision on whether activation must be enforced in code before live payments. Then rerun the full regression suite and gates and record a signed go-live decision.

## 2. Scope, basis and method

### What was reviewed

The audit reviewed the repository `Code/platform` on branch `master` at commit `5e71bd9`, with a clean working tree. At that point the repository recorded 190 commits, 36 SQL migrations and 113 test files. Reviewed artefacts included the console application, the platform service, database migrations, the frozen OpenAPI contract, CI gates, runbook, milestone records, capability maps, backlog, decisions and the session reports produced on 15 December 2026.

Verification methods used were source inspection, documentation cross-checks, execution of the automated suites and CI gates, end-to-end API checks against a scratch PostgreSQL database, browser-driven checks of the console, and a real but isolated Firebase smoke test using test users that were deleted afterwards.

### What was not assessed

- No third-party penetration test, dependency vulnerability scan or cloud infrastructure review was performed.
- No production environment, production database or production secret store was inspected; no production migration was applied.
- No real money movement was tested, and no live or test merchant credentials were used for a successful provider payment in this audit window.
- No formal load, soak or disaster-recovery exercise was rerun during this report; prior records exist in the repository but were treated as historical, not re-measured.
- Accessibility was assessed through responsive screenshots and DOM checks only, not a full WCAG audit.

### Confidence convention

Statements marked **Confirmed** are backed by code inspection, executed tests, browser observations or database queries recorded during the audit window. Statements marked **Not verified** are real gaps or external dependencies that the repository cannot prove on its own. Historical milestone claims are identified as records rather than re-tested facts where the audit did not rerun them.

## 3. System architecture and control boundaries

Nelabs is structured as a merchant-side orchestration layer in front of a pinned Hyperswitch engine. The platform owns merchant identity, memberships, role permissions, sessions, permission evidence, verification policy and the merchant-facing audit trail. The engine remains responsible for payment execution, routing primitives, refunds and connector configuration; its version is pinned at `2026.11.11.1-hotfix12` and was not modified for console work.

| Component | Role in the platform | Audit observation |
|---|---|---|
| `apps/console` | Nelabs-branded merchant and operator React console | Responsive login, role-aware navigation, signup, onboarding, settings, operations screens |
| `apps/console-hs` | Vendored Hyperswitch control centre on port 9000 as operator reference and rollback surface | Cutover was not executed and no retirement script was run |
| `services/payments` | Platform API and policy service | Owns auth, sessions, tenancy, roles, provider permission gate, verification, UTR, audit and signup |
| Pinned Hyperswitch engine | Payment execution, refunds, connectors, routing primitives | Engine code untouched; pin respected; staging rehearsal previously recorded |
| PostgreSQL | Durable platform store | 36 migrations; local/scratch instances used for verification; production state not evidenced |
| Redis, Tempo | Supporting stack configuration | Preserved; not independently audited in this pass |
| `contracts/openapi.yaml` | Frozen API contract and documentation source | API docs page renders directly from the contract; contract tests guard drift |
| CI gates (`infra/ci/run_all.sh`) | Automated quality and invariant checks | Eight of eight gates passed at the baseline commit |

### Fund neutrality and boundaries

The platform does not receive, hold or settle merchant funds. The disbursement processors category was removed and the old route refuses rather than rendering an empty page. A fund-neutrality check is enforced as a CI gate. No raw card PAN or CVV is stored by the Nelabs platform. Payment processing logic, routing engine code, security rules and existing APIs were to remain untouched during recent console work; no contrary change was found in the audited commits.

## 4. What is implemented and verified

### 4.1 Identity, authentication and sessions

**Confirmed:** Local email and password sign-in exists on Nelabs identity. Passwords are stored as scrypt hashes with per-row salts and verified in constant time. Unknown email and wrong password return the same generic error, with a dummy hash verification to equalise cost. Login is throttled to five failures per minute and then returns 429. Suspended people receive 403 `account_suspended`; closed workspaces receive 403 `no_active_workspace`. A first successful sign-in activates invited memberships, including memberships in other active workspaces for the same email. Where a person has different passwords per workspace, login selects the membership whose hash verifies.

Sessions are 12-hour HttpOnly cookies. Session tokens are never stored in browser local storage. Console sessions are recorded server-side in `console_session` and support listing, revocation and workspace switching; switching revokes the old session and issues a new scoped one. Password change requires the current password, is available for the signed-in person's own membership, and old passwords stop working after a successful change. Admin password resets are permission-guarded and audited; an admin cannot create or remove an owner.

**Partial:** Firebase integration is complete only through phase 2. Real Firebase signup creates the Firebase user, sends the verification gate (or requests it), refuses onboarding until Firebase confirms `emailVerified`, and creates the owner with `auth_provider=firebase` and no local password hash. Real Firebase signup and verification-gated onboarding were exercised against project `payment-gateway-35319`; test users were deleted afterwards.

**Open:** Login still verifies local passwords only. Phases 3, 4 and 5 remain pending: Firebase login issuing the existing Nelabs session, forgot/reset with session revocation, and existing-user linking only after Firebase reports verified email with exactly one local identity, followed by refusal of the old local password for linked accounts. Until those land, a Firebase-created owner cannot sign back in after logout. MFA is not implemented.

### 4.2 Roles and permissions

Roles are server-enforced and permission-driven, not cosmetic. The authorisation matrix test confirms 31 allowed actions across five roles: owner 12, admin 11, operator 4, viewer 1 and platform_admin 3. Owner and admin receive distinct management scopes; an admin can operate keys, team and settings but cannot create or remove an owner. Operator and viewer access was narrowed during this work: viewer has read-only payment access and loses Take a payment, Keys, Team and Settings from navigation; operator retains operational actions without administrative ones.

The console BFF uses a default-deny route-to-action map: an undeclared mutation is refused for every role, and a viewer attempting a refund receives 403 `needs refund:create`. Signed-in viewers see an amber read-only notice stating that nothing can be created or changed. Role guards were verified in a live browser for owner, invited admin and viewer, and backend tests cover the action matrix. The backend viewer permission remains in RBAC rather than being removed.

### 4.3 Merchant registration, onboarding and first owner

**Confirmed:** Public registration is gated by `REGISTRATION_ENABLED`. The login page exposes a visible "New here? Create an account" link to `/signup`. Signup accepts full name, business email, password and terms acceptance; the sandbox console uses an in-memory demo flow with no email and now labels the result "Sandbox signup — no email sent" to avoid implying that mail was sent.

The legacy local signup path supports single-use expiring verification tokens through a file mail outbox. The Firebase mode creates a Firebase identity, stores a staged signup with no local password, sends or requests Firebase verification, and confirms verification server-side with the Admin SDK. Unverified confirmation returns 409 `email_unverified`; onboarding is refused until verified. Completion creates the merchant workspace, the Owner membership and the identity link in one operation, records audit events, then opens a guided tour and a go-live checklist. The checklist explicitly states that live payments are not active yet and requires Nelabs approval; its states move from not requested to requested when the owner requests activation.

A fresh deployment's first owner is created by `npm run bootstrap:owner`. The script validates input, requires a password that passes the password rules, hashes it, refuses if an owner with a password already exists, reuses the oldest active merchant or creates one, and audits the operation as actor `bootstrap`. The Add-a-merchant flow can also create a merchant with its first owner and password. An end-to-end harness recorded 29 of 29 checks passing across bootstrap, password change, merchant creation, invitations across roles, viewer and operator refusals, suspension, session revocation and multi-workspace switching.

**Not verified or incomplete:** The production email transport, real Gmail delivery confirmation, bot mitigation/CAPTCHA on public signup, and email-link invitations for team members. Team invitations currently use a one-time temporary password shown to the inviter and a forced password change at first login. Firebase login after logout is pending phase 3.

### 4.4 Merchant administration and workspace switching

Merchant administration is exposed through a platform-admin surface and the console's merchant settings page. Authorised platform operators can list, create, suspend, reactivate and archive merchants; the console allows adding a merchant with first-owner details. Suspension moves the merchant's API keys to `suspended`, which is the mechanism that stops access; a suspended merchant cannot be issued a new key. Archiving revokes keys and preserves history. Workspace membership is per-person per-workspace; the switcher lists only workspaces the person belongs to, and switching is server-authorised. A suspended workspace ends existing sessions in it. Verification covered suspension, 403 `workspace_suspended`, revoked-session 401 and logout.

### 4.5 Payments, refunds and verification

Payment creation, retrieval, refunds and provider state reads are integrated with the pinned engine. The milestone record for the core foundation documents the hostile suites: fifty concurrent identical creates produce one payment with one 201 and forty-nine replays; conflicting keys return 409; a timeout yields `PENDING_VERIFICATION` with zero provider retries; duplicate webhooks apply once; cross-tenant reads return 404 or empty lists; audit rejects updates and a PostgreSQL trigger refuses UPDATE and DELETE. Verification policy is fail-closed around unknown outcomes: an unreachable or silent provider is treated as unknown rather than failed, and a breaker stops repeated calls after unknowns.

Refund idempotency is enforced by one refund per payment with a unique index and code guard; ambiguous refunds are resolved by an engine read rather than resubmitted. Manual review records a named human finding as evidence and cannot settle a payment; settlement still requires a provider read. UTR claims are append-only per payment and UTR, capped at five distinct references, and a repeat of the same UTR costs no attempt. Expiry is derived on read, never stored; `PENDING_VERIFICATION` is never presented as expired. Webhook deliveries are durable in an outbox inserted in the same transaction as payment events, claimed with `FOR UPDATE SKIP LOCKED`, retried with backoff and marked dead after eight attempts. Replay creates a new delivery instead of rewriting history, and per-merchant sequence headers are sent.

**Not verified in this window:** No live or test provider payment was completed through the connected-provider path. Earlier milestone records describe a staging/sandbox engine payment and refund completing and agreeing on state; those are historical records, not re-run facts in this audit.

### 4.6 Provider connections and UPI

The console provider connection flow is capability-first: choose category, provider, credentials, then grant. Provider connections record the account reference, environment, key fingerprint, provider evidence reference, bound verifier and expiry, never the raw secret; the working key stays in the engine's connector configuration. A failed verification writes no connection and no permission. Revoking a connection retires permissions on the next request rather than waiting for expiry. Capability responses report unavailable channels with the pin as the reason, so the wizard does not offer options the engine lacks.

PayU's console setup entry exists (`merchant_key` and `salt`), and a routing guard was fixed so the connect action is declared for roles. The sandbox connection completed successfully. **Not verified:** a real PayU or Razorpay credential connection, provider permission with real evidence (blocked on merchant credentials), any live provider transaction, and the network request/response shapes of the three automated UPI verifier adapters (Paytm for Business, Paytm PG, PhonePe PG) — their mapping and refusal behavior are tested, but the network branches are unexercised. Dynamic QR and UPI Intent remain gated or unavailable: QR stays off until a provider-authored channel exists, and Intent waits on UCS. No connector in the pinned engine declares QR.

### 4.7 Cost intelligence, reconciliation and reporting

Cost views are derived from declared rates and actual payment volume; they are labelled estimates, not measured fees. The optimisation view ranks estimated cost per rupee collected using declared cost divided by success rate, prices a saving only against the cheapest provider permitted for that merchant with a declared rate, requires at least twenty decided payments per side before ranking, and lists thin samples separately. Providers with no declared rate are excluded and named with their reason. No saving is invented, and the response carries `applied: false` unless an explicit routing-order confirmation writes the engine's default order.

Reconciliation ingests a settlement CSV, classifies lines as matched, unmatched or mismatched against the ledger, and stores each run. A match on a payment awaiting an outcome creates a proposal; nothing changes until a human approves it, and approval re-checks current payment status and refuses stale proposals. Weak same-amount or nearby-date matches are reported but never proposed. This is evidence-not-verdict automation, not a provider-certified settlement file parser; no certified provider settlement format mapping was verified.

### 4.8 Webhooks, notifications and audit trail

Webhook delivery has a transactional outbox, durable endpoints and signing secret, retries with backoff and replay history, plus a per-merchant sequence header so a receiver can drop older deliveries. Out-of-order engine events are recorded as `webhook.out_of_order` rather than disappearing into dedupe. Notifications are derived from the audit trail; if the chain check fails, the console surfaces a banner rather than hiding it.

The audit trail is hash-chained and append-only; PostgreSQL triggers refuse UPDATE and DELETE. Earlier audit-digest issues caused by jsonb key ordering were corrected forward with a canonical digest version, leaving historical rows with the version they were written with. Known historical local rows written before that fix cannot be re-verified and are reported at boot rather than rewritten; this is honest but means legacy audit verification defects can remain visible. Audit records do not contain plaintext passwords.

### 4.9 Console, visual and responsive state

The login page uses a split-screen design that was refined at five viewports (1536×864, 1440×900, 1024×768, 768×1024 and 390×844) with no horizontal overflow and no clipping in the checked configurations. The mobile 390×844 layout scrolls 31 px naturally. Owner and Operator appear as primary sandbox cards; Viewer is a quieter secondary choice described as read-only. Signed-in navigation is filtered by the person's allowed actions. Screenshots and browser checks for login refinement, role differences and onboarding are stored under the Reports folder.

One older issue remains unresolved in the records: the mobile navigation drawer did not open correctly at 390 px in an earlier investigation because the sidebar transform stayed at its closed matrix even with the open class. No fix for that drawer issue was verified in this audit; it should be retested before claiming mobile navigation complete.

## 5. Security and compliance assessment

| Control area | State | Evidence and note |
|---|---|---|
| Password storage | Implemented | scrypt with per-row salt; constant-time verification; no plaintext storage in API responses or audit records |
| Login abuse resistance | Partial | Five-failures-per-minute throttle returns 429; no MFA; no CAPTCHA or bot mitigation evidenced for public registration |
| Session security | Implemented locally | 12-hour HttpOnly cookie; no tokens in localStorage; server-side revocation; workspace switch revokes old session; suspended workspace ends sessions |
| Authorization | Implemented | Server-side role and action matrix; default-deny console route map; backend viewer permission preserved; admin cannot mint owner |
| Tenant isolation | Implemented | Tenant derives from credential, never body; nine cross-tenant isolation tests; permissions are merchant-scoped |
| CSRF and origin checks | Partial | Origin checks were added on sensitive auth paths; not all routes are evidenced as covered |
| Secrets handling | Needs operational review | Credentials remain in environment files outside git and a Firebase service account file in a home directory; values were never committed, but production secret custody, rotation and least privilege are not proven |
| Key lifecycle | Implemented | Keys can be created, rotated and revoked; revocation is immediate; suspension moves all keys; revoked keys are visible as revoked |
| Fund neutrality | Implemented | Platform does not hold or settle funds; disbursement category removed; CI fund-neutrality gate |
| Audit integrity | Implemented with historical note | Hash chain and UPDATE/DELETE triggers; legacy pre-fix local rows remain unverifiable and reported at boot |
| Privacy and card data | Implemented within scope | No raw PAN/CVV storage by Nelabs; provider secrets stored in engine connector config, not in our connection records |
| Firebase configuration | Working, with cautions | Real project configured and tested; web API key was shared in chat and should be restricted by authorized domains/referrers and rotated if exposure policy requires; authorized domains include localhost only for development |
| Production hardening | Not done | No independent penetration test, dependency CVE audit, production secret store review, backup/restore drill or production migration evidence |

Firebase's default verification sender is `noreply@<project-id>.firebaseapp.com`, and deliverability is controlled by Firebase templates and SMTP settings, not by this repository. During testing, immediate repeat verification-link requests returned Firebase `TOO_MANY_ATTEMPTS_TRY_LATER`; the platform now waits sixty seconds between requests and reports throttling honestly instead of claiming a link was sent. This is correct behaviour but does not replace a verified production mail path.

## 6. Test, gate and verification status

### Automated evidence at baseline

| Suite or gate | Latest recorded result | Note |
|---|---|---|
| Platform tests (`services/payments`) | 657 passed across 69 test files | Last full run recorded before the final UI-only commit; no backend changes in the last commit |
| Console tests (`apps/console`) | 251 passed across 44 test files | Run at the final commit `5e71bd9` |
| CI gates (`infra/ci/run_all.sh`) | 8 passed, 0 failed, 0 blocked | Run at commit `5e71bd9` |
| Signup/onboarding platform end-to-end harness | 29 of 29 checks passed | Scratch database, local platform |
| Firebase real-project smoke | Firebase user created, unverified confirm refused with 409, Admin-verified confirm accepted, onboarding completed, owner created with firebase provider and no password hash | Test users deleted afterwards; project `payment-gateway-35319` |
| Browser signup/verification/onboarding | Check-email state, verification link, business form draft, tour, checklist and activation request observed | Local console and platform; screenshots retained |
| Role and password flows | Invited admin sign-in, admin restrictions, viewer read-only notice and reduced navigation, password change causing old password 401 and new password 200 | Browser and API checks |

### Verification limits

Tests are strong on state machines, idempotency, tenancy, permissions, audit integrity and policy refusals. They are weaker where external reality is required: email delivery, provider credential verification, provider network adapters, real payment success and refund settlement, and production infrastructure. The Firebase smoke used a real project but only test addresses; Gmail inbox delivery was not confirmed. The e2e harness and role checks ran against scratch/local databases, not production.

### Documentation and evidence drift

The audit found stale material that would mislead a new engineer or reviewer if read literally. `README.md` still describes the repository as phase 4 infrastructure with no product code, although a full console and platform service exist. `docs/CAPABILITY_MAP.md` still carries an 8 December assessment status saying nothing is implemented and lists settlement reconciliation as not built, while the backlog records reconciliation automation as done. Milestone records also distinguish sponsor closure from missing independent witnesses or compliance signatures in places. These are documentation risks, not runtime defects, but they should be corrected before an external audit.

## 7. Gaps, risks and prioritized backlog

### P0 — required before production go-live

| # | Gap | Risk and current evidence | Exit criterion |
|---|---|---|---|
| P0-1 | Firebase phases 3 to 5 | A Firebase-registered owner cannot sign back in after logout; existing-user linking and reset/revocation are not implemented | Hybrid Firebase login issuing the existing Nelabs session; linking only after verified email and exactly one local identity; old local password refused for linked accounts; forgot/reset with session revocation; regression suites pass |
| P0-2 | Production email transport | Mail is delivered as `.eml` files into `MAIL_OUTBOX_DIR`; no SMTP/provider transport code is configured; Gmail delivery of Firebase mail was not confirmed | Configured SMTP or provider transport draining `mail_outbox`, verified delivery to a real mailbox, sender/domain or Firebase template settings confirmed, bounce/error handling tested |
| P0-3 | Real provider certification and permission evidence | No active provider permission with real evidence was verified; no real test payment/refund was completed through a connected provider; UPI verifier network branches are unexercised | Merchant credentials supplied in a non-production environment; provider permission granted with evidence; payment, webhook, verification and refund exercised and recorded; PayU and Razorpay scope explicit |
| P0-4 | Production migration and backup plan | Recent migrations (including 034 to 036) were applied only to local scratch databases; no production backup or rollback rehearsal is evidenced | Approved migration list, tested backup and restore, rehearsed rollback, production migration window approved by sponsor |
| P0-5 | Activation enforcement decision | Activation state is recorded, but payment creation does not check for approved activation; approval dashboard is postponed | Sponsor decides whether live payment creation must require approved activation; if yes, enforce server-side and add tests; if no, document accepted risk and operational controls |

### P1 — needed for a complete commercial service

| # | Gap | Current state | Exit criterion |
|---|---|---|---|
| P1-1 | Email-link team invitations and member self-service | Inviter sets a temporary password shown once; member changes it after first login | Expiring single-use invitation link, resend/revoke, acceptance sets own password, scoped to merchant |
| P1-2 | Public signup abuse protection | No CAPTCHA or bot mitigation evidenced; registration is gated only by configuration and input validation | Rate limiting and bot challenge or equivalent control, tested without leaking whether an email is registered |
| P1-3 | Hosted checkout | No hosted Indian checkout page of Nelabs' own; payment creation and UPI URI exist | Hosted pay page with approved methods, expiry, return-domain validation, refusal behavior and security review |
| P1-4 | UPI QR and intent | Gated: no connector in the pin declares QR; Intent waits on UCS | Provider-authorised channel, capability check, QR presentation with expiry and refusal tests |
| P1-5 | Mandates and OLAP analytics | Recorded open in roadmap | Approved scope, design, implementation and tests; OLAP configured if analytics routes are to be exposed |
| P1-6 | MFA and production secret operations | MFA not implemented; production secret custody and rotation not evidenced | MFA design decision; production secret store, least privilege, rotation runbook and audit |
| P1-7 | Mobile drawer defect | Earlier 390 px test showed sidebar transform staying closed despite open class; root cause unresolved | Retest and fix or formally descope mobile navigation with sponsor acceptance |

### P2 — quality and documentation

- Refresh `README.md` and `docs/CAPABILITY_MAP.md` to match the implemented repository; remove stale "nothing implemented" and "no product code" statements.
- Complete witness and compliance signatures where milestone records show them pending, or record explicit waivers with dates.
- Add a dependency vulnerability scan and an independent penetration test before production.
- Archive or clean temporary scripts and test-created scratch databases according to retention policy.
- Confirm audit-digest legacy rows are documented in the runbook and that operators know how to interpret boot warnings.

## 8. Confirmed versus not verified

### Confirmed in the audit window

- Login, role differences, invites with temporary passwords, self-service password change and workspace switching are implemented and were exercised locally.
- Server-side action matrix is enforced: 31 allowed actions across five roles; viewer read-only state and navigation reduction were observed.
- Merchant creation with first owner and `bootstrap:owner` exist; the end-to-end harness recorded 29 of 29 passing checks.
- Local signup, verification, business onboarding, merchant and owner creation, tour and go-live checklist work; the sandbox explicitly sends no email.
- Firebase phase 2 works against the real project: Firebase user creation, verification gate refusal before verification, Admin-confirmed onboarding, owner with `auth_provider=firebase` and no local password, and identity link.
- Latest recorded automated results: 657 platform tests across 69 files, 251 console tests across 44 files, and 8/8 CI gates at the baseline commit.
- PayU sandbox connect works after the route-action fix; provider connection records store fingerprints and evidence references rather than raw secrets.
- Mail transport code uses a file outbox; no SMTP transport is configured in the current repository state.
- Firebase rate limiting was observed as `TOO_MANY_ATTEMPTS_TRY_LATER`, and resend now respects a sixty-second cooldown.
- Activation state is stored, and no payment-creation enforcement of approved activation was found in source inspection.

### Not verified or open

- Firebase login after logout, existing-user linking, forgot/reset and session revocation for Firebase users: **not implemented**.
- Real Gmail delivery of Firebase verification mail: **not confirmed**; test accounts were deleted and no inbox was observed.
- SMTP/provider email transport, deliverability and bounce handling: **not configured in this environment**.
- Real provider credential verification, permission evidence, live/test payment, webhook and refund end to end: **not verified**; requires merchant credentials and a run outside production.
- PayU production use through the pinned engine and Razorpay live readiness: **not verified** in this audit; only local/sandbox connection and historical engine tests exist.
- Production database migration, backup, restore and rollback: **not performed**; local scratch only.
- Payment activation is enforced before live payments: **not enforced in code**; dashboard postponed.
- MFA, CAPTCHA/bot mitigation, WCAG audit, load/soak rerun and third-party penetration test: **not performed**.
- Mobile navigation drawer defect at 390 px: **unresolved** in existing records.
- Documentation accuracy: `README.md` and `CAPABILITY_MAP.md` are **stale** relative to current implementation.

## 9. Recommendations and go-live readiness

The platform is in a credible pre-production state for local and controlled test environments. Its strongest characteristics are clear ownership of merchant policy in Nelabs rather than the engine, server-side authorization with default deny, careful failure semantics around unknown payment outcomes, auditable state changes and a large regression suite. Its main weakness is not core payment design; it is the unfinished edge between the local demo and a real external service: Firebase login/reset, real email delivery, real provider credentials and a production operations plan.

### Suggested sequence

1. Complete Firebase phases 3, 4 and 5 with the approved hybrid migration approach; test linking, unverified refusal, old-password refusal, reset revocation and rollback to `legacy`.
2. Configure a real transactional email transport and sender domain; verify verification, resend, invitation and reset delivery to real mailboxes; document Firebase template and SMTP settings.
3. Run a provider certification exercise with merchant-supplied test credentials in a non-production environment: grant permission with evidence, make a payment, receive a webhook, verify state, refund, and record the evidence. Decide PayU's supported scope explicitly and do not treat the sandbox connect as production validation.
4. Decide whether approved activation must gate live payment creation. If yes, implement and test the gate before production; if no, record the accepted operational risk with compensating controls.
5. Prepare production migration, backup and rollback plans for migrations 034 to 036 and any later schema; obtain sponsor approval and rehearse restore.
6. Refresh documentation and close witness/compliance records; then run the full regression suite, gates and a signed go-live review.

### Go-live position

**No-go for production at the time of this report.** The local implementation is substantial and test-backed, but the open P0 items affect identity recovery, external communication, real provider execution, data migration safety and go-live approval enforcement. Closing those items and re-auditing the evidence would be the appropriate basis for a production decision.

## Appendix A — Evidence index

| Evidence | Location or identifier | What it supports |
|---|---|---|
| Baseline commit | `master` @ `5e71bd9` | Repository state audited |
| Platform test suite | `services/payments/test` — 657 tests, 69 files | Backend behavior and policy tests |
| Console test suite | `apps/console/test` — 251 tests, 44 files | UI, BFF and regression tests |
| CI gates | `infra/ci/run_all.sh` — 8/8 passing | Automated invariants and checks |
| Onboarding end-to-end harness | `Reports/onboarding_flow_2026-12-15/e2e_platform.py` — 29/29 checks | Bootstrap, invite, password, workspace and suspension flows |
| Firebase auth documentation | `docs/FIREBASE_AUTH.md` | Phases, environment variables, rollback, limitations and troubleshooting |
| Session reports | `Reports/onboarding_flow_2026-12-15`, `Reports/role_differences_2026-12-15`, `Reports/login_refine_2026-12-15` | Browser and role verification evidence |
| Milestone and backlog records | `docs/MILESTONES.md`, `docs/BACKLOG.md`, `docs/DECISIONS.md` | Historical gate evidence and open items |
| Transactional mail implementation | `services/payments/src/mailer.ts` | File transport and outbox behavior |
| Activation implementation | `services/payments/src/signup_routes.ts` | Activation records and approval endpoint; no payment gate found |

## Appendix B — Role action matrix observed

| Role | Allowed actions (recorded test matrix) |
|---|---|
| owner | 12 |
| admin | 11 |
| operator | 4 |
| viewer | 1 |
| platform_admin | 3 |
| Total allowed across roles | 31 |

The counts are from `services/payments/test/auth.test.ts`. The matrix is enforced server-side; the frontend filters navigation and disables actions using the server-provided action list, but frontend filtering is not the security boundary.

## Appendix C — Configuration names relevant to open items

Only variable names are listed here; secret values are deliberately excluded from this report.

| Purpose | Variable names observed |
|---|---|
| Firebase | `FIREBASE_AUTH_MODE`, `FIREBASE_CONTINUE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_FILE`, `FIREBASE_WEB_API_KEY` |
| Signup and mail | `REGISTRATION_ENABLED`, `PUBLIC_BASE_URL`, `MAIL_OUTBOX_DIR`, `MAIL_FROM` |
| Engine and storage | `ENGINE_BASE_URL`, `ENGINE_API_KEY`, `DATABASE_URL`, `PLATFORM_API_KEY`, `PLATFORM_ADMIN_KEY` |
| Sessions and auth | `SESSION_SECRET`; session cookies are HttpOnly and 12-hour lived |

## Appendix D — Audit limitations and sign-off

This report is a point-in-time engineering assessment prepared from the repository and local verification evidence on 15 December 2026. It does not claim an independent security certification, a witnessed milestone, a completed production deployment or real-money provider testing. No reviewer identity or signature has been fabricated. Where a decision requires a sponsor, compliance officer or technical witness, that role remains to be filled by an authorised person.

| Role | Status |
|---|---|
| Audit preparation | Hermes Agent (engineering assistant), for Nelabs |
| Technical reviewer | Pending — to be assigned |
| Sponsor decision on go-live | Not granted — P0 items open |
