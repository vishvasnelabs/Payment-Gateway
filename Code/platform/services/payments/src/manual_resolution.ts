import { randomUUID } from "node:crypto";
import { systemQuery } from "./db.js";
import type { PaymentStore } from "./store.js";
import type { UtrSubmissionStore } from "./utr_store.js";
import type { AuditStore } from "./audit_store.js";
import type { TenantId } from "./tenancy.js";
import type { Payment } from "./payments.js";

/**
 * Manual resolution of an own-UPI payment.
 *
 * This is the explicit product decision that an Owner may assert a payment was received
 * (Mark paid / Approve UTR) after checking the bank statement, or reject a UTR claim.
 * It is intentionally separate from automatic verification:
 *   - it requires `payment:override` (Owner only by default),
 *   - it requires a typed confirmation phrase, reason and evidence reference,
 *   - it moves status through the payment state machine (never a direct jump),
 *   - it records who/why/when and is labelled "Manually marked paid" in the UI.
 * No customer UTR submission or automatic bank/provider verdict goes through this path.
 */

export type ManualAction = "mark_paid" | "approve_utr" | "reject_utr";
export type ManualOutcome = "paid" | "rejected";
export type ManualEvidenceKind = "bank_statement" | "provider_confirmation" | "utr_claim" | "manual_review" | "other";

export const MANUAL_CONFIRMATION: Record<ManualAction, string> = {
  mark_paid: "MARK PAID",
  approve_utr: "APPROVE UTR",
  reject_utr: "REJECT UTR",
};

export interface ManualResolution {
  id: string;
  tenantId: string;
  paymentId: string;
  claimId?: string | undefined;
  action: ManualAction;
  outcome: ManualOutcome;
  fromStatus: string;
  toStatus: string;
  reason: string;
  evidenceKind: ManualEvidenceKind;
  evidenceRef: string;
  utr?: string | undefined;
  actor: string;
  actorRole: string;
  confirmation: string;
  idempotencyKey: string;
  createdAt: string;
}

export interface ManualResolutionInput {
  tenantId: string;
  paymentId: string;
  claimId?: string | undefined;
  action: ManualAction;
  outcome: ManualOutcome;
  fromStatus: string;
  toStatus: string;
  reason: string;
  evidenceKind: ManualEvidenceKind;
  evidenceRef: string;
  utr?: string | undefined;
  actor: string;
  actorRole: string;
  confirmation: string;
  idempotencyKey: string;
  now?: Date;
}

export class ManualResolutionError extends Error {
  constructor(public code: string, public status: number, message: string) {
    super(message);
    this.name = "ManualResolutionError";
  }
}

export interface ManualResolutionStore {
  record(input: ManualResolutionInput): Promise<ManualResolution>;
  findByKey(tenantId: string, idempotencyKey: string): Promise<ManualResolution | null>;
  forPayment(tenantId: string, paymentId: string): Promise<ManualResolution[]>;
  list(tenantId: string, limit?: number): Promise<ManualResolution[]>;
}

function fromRow(r: {
  id: string; merchant_id: string; payment_id: string; claim_id: string | null;
  action: ManualAction; outcome: ManualOutcome; from_status: string; to_status: string;
  reason: string; evidence_kind: ManualEvidenceKind; evidence_ref: string; utr: string | null;
  actor: string; actor_role: string; confirmation: string; idempotency_key: string;
  created_at: Date | string;
}): ManualResolution {
  return {
    id: r.id, tenantId: r.merchant_id, paymentId: r.payment_id,
    ...(r.claim_id ? { claimId: r.claim_id } : {}),
    action: r.action, outcome: r.outcome, fromStatus: r.from_status, toStatus: r.to_status,
    reason: r.reason, evidenceKind: r.evidence_kind, evidenceRef: r.evidence_ref,
    ...(r.utr ? { utr: r.utr } : {}),
    actor: r.actor, actorRole: r.actor_role, confirmation: r.confirmation,
    idempotencyKey: r.idempotency_key,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  };
}

export class MemoryManualResolutionStore implements ManualResolutionStore {
  private rows: ManualResolution[] = [];

  async record(input: ManualResolutionInput): Promise<ManualResolution> {
    const existing = this.rows.find((r) => r.tenantId === input.tenantId && r.idempotencyKey === input.idempotencyKey);
    if (existing) return existing;
    if (input.outcome === "paid" && this.rows.some((r) => r.tenantId === input.tenantId && r.paymentId === input.paymentId && r.outcome === "paid")) {
      throw new ManualResolutionError("already_resolved", 409, "This payment already has a paid manual resolution.");
    }
    const row: ManualResolution = {
      id: "mres_" + randomUUID().replace(/-/g, "").slice(0, 16),
      tenantId: input.tenantId, paymentId: input.paymentId,
      ...(input.claimId ? { claimId: input.claimId } : {}),
      action: input.action, outcome: input.outcome, fromStatus: input.fromStatus, toStatus: input.toStatus,
      reason: input.reason, evidenceKind: input.evidenceKind, evidenceRef: input.evidenceRef,
      ...(input.utr ? { utr: input.utr } : {}),
      actor: input.actor, actorRole: input.actorRole, confirmation: input.confirmation,
      idempotencyKey: input.idempotencyKey,
      createdAt: (input.now ?? new Date()).toISOString(),
    };
    this.rows.push(row);
    return row;
  }

  async findByKey(tenantId: string, idempotencyKey: string): Promise<ManualResolution | null> {
    return this.rows.find((r) => r.tenantId === tenantId && r.idempotencyKey === idempotencyKey) ?? null;
  }

  async forPayment(tenantId: string, paymentId: string): Promise<ManualResolution[]> {
    return this.rows.filter((r) => r.tenantId === tenantId && r.paymentId === paymentId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async list(tenantId: string, limit = 100): Promise<ManualResolution[]> {
    return this.rows.filter((r) => r.tenantId === tenantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }
}

const COLS = `id, merchant_id, payment_id, claim_id, action, outcome, from_status, to_status,
  reason, evidence_kind, evidence_ref, utr, actor, actor_role, confirmation, idempotency_key, created_at`;

export class PgManualResolutionStore implements ManualResolutionStore {
  async record(input: ManualResolutionInput): Promise<ManualResolution> {
    const existing = await this.findByKey(input.tenantId, input.idempotencyKey);
    if (existing) return existing;
    const id = "mres_" + randomUUID().replace(/-/g, "").slice(0, 16);
    try {
      const rows = await systemQuery<Parameters<typeof fromRow>[0]>(
        `INSERT INTO payment_manual_resolution
           (id, merchant_id, payment_id, claim_id, action, outcome, from_status, to_status,
            reason, evidence_kind, evidence_ref, utr, actor, actor_role, confirmation, idempotency_key, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         ON CONFLICT (merchant_id, idempotency_key) DO NOTHING
         RETURNING ${COLS}`,
        [id, input.tenantId, input.paymentId, input.claimId ?? null, input.action, input.outcome,
         input.fromStatus, input.toStatus, input.reason, input.evidenceKind, input.evidenceRef,
         input.utr ?? null, input.actor, input.actorRole, input.confirmation, input.idempotencyKey,
         (input.now ?? new Date()).toISOString()],
      );
      if (rows[0]) return fromRow(rows[0]);
      const raced = await this.findByKey(input.tenantId, input.idempotencyKey);
      if (raced) return raced;
    } catch (e) {
      // The partial unique index catches a concurrent second "paid" row for one payment.
      if (String((e as { code?: string }).code ?? "") === "23505") {
        throw new ManualResolutionError("already_resolved", 409, "This payment already has a paid manual resolution.");
      }
      throw e;
    }
    throw new ManualResolutionError("manual_resolution_failed", 500, "The manual resolution could not be recorded.");
  }

  async findByKey(tenantId: string, idempotencyKey: string): Promise<ManualResolution | null> {
    const rows = await systemQuery<Parameters<typeof fromRow>[0]>(
      `SELECT ${COLS} FROM payment_manual_resolution
        WHERE merchant_id = $1 AND idempotency_key = $2`, [tenantId, idempotencyKey]);
    return rows[0] ? fromRow(rows[0]) : null;
  }

  async forPayment(tenantId: string, paymentId: string): Promise<ManualResolution[]> {
    const rows = await systemQuery<Parameters<typeof fromRow>[0]>(
      `SELECT ${COLS} FROM payment_manual_resolution
        WHERE merchant_id = $1 AND payment_id = $2 ORDER BY created_at DESC`, [tenantId, paymentId]);
    return rows.map(fromRow);
  }

  async list(tenantId: string, limit = 100): Promise<ManualResolution[]> {
    const rows = await systemQuery<Parameters<typeof fromRow>[0]>(
      `SELECT ${COLS} FROM payment_manual_resolution
        WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT $2`, [tenantId, Math.min(Math.max(limit, 1), 200)]);
    return rows.map(fromRow);
  }
}

export interface ManualResolutionDeps {
  store: PaymentStore;
  utrStore: UtrSubmissionStore;
  resolutionStore: ManualResolutionStore;
  audit: AuditStore;
  now: () => Date;
}

export interface ManualResolutionRequest {
  paymentId: string;
  action: ManualAction;
  claimId?: string | undefined;
  reason: string;
  evidenceKind: ManualEvidenceKind;
  evidenceRef: string;
  utr?: string | undefined;
  confirmation: string;
  idempotencyKey?: string | undefined;
  actor: string;
  actorRole: string;
}

export interface ManualResolutionResult {
  resolution: ManualResolution;
  payment: Payment;
  replayed: boolean;
  statusUnchanged: boolean;
}

const EVIDENCE = new Set<ManualEvidenceKind>(["bank_statement", "provider_confirmation", "utr_claim", "manual_review", "other"]);

/**
 * Apply one explicit manual decision. Throws ManualResolutionError with a stable code/status
 * so the route can answer 4xx without guessing.
 */
export async function resolvePaymentManually(
  deps: ManualResolutionDeps,
  tenantId: TenantId,
  req: ManualResolutionRequest,
): Promise<ManualResolutionResult> {
  const action = req.action;
  if (!["mark_paid", "approve_utr", "reject_utr"].includes(action)) {
    throw new ManualResolutionError("invalid_action", 422, "action must be mark_paid, approve_utr or reject_utr");
  }
  if (req.confirmation.trim() !== MANUAL_CONFIRMATION[action]) {
    throw new ManualResolutionError("confirmation_required", 422, `Type "${MANUAL_CONFIRMATION[action]}" to confirm this manual action.`);
  }
  const reason = req.reason.trim();
  if (reason.length < 3 || reason.length > 500) {
    throw new ManualResolutionError("reason_required", 422, "A reason of 3–500 characters is required.");
  }
  if (!EVIDENCE.has(req.evidenceKind)) {
    throw new ManualResolutionError("invalid_evidence_kind", 422, "evidence_kind is not supported.");
  }
  const evidenceRef = req.evidenceRef.trim();
  if (evidenceRef.length < 1 || evidenceRef.length > 200) {
    throw new ManualResolutionError("evidence_required", 422, "An evidence reference is required.");
  }
  const utr = req.utr?.trim() || undefined;
  if (req.action !== "mark_paid" && !req.claimId) {
    throw new ManualResolutionError("claim_required", 422, "claim_id is required for UTR claim decisions.");
  }

  const idempotencyKey = req.idempotencyKey?.trim() || "manual_" + randomUUID();
  const prior = await deps.resolutionStore.findByKey(tenantId, idempotencyKey);
  if (prior) {
    const payment = await deps.store.get(tenantId, prior.paymentId);
    if (!payment) throw new ManualResolutionError("not_found", 404, "no such payment");
    return { resolution: prior, payment, replayed: true, statusUnchanged: prior.outcome === "rejected" };
  }

  const payment = await deps.store.get(tenantId, req.paymentId);
  if (!payment) throw new ManualResolutionError("not_found", 404, "no such payment");
  const before = payment.status;

  let claimId: string | undefined;
  if (req.claimId) {
    const claims = await deps.utrStore.forPayment(tenantId, payment.id);
    const claim = claims.find((c) => c.id === req.claimId);
    if (!claim) throw new ManualResolutionError("claim_not_found", 404, "no such UTR claim on this payment");
    claimId = claim.id;
    if (req.action === "approve_utr" && claim.outcome === "duplicate") {
      throw new ManualResolutionError("utr_reused", 409, "This UTR is already recorded on another payment; resolve it separately instead of approving it here.");
    }
  }

  if (req.action === "reject_utr") {
    if (before === "SUCCEEDED" || before === "REVERSED") {
      throw new ManualResolutionError("terminal_status", 409, `This payment is ${before}; a UTR claim cannot be rejected against a settled payment.`);
    }
    const resolution = await deps.resolutionStore.record({
      tenantId, paymentId: payment.id, ...(claimId ? { claimId } : {}), action,
      outcome: "rejected", fromStatus: before, toStatus: before,
      reason, evidenceKind: req.evidenceKind, evidenceRef, ...(utr ? { utr } : {}),
      actor: req.actor, actorRole: req.actorRole, confirmation: req.confirmation.trim(),
      idempotencyKey, now: deps.now(),
    });
    await deps.audit.append(tenantId, "payment.manual_resolution", req.actor, payment.id,
      { status: before }, {
        action, outcome: "rejected", claimId: claimId ?? null, reason,
        evidenceKind: req.evidenceKind, evidenceRef, actorRole: req.actorRole,
        statusUnchanged: true,
      }, deps.now());
    if (claimId) {
      await deps.audit.append(tenantId, "utr.rejected", req.actor, claimId, undefined,
        { paymentId: payment.id, reason }, deps.now());
    }
    return { resolution, payment, replayed: false, statusUnchanged: true };
  }

  if (before === "SUCCEEDED") {
    throw new ManualResolutionError("already_succeeded", 409, "This payment is already SUCCEEDED.");
  }
  if (before === "FAILED" || before === "REVERSED") {
    throw new ManualResolutionError("terminal_status", 409, `This payment is ${before}; manual override cannot reopen a terminal payment.`);
  }

  // The state machine owns the legal path. applyStatus takes the intermediate step (e.g.
  // CREATED → PROCESSING → SUCCEEDED) and persists the payment + event, never a direct UPDATE.
  const updated = await deps.store.applyStatus(tenantId, payment.id, "SUCCEEDED", deps.now());
  if (!updated) throw new ManualResolutionError("not_found", 404, "no such payment");
  const after = updated.payment.status;
  if (after !== "SUCCEEDED") {
    throw new ManualResolutionError("transition_failed", 409, `The payment could not move to SUCCEEDED (now ${after}).`);
  }

  const resolution = await deps.resolutionStore.record({
    tenantId, paymentId: payment.id, ...(claimId ? { claimId } : {}), action,
    outcome: "paid", fromStatus: before, toStatus: after,
    reason, evidenceKind: req.evidenceKind, evidenceRef, ...(utr ? { utr } : {}),
    actor: req.actor, actorRole: req.actorRole, confirmation: req.confirmation.trim(),
    idempotencyKey, now: deps.now(),
  });
  await deps.audit.append(tenantId, "payment.manual_resolution", req.actor, payment.id,
    { status: before }, {
      action, outcome: "paid", claimId: claimId ?? null, reason,
      evidenceKind: req.evidenceKind, evidenceRef, utr: utr ?? null,
      actorRole: req.actorRole, toStatus: after, automatic: false,
    }, deps.now());
  if (req.action === "approve_utr" && claimId) {
    await deps.audit.append(tenantId, "utr.approved", req.actor, claimId, undefined,
      { paymentId: payment.id, reason, evidenceRef }, deps.now());
  }
  return { resolution, payment: updated.payment, replayed: false, statusUnchanged: false };
}
