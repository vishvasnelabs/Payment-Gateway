import { randomUUID } from "node:crypto";
import { query } from "./db.js";
import type { TenantId } from "./tenancy.js";

/**
 * Own-UPI refund evidence trail.
 *
 * The platform does not hold or move merchant funds. A direct-UPI refund happens outside
 * Nelabs (merchant UPI app / bank transfer). This module records that external refund with
 * a refund reference, evidence kind, note, actor and timestamp. It never changes payment
 * status and never pretends the platform executed the refund.
 */
export type RefundEvidenceKind = "bank_statement" | "upi_app_reference" | "merchant_record";
const KINDS = new Set<RefundEvidenceKind>(["bank_statement", "upi_app_reference", "merchant_record"]);

export interface RefundEvidenceRecord {
  id: string;
  paymentId: string;
  amount: number;
  currency: "INR";
  refundRef: string;
  evidenceKind: RefundEvidenceKind;
  note: string;
  status: "refunded_externally_recorded";
  recordedBy: string;
  recordedAt: string;
}

export interface RefundEvidenceSummary {
  evidence: RefundEvidenceRecord[];
  recordedAmount: number;
  refundableAmount: number;
}

export class RefundEvidenceError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
    this.name = "RefundEvidenceError";
  }
}

type Row = {
  id: string; payment_id: string; amount: string | number; currency: string; refund_ref: string;
  evidence_kind: RefundEvidenceKind; note: string; status: "refunded_externally_recorded";
  recorded_by: string; recorded_at: Date | string;
};

const iso = (v: Date | string): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());
const map = (r: Row): RefundEvidenceRecord => ({
  id: r.id, paymentId: r.payment_id, amount: Number(r.amount), currency: "INR",
  refundRef: r.refund_ref, evidenceKind: r.evidence_kind, note: r.note, status: r.status,
  recordedBy: r.recorded_by, recordedAt: iso(r.recorded_at),
});

async function loadPayment(tenantId: TenantId, paymentId: string) {
  const rows = await query<{
    id: string; amount: string | number; status: string; provider: string | null; method: string;
  }>(tenantId,
    `SELECT id, amount, status, provider, method FROM payment WHERE merchant_id = $1 AND id = $2`,
    [paymentId]);
  return rows[0] ?? null;
}

export async function listRefundEvidence(
  tenantId: TenantId, paymentId: string,
): Promise<RefundEvidenceSummary | null> {
  const payment = await loadPayment(tenantId, paymentId);
  if (!payment) return null;
  const rows = await query<Row>(tenantId,
    `SELECT id, payment_id, amount, currency, refund_ref, evidence_kind, note, status, recorded_by, recorded_at
       FROM refund_evidence WHERE merchant_id = $1 AND payment_id = $2
      ORDER BY recorded_at DESC, id DESC`, [paymentId]);
  const evidence = rows.map(map);
  const recordedAmount = evidence.reduce((n, e) => n + e.amount, 0);
  return {
    evidence,
    recordedAmount,
    refundableAmount: Math.max(0, Number(payment.amount) - recordedAmount),
  };
}

export interface RefundEvidenceAllRecord extends RefundEvidenceRecord {
  reference: string;
  paymentStatus: string;
  paymentAmount: number;
}

export async function listAllRefundEvidence(
  tenantId: TenantId, limit = 5000,
): Promise<RefundEvidenceAllRecord[]> {
  const n = Math.min(20_000, Math.max(1, Math.trunc(limit)));
  type Joined = Row & { reference: string | null; payment_status: string; payment_amount: string | number };
  const rows = await query<Joined>(tenantId,
    `SELECT e.id, e.payment_id, e.amount, e.currency, e.refund_ref, e.evidence_kind, e.note,
            e.status, e.recorded_by, e.recorded_at, p.reference, p.status AS payment_status,
            p.amount AS payment_amount
       FROM refund_evidence e
       JOIN payment p ON p.merchant_id = e.merchant_id AND p.id = e.payment_id
      WHERE e.merchant_id = $1
      ORDER BY e.recorded_at DESC, e.id DESC
      LIMIT $2`, [n]);
  return rows.map((r) => ({
    ...map(r),
    reference: r.reference ?? "",
    paymentStatus: r.payment_status,
    paymentAmount: Number(r.payment_amount),
  }));
}

export async function recordRefundEvidence(input: {
  tenantId: TenantId;
  paymentId: string;
  amount: unknown;
  refundRef: unknown;
  evidenceKind: unknown;
  note: unknown;
  actor: string;
  now?: Date;
}): Promise<RefundEvidenceRecord & { refundable_after: number; payment_status_unchanged: true }> {
  const payment = await loadPayment(input.tenantId, input.paymentId);
  if (!payment) throw new RefundEvidenceError(404, "payment_not_found", "No such payment in this workspace.");
  if (payment.method !== "upi_collect" || payment.provider !== "upi_vpa") {
    throw new RefundEvidenceError(422, "not_own_upi",
      "External refund evidence applies only to own-UPI collections. Provider refunds use the provider refund flow.");
  }
  if (payment.status !== "SUCCEEDED") {
    throw new RefundEvidenceError(409, "payment_not_succeeded",
      `Payment is ${payment.status}. Record a refund only after the own-UPI payment is verified as SUCCEEDED.`);
  }
  const amount = input.amount;
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0 || amount > 10_000_000) {
    throw new RefundEvidenceError(422, "invalid_amount", "amount must be a positive whole number of paise.");
  }
  const refundRef = typeof input.refundRef === "string" ? input.refundRef.trim().replace(/\s+/g, "") : "";
  if (refundRef.length < 6 || refundRef.length > 64) {
    throw new RefundEvidenceError(422, "refund_ref_required",
      "Provide the external refund reference/UTR (6 to 64 characters).");
  }
  const evidenceKind = input.evidenceKind;
  if (typeof evidenceKind !== "string" || !KINDS.has(evidenceKind as RefundEvidenceKind)) {
    throw new RefundEvidenceError(422, "invalid_evidence_kind",
      "evidence_kind must be bank_statement, upi_app_reference or merchant_record.");
  }
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (note.length < 8 || note.length > 240) {
    throw new RefundEvidenceError(422, "evidence_note_required",
      "Provide an evidence note of 8 to 240 characters (who refunded what against which reference).");
  }
  const current = await listRefundEvidence(input.tenantId, input.paymentId)!;
  const refundable = current ? Number(payment.amount) - current.recordedAmount : Number(payment.amount);
  if (amount > refundable) {
    throw new RefundEvidenceError(422, "refund_exceeds_refundable",
      `Refund exceeds the remaining refundable amount of ${refundable} paise.`);
  }
  const duplicate = await query<{ id: string }>(input.tenantId,
    `SELECT id FROM refund_evidence WHERE merchant_id = $1 AND refund_ref = $2 LIMIT 1`, [refundRef]);
  if (duplicate[0]) {
    throw new RefundEvidenceError(409, "duplicate_refund_ref",
      `Refund reference ${refundRef} is already recorded (${duplicate[0].id}).`);
  }
  const id = "rfe_" + randomUUID().replace(/-/g, "").slice(0, 16);
  const nowIso = (input.now ?? new Date()).toISOString();
  try {
    await query(input.tenantId,
      `INSERT INTO refund_evidence
         (id, merchant_id, payment_id, amount, currency, refund_ref, evidence_kind, note, recorded_by, recorded_at)
       VALUES ($2,$1,$3,$4,'INR',$5,$6,$7,$8,$9)`,
      [id, input.paymentId, amount, refundRef, evidenceKind, note, input.actor, nowIso]);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") {
      throw new RefundEvidenceError(409, "duplicate_refund_ref", "That refund reference is already recorded.");
    }
    throw e;
  }
  return {
    id, paymentId: input.paymentId, amount, currency: "INR", refundRef,
    evidenceKind: evidenceKind as RefundEvidenceKind, note,
    status: "refunded_externally_recorded", recordedBy: input.actor, recordedAt: nowIso,
    refundable_after: refundable - amount, payment_status_unchanged: true,
  };
}
