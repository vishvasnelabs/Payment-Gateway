# Change summary — Product Proposal (Final)

**New document:** `~/Desktop/Payment_Orchestration_Platform_2026-12/Documents/India_First_Payment_Orchestration_Product_Proposal_Final.docx`
**Replaces:** `~/Downloads/India_First_Unified_Payment_Orchestration_Platform.docx`
**Markdown source kept for future edits:** `Documents/proposal_final.md` · **Figure asset:** `Assets/payment_flow.png`
**Date:** 2026-12-02 · Original verification report was not modified.

---

## 1. What changed from the previous document

| Area | Previous version | Final version |
|---|---|---|
| Structure | 6 sections, prose-heavy, one flow list | Same 6 sections, now with named subsections in section 6, 11 tables, 1 diagram, and a contents page |
| Differentiation | Six generic differentiators, four of which Hyperswitch already ships | Three specific ones — UPI operations, structural neutrality, merchant-side deployment — each explained in business terms |
| Competitor treatment | "Some platforms offer cost visibility" | Named modules of Hyperswitch (routing, recovery, cost observability, reconciliation, vault) and the two paid orchestration products (Optimizer, FlowWise) |
| Provider reality | One hedged sentence: "do not assume every provider allows third-party routing" | The January 2025 Razorpay/Cashfree exit, the 30 April 2025 effective date, a provider table, and the rule that an API is not permission |
| UPI costs | Not mentioned | The September 2026 framework with all five rate bands, plus explicit separation of MDR, provider charges and our own fee |
| Regulation | "Obtain legal advice" | PG vs PA definitions, fund-neutrality as a design principle, ₹15 crore / ₹25 crore thresholds, and the written-opinion gate |
| QR responsibility | Not addressed | Payee PSP responsibility, NPCI approval of merchant QR codes, the 1 December 2026 branding rule, and what we can and cannot do |
| Pilot | No pilot | 3 merchants, 2 providers, 4-week baseline, 30-day window, 7 metrics, targets set only after baseline |
| Evidence status | None | Section 6.8 table separating verified facts from open questions and proposals |
| Writing | Feature-descriptive | Decision-oriented: what we build, what we refuse to do, what must be true before launch |

Deliberately kept from the original: the payment-status rule, the "what we should avoid promising" discipline, and the conditions-before-launch checklist. These were the strongest parts of the earlier draft.

---

## 2. Strategic recommendations incorporated

| Recommendation (from the verification report) | Where it appears |
|---|---|
| A. Rebuild differentiation around UPI operations, neutrality and merchant-side deployment | Section 5 (5.1–5.3), plus "What we will not claim" |
| B. Address the provider permission problem explicitly; start with PayU and Easebuzz | Section 6.2 |
| C. Correct the UPI cost assumptions; separate MDR from our fee | Section 6.3 |
| D. Add a regulatory position with PG vs PA and fund neutrality | Section 6.4 |
| E. Explain UPI QR responsibilities and who may issue QR codes | Section 6.5 |
| F. Include the UPI Gateway caveat on the unofficial Paytm verifier and account rotation | Section 1 |
| Measurable pilot with no invented targets | Section 6.6 and the metrics table |
| Claim register separating verified / to confirm / proposed | Section 6.8 |
| Marketplaces excluded unless fund-neutral | Section 6.1 (target list omits marketplaces) |

---

## 3. Facts independently verified before inclusion

| Fact | Source | Date checked |
|---|---|---|
| UPI P2M ≤ ₹2,000 free; > ₹2,000 at 0.40% capped ₹300; ₹5 flat for railways, telecom, insurance, fuel, agri; capital markets 0.02% capped ₹300; small P2PM merchants zero | PIB release 2310586, Ministry of Finance | 2026-12-02 |
| PG and PA definitions; PA net-worth ₹15 crore at application, ₹25 crore by end of third financial year | RBI Master Direction on Regulation of Payment Aggregators (updated 11 Nov 2026) | 2026-12-02 |
| Merchant QR approval, Payee PSP liability, 1 December 2026 branding deadline | NPCI UPI Consolidated Circular (18 Sept 2026) | 2026-12-02 |
| Razorpay and Cashfree ending third-party routing support, effective 30 April 2025 | Provider statements reported in the press | 2026-12-02 |
| Hyperswitch is Apache 2.0 and ships routing, recovery, cost observability and reconciliation as modules | Project repository and documentation | 2026-12-02 |
| UPI Gateway feature list | Application cloned, built and run locally | 2026-12-01 |

---

## 4. What remains unresolved

| Question | Why it matters | Owner |
|---|---|---|
| Do PayU and/or Easebuzz permit this model in writing? | Without it there is no routing capability and the product is advisory only | Business leadership |
| Operational start date of the UPI MDR framework | Cost claims and pilot economics depend on it | Analyst / providers |
| Legal opinion on PG vs PA for the proposed operating model | Determines whether merchant-facing launch is possible | Counsel |
| Will merchants pay a subscription of the size assumed? | Determines viability | Pilot |
| Is settlement-reconciliation data available at each provider's plan tier? | Determines whether cost intelligence works from day one | Partnerships |
| Will merchants accept an agent in their infrastructure? | Determines deployment model | Pilot security review |

---

## 5. Self-review performed on the final file

- Read end to end after generation: 6 top-level sections, 12 subsections, 11 tables, 1 figure.
- Removed a leftover `<!-- FIGURE: flow -->` placeholder that survived the Markdown conversion.
- Folded the closing recommendation into section 6.9 so the document keeps exactly the six-section structure requested.
- Every table normalised to the 170 mm text column; package validates with no issues; no stray Markdown markers in the output.
- Page count is approximately 7–8 pages by content volume; a true paginated render needs Word or LibreOffice, neither installed on this machine.
