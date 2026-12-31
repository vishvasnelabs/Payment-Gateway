import { ScopedStore, publicId } from "./tenancy.js";
import { commit, isTerminal, IllegalTransition, type Status } from "./machine.js";
import { UnknownOutcome, type StatusReader } from "./engine.js";
import type { TenantId } from "./tenancy.js";

export type PaymentStatus =
  | "CREATED"
  | "REQUIRES_ACTION"
  | "PROCESSING"
  | "PENDING_VERIFICATION"
  | "SUCCEEDED"
  | "FAILED"
  | "REVERSED";

export type Method = "upi_intent" | "upi_qr" | "upi_collect" | "card";
const METHODS: Method[] = ["upi_intent", "upi_qr", "upi_collect", "card"];

export interface Payment {
  tenantId: TenantId;
  id: string;
  status: PaymentStatus;
  amount: number;
  currency: "INR";
  method: Method;
  reference?: string | undefined;
  /** Bank UTR submitted as evidence; the identity a settlement file quotes. */
  utr?: string | undefined;
  createdAt: string;
  /** When the payment request stops being payable. Absent for rows created before expiry existed. */
  expiresAt?: string | undefined;
  stateVersion: number;
  lastVerifiedAt?: string | undefined;
  /** Which provider carried it, and what the engine calls it. */
  provider?: string | undefined;
  enginePaymentId?: string | undefined;
  engineStatus?: string | undefined;
  /** Active live Checkout Studio setup at creation; absent on pre-attribution payments. */
  checkoutSetupId?: string | undefined;
  /** Live business profile this payment belongs to; absent means the implicit default profile. */
  businessProfileId?: string | undefined;
  routingDecision?: { chosen: string | null; eligible: string[]; excluded: Array<{ provider: string; reason: string }> } | undefined;
}

export interface CreateRequest {
  amount?: unknown;
  currency?: unknown;
  method?: unknown;
  reference?: unknown;
  return_url?: unknown;
  expires_in?: unknown;
}

export class ValidationError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export class IdempotencyConflict extends Error {}

interface IdempotencyRecord {
  fingerprint: string;
  paymentId: string;
}

/**
 * In-memory for P5's first slice. P6 replaces the two Maps with Postgres tables
 * behind the same interface; the tests below do not know the difference.
 */
export const payments = new ScopedStore<Payment>();
const idem = new Map<string, IdempotencyRecord>();

export function reset(): void {
  payments.clear();
  idem.clear();
}

/** How long a payment request stays payable when the caller does not say. */
export const DEFAULT_EXPIRY_SECONDS = 900;
export const MIN_EXPIRY_SECONDS = 60;
export const MAX_EXPIRY_SECONDS = 86_400;

export function expiryFrom(body: CreateRequest, at: Date): { expiresAt: string | undefined; problem?: string } {
  const raw = (body as { expires_in?: unknown }).expires_in;
  if (raw === undefined || raw === null) {
    return { expiresAt: new Date(at.getTime() + DEFAULT_EXPIRY_SECONDS * 1000).toISOString() };
  }
  if (typeof raw !== "number" || !Number.isInteger(raw)) {
    return { expiresAt: undefined, problem: "expires_in must be a whole number of seconds" };
  }
  if (raw < MIN_EXPIRY_SECONDS || raw > MAX_EXPIRY_SECONDS) {
    return { expiresAt: undefined, problem: `expires_in must be between ${MIN_EXPIRY_SECONDS} and ${MAX_EXPIRY_SECONDS} seconds` };
  }
  return { expiresAt: new Date(at.getTime() + raw * 1000).toISOString() };
}

/** True when the payment request lapsed and nothing settled it. Terminal payments are never "expired". */
export function isExpired(p: Payment, now: Date): boolean {
  if (!p.expiresAt) return false;
  if (p.status === "SUCCEEDED" || p.status === "FAILED" || p.status === "REVERSED") return false;
  // "We do not know" outranks "expired": the provider may still be holding the answer, and calling that
  // expired would invite someone to abandon a payment that might have been taken.
  if (p.status === "PENDING_VERIFICATION") return false;
  return Date.parse(p.expiresAt) < now.getTime();
}

export function validateCreate(body: CreateRequest): { amount: number; method: Method; reference?: string | undefined } {
  const amount = body.amount;
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1 || amount > 10_000_000) {
    throw new ValidationError("amount_out_of_range", "amount must be an integer between 1 and 10000000");
  }
  if (body.currency !== "INR") {
    throw new ValidationError("unsupported_currency", "only INR is supported");
  }
  if (typeof body.method !== "string" || !METHODS.includes(body.method as Method)) {
    throw new ValidationError("unsupported_method", `method must be one of ${METHODS.join(", ")}`);
  }
  if (body.reference !== undefined && (typeof body.reference !== "string" || body.reference.length > 64)) {
    throw new ValidationError("invalid_reference", "reference must be a string of 64 characters or fewer");
  }
  return { amount, method: body.method as Method, reference: body.reference as string | undefined };
}

/** Deterministic fingerprint so a replay with a different body is detectable. */
function fingerprint(body: CreateRequest): string {
  return JSON.stringify([body.amount, body.currency, body.method, body.reference ?? null, body.return_url ?? null]);
}

export function createPayment(
  tenantId: TenantId,
  idempotencyKey: string | undefined,
  body: CreateRequest,
): { payment: Payment; replayed: boolean } {
  const input = validateCreate(body);
  const fp = fingerprint(body);

  if (idempotencyKey) {
    const existing = idem.get(`${tenantId}:${idempotencyKey}`);
    if (existing) {
      if (existing.fingerprint !== fp) throw new IdempotencyConflict("idempotency key reused with a different body");
      const prior = payments.find(tenantId, (p) => p.id === existing.paymentId);
      if (prior) return { payment: prior, replayed: true };
    }
  }

  const at = new Date();
  const expiry = expiryFrom(body, at);
  if (expiry.problem) throw new ValidationError("invalid_expiry", expiry.problem);

  const payment: Payment = {
    tenantId,
    id: publicId(),
    status: "CREATED",
    amount: input.amount,
    currency: "INR",
    method: input.method,
    reference: input.reference,
    createdAt: at.toISOString(),
    expiresAt: expiry.expiresAt,
    stateVersion: 0,
  };
  payments.add(tenantId, payment);
  if (idempotencyKey) idem.set(`${tenantId}:${idempotencyKey}`, { fingerprint: fp, paymentId: payment.id });
  return { payment, replayed: false };
}

export function getPayment(tenantId: TenantId, id: string): Payment | undefined {
  return payments.find(tenantId, (p) => p.id === id);
}

export const VERIFY_MIN_INTERVAL_MS = 10_000;

export interface VerifyOutcome {
  payment: Payment;
  result: "applied" | "duplicate" | "stale" | "correction" | "unknown" | "terminal" | "rate_limited";
}

/**
 * Ask the engine what happened, and apply the answer through the state machine.
 *
 * Three rules live here:
 *   - an unanswered read becomes PENDING_VERIFICATION, not FAILED;
 *   - a read the engine refuses to slow down is a 429, not a retry storm;
 *   - a terminal payment is not re-read, because there is nothing left to learn.
 */
export async function verifyPayment(
  tenantId: TenantId,
  id: string,
  reader: StatusReader,
  now: Date,
): Promise<VerifyOutcome | null> {
  const payment = getPayment(tenantId, id);
  if (!payment) return null;

  if (isTerminal(payment.status)) {
    return { payment, result: "terminal" };
  }

  if (payment.lastVerifiedAt) {
    const since = now.getTime() - new Date(payment.lastVerifiedAt).getTime();
    if (since < VERIFY_MIN_INTERVAL_MS) return { payment, result: "rate_limited" };
  }

  payment.lastVerifiedAt = now.toISOString();

  let reading;
  try {
    reading = await reader.read(payment.id);
  } catch (e) {
    if (e instanceof UnknownOutcome || e instanceof Error) {
      const outcome = commit(payment, { status: "PENDING_VERIFICATION", stateVersion: payment.stateVersion + 1 });
      return { payment, result: outcome.kind === "applied" || outcome.kind === "correction" ? "unknown" : outcome.kind };
    }
    throw e;
  }

  try {
    const outcome = commit(payment, reading);
    return { payment, result: outcome.kind };
  } catch (e) {
    if (e instanceof IllegalTransition) {
      // The engine told us something the machine refuses. Record it as unknown
      // pending and let a human look — never force the state to fit.
      commit(payment, { status: "PENDING_VERIFICATION", stateVersion: payment.stateVersion + 1 });
      return { payment, result: "unknown" };
    }
    throw e;
  }
}
