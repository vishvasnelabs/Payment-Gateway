# Decisions

One entry per decision that changes an approved artefact. The plan's own
decisions live in the contract pack; this file records the ones taken after it.

## D8 · Provider permission by merchant authorisation, not provider letters

**Date:** 8 December 2026 · **Owner:** sponsor · **Status:** accepted, in force

**Decision.** Providers are integrated through the pinned Hyperswitch engine.
Instead of requesting a written letter from each provider, a permission is backed
by two artefacts:

1. the **merchant's signed authorisation** for Nelabs to create, read, verify and
   refund payments on its behalf through the merchant's own provider account;
2. a **captured version of the provider's published terms** at the date of
   activation, recorded by version and date.

Both are stored against the permission row (`evidence_kind`, `evidence_ref`,
`tos_version`). The gate remains fail-closed: no evidence, no routing.

**Why.** The provider relationship is the merchant's, the funds are the
merchant's, and the instruction is the merchant's. On that model the delegation
that matters is the merchant's, and it is available immediately rather than in
four to six weeks.

### Risks accepted with this decision

| Risk | Consequence if it lands | Mitigation in place |
|---|---|---|
| Provider terms may prohibit third-party delegation | A merchant's account could be suspended with no written defence | Terms are captured by version; the platform can show what was accepted and when |
| Multi-provider routing may breach a provider's terms | The same, for every merchant on that provider | Single-provider fallback F1 is one configuration change, not a rebuild |
| Payment Aggregator classification unresolved | Operating unlicensed is a regulatory matter, not a contract dispute | Q1/Q2 remain written, unanswered; the eight prohibitions are enforced in code |
| No provider partnership or fee terms | Higher MDR, no support escalation path | Direct integration is unaffected |

### What this does not change

- Fund neutrality: no settlement, pooling, split, wallet or payout code exists,
  and the CI gate fails the build if it appears.
- The permission gate stays fail-closed: no active permission with evidence, no
  candidate provider.
- Contract and architecture documents remain as signed at M2.

### Open item carried forward

Counsel's PA classification (pack §1, Q1 and Q2) is still unanswered. It is the
one question that can change the product's legal shape, and it is deferred, not
dismissed. **Trigger to revisit:** before the 100th live merchant, or before
₹1 crore of processed volume, whichever comes first.

### Approval

| Approver | Date | Decision |
|---|---|---|
| Sponsor | 8 Dec 2026 | **Accepted** |

## D9 · Platform: one web product, three surfaces, no native app

**Date:** 8 December 2026 · **Owner:** sponsor · **Status:** accepted, in force

**Decision.** Nelabs ships as a **browser-based product**. There is no iOS or
Android build, and no Electron or Tauri wrapper at this stage.

| Surface | Audience | Build | Status |
|---|---|---|---|
| Merchant console | finance and ops staff at a desk | desktop-first responsive web (`apps/console`) | built, P8 8.2 |
| Payments + verification, phone-sized | the SMB owner checking a payment from a phone | two phone-first screens inside the console | not built |
| Checkout | the customer paying once, on a phone | separate mobile-web app (`apps/checkout`) | P8 8.3 |
| Integration | developers | REST + webhooks, contract frozen at M2 | built |

**Why.**

1. Reconciliation, provider comparison and routing decisions are desk work on
   wide tables. A phone app would be a worse rendering of the same thing.
2. UPI Intent works by handing off to GPay, PhonePe or Paytm on the same device.
   A check-out carried by a native SDK of our own interrupts that flow; a web
   page hands off cleanly. On this point the web surface is not merely
   convenient, it is the only correct one.
3. Tenant isolation, permissions and the API key stay server-side in the BFF. A
   native client would be a second, separately-released copy of the same token.
4. A console that changes weekly should not wait for store review.

**Accepted consequences.** No push notification to merchants — state changes
that need a human are raised as email and webhook alerts (P7 escalation). No
offline mode, no certificate-pinned networking, no local key custody, no
biometric re-auth.

**What would overturn it.** (a) Most merchants turn out to be phone-only owners
rather than desk operators, in which case a phone-first product outranks a
desktop console. (b) A security or compliance requirement for pinned networking
or local key custody, which is the one case where a wrapped desktop app (Tauri)
beats plain web. Neither is established; no merchant usage data exists yet.

**Why this is the low-regret choice.** Every upgrade path stays open — PWA, a
phone-first surface, a Tauri wrapper — without discarding the console already
built. The cost of being wrong is a manifest and two extra screens, not a
rewrite.

**Trigger to revisit.** Before the first merchant goes live, or on the first
request to "install the app", whichever comes first.

### Approval

| Approver | Date | Decision |
|---|---|---|
| Sponsor | 8 Dec 2026 | **Accepted** — "okey we should follow then" |

## D10 · Reuse Hyperswitch's design language, not its artefacts

**Date:** 8 December 2026 · **Owner:** sponsor · **Status:** accepted, in force

**Decision.** The Nelabs merchant application is our own React console. Nothing
from the Hyperswitch control centre ships inside it. Three things are taken from
the reference instead:

1. **its design tokens** — the `nd_*` palette, type scale and measured geometry,
   transcribed into `apps/console/src/hyperswitch.css` with the source of each
   value named in a comment;
2. **its operator tool, unmodified** — the control centre runs on `:9000` for
   internal use only, behind an admin key. It is never exposed to merchants;
3. **its layout grammar** — sidebar with account selector and module groups,
   page title in the content area, three-across metric cards, value above label.

**Why not the component library.** Measured on 8 December 2026, not assumed:

| Artefact | Raw | Gzip |
|---|---|---|
| our entire console | 186 KB | 62 KB |
| `@juspay/blend-design-system` — one Button | 671 KB | 56 KB |
| its tokens alone | 267 KB | 23 KB |

`dist/main.js` ships as a single 10.5 MB pre-bundled file. Importing one button
from the source path still pulls the whole responsive-token layer, and the
package peer-requires `styled-components@6` — a second styling runtime on top of
ours. A card, table and input set would land at 2–3× today's weight for visual
parity we can reach with ~300 lines of CSS.

**Why not fork the control centre.** It is a UI for whoever administers the
engine: it edits routing rules, connects processors, exposes vault and payout
configuration. A merchant must never see those surfaces, and a merchant console
built by removing admin controls fails open wherever removal was missed. Its
screens also speak the engine's API and authentication, so adaptation means a
translation layer per screen across 230,922 lines of ReScript.

**Consequences accepted.** Visual parity is maintained by us, so it can drift;
a tokens drift test and the screenshot review are the guard. Engine
administration is not available inside our product — it lives in the operator
tool, which is a deliberate boundary rather than a gap.

**Licence position.** Apache-2.0 permits copying and modification; we copy
values, not code, so no `NOTICE` obligation attaches. The Hyperswitch name and
logo do not appear in the Nelabs application — a test asserts it.

**Trigger to revisit.** If three or more complex components (data grid, date
range, combobox) would each exceed a day of work, re-measure the library against
a tree-shaken import before rebuilding them by hand.

### Approval

| Approver | Date | Decision |
|---|---|---|
| Sponsor | 8 Dec 2026 | **Accepted** — "i am agree on this" |

---

## D11 — Merchants use our console; the fork serves operators only

**Status:** in force from 9 Dec 2026.
**Supersedes:** the merchant-facing half of D10 (the design-language reuse stands).

The vendored control centre was to become the merchant interface. Its authentication
turned out to be built around a token flow that predates our cookie sessions, and its
state machine discards a valid session when any request returns 401. Four defects were
found and fixed — the missing identity endpoint, a cached shell that reinstated a
signed-out page, a bootstrap that ran after the bundle, and a fetcher default of
`credentials: "omit"`. After all four, `GET /user` still arrives with no cookies at
all, so the surface remains unusable for a merchant.

**Decision.** The merchant product is our own console (`apps/console`), which is built,
tested and already carries the Nelabs design language. The fork stays, unmodified in
this respect, as an internal operator tool behind an admin key on `:9000`.

**Why this is not a retreat.** It is the split proposed before the fork was vendored.
The difference is that it is now supported by measurement rather than preference:
`/user` arrives `zn1:false` on a same-origin, mode=cors request from a document that
can read its own marker, so the fault is inside a third-party state machine, not in
our session layer.

**Cost of being wrong.** If the fork's auth is fixed later, adopting it for merchants
is a routing decision in the BFF, not a rebuild — the adapter layer is unchanged.

### Approval

| Approver | Date | Decision |
|---|---|---|
| Sponsor | 9 Dec 2026 | **Directed** — "switch to our existing React console for merchants, keeping Hyperswitch for internal operators" |
