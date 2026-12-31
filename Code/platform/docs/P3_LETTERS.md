# P3 letters — ready to send

Copy, paste into email, send. Both letters ask the same five questions in the
same order so the answers can be compared. Ask for a written reply; if a call
happens, summarise it and send the summary back for confirmation.

Reference numbers matter — put them in the subject line and log the reply against
them in `Documents/p3/P3_RESPONSE_REGISTER.csv`.

---

## Letter 1 — Razorpay

**To:** partnerships@razorpay.com (cc: your account manager)
**Subject:** NELABS-PERM-RZP-01 — written confirmation requested: orchestration, delegated API access, webhooks

Dear Partnerships team,

Nelabs Technologies operates a payment orchestration platform for Indian merchants. A merchant using our platform holds its own account with you. Our platform decides which of the merchant's approved providers should receive a given payment, creates the payment through your API on the merchant's instruction, reads its status, and initiates refunds when the merchant asks.

**We do not receive, hold, pool, split or settle merchant funds.** No money passes through Nelabs at any point. The customer pays you; you settle to the merchant's own bank account. We hold no nodal or escrow account and have no direct connection to UPI, NPCI or any bank rail. Your settlement relationship is with the merchant, unchanged.

We ask for written confirmation of five things:

1. That multi-provider orchestration is permitted under your merchant terms — that a merchant may route some payments to you and others to a different provider, chosen by software acting on the merchant's instruction.
2. That a merchant may authorise a technology provider to create, read and verify payments through your API on its behalf, and what form that authorisation must take.
3. That payment and refund webhooks may be delivered to a Nelabs endpoint, and whether they may also be delivered to the merchant directly.
4. That refunds may be initiated through your API by a technology provider acting on the merchant's written instruction.
5. Whether you operate a partner or platform programme under which we would be registered, and what it requires of us — certification, security review, audited financials, or a deposit.

We would be glad to complete any security questionnaire. Please reply in writing by **15 January 2027**; if the answer to any question is no, we would rather know now than after integration.

Kind regards,
[Name] · Nelabs Technologies

---

## Letter 2 — Cashfree

**To:** partnerships@cashfree.com (cc: your relationship contact)
**Subject:** NELABS-PERM-CF-01 — written confirmation requested: orchestration, delegated API access, webhooks

Dear Partnerships team,

Nelabs Technologies operates a payment orchestration platform for Indian merchants. A merchant using our platform holds its own account with you. Our platform decides which of the merchant's approved providers should receive a given payment, creates the payment through your API on the merchant's instruction, reads its status, and initiates refunds when the merchant asks.

**We do not receive, hold, pool, split or settle merchant funds.** No money passes through Nelabs at any point. The customer pays you; you settle to the merchant's own bank account. We hold no nodal or escrow account and have no direct connection to UPI, NPCI or any bank rail. Your settlement relationship is with the merchant, unchanged.

We ask for written confirmation of five things:

1. That multi-provider orchestration is permitted under your merchant terms — that a merchant may route some payments to you and others to a different provider, chosen by software acting on the merchant's instruction.
2. That a merchant may authorise a technology provider to create, read and verify payments through your API on its behalf, and what form that authorisation must take.
3. That payment and refund webhooks may be delivered to a Nelabs endpoint, and whether they may also be delivered to the merchant directly.
4. That refunds may be initiated through your API by a technology provider acting on the merchant's written instruction.
5. Whether you operate a partner or platform programme under which we would be registered, and what it requires of us — certification, security review, audited financials, or a deposit.

We would be glad to complete any security questionnaire. Please reply in writing by **15 January 2027**; if the answer to any question is no, we would rather know now than after integration.

Kind regards,
[Name] · Nelabs Technologies

---

## Attachment — fund-flow annex (send with both)

Five movements. Nelabs appears in none of the ones that carry money.

| # | Movement | Who moves the money | Nelabs's role |
|---|---|---|---|
| M1 | Customer pays at checkout | Customer → provider | None; checkout is the provider's page or a provider-issued intent |
| M2 | Provider authorises and captures | Provider | Reads status, never asserts it |
| M3 | Provider settles to merchant | Provider → merchant bank account | None; we may read a settlement report |
| M4 | Merchant pays Nelabs its technology fee | Merchant → Nelabs, monthly invoice | Billing only, never a deduction from a payment |
| M5 | Refund returns money to the customer | Provider → customer, on the merchant's instruction | Initiates the instruction; moves nothing |

If any reviewer reads M4 as a deduction from M3, that is the misunderstanding this annex exists to remove: the fee is invoiced separately and never netted off a settlement.

---

## Counsel brief — send as-is

The eight questions are on pages 2–3 of `Documents/P3_COMPLIANCE_PACK_v1.0_2026-12-08.pdf` (§1). Ask for: a written opinion, fifteen pages maximum, a one-page answer to Q1 and Q2 at the front, and an explicit "may operate / may operate with conditions / may not".
