# Independent Analysis — India Intelligent Payments Platform

**Prepared:** 2026-12-01 · **Basis:** proposal brief (this paste) + public sources as cited
**Status:** research only. No code, repo, schema, Docker or provider contact.

**Reading key:** `[FACT]` verified from a cited source · `[ASSUMPTION]` my estimate, labelled · `[OPINION]` my judgement · `[VERIFY]` needs confirmation from provider, regulator or counsel.

---

## Executive summary (read this if nothing else)

`[OPINION]` The technology is buildable. The **business as specified is not** — and the reason is not engineering, it is that the proposal's two load-bearing assumptions have both broken in the last 24 months:

1. **The two named providers stopped supporting third-party orchestration.** In January 2025 Razorpay and Cashfree told merchants they would discontinue PA/PG support for third-party routing platforms, effective 30 April 2025; PhonePe had already done so. Both now sell their own orchestration (Razorpay **Optimizer**, Cashfree **FlowWise**). `[FACT]` Our two anchor providers are therefore simultaneously our suppliers and our direct competitors — and they have already shown they will cut the pipe.

2. **UPI is no longer a free rail.** The September 2026 framework reinstated merchant charges: 0.40% (capped ₹300) on P2M above ₹2,000, ₹5 flat for essential sectors, zero below ₹2,000 and zero for P2PM small merchants. `[FACT]` This cuts both ways: it *creates* a genuine cost-optimisation problem worth solving, but it also caps how much value any router can create on the highest-volume method in the country.

`[OPINION]` A horizontal "better Juspay" is the weakest possible entry. The defensible entry is **merchant-side payment intelligence and control** (cost, success rate, reconciliation) sold to mid-market merchants who already hold their own provider accounts — fund-neutral, software-first, and *not dependent on providers granting us routing permission*. Even that must be validated commercially before a line of code.

---

## A. Understanding the product

**What is being built** `[OPINION]`
Software that sits between a merchant and its payment providers. It does three jobs: (1) presents one integration/checkout to the merchant, (2) decides which provider handles each payment, (3) tells the merchant what its payments actually cost and where money is leaking.

**Who uses it**
- Small retailers: QR + payment links, simple reporting.
- SMB/e-commerce: hosted checkout, APIs, multiple providers, refunds, reconciliation.
- Enterprise: routing rules, multiple provider accounts, RBAC, analytics.

**Problem it solves**
Payment success in India typically runs 65–75%, so 25–35% of attempted payments fail and are often recoverable by routing to another provider; and merchants lack visibility into what each method/provider really costs them per transaction after MDR, fees, refunds and failures.

**How it differs from a payment gateway**
A gateway (RBI: *"an entity that provides technology infrastructure to route and facilitate processing of a payment transaction without any involvement in handling of funds"* `[FACT]`) moves a payment on one provider's rails. This product chooses *among* rails and adds an economic layer on top. That distinction is also the regulatory line we must never cross (see H).

**How it differs from Hyperswitch**
Hyperswitch is open-source orchestration (connector framework, routing, control centre) — free to self-host, and therefore *not* something a merchant pays basis points for. A commercial product must beat "free plus our own engineering", which means the value has to be in operations, compliance, reconciliation and proprietary performance data — not in the connector plumbing.

**How it differs from Razorpay Optimizer / Cashfree FlowWise / Juspay**
- Optimizer and FlowWise are **bundled** with the PA relationship and priced to protect the PA's volume.
- Juspay has ~8 years of integration depth, ~90% of its revenue from orchestration, and is now itself a licensed PA.
- `[OPINION]` Our only honest differentiators are: (a) **neutrality** — structurally unable to prefer one PA, (b) **cost transparency** at a granularity PAs won't publish about themselves, (c) **merchant-side deployment** where a merchant's keys never leave its own infrastructure.

**Actual competitive advantage today:** none proven. It has to be manufactured — see I.

---

## B. Feasibility by capability

| Capability | Verdict | Why |
|---|---|---|
| Unified payment API over multiple providers | **Technically feasible** | Standard API work; Hyperswitch proves the pattern |
| Hosted checkout via provider pages | **Feasible** | Providers expose order + checkout URLs |
| Status verification, webhooks, reconciliation ingestion | **Technically feasible, operationally heavy** | Settlement files are provider-specific and unstable |
| Multi-provider routing for a merchant's *own* accounts | **Feasible with provider permission** | Permission is the blocker, not the API. Razorpay/Cashfree ended third-party routing support in 2025 `[FACT]` |
| Being a routing *target* aggregator (we onboard merchants, we sit between) | **Requires regulatory/legal approval** | Collecting/settling = Payment Aggregator (₹15 cr net worth, escrow, KYC) `[FACT]` |
| UPI QR acceptance for small retailers | **Requires partner + regulatory route** | QR issuance belongs to the Payee PSP/PA; NPCI approves merchant QR branding `[FACT]`. We can only be software on a licensed PSP's rails |
| UPI Intent in our own app | **Not recommended** | Requires TPAP status sponsored by a PSP bank `[FACT]` |
| Cost/margin intelligence | **Technically feasible; commercially unproven** | Depends on settlement data access quality |
| ML-based routing | **Premature** | Needs 6–12 months of our own labelled outcomes at volume |
| Taking a % of transaction value | **Commercially uncertain / legally sensitive** | Only a PA (or a contracted agent) can earn a spread; a technology fee is the clean structure `[OPINION]` |

---

## C. Critical problems, ranked by severity

**S1 — Commercial permission (fatal if unresolved).** `[FACT]` Razorpay and Cashfree discontinued third-party routing integrations (effective 30 Apr 2025); both sell competing products. `[OPINION]` Any plan that assumes we can route merchant traffic across Razorpay and Cashfree today is built on a permission that was explicitly withdrawn. **Mitigation:** merchant-owned accounts + merchant-side software, and/or a partner PA that *wants* orchestration.

**S2 — UPI economics changed under the proposal's feet.** `[FACT]` Zero-MDR ended for P2M above ₹2,000: 0.40% capped at ₹300; ₹5 flat for fuel/railways/insurance/utilities/agri; 0.02% capital markets; zero ≤₹2,000 and for P2PM small merchants. `[FACT]` Implementation timing is contested in public reporting (framework effective 15 Oct 2026 per one source; "deferred, imminent" per another) → `[VERIFY]` before modelling.
`[OPINION]` Consequence: the "UPI is free, so we can't save money there" premise is obsolete, but so is "we can save a lot on UPI" — the rate is regulated and the cap is fixed. Real savings live in (a) failure recovery, (b) card MDR differences (2–3%), (c) net-banking/wallet pricing, (d) operational cost of reconciliation. Any pitch promising "40% cost cuts" (FlowWise's marketing claim) is not credible for a new entrant.

**S3 — Differentiation vacuum.** `[OPINION]` Incumbent tools are free (Optimizer, FlowWise bundled; Hyperswitch open source). Charging basis points for the same plumbing requires a capability they cannot copy: neutral, auditable cost attribution + reconciliation, or a distribution channel we control (e.g. an accounting/ERP ecosystem).

**S4 — QR/retail is a different business.** `[FACT]` Merchant QR issuance sits with the Payee PSP; NPCI must approve merchant QR codes, and new brand rules apply from 1 Dec 2026. `[FACT]` P2PM small merchants settle in real time to their own account, MCC 7407. `[OPINION]` The retail product therefore requires a PSP partnership and takes us into PA-adjacent territory — it should not be in the first product.

**S5 — Method optimisation vs customer choice is contradictory.** `[FACT]` NPCI prohibits surcharging UPI users and requires "pay by any UPI app"; RBI restricts passing MDR to customers. `[OPINION]` "Payment-method optimisation" can only be *advisory* (ordering, messaging, defaults) — not incentive-driven. The proposal reads as if we can steer method choice economically, which the rules don't allow.

**S6 — Reconciliation is the real product and is underestimated.** `[OPINION]` Every cost claim depends on matching provider settlements to our transactions. Settlement reports vary by provider, arrive as files/portals, and change without notice. This is 40–60% of the engineering effort and the least glamorous part of the proposal.

**S7 — Idempotency/pending handling is correctly identified but under-specified.** `[FACT]` Razorpay has no universal idempotency header for order/payment creation (only payout/refund/transfer-specific ones); Cashfree has `x-idempotency-key` on create-order. `[OPINION]` So the "safe retry" promise is harder on Razorpay than on Cashfree and must be designed per connector, never generically.

**S8 — Unit economics at basis-point pricing.** See G. Charging 3–10 bps requires ₹150–550 crore monthly GMV to fund a small team.

**S9 — Regulatory drift risk.** `[FACT]` The PA framework was consolidated on 15 Sept 2025, merchant KYC tightened, PA-Physical brought in. `[OPINION]` Anything touching QR/offline will be pulled into that perimeter; the design must stay fund-neutral by construction, not by promise.

**S10 — Merchant acquisition.** `[OPINION]` SMBs buy payments from whoever onboards them (usually the PA). A neutral layer has no natural distribution; enterprise sales cycles are 6–12 months. This is the slowest dependency and the least discussed in the proposal.

---

## D. Recommended architecture

`[OPINION]` Modular monolith, Rust core, Postgres, Redis, Postgres-backed outbox, no broker until throughput demands it. Detail already exists in `PHASE_1_IMPLEMENTATION_PLAN_v1.0`; the shape:

- **API edge** → auth, tenant context, idempotency, rate limits.
- **Domain** → canonical state machine with `PENDING_VERIFICATION`, status/error taxonomy, retry policy, routing policy.
- **Connectors** → one trait; per-provider normalisation and signature verification (Razorpay: hex HMAC over raw body; Cashfree: base64 over timestamp+body).
- **Reconciler** → polls provider status for ambiguous attempts; later ingests settlement files.
- **Cost engine** → per-merchant effective cost = Σ(MDR by method/provider) + fees + refund costs + failure cost, computed from settlement data, not published rates.
- **Analytics** → success rate by provider/method/BIN/amount band; savings attribution.
- **Deployment** → single-region India; merchant-side agent option (self-hosted) for merchants who will not share keys.

**Build in-house:** state machine, idempotency, reconciliation, cost attribution, routing policy, audit.
**Obtain from partners:** acquiring/UPI rails, QR issuance, KYC, settlement, dispute handling.

---

## E. Provider and partnership strategy

| Provider | Methods/UPI | API/webhooks | Third-party orchestration stance | Partner programme | Onboarding | Confidence |
|---|---|---|---|---|---|---|
| **Razorpay** | Cards, UPI (intent/collect/QR), NB, wallets, EMI | Mature; webhook HMAC-hex, event-id dedupe; no universal idempotency on payments | **Ended third-party routing support Apr 2025**; sells Optimizer `[FACT]` | Yes (platform/partner) `[VERIFY]` current orchestration terms | Business KYC; PA licence held | High |
| **Cashfree** | Cards, UPI, NB, wallets, EMI/BNPL | Mature; `x-idempotency-key`; webhook base64 over timestamp+body `[FACT]` | **Ended third-party routing**; sells FlowWise, which itself integrates Razorpay/PayU/Paytm/PhonePe/Easebuzz/CCAvenue `[FACT]` | Yes (partner API keys) `[VERIFY]` | Business KYC; PA licence held | High |
| **PayU** | Cards, UPI, NB, wallets, EMI | Mature | Continued with Juspay when others exited (reported) `[FACT-ish: press]` — most likely to permit orchestration `[VERIFY]` | Yes | Business KYC | Medium |
| **Easebuzz** | Cards, UPI, NB, wallets | Solid; smaller ecosystem | Appears in FlowWise's supported list → tolerant of orchestration `[FACT]` | Yes `[VERIFY]` | Business KYC | Medium |
| **CCAvenue** | Cards, UPI, NB, wallets | Older stack; being modernised | Also in FlowWise's list `[FACT]` | Yes `[VERIFY]` | Business KYC | Medium |
| **Banks/acquirers** | Direct acquiring, UPI as PSP | bespoke | Case-by-case | Require volume/commitment | Heavy | Low for v1 |

`[OPINION]` **Approach PayU and Easebuzz first, not Razorpay/Cashfree** — they have the strongest incentive to enable a neutral orchestrator because they lose routing share to the big two. Keep Razorpay/Cashfree as *direct merchant integrations* the merchant configures itself (no routing claim), which is the least confrontational posture.

---

## F. Product scope

**MVP (must have):** merchant onboarding + API keys · hosted checkout via 2 providers · payment state machine with ambiguity handling · status verification + reconciliation of transactions to settlements · success/cost dashboard per provider & method · refunds (full) · webhook ingestion with signature verification.

**Defer:** multi-provider auto-routing (needs permission), QR/retail, payment links, mobile app, enterprise RBAC, ML routing, multi-currency, payout/settlement APIs.

**Do not build:** our own UPI stack; card vault; own checkout UI in v1; marketplace/split settlements; anything holding merchant funds.

**First pilot segment** `[OPINION]`: **mid-market e-commerce/D2C, ₹5–50 crore annual GMV, already using 2–3 PAs**. They have the pain (visible failure rates, real card MDR), the data (settlement files), and the sophistication to buy software without needing us to be a PA.

---

## G. Business and financial feasibility

**Revenue options** `[OPINION]`
1. SaaS platform fee (₹15k–₹1.5L/month by GMV band) — clean, fund-neutral, no PA dependency.
2. Per-transaction technology fee (2–5 bps) — scales with value, but small tickets make it invisible revenue.
3. Implementation/integration fee (₹1–5L one-off) — funds the pilot.
4. Referral/revenue share from a partner PA — highest margin, weakest neutrality claim.
5. % of savings ("we cut your costs 8%, keep 25% of it") — compelling pitch, hard to attribute and audit; only viable once reconciliation is trustworthy.

**Cost base** `[ASSUMPTION]` (India, 2026 salaries)
| Item | Annual |
|---|---|
| 5 engineers (2 backend, 1 frontend, 1 SRE, 1 QA) | ₹1.2–1.8 cr |
| Product/ops/partnerships (2) | ₹35–60 L |
| Compliance/legal (part-time + audits) | ₹20–40 L |
| Infra + observability (India region) | ₹12–24 L |
| Sales/marketing | ₹30–60 L |
| **Total** | **₹2.2–3.6 cr/yr** |

**Break-even maths** `[ASSUMPTION, arithmetic]`
- At **3 bps** pricing: ₹3 cr burn ÷ 0.0003 = **₹1,000 cr/yr GMV** (≈₹83 cr/month) to cover costs, before margin.
- At **10 bps**: ₹300 cr/yr (≈₹25 cr/month).
- At **SaaS ₹75k/month ARPU**: **~300 merchants** for ₹2.7 cr ARR.

`[OPINION]` Three hundred paying merchants is a realistic 18–24 month target; ₹83 crore/month GMV of *routed* volume with providers that have banned routers is not. **Therefore price as software, not as a spread.**

**Demonstrating savings honestly** `[OPINION]`
1. Failure recovery: +2 percentage points of success on 25% failure base ≈ 1.5–2% revenue recovered — usually 5–10× larger than MDR savings.
2. Card MDR: 2.0–3.0% typical; routing to lower-cost acquirers can move 10–30 bps on card volume only.
3. UPI: at most 0.40% above ₹2,000, zero below; savings here are small and regulated. Do not headline them.

**Small tickets:** `[OPINION]` Sub-₹500 AOV merchants cannot fund a per-merchant SaaS fee from payment savings; they are a volume play requiring either a PA licence or a partner's rails. Deprioritise.

---

## H. Security and compliance checklist

**Legal facts** `[FACT]`
- PA = aggregates payments **and settles funds** to merchants; PG = technology routing **without handling funds**. Non-bank PA: ₹15 cr net worth at application, ₹25 cr by end of third financial year; authorisation via PRAVAAH.
- PA Directions (15 Sept 2025) consolidate and repeal the 2020 PA-PG guidelines; add PA-Physical; tighten merchant due diligence (KYC/CDD), grievance officer, no marketplace business, no aggregating for un-contracted merchants.
- NPCI: Payee PSP onboards merchants and carries the liability; merchant QR codes require NPCI approval and updated branding from 1 Dec 2026; UPI users cannot be surcharged; "pay by any UPI app" is mandatory.
- RBI card rules: no storage of full card data; tokenisation only; payment system data must be stored in India.

**Checklist**

| Area | Requirement | Status if we stay fund-neutral |
|---|---|---|
| PA classification | Do not collect/settle; no nodal/escrow accounts; no merchant balance ledger | Stay a PG/technology provider `[OPINION]` — get counsel's written opinion |
| Merchant KYC | If we onboard merchants, we inherit PA-grade CDD duties when acting for a PA; if the provider onboards, they own it | Contractually delegate; document it |
| PCI DSS | Never touch PAN/CVV; hosted checkout or provider tokenisation | SAQ-A/A-EP scope at most |
| Data residency | Payment data in India; no cross-border processing | India-region infra, documented subprocessors |
| UPI/QR | Only via Payee PSP; no own QR issuance or TPAP app | Out of MVP |
| Webhooks | HMAC verification (per-provider scheme), replay window, dedupe | Required |
| Secrets | Envelope encryption, per-merchant keys, no logging of secrets | Required |
| Fraud/abuse | Velocity limits, blocklists, device fingerprinting (or partner) | Phase 2 |
| Audit | Immutable event log, admin action trail, 7-year retention where applicable | Required |
| Incident response | Breach notification, RBI reporting obligations where applicable | Policy + runbook |

`[VERIFY]` with an Indian payments lawyer, in writing: (1) whether merchant-side routing software places us in the PG definition only; (2) whether marketing "cost savings" to merchants creates an advisory liability; (3) whether our merchant onboarding data triggers PA-equivalent KYC duties; (4) grievance-redressal obligations for a non-PA technology provider.

---

## I. Better alternative — one recommendation

`[OPINION]` **Do not build a horizontal consumer of provider goodwill. Build a merchant-side payment control plane, sold as software, starting with cost and reconciliation intelligence.**

Concretely:
1. **Positioning:** "We tell you what your payments actually cost and why they fail — and then we help you route, on rails you already own."
2. **Deployment:** merchant-hosted or single-tenant; provider credentials never leave the merchant's infrastructure (this is also the legal and commercial safe harbour).
3. **Wedge:** reconciliation + cost attribution (nobody loves this problem, everybody has it, and the data is the moat for later routing).
4. **Expansion:** routing across the merchant's own accounts where the provider permits; performance data accumulates; only then ML.
5. **Partnerships:** approach PayU/Easebuzz first; treat Razorpay/Cashfree as merchant-direct integrations.

**Trade-offs:** slower revenue than a spread model; enterprise-flavoured sales; you must be excellent at settlement-file parsing. **But** it does not depend on a permission that was already withdrawn, does not require ₹15 crore, and builds the only asset that compounds — data on what actually works, per merchant, per method, per provider.

Alternatives rejected: (a) PA licence — capital and compliance heavy, wrong first move; (b) white-label for a PA — viable fallback if merchant-side sales stall; (c) pure analytics SaaS without routing — weakest defensibility but cheapest to start.

---

## J. Final recommendation to management

1. **Should we build this?** Build *something* in this space; do not build the proposal as written. Approve a 90-day validation, not a build.
2. **Is it technically possible?** Yes. Every component is standard engineering; the hard parts are reconciliation and ambiguity handling, not novelty.
3. **Is it commercially viable?** Only as software/intelligence sold to mid-market merchants, or as a partner-PA white label. Not as a basis-point router competing with Optimizer/FlowWise/Juspay on their own rails.
4. **Biggest blocker:** provider permission. Two of the three largest PAs ended third-party routing in 2025 and sell the competing product. Everything else is secondary.
5. **Validate first (in this order):** (a) written willingness from PayU and Easebuzz to serve an orchestration layer; (b) 15 merchant interviews quantifying settlement/cost pain and willingness to pay ₹50k–₹1L/month; (c) one real reconciliation pilot on a merchant's settlement files; (d) counsel's written opinion on PG-vs-PA classification.
6. **Safest starting model:** fund-neutral, merchant-side software; no money movement, no merchant balances, no QR issuance.
7. **MVP:** 2 providers, hosted checkout, state machine with `PENDING_VERIFICATION`, status verification, reconciliation to settlement, cost/success dashboard, full refunds.
8. **Team and budget:** 5–6 people (2 backend, 1 frontend, 1 SRE, 1 QA/product-ops, part-time compliance), **₹2.2–3.6 crore/year** `[ASSUMPTION]`.
9. **Timeline:** 90 days validation → 6 months to a paid pilot with 3–5 merchants → 12 months before any routing claim. Anything promising production orchestration in 3 months is not credible.
10. **Decisions management must make now:** (a) software vs licence strategy; (b) accept no routing revenue for 12 months; (iii) fund validation (≈₹35–50 L) before committing to the full build; (d) mandate a written legal opinion before any merchant-facing cost-savings claim; (e) name an owner for provider partnerships, because that relationship — not code — determines whether this product can exist.

---

## Sources

1. RBI, *Regulation of Payment Aggregators Directions, 2025* (definitions of PA and PG; capital requirements) — https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12896
2. Khaitan & Co, *Overhaul of the regulatory framework for Payment Aggregators* (3 Oct 2025) — https://www.khaitanco.com/sites/default/files/2025-10/ERGO%20-%20PA%20Master%20Directions%20-%203%20Oct%202025.pdf
3. PIB, *UPI Continues to Remain Free for P2P and 96% of Merchant Transactions* (15 Sept 2026) — https://pib.gov.in/PressReleasePage.aspx?PRID=2310586
4. Business Standard, *UPI gets MDR: how 0.4% compares with debit and credit cards* (Sept 2026) — https://business-standard.com/finance/news/upi-versus-cards-what-merchants-will-pay-under-the-new-mdr-regime-126091600504_1.html
5. NPCI, *UPI Consolidated Circular* (18 Sept 2026) — merchant onboarding, QR rules, MDR — https://www.npci.org.in/uploads/UPI_Consolidated_Circular_0641e910f7.pdf
6. NPCI, *Role of PSP/TPAP in UPI* (via Axis Bank) — https://www.axis.bank.in/docs/default-source/default-document-library/roles-and-responsibilities-of-npci-psp-and-tpaps-in-unified-payments-interface.pdf
7. Mint, *Why Razorpay and Cashfree are ditching Juspay* (21 Jan 2025) — https://www.livemint.com/industry/razorpay-cashfree-juspay-mint-explainer-fintech-industry-online-payments-orchestration-platform-phonepe-11737442858328.html
8. The Head and Tale, *Razorpay, Cashfree end ties with Juspay* (20 Jan 2025; discontinuation effective 30 Apr 2025) — https://theheadandtale.com/to-the-point/exclusive-razorpay-cashfree-end-ties-with-juspay/
9. Moneycontrol, *Merchants left fuming…* (29 Jan 2025) — https://www.moneycontrol.com/technology/merchants-left-fuming-after-payment-gateway-firms-try-to-work-around-juspay-article-12922378.html
10. Razorpay, *Optimizer* — https://razorpay.com/optimizer-intelligent-payments-routing · docs: https://razorpay.com/docs/payments/optimizer
11. Cashfree, *FlowWise overview* — https://www.cashfree.com/docs/payments/flowwise/overview · launch note (13 Dec 2023) — https://www.cashfree.com/news-room/cashfree-payments-launches-indias-first-self-hosted-payments-orchestration-platform-flowwise
12. Razorpay webhook signature (hex HMAC-SHA256, raw body) — https://raw.githubusercontent.com/razorpay/markdown-docs/master/webhooks/validate-test.md
13. Cashfree webhook signature (base64 HMAC over timestamp+body) — https://www.cashfree.com/docs/payments/online/webhooks/signature-verification
14. Cashfree API auth + idempotency — https://www.cashfree.com/docs/api-reference/authentication · https://www.cashfree.com/docs/api-reference/payments/latest/orders/create-order
