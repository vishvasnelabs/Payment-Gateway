import { publicId } from "./tenancy.js";
import type { TenantId } from "./tenancy.js";
import type { Payment } from "./payments.js";
import { EngineError, type EngineClient } from "./engine_client.js";
import { UnknownOutcome } from "./engine.js";
import { raise } from "./alerts.js";

/**
 * Refunds.
 *
 * Full refunds only, one per payment. The rule that carries the risk is the same
 * one that carries payments: an unanswered refund is AMBIGUOUS, not failed, and
 * it is resolved by reading the engine, never by resubmitting. A resubmitted
 * refund is a second refund.
 */
export type RefundStatus = "PENDING" | "SUCCEEDED" | "FAILED" | "AMBIGUOUS";

export interface Refund {
  tenantId: TenantId;
  id: string;
  paymentId: string;
  amount: number;
  currency: "INR";
  status: RefundStatus;
  reason?: string | undefined;
  engineRefundId?: string | undefined;
  engineStatus?: string | undefined;
  createdAt: string;
}

export class RefundNotPermitted extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export interface RefundStore {
  insert(tenantId: TenantId, refund: Refund): Promise<void>;
  find(tenantId: TenantId, id: string): Promise<Refund | null>;
  findByPayment(tenantId: TenantId, paymentId: string): Promise<Refund | null>;
  list(tenantId: TenantId): Promise<Refund[]>;
  update(tenantId: TenantId, refund: Refund): Promise<void>;
}

const memory = new Map<string, Refund>();
export const memoryRefundStore: RefundStore = {
  async insert(tenantId, r) { memory.set(`${tenantId}:${r.id}`, r); },
  async find(tenantId, id) { return memory.get(`${tenantId}:${id}`) ?? null; },
  async findByPayment(tenantId, paymentId) {
    for (const r of memory.values()) if (r.tenantId === tenantId && r.paymentId === paymentId) return r;
    return null;
  },
  async list(tenantId) { return [...memory.values()].filter((r) => r.tenantId === tenantId); },
  async update(tenantId, r) { memory.set(`${tenantId}:${r.id}`, r); },
};
export function resetMemoryRefunds(): void { memory.clear(); }

const ENGINE_MAP: Record<string, RefundStatus> = {
  succeeded: "SUCCEEDED",
  success: "SUCCEEDED",
  pending: "PENDING",
  processing: "PENDING",
  failed: "FAILED",
  failure: "FAILED",
};

export interface CreateRefundInput {
  store: RefundStore;
  engine: EngineClient;
  tenantId: TenantId;
  payment: Payment;
  reason?: string | undefined;
}

/**
 * One refund per successful payment, for the full captured amount. Eligibility is
 * checked before the engine is called, because a refund that cannot be legal is
 * not worth asking a provider about.
 */
export async function createRefund(input: CreateRefundInput): Promise<Refund> {
  const { payment } = input;
  if (payment.status !== "SUCCEEDED") {
    throw new RefundNotPermitted("state_conflict", `payment is ${payment.status}; only a SUCCEEDED payment can be refunded`);
  }
  const existing = await input.store.findByPayment(input.tenantId, payment.id);
  if (existing) {
    throw new RefundNotPermitted("state_conflict", `a refund already exists for this payment: ${existing.id}`);
  }

  const refund: Refund = {
    tenantId: input.tenantId,
    id: publicId().replace("pay_", "ref_"),
    paymentId: payment.id,
    amount: payment.amount,
    currency: "INR",
    status: "PENDING",
    reason: input.reason,
    createdAt: new Date().toISOString(),
  };

  try {
    const res = await input.engine.createRefund({
      paymentId: payment.id, amount: refund.amount, reason: refund.reason, refundId: refund.id,
    });
    refund.engineRefundId = res.refund_id;
    refund.engineStatus = res.status;
    refund.status = ENGINE_MAP[res.status.toLowerCase()] ?? "AMBIGUOUS";
  } catch (e) {
    if (e instanceof UnknownOutcome) {
      // No answer is not a no. The refund waits, and is resolved by reading.
      refund.status = "AMBIGUOUS";
      refund.engineStatus = "unanswered";
    } else if (e instanceof EngineError && e.status >= 400 && e.status < 500) {
      refund.status = "FAILED";
      refund.engineStatus = `rejected_${e.status}`;
    } else {
      throw e;
    }
  }

  await input.store.insert(input.tenantId, refund);
  return refund;
}

export async function getRefund(store: RefundStore, tenantId: TenantId, id: string): Promise<Refund | null> {
  return store.find(tenantId, id);
}

/**
 * Resolving a refund by asking the engine, never by resubmitting.
 *
 * This is the other half of the ambiguous rule: an AMBIGUOUS refund is a
 * question, and the answer comes from a status read. Nothing here moves a refund
 * to SUCCEEDED on the strength of time passing.
 */
export async function verifyRefund(
  store: RefundStore,
  engine: EngineClient,
  tenantId: TenantId,
  refundId: string,
): Promise<Refund | null> {
  const refund = await store.find(tenantId, refundId);
  if (!refund) return null;

  // A settled refund has nothing left to learn.
  if (refund.status === "SUCCEEDED" || refund.status === "FAILED") return refund;

  // We sent our own refund id, so a read by that id is safe even when the create
  // was never acknowledged — and "not found" is itself an answer.
  const idToRead = refund.engineRefundId ?? refund.id;

  try {
    const res = await engine.readRefund(idToRead);
    const mapped = ENGINE_MAP[res.status.toLowerCase()];
    refund.engineStatus = res.status;
    if (mapped) refund.status = mapped;
    // No mapping means the engine is in a state we do not recognise: the refund
    // stays AMBIGUOUS rather than being forced into one.
  } catch (e) {
    if (e instanceof UnknownOutcome) {
      refund.engineStatus = "unanswered";
    } else if (e instanceof EngineError && e.status >= 400 && e.status < 500) {
      refund.engineStatus = `rejected_${e.status}`;
    } else {
      throw e;
    }
  }

  await store.update(tenantId, refund);
  if (refund.status === "AMBIGUOUS") {
    raise("refund_ambiguous", { refund: refund.id, payment: refund.paymentId, engineStatus: refund.engineStatus }, "page");
  }
  return refund;
}
