/**
 * P7 7.3 — error taxonomy and copy.
 *
 * Three audiences, and mixing them is the mistake this file exists to avoid:
 *
 *   payer     — on a checkout screen. No API words, no blame, and always says
 *               what happened to their money.
 *   merchant  — a developer or ops person reading a dashboard or an API response.
 *               They need to know which field or key to look at.
 *   operator  — our own support agent. Needs the next action, not a diagnosis.
 *
 * Every code states whether money may be in doubt, because "did I get charged?"
 * is the only question a payer actually has.
 */
import type { ErrorCode } from "./errors.js";

export type UpiErrorCode =
  | "upi_flow_unsupported"
  | "upi_app_missing"
  | "upi_intent_expired"
  | "upi_qr_expired"
  | "upi_amount_mismatch"
  | "upi_provider_no_data"
  | "utr_invalid"
  | "utr_mismatched"
  | "utr_limit_reached";

export type AnyErrorCode = ErrorCode | UpiErrorCode;

/** Who reads the `customer` sentence. Never a guess: it changes the wording. */
export type Audience = "payer" | "merchant";

export interface ErrorCopy {
  /** Who the customer sentence is written for. */
  audience: Audience;
  /** True when the payer may reasonably wonder whether they were charged. */
  moneyAtRisk: boolean;
  /** What the customer or merchant reads. Plain, no codes, no blame. */
  customer: string;
  /** What the operator does. Specific enough to act on. */
  operator: string;
  retriable: boolean;
}

export const COPY: Record<AnyErrorCode, ErrorCopy> = {
  invalid_request: {
    audience: "merchant",
    moneyAtRisk: false,
    customer: "Some of the payment details were not accepted. Check the amount, currency and payment method, then start a new payment.",
    operator: "Inspect the rejected field named in the 422; do not retry the same body.",
    retriable: false,
  },
  unauthenticated: {
    audience: "merchant",
    moneyAtRisk: false,
    customer: "Your access could not be verified. Check that your API key is correct and still active.",
    operator: "Key missing, revoked or expired — check the credential, not the client.",
    retriable: false,
  },
  forbidden: {
    audience: "merchant",
    moneyAtRisk: false,
    customer: "Your account does not have permission for this action. Ask an owner on your team to grant the role.",
    operator: "Check the tenant scope and role for this action; do not widen a role to fix a bug.",
    retriable: false,
  },
  not_found: {
    audience: "merchant",
    moneyAtRisk: false,
    customer: "We could not find that payment. Check the payment ID and that it belongs to this account.",
    operator: "Check the payment id and the tenant it belongs to; both a wrong id and a wrong tenant return 404 on purpose.",
    retriable: false,
  },
  idempotency_conflict: {
    audience: "merchant",
    moneyAtRisk: false,
    customer: "You already created a payment with this key and different details. Use a new key to start a new payment.",
    operator: "Same idempotency key, different body. Find the original and reconcile the client.",
    retriable: false,
  },
  state_conflict: {
    audience: "merchant",
    moneyAtRisk: false,
    customer: "This payment can no longer be changed in its current state. Check its status for the reason.",
    operator: "Transition refused by the state machine; read the current status before acting.",
    retriable: false,
  },
  no_eligible_provider: {
    audience: "payer",
    moneyAtRisk: true,
    customer: "This payment method is not available right now. Nothing has been charged for this payment — try another method.",
    operator: "No provider passed the permission gate. Check evidence, expiry and epoch — not the router.",
    retriable: false,
  },
  rate_limited: {
    audience: "merchant",
    moneyAtRisk: false,
    customer: "This payment was checked less than 10 seconds ago. Wait a few seconds before checking again.",
    operator: "Check the calling client: a loop hitting the 10s per-payment verification limit is a bug, not load.",
    retriable: true,
  },
  engine_unavailable: {
    audience: "payer",
    moneyAtRisk: true,
    customer: "We could not reach the payment provider. Do not pay again — we will keep checking and confirm shortly.",
    operator: "Engine refused or breaker open. Verify before acting — never re-attempt blindly.",
    retriable: true,
  },
  internal_error: {
    audience: "payer",
    moneyAtRisk: true,
    customer: "Something went wrong on our side. We have not confirmed this payment — check its status before trying again.",
    operator: "Read the traceId in the log; the internal detail is deliberately withheld from the client.",
    retriable: true,
  },
  upi_flow_unsupported: {
    audience: "payer",
    moneyAtRisk: false,
    customer: "This way of paying is not available right now. Choose another payment method.",
    operator: "Connector does not implement the flow. Check docs/UPI_CAPABILITY_MATRIX.md before promising it.",
    retriable: false,
  },
  upi_app_missing: {
    audience: "payer",
    moneyAtRisk: false,
    customer: "No UPI app was found on this phone. You can pay by entering your UPI ID instead.",
    operator: "Intent fallback fired. Confirm the collect route is enabled for the provider.",
    retriable: false,
  },
  upi_intent_expired: {
    audience: "payer",
    moneyAtRisk: false,
    customer: "This payment has expired. Start the payment again.",
    operator: "Provider handoff window closed; re-create the payment rather than re-rendering the old intent.",
    retriable: false,
  },
  upi_qr_expired: {
    audience: "payer",
    moneyAtRisk: false,
    customer: "This QR code has expired. Refresh the page to get a new one.",
    operator: "Check the provider qr window; a regenerated QR is a new request — never reuse the old one.",
    retriable: false,
  },
  upi_amount_mismatch: {
    audience: "payer",
    moneyAtRisk: true,
    customer: "The payment details did not match, so nothing has been charged for this payment. Please start the payment again.",
    operator: "Provider intent carried a different amount than our payment. Investigate before retrying.",
    retriable: false,
  },
  upi_provider_no_data: {
    audience: "payer",
    moneyAtRisk: true,
    customer: "We could not prepare the payment. Nothing has been charged for this payment — please try again.",
    operator: "Provider returned no intent/QR data. We refuse to construct one ourselves — check the engine response.",
    retriable: true,
  },
  utr_invalid: {
    audience: "merchant",
    moneyAtRisk: false,
    customer: "A UPI reference number is 12 digits. Check the number and enter it again.",
    operator: "Check the submitted format — rejected before storage; never store a malformed UTR as evidence.",
    retriable: false,
  },
  utr_limit_reached: {
    audience: "merchant",
    moneyAtRisk: false,
    customer: "This payment already has five UPI reference numbers recorded. A person needs to check it before another can be added.",
    operator: "Five distinct UTR claims on one payment. Automation stops here by design — review the claims against the bank statement; a sixth would add noise, not evidence.",
    retriable: false,
  },
  utr_mismatched: {
    audience: "payer",
    moneyAtRisk: true,
    customer: "We could not find a payment with that reference. Our support team will check whether you were charged, and you do not need to send it again.",
    operator: "UTR did not resolve to this payment on the provider. Review opens; success still requires a provider read.",
    retriable: false,
  },
};

export function copyFor(code: AnyErrorCode): ErrorCopy {
  return COPY[code];
}

/** Every code we can emit, for the exhaustiveness check. */
export function allCodes(): AnyErrorCode[] {
  return Object.keys(COPY) as AnyErrorCode[];
}
