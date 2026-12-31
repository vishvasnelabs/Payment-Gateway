# Nelabs console — UX & content audit (2026-12-24)

Scope: all 51 console screen modules, the shared shell/navigation, and shared copy patterns. This pass changes presentation and wording only — no APIs, database schemas, payment routing, provider permissions, payment execution, or Hyperswitch code.

## Global findings and decisions

1. **Repeated demo banners**: seven pages repeated the same demo notice that the sidebar already states through the environment label. Removed those page-level `DemoBanner` blocks, while keeping:
   - sidebar **Test environment / Live credentials** label,
   - all per-action `DEMO`, `simulated`, and “Mark paid (demo)” labels that prevent simulated payments being mistaken for real money,
   - security and verification warnings.
2. **Developer jargon in main flow**: Webhooks now keeps registration, test events and delivery history primary; detailed setup steps and payload mechanics are expandable `<details>`.
3. **Technical detail moved out of scan path**: report export format limits are now an expandable disclosure instead of a long inline sentence.
4. **Terminology consistency**: “server key” / “API key”, “hosted checkout”, “dead-letter”, “verification” and “payment link” are used consistently with existing product behavior.
5. **No fake or weakened messaging**: payment verification still requires verified bank/provider evidence; live-only and demo-separation warnings remain.

## Page-by-page audit

| Route / screen | Finding | Action |
|---|---|---|
| Shell / sidebar / navigation (`App.tsx`) | Cost analytics carried an extra “Demo” badge although the sidebar environment label already states Test environment. | Removed the redundant nav badge; kept environment label and all per-action simulated labels. |
| `/` Overview | Setup checklist and payment overview already action-oriented and scannable. | Reviewed — no copy change. |
| `/get-started` Go-live checklist | Clear step-by-step onboarding with explicit approval state. | Reviewed — no change. |
| `/checkout` Take a payment / Checkout | Intro and QR/hosted explanations were wordy and repeated demo context at the bottom. | Simplified intro, mode, QR and hosted-checkout copy; removed duplicate demo sentence; kept required confirmation/WhatsApp non-sending warnings. |
| `/payment-links` Payment links | Direct-UPI description and footer repeated implementation detail. | Shortened direct-UPI and demo/live status copy; kept “verified status marks paid” rule. |
| `/payments` Payments | Verification banner was dense; repeated demo banner. | Reworded verification guidance; removed repeated demo banner. |
| `/payments/:id` Payment detail | High information density is appropriate for evidence and actions; repeated demo banner. | Removed repeated demo banner; retained verification/evidence labels and actions. |
| `/refunds` Refunds | Page description and refund action copy already clear; repeated demo banner. | Removed repeated demo banner; no other change. |
| `/verification` Payment verification | Queue explanation and empty/loading states clear; repeated demo banner. | Removed repeated demo banner; no other change. |
| `/reconciliation` Reconciliation | Settlement explanations are task-specific and necessary. | Reviewed — no change. |
| `/disputes` Disputes | Evidence and demo-case labels clarify simulated records. | Reviewed — no change. |
| `/providers` Providers | Table is compact; repeated demo banner. | Removed repeated demo banner. |
| `/connectors` Connectors list | Subtitle appended “Demo catalogue” unnecessarily; every provider card already carries environment context. | Replaced with plain “Providers and services you can connect, grouped by purpose.” |
| `/connectors/:category` Connector category | Copy explains connecting with merchant credentials and permissions. | Reviewed — no change. |
| `/connectors/:category/connect/:provider` Connect provider | Clear permission/credential flow; demo note explains nothing is sent. | Reviewed — no change. |
| `/connectors/configuration` Configuration | Dense provider directory copy is functional; demo/live pill is essential. | Reviewed — no change. |
| `/connectors/configuration/providers/:providerKey` Provider detail | Extensive capability/evidence detail is appropriate for technical inspection. | Reviewed — no change. |
| `/connectors/upi-adapter` Get paid by UPI | Hero is action-oriented; advanced provider/verifier detail is already hidden behind an expandable “Advanced” panel. | Reviewed — retained structure and warnings. |
| `/connectors/upi-adapter/connect` Connect UPI capability | Four-step capability setup with clear current-step context. | Reviewed — no change. |
| `/connectors/three-ds`, `/fraud`, `/method-auth`, `/tax` | Category pages are concise and permission-scoped. | Reviewed — no change. |
| `/checkout-studio` Checkout Studio | Payment setup and performance content is dense but contains required simulated/live evidence disclosures asserted by regression tests. Theme Builder workspace is already organized. | Audited; retained accuracy-critical disclaimers and setup comparisons. Design workspace copy unchanged this pass except existing focused refinements. |
| `/analytics/payments` Payment analytics | Chart headings and labels are concise. | Reviewed — no change. |
| `/reports` Reports & accounting | Non-live notice was a long paragraph; export format rules were inline clutter. | Shortened live-only notice; moved export format details into an expandable disclosure. |
| `/operations/visibility` Operational visibility | “What needs attention right now” is action-first with metric notes. | Reviewed — no change. |
| `/analytics/cost` Cost analytics | Declared-rate estimates and demo declarations clearly labelled. | Reviewed — no change. |
| `/analytics/provider-health` Provider performance | Badge legend and evidence caveats are necessary. | Reviewed — no change. |
| `/analytics/reconciliation` Reconciliation analytics | Reuses settlement-run evidence language consistently. | Reviewed — no change. |
| `/developers/guide` How to integrate | Top info strip, progress hint and step paragraphs were longer than needed; “website connection only” scope still required. | Kept the scope statement; shortened info strip, progress hint, step 3 and step 4 copy; kept technical details in expandable sections. |
| `/developers/docs` API docs | Technical reference by design; authentication and endpoint security details remain explicit. | Reviewed — no change. |
| `/keys` API key | Info strip and key-list description could be shorter; repeated demo banner. | Shortened info strip/table description; removed repeated demo banner; kept one-time secret warning and Website checkout purpose card. |
| `/webhooks` Webhook | Large “How webhooks work” section pushed registration and test actions down; test-event and signature explanations were jargon-heavy; repeated demo banner. | Replaced with concise info strip + expandable setup steps; simplified registration, test-event, signature-verification, delivery and empty-state copy; moved payload detail into an expandable; removed repeated demo banner; kept dead-letter/retry and secret warnings. |
| `/team` Team | Invite flow and sandbox memory note are clear. | Reviewed — no change. |
| `/team/roles` Roles & permissions | Permission matrix is explanatory by necessity. | Reviewed — no change. |
| `/orchestration/decisions` Routing decisions | Decision/evidence wording is specific and auditable. | Reviewed — no change. |
| `/orchestration/routing-rules` Routing rules | Routing changes are clearly labelled; demo note is contextual. | Reviewed — no change. |
| `/orchestration/performance` Provider performance | Reuses provider performance screen; consistent with analytics page. | Reviewed — no change. |
| `/settings` Settings overview | Sectioned overview with recent changes; copy is scannable. | Reviewed — no change. |
| `/settings/merchants` Merchant settings / identity | Identity and return-domain guidance is necessary; demo note explains sandbox persistence. | Reviewed — no change. |
| `/settings/profiles` Business profiles | Profile switching and ledger split explanation is concise. | Reviewed — no change. |
| `/settings/security` Access & security | Password, Firebase, 2FA and sessions copy is security-critical. | Reviewed — retained all warnings. |
| `/login`, `/forgot-password`, `/signup`, `/verify`, `/onboarding` | Auth/onboarding copy is tied to account security and verification states. | Reviewed — no change. |
| `/subscriptions` Subscriptions | Mandate status and demo-memory note are clear. | Reviewed — no change. |
| `/notifications` Notifications | Demo feed explanation is short and factual. | Reviewed — no change. |
| Demo checkout simulator component | Repeated DEMO/simulated labels are intentional and covered by tests because every figure is simulated. | Retained essential labels; reviewed — no reduction that would blur simulated vs real. |
| Checkout Theme Builder | Recently refined layout, sections and labels; copy is action-oriented. | Reviewed — no change this pass. |
| Planned / not-found screens | Honest “not built yet / no such address” messaging. | Reviewed — no change. |

## Files changed

- `apps/console/src/App.tsx`
- `apps/console/src/styles.css`
- `apps/console/src/screens/Webhooks.tsx`
- `apps/console/src/screens/Keys.tsx`
- `apps/console/src/screens/Reports.tsx`
- `apps/console/src/screens/DeveloperGuide.tsx`
- `apps/console/src/screens/PaymentLinks.tsx`
- `apps/console/src/screens/Checkout.tsx`
- `apps/console/src/screens/Payments.tsx`
- `apps/console/src/screens/Connectors.tsx`
- `apps/console/src/screens/PaymentDetail.tsx`, `Refunds.tsx`, `Verification.tsx`, `Providers.tsx` (removed redundant demo banners)

No changes to console server APIs, platform APIs, database migrations, payment flows, provider integrations, routing or permissions.
