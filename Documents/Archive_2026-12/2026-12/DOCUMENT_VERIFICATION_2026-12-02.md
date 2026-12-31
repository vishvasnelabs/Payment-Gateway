# Verification — "India-First Unified Payment Orchestration Platform" (product proposal)

**Document verified:** `~/Downloads/India_First_Unified_Payment_Orchestration_Platform.docx` (187 lines, 6 sections)
**Verified on:** 2026-12-02 · **Method:** claim-by-claim check against primary sources, plus first-hand inspection of both platforms it cites (Hyperswitch source and README; UPI Gateway cloned, built and run locally on 2026-12-01).

**Verdict:** **Factually sound, strategically incomplete.** I found **no false factual claims** — every statement about Hyperswitch, the UPI Gateway project and payment practice is defensible. But the document omits the four facts that decide whether the product can exist, and its differentiation section overlaps almost entirely with what Hyperswitch already ships as named modules.

---

## 1. Claim-by-claim verification

### §1 — Hyperswitch

| Claim | Verdict | Evidence |
|---|---|---|
| "Payment orchestration platform… connect to supported providers through a common integration" | ✅ Correct | README: "Open source, composable payments platform"; Apache 2.0 |
| "Connects with multiple payment gateways and PSPs through supported connectors" | ✅ Correct | Routing module names Stripe, Adyen, Braintree, Worldpay, Checkout.com "and 120+ others" |
| "Common payment APIs and checkout options" | ✅ Correct | Core product |
| "Payment routing and configurable routing rules" | ✅ Correct | "Intelligent Routing" module |
| "Retries and recovery features, depending on the payment flow" | ✅ Correct | "Revenue Recovery" module — retries tuned by BIN/region/method, penalty budgets |
| "Payment tracking, reconciliation, cost visibility and operational reporting" | ✅ Correct — and understated | Separate shipped modules: **Reconciliation** ("2-way and 3-way reconciliation"), **Cost Observability** ("detect hidden fees, downgrades and penalties") |
| "UPI through compatible connectors; exact options depend on connector" | ✅ Correct and properly hedged | Connector-level capability, not universal |

### §1 — UPI Gateway project

I cloned, built and ran this application locally (Laravel 12, MySQL) before verifying, so these are first-hand:

| Claim | Verdict | Evidence from the running code |
|---|---|---|
| "UPI QR-code and UPI Intent payment flows" | ✅ Correct | `upi://pay` intent construction in `Order`/`OrderService`; `bacon/bacon-qr-code` dependency for QR |
| "Merchant-specific UPI account configuration" | ✅ Correct | `payment_accounts` table, per-merchant accounts |
| "Hosted checkout and merchant management" | ✅ Correct | Public routes `/pay/{order}`, `/pay/{order}/status`, `/pay/{order}/start`, `/pay/{order}/return` |
| "Multiple UPI account configuration and rotation controls" | ✅ Correct | `rotation_mode` (`random`/`default`) + `daily_limit` columns, `add_rotation_and_daily_limits` migration |
| "Payment tracking, webhooks and a dashboard" | ✅ Correct | Admin + merchant dashboards; HMAC-SHA256 webhooks with timestamp window and event IDs |
| "Manual UTR submission and review" | ✅ Correct | UTR handling in `CheckoutController`, `OrderController`, `TransactionDebuggerController` |

⚠️ One caveat the document should carry: that project's **Paytm for Business** verifier is self-described as *unofficial/experimental* (it polls a legacy endpoint), and its **account rotation** feature sits close to the line the document itself draws in §5 ("do not rotate accounts to bypass provider limits").

### §4–§5 — Payment practice rules

| Rule | Verdict |
|---|---|
| "Never treat a pending/unknown payment as failed; check status before another attempt" | ✅ Correct — this is the single most important rule in orchestration |
| "Don't promise every payment succeeds or always the cheapest route" | ✅ Correct |
| "Don't promise zero fees; charges depend on type, category, agreements, rules" | ✅ Correct — and more true since the Sept 2026 UPI MDR framework |
| "Don't assume every provider supports every UPI flow or allows third-party routing" | ✅ Correct — but see §3 below: this is the decisive fact, stated too gently |
| "Don't treat customer-submitted UTR as proof of payment" | ✅ Correct — a UTR is a claim, not a settlement record |
| "Don't rotate accounts or split payments to bypass limits" | ✅ Correct — and this is exactly where the UPI Gateway's rotation feature needs a guardrail |

### §6 — Business model and sequencing

| Claim | Verdict |
|---|---|
| Subscription / usage / add-on revenue, transparent and separate from provider charges | ✅ Commercially coherent; consistent with the market (SaaS works, spread-taking does not without a licence) |
| "Any transaction-linked pricing must be reviewed against provider contracts and regulations" | ✅ Correct — but the document does not say *what* regulation, or why |
| "Confirm provider permission in writing before launch" | ✅ Correct — and it is the gate this project will live or die on |

---

## 2. Factual errors found

**None material.** No invented statistics, no misattributed capabilities, no false regulatory claims, no fabricated benchmarks. The document is unusually disciplined on this — it avoids the usual "40% cost savings" and "10% success uplift" claims that competitors publish.

Two precision notes:

1. §1 lists Hyperswitch's capabilities as a single bundle; in reality they are **separately licensed/marketed modules** (Cost Observability, Revenue Recovery, Vault, Intelligent Routing, Reconciliation, Alternate Payment Methods). This matters for the differentiation argument, not for accuracy.
2. §1 attributes the UPI Gateway description to "published project information". It is accurate, but a stronger statement is available: the features were verified by running the application.

---

## 3. Omissions that change decisions

These are the gaps between "true" and "useful". Ordered by how much they change the plan.

### O1 — The regulatory line is never named (severity: high)
The document says "obtain Indian legal and compliance advice" but never states the test that determines the company's status. RBI's 2025 Directions define a **Payment Aggregator** as an entity that aggregates payments *and subsequently settles funds*; a **Payment Gateway** is "technology infrastructure to route and facilitate processing… without any involvement in handling of funds". Non-bank PA authorisation requires **₹15 crore net worth at application, ₹25 crore by the end of the third financial year**, plus merchant KYC/CDD duties.

*Why it matters:* the product only works as a PG-shaped, fund-neutral layer — and that is a behavioural test, not a label. Any later drift into collection accounts, merchant balances, splits or payouts flips the classification.

**Suggested text:** "Our model is technology-only and fund-neutral: settlement remains provider → merchant. We will obtain a written opinion confirming this before any merchant-facing launch, and any feature that touches funds requires a new decision."

### O2 — The orchestration permission problem is under-stated (severity: high)
§5 says "do not assume every provider allows third-party routing". The verified position is sharper: in **January 2025 Razorpay and Cashfree told merchants they would discontinue PA/PG support for third-party routing platforms, effective 30 April 2025**; PhonePe had already done so. Both now sell their own orchestration — **Razorpay Optimizer** and **Cashfree FlowWise** (which itself integrates Razorpay, PayU, Paytm, PhonePe, Easebuzz, CCAvenue, Stripe).

*Why it matters:* the two most obvious integration targets have withdrawn precisely the permission this product needs, and compete with it directly. A single hedged sentence understates a market fact that should drive the partnership strategy.

**Suggested text:** name the January 2025 exits, and state the consequence: approach PayU/Easebuzz first; keep Razorpay/Cashfree as merchant-owned direct integrations rather than claimed routing targets.

### O3 — The cost story is out of date (severity: medium-high)
§5 correctly says charges depend on rules, but does not mention that the rules changed: from the **September 2026 framework**, UPI P2M above ₹2,000 carries **0.40% MDR (capped ₹300)**, ₹5 flat for fuel/railways/insurance/utilities/agri, 0.02% for capital markets, zero below ₹2,000 and zero for small P2PM merchants.

*Why it matters:* the product's "cost intelligence" pitch was built on the assumption that UPI is free and only cards cost money. That is no longer true, and it changes which merchants care and when. (Public reporting still conflicts on whether the framework is live or deferred — verify before quoting a rate.)

**Suggested text:** add one line naming the 2026 MDR framework and noting that UPI cost optimisation is now regulated rather than absent.

### O4 — NPCI's UPI constraints are missing (severity: medium)
The document promises "strong UPI operations", "UPI management (Intent and QR)". Verified NPCI rules constrain that: merchant onboarding and liability sit with the **Payee PSP**; app/mobile-web merchants must enable Intent while other web merchants use dynamic QR; "pay by any UPI app" is mandatory; users may not be surcharged; merchant QR codes need NPCI approval and updated branding from **1 December 2026**.

*Why it matters:* QR issuance and UPI merchant onboarding are partner capabilities, not build items. A product that implies otherwise will over-promise in the first merchant conversation.

### O5 — The differentiation claim overlaps with a free competitor (severity: high, commercially)
§5 lists six differentiators: India-first UPI experience, intelligent switching, merchant-specific cost view, easy onboarding, explainable decisions, one operational view. Four of the six are shipped Hyperswitch modules today — Cost Observability, Revenue Recovery, Intelligent Routing, Reconciliation — under Apache 2.0, free to self-host.

*Why it matters:* "we show real costs and reconciliation" is not a wedge when the open-source competitor does both. The defensible differences are narrower and should be named as such: (i) **India UPI operations** done properly under NPCI rules, (ii) **commercial neutrality** (structurally unable to prefer one PA), (iii) **merchant-side deployment** so credentials never leave the merchant, (iv) **explainability as an artefact** (a persisted, replayable decision record), not a dashboard.

### O6 — No measurable value hypothesis (severity: medium)
The document says results "must be measured" but defines no metric, baseline or target. A proposal that cannot fail cannot be approved confidently.

**Suggested text:** one sentence with a number and a method — e.g. "pilot success = ≥2 percentage points of recovered success rate on the merchant's own baseline, measured over 60 days against a pre-registered definition; verified against provider settlement data."

### O7 — Marketplaces named as a target segment (severity: low, but legal)
"Online marketplaces and digital platforms" is qualified ("where their operating model and provider agreements permit"), which is right — but marketplaces that split or hold funds are PA territory. Say it explicitly, or the first marketplace conversation will be wasted.

---

## 4. What the document gets right that most proposals don't

Worth preserving verbatim in any revision:

- The **payment-status rule** (§4) — never treat an unknown result as failed.
- The **"what we should avoid promising"** list (§5) — including no zero-fee promise, no "always cheapest", and no UTR-as-proof.
- **Conditions before launch** (§6) — written provider permission, provider-by-provider validation, legal advice, security and support readiness, measured claims.
- Framing as **"quality of the combined merchant experience"** rather than claiming routing is new (§2).

These are the parts that make the document credible. A revision should add facts around them, not replace them.

---

## 5. Recommended edits (minimal set)

1. §1: replace "published project information describes" with "verified by running the application" (stronger, and true).
2. §1: note that Hyperswitch's listed capabilities are separate modules, so the comparison is module-to-module.
3. §2/§5: replace the generic "some platforms offer cost visibility" with the specific competitive set (Optimizer, FlowWise, Hyperswitch modules) and name the three defensible differences.
4. New sub-section in §6: **Regulatory position** — PG vs PA definition, fund-neutrality as an invariant, ₹15cr/₹25cr threshold, written opinion as a gate.
5. §5: add the January 2025 provider exits and the partnership consequence.
6. §5: add the 2026 UPI MDR line.
7. §6: add the measurable pilot definition (one metric, one baseline, one window).
8. §6: spell out why marketplaces are excluded unless fund-neutral.

---

## 6. Sources used for verification

1. Hyperswitch repository README and licence (Apache 2.0; modules; 120+ connectors; 45.9k stars) — https://github.com/juspay/hyperswitch
2. UPI Gateway repository, cloned and run locally 2026-12-01 — https://github.com/mynkdev-21/upi-gateway
3. RBI, *Regulation of Payment Aggregators Directions, 2025* — https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12896
4. Razorpay/Cashfree ending third-party routing, Jan 2025 (effective 30 Apr 2025) — https://theheadandtale.com/to-the-point/exclusive-razorpay-cashfree-end-ties-with-juspay/
5. Razorpay Optimizer — https://razorpay.com/docs/payments/optimizer · Cashfree FlowWise — https://www.cashfree.com/docs/payments/flowwise/overview
6. UPI MDR framework, Sept 2026 — https://pib.gov.in/PressReleasePage.aspx?PRID=2310586
7. NPCI UPI Consolidated Circular (merchant onboarding, QR, PSP liability) — https://www.npci.org.in/uploads/UPI_Consolidated_Circular_0641e910f7.pdf
