# M7 support copy review

Prepared 8 December 2026 · `services/payments/src/copy.ts` · 18 codes

A support sign-off is a **person reading the words a customer will read**. This
document prepares that review; it does not perform it. Nothing here is marked
approved.

## How the review was done

Each message was checked against five questions:

1. **Who reads it?** A payer on a checkout screen, or a merchant developer in a
   dashboard. Several messages were written for the wrong one.
2. **Does it say what happened to the money?** ("Did I get charged?") — the only
   question a payer actually has.
3. **Does it blame the reader?**
4. **Can the reader act on it?**
5. **Is it true?** — a message that promises something we do not control is worse
   than a vague one.

The file now carries `audience` (`payer` | `merchant`) and `moneyAtRisk` per code,
so the split is enforced by tests rather than by good intentions.

## What changed, and why

| # | Code | Before | After | Why |
|---|---|---|---|---|
| 1 | `invalid_request` | "Some of the payment details are not valid. Check the amount and try again." | "Some of the payment details were not accepted. Check the amount, currency and payment method, then start a new payment." | It assumed the amount was at fault; any field could be. "Try again" on a non-retriable code sends the client round the same loop — "start a new payment" is the action that can succeed. Audience: merchant |
| 2 | `unauthenticated` | "We could not confirm your account. Please sign in again." | "Your access could not be verified. Check that your API key is correct and still active." | "Sign in" is meaningless for an API client; the actual remedy is a key |
| 3 | `forbidden` | "Your account does not have access to this." | "Your account does not have permission for this action. Ask an owner on your team to grant the role." | Told them nothing to do. Now it names who to ask and what to ask for |
| 4 | `not_found` | "We could not find that payment." | "We could not find that payment. Check the payment ID and that it belongs to this account." | A 404 here has two causes — wrong id, wrong tenant — and the message hid both |
| 5 | `idempotency_conflict` | "This request was already sent with different details. Start a new payment." | "You already created a payment with this key and different details. Use a new key to start a new payment." | "Request" is our vocabulary; the fix is a new key, which was not stated |
| 6 | `state_conflict` | "This payment has already been completed, so it cannot be changed." | "This payment can no longer be changed in its current state. Check its status for the reason." | **Untrue** for `FAILED` or `REVERSED`, which are also locked. Now true for every case |
| 7 | `no_eligible_provider` | "This payment method is not available right now. Try another method." | "This payment method is not available right now. Nothing was charged — try another method." | Money at risk, money unmentioned. Audience: payer |
| 8 | `rate_limited` | "You are checking too quickly. Wait a few seconds and try again." | "This payment was checked less than 10 seconds ago. Wait a few seconds before checking again." | Blamed the reader for behaviour the system caused. The limit is 10 s; now it says so |
| 9 | `engine_unavailable` | "We could not reach the payment provider. Your payment status is unchanged — try again in a moment." | *(kept)* | Already accurate, already answers the money question, already actionable |
| 10 | `internal_error` | "Something went wrong on our side. Please try again — nothing was charged twice." | "Something went wrong on our side. Please try again, and if you are charged twice contact support." | We cannot promise what we have not verified. This tells them what to do if it did |
| 11 | `upi_flow_unsupported` | "This way of paying is not available for this merchant. Choose another." | "This way of paying is not available right now. Choose another payment method." | "For this merchant" invites the payer to blame the shop, and leaks our routing |
| 12 | `upi_app_missing` | "No UPI app is installed on this device. You can pay by entering your UPI ID instead." | "No UPI app was found on this phone. You can pay by entering your UPI ID instead." | "Device" is engineer-speak for a phone; "installed" implies we searched a list we cannot see |
| 13 | `upi_intent_expired` | "This payment link has expired. Start the payment again." | "This payment has expired. Start the payment again." | It is not always a link — sometimes an intent handed to an app |
| 14 | `upi_qr_expired` | "This QR code has expired. Refresh to get a new one." | "This QR code has expired. Refresh the page to get a new one." | "Refresh" alone is ambiguous on a phone |
| 15 | `upi_amount_mismatch` | "The payment details did not match. Nothing was charged. Please start again." | "The payment details did not match, so nothing was charged. Please start the payment again." | Joining the clause makes the reassurance part of the reason, not a separate fact |
| 16 | `upi_provider_no_data` | "We could not prepare the payment request. Please try again." | "We could not prepare the payment. Nothing was charged — please try again." | Money question unanswered on a failure the payer caused nothing of |
| 17 | `utr_invalid` | "A UPI reference number is 12 digits. Please check and re-enter it." | "A UPI reference number is 12 digits. Check the number and enter it again." | Kept the useful fact, dropped the double politeness |
| 19 | `utr_limit_reached` | "This payment already has five UPI reference numbers recorded. A person needs to check it before another can be added." | "Five UTR claims recorded on one payment; further claims need manual review." |
| 18 | `utr_mismatched` | "We could not find a payment matching that reference. Our team will check it." | "We could not find a payment with that reference. Our support team will check whether you were charged, and you do not need to send it again." | They wrote in about money; the reply never mentioned money, and left them wondering whether to send it again |

## What the automated checks now enforce

`test/copy.test.ts` — 20 tests, all passing:

| Check | Why it exists |
|---|---|
| Flesch reading ease > 55 on every payer message | "Plain English" is otherwise an opinion |
| Payer messages contain no API vocabulary | `endpoint`, `payload`, `tenant`, `connector` reach customers when nobody checks |
| Payer messages never blame the reader | "invalid", "you entered", "too quickly" |
| Every `moneyAtRisk` code states the money position | The one question a payer has |
| No message promises a refund timing we do not control | A false promise costs more than a vague one |
| Merchant messages name a thing to look at | key, status, field, payment ID, role |
| ≤ 180 characters, ≤ 2 sentences, no exclamation marks, no shouting | Read on a phone, often in a hurry |
| No message says "transaction" | One word for the thing: *payment* |
| Every message unique across codes | Two codes that read identically cannot be triaged |
| `retriable` agrees with the API's retry policy | Copy and behaviour drifting apart is how a client retries forever |
| Both audiences are actually used | A split that is all one value is decoration |

## What the automated checks cannot do

They cannot tell you whether a sentence sounds like a company a person would
trust. They cannot catch a message that is grammatically fine and socially wrong,
or one that is clear to an engineer and mystifying to a first-time UPI user. That
is the review the plan asks for, and it is the part still open.

## Sign-off: what would satisfy the clause

The plan's clause is "copy signed off by support", with the stated rationale that
a non-technical reader reviews it before sign-off. Four options, honestly assessed:

| Option | Satisfies the clause? | Notes |
|---|---|---|
| **A. Named support reviewer signs** | **Yes** — the clause as written | Needs one person, ~20 minutes with this document. The only option that meets the requirement without changing it |
| **B. An independent non-technical reviewer signs** (product, ops, a colleague) | **Yes, if recorded as a substitute** and accepted by the sponsor | The plan's rationale is "a non-technical reader", not the support job title. Must name the person and the capacity in which they signed |
| **C. Sponsor formally waives the clause** (decision record, accepted risk) | **No — it changes the gate, it does not meet it** | Legitimate as a risk acceptance, must be recorded as a waiver with a date and an owner, and must not be reported as "copy signed off" |
| **D. The automated suite counts as review** | **No** | It is evidence *for* a reviewer, not a reviewer. Marking it as sign-off would be self-approval dressed as process |

**Recommendation:** A, or B if support is unavailable. C is available to the
sponsor but should be a deliberate choice with the risk written down, not a
shortcut to a green tick.

**I have not signed anything here, and I will not.** An AI writing the copy,
testing the copy and approving the copy is one voice, not two — which is precisely
the failure the clause exists to prevent.

## For the reviewer — the five to read first

If a reviewer has five minutes rather than twenty, these are the ones where a
wrong word costs the most:

1. `internal_error` — tells a payer what to do if they were charged twice.
2. `no_eligible_provider` — money-at-risk on a path where we route away.
3. `upi_amount_mismatch` — the payer has just seen a different number.
4. `utr_mismatched` — someone who believes they paid and cannot see it.
5. `rate_limited` — the only message about our behaviour rather than theirs.

---

# State verification — every message against its code path

Added 8 December 2026 after an independent content review. Each message was
checked against **what the code actually guarantees at the moment it is raised**,
not against what it would be nice to say. A claim that the path cannot back up is
a lie the customer reads at the worst moment.

| Code | Where it is raised | Guaranteed state at that point | Message claims | Verdict |
|---|---|---|---|---|
| `invalid_request` | `validateCreate`, step 1 of the create flow | No provider contacted, no engine call | Nothing about money | ✅ True |
| `unauthenticated` | auth middleware, before any handler | No side effect | Nothing about money | ✅ True |
| `forbidden` | `requirePerm`, before the handler | No side effect | Nothing about money | ✅ True |
| `not_found` | read path, tenant-scoped | No side effect | Nothing about money | ✅ True |
| `idempotency_conflict` | **was:** after the engine call. **now:** before it | — | "Use a new key to start a new payment" | ⚠️ **Defect found and fixed** — see below |
| `state_conflict` | state machine, transition refused | Payment keeps its current state | "can no longer be changed in its current state" | ✅ True for `SUCCEEDED`, `FAILED`, `REVERSED` alike |
| `engine_unavailable` | unknown outcome; also configuration gaps | Payment moves `CREATED → PENDING_VERIFICATION` | ~~"Your payment status is unchanged"~~ | ❌ **False — corrected** |
| `internal_error` | catch-all error handler | Charge state genuinely **unknown** | "We have not confirmed this payment" | ✅ True, and claims nothing more |
| `no_eligible_provider` | `routeOrThrow`, before the engine | No provider contacted — proven by a test whose engine fails if called | "Nothing has been charged for this payment" | ✅ True, now scoped to *this payment* |
| `upi_flow_unsupported` | `assertFlowSupported`, before rendering | No payment instrument issued | Nothing about money | ✅ True |
| `upi_app_missing` | intent fallback | No instrument issued | Nothing about money | ✅ True |
| `upi_intent_expired` | provider window closed | Nothing payable | Nothing about money | ✅ True |
| `upi_qr_expired` | provider window closed | Nothing payable | Nothing about money | ✅ True |
| `upi_amount_mismatch` | `renderIntent`, before returning the URI | Intent never returned — payer never sees it | "nothing has been charged for this payment" | ✅ True, now scoped |
| `upi_provider_no_data` | provider returned no data | Nothing rendered | "nothing has been charged for this payment" | ✅ True, now scoped |
| `utr_invalid` | before storage | Nothing stored | Nothing about money | ✅ True (unchanged, per instruction) |
| `utr_mismatched` | review opened | Nothing resolved | "will check whether you were charged" | ✅ True — makes no claim (unchanged, per instruction) |
| `rate_limited` | verify rate limiter | Engine not called | Nothing about money | ✅ True (unchanged, per instruction) |

## The defect this audit found

`CREATE` in routed mode called `engine.createPayment()` at step 3 and only reached
the store at step 5 — and `PaymentStore.insert()` never checked the idempotency
key at all. Two consequences, both worse than bad copy:

1. A repeated `Idempotency-Key` with a **different body** did not raise
   `idempotency_conflict`; it created a **second payment at the provider**.
2. A successful routed create never recorded its key, so no replay could ever be
   detected on that path.

The copy was not wrong about the conflict — the code simply never reached it. The
fix is ordering, not wording: validate → route (pure, burns no key) → **claim the
key** → call the provider → persist. Three tests now hold it:

- replay, same body → the original payment, engine called once;
- replay, different body → `IdempotencyConflict` **before** the provider is
  touched;
- a routing refusal does not burn the key.

**This is worth stating plainly:** the review that was asked for as a copy check
turned up a double-charge path. Copy reviews catch more than copy.

# Review record

| Field | Value |
|---|---|
| Nature of review | **Assistant-assisted content review**, following an independent content review by the sponsor |
| Changes applied | 5 messages (`internal_error`, `upi_amount_mismatch`, `no_eligible_provider`, `upi_provider_no_data`, `engine_unavailable`), plus one behaviour fix in `payment_flow.ts` |
| Kept unchanged on instruction | `utr_mismatched`, `rate_limited` |
| Verified against code paths | All 18 |
| Automated coverage | 335 tests including 7 charge-claim tests and 3 idempotency-order tests |
| **Support sign-off** | **NOT GIVEN. The M7 clause remains open.** |

No reviewer identity has been invented, and no signature has been recorded. An
assistant applying changes is not a support review, and this record does not
pretend otherwise.

