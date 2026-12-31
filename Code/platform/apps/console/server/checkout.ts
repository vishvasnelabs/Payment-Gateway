/**
 * Checkout: creating a payment from the merchant console.
 *
 * Three things this file is responsible for, all of them safety:
 *
 * 1. Card data never enters our stack. The console collects an amount and a method;
 *    card numbers and CVVs are refused by name if they arrive at all. Card entry, when
 *    it exists, belongs in a provider-hosted field so the merchant stays in SAQ-A.
 *
 * 2. Every attempt carries an idempotency key. A retry after a timeout must replay the
 *    original attempt, not charge again.
 *
 * 3. The provider permission gate is the platform's, and a refusal is reported as a
 *    refusal. Nothing here selects or adds a provider.
 */

export interface CheckoutRequest {
  amount: number;
  currency: string;
  method: string;
  reference: string;
  idempotencyKey: string;
  customerRef?: string;
}

/** Field names that would mean card data reached us. Matched case-insensitively. */
const FORBIDDEN = [
  "pan", "card", "cardnumber", "card_number", "cvv", "cvc", "cv2", "securitycode",
  "security_code", "expiry", "exp_month", "exp_year", "track2", "magstripe",
];

export type Rejection =
  | { field: string; code: string; message: string };

/** Compared in one canonical form, so exp_month and expMonth are the same field. */
const FORBIDDEN_SET = new Set(FORBIDDEN.map((f) => f.replace(/[_\-\s]/g, "").toLowerCase()));

export function findCardData(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  for (const key of Object.keys(body as Record<string, unknown>)) {
    const normalised = key.replace(/[_\-\s]/g, "").toLowerCase();
    if (FORBIDDEN_SET.has(normalised)) return key;
  }
  return null;
}

export interface Validation {
  ok: boolean;
  errors: Rejection[];
  value?: CheckoutRequest;
}

export const MIN_AMOUNT_MINOR = 100;          // ₹1.00 - a UPI collect below this is not a payment
export const MAX_AMOUNT_MINOR = 100_000_000;  // ₹10,00,000 per attempt

export function validateCheckout(body: unknown): Validation {
  const errors: Rejection[] = [];
  const card = findCardData(body);
  if (card) {
    // Deliberately fatal: if a screen ever starts collecting card data we want a loud
    // refusal, not a quiet acceptance.
    return {
      ok: false,
      errors: [{
        field: card, code: "card_data_not_accepted",
        message: "Card numbers and CVVs are never sent to Nelabs. Card entry belongs in a provider-hosted field.",
      }],
    };
  }

  const b = (body ?? {}) as Record<string, unknown>;
  const amount = typeof b.amount === "number" ? b.amount : Number.NaN;
  if (!Number.isInteger(amount)) {
    errors.push({ field: "amount", code: "amount_not_minor_units", message: "amount must be an integer in minor units (paise)" });
  } else if (amount < MIN_AMOUNT_MINOR) {
    errors.push({ field: "amount", code: "amount_too_small", message: `amount must be at least ${MIN_AMOUNT_MINOR} paise` });
  } else if (amount > MAX_AMOUNT_MINOR) {
    errors.push({ field: "amount", code: "amount_too_large", message: `amount must not exceed ${MAX_AMOUNT_MINOR} paise` });
  }

  const currency = typeof b.currency === "string" ? b.currency.toUpperCase() : "";
  if (!/^[A-Z]{3}$/.test(currency)) {
    errors.push({ field: "currency", code: "currency_invalid", message: "currency must be a three-letter code" });
  }

  const method = typeof b.method === "string" ? b.method : "";
  if (!method) {
    errors.push({ field: "method", code: "method_required", message: "method is required" });
  }

  const reference = typeof b.reference === "string" ? b.reference.trim() : "";
  if (reference.length < 3) {
    errors.push({ field: "reference", code: "reference_required", message: "reference must be at least three characters, so a payment can be found later" });
  }

  const idempotencyKey = typeof b.idempotencyKey === "string" ? b.idempotencyKey.trim() : "";
  if (idempotencyKey.length < 16) {
    errors.push({
      field: "idempotencyKey", code: "idempotency_key_required",
      message: "every attempt needs an idempotency key of at least 16 characters, so a retry cannot charge twice",
    });
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    errors: [],
    value: {
      amount,
      currency,
      method,
      reference,
      idempotencyKey,
      ...(typeof b.customerRef === "string" && b.customerRef ? { customerRef: b.customerRef } : {}),
    },
  };
}

/** The body we hand the platform. Note what is absent: no card data, no provider. */
export function toPlatformBody(request: CheckoutRequest): Record<string, unknown> {
  return {
    amount: request.amount,
    currency: request.currency,
    method: request.method,
    reference: request.reference,
    ...(request.customerRef ? { customer_ref: request.customerRef } : {}),
  };
}

export type PlatformOutcome =
  | { kind: "created"; payment: Record<string, unknown> }
  | { kind: "replayed"; payment: Record<string, unknown> }
  | { kind: "refused"; status: number; code: string; message: string }
  | { kind: "unknown"; message: string };

/**
 * Maps the platform's answer. 409 and 422 are the merchant's to read and fix; 5xx and a
 * timeout are not, and must not be shown as a clean failure - the payment may exist.
 */
export function classify(status: number, body: unknown): PlatformOutcome {
  const b = (body ?? {}) as Record<string, unknown>;
  const code = typeof b.code === "string" ? b.code : typeof b.error === "string" ? b.error : undefined;
  const message = typeof b.message === "string" ? b.message : "the platform refused this request";

  if (status === 200 || status === 201) {
    return { kind: status === 200 ? "replayed" : "created", payment: b };
  }
  if (status === 409 || status === 422 || status === 403 || status === 400 || status === 404) {
    return { kind: "refused", status, code: code ?? "refused", message };
  }
  return { kind: "unknown", message };
}
