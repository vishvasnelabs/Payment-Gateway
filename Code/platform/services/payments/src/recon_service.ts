import crypto from "node:crypto";
import type { TenantId } from "./tenancy.js";
import type { PaymentStore } from "./store.js";
import type { Payment } from "./payments.js";
import { parseSettlementCsv, reconcile, type LedgerPayment, type Report, type SettlementRow } from "./recon.js";
import { systemQuery, query } from "./db.js";

/**
 * Reconciliation runs.
 *
 * The rule this implements is "evidence, not verdict": a settlement file is compared with our
 * ledger and the disagreements are recorded. A match on an unresolved payment produces a
 * *proposal* — never a status change — and a person approves or rejects it with their name on
 * the decision. A file cannot move money, and it cannot make a payment succeeded.
 */

export type Verdict = "matched" | "unmatched" | "mismatched";

export interface RunRow {
  id: string;
  providerRef: string;
  utr: string | null;
  amount: number;
  currency: string;
  settledOn: string | null;
  verdict: Verdict;
  paymentId: string | null;
  difference: number | null;
  note: string | null;
  feeMinor: number | null;
  gstMinor: number | null;
}

export interface Proposal {
  id: string;
  runId: string;
  paymentId: string;
  providerRef: string;
  currentStatus: string;
  proposedStatus: string;
  amount: number;
  reason: string;
  state: "pending" | "approved" | "rejected";
  decidedBy: string | null;
  decidedAt: string | null;
}

export interface RunSummary {
  id: string;
  sourceName: string;
  fileName: string;
  rowsTotal: number;
  matched: number;
  unmatched: number;
  mismatched: number;
  proposed: number;
  feesRecorded: number;
  createdBy: string;
  createdAt: string;
}

export interface VerifiedPaymentFee {
  paymentId: string;
  provider: string;
  feeMinor: number;
  gstMinor: number;
  totalFeeMinor: number;
  runId: string;
  recordedBy: string;
  recordedAt: string;
}

const ledgerFrom = (p: Payment): LedgerPayment => ({
  id: p.id,
  ...(p.reference ? { reference: p.reference } : {}),
  amount: p.amount,
  currency: p.currency,
  status: p.status,
  ...(p.createdAt ? { createdAt: p.createdAt } : {}),
  ...((p as { utr?: string }).utr ? { utr: (p as { utr?: string }).utr } : {}),
});

/** Which verdict a report puts a row in, without inventing a fourth. */
function classify(report: Report, row: SettlementRow): { verdict: Verdict; paymentId: string | null; difference: number | null; note: string | null } {
  const matched = report.matched.find((m) => m.row === row);
  if (matched) {
    return { verdict: "matched", paymentId: matched.paymentId, difference: matched.difference ?? null,
      note: matched.outcome === "matched_by_amount" ? "matched by amount and date, not by reference" : null };
  }
  const mismatch = report.amountMismatch.find((m) => m.row === row);
  if (mismatch) {
    return { verdict: "mismatched", paymentId: mismatch.paymentId, difference: mismatch.difference,
      note: "same reference, different amount" };
  }
  const dup = report.duplicatesInFile.find((d) => d.row === row);
  if (dup) return { verdict: "unmatched", paymentId: null, difference: null, note: "duplicate line in the file" };
  return { verdict: "unmatched", paymentId: null, difference: null,
    note: "no payment in this merchant's ledger carries this reference" };
}

const UNRESOLVED = new Set(["CREATED", "PENDING_VERIFICATION"]);

export async function createRun(input: {
  tenantId: TenantId;
  csv: string;
  sourceName: string;
  fileName?: string;
  actor: string;
  store: PaymentStore;
  now?: Date;
}): Promise<{ run: RunSummary; report: Report; rows: RunRow[]; proposals: Proposal[]; skipped: Array<{ line: number; reason: string }>; feesRecorded: number }> {
  const parsed = parseSettlementCsv(input.csv);
  if (parsed.rows.length === 0) {
    const err = new Error("the file has no usable data rows");
    (err as Error & { code?: string }).code = "empty_file";
    throw err;
  }
  const payments = await input.store.list(input.tenantId);
  const report = reconcile(parsed.rows, payments.map(ledgerFrom));
  const byId = new Map(payments.map((p) => [p.id, p]));

  // Only a certain match may propose or provide fee evidence. "Same amount, nearby date"
  // is a guess, and a proposal or observed fee built on a guess is how the wrong payment
  // becomes the one that succeeded or a wrong fee enters cost analytics.
  const weak = new Set(report.matched.filter((m) => m.outcome === "matched_by_amount").map((m) => m.paymentId));

  const runId = "rec_" + crypto.randomBytes(6).toString("base64url");
  const rows: RunRow[] = parsed.rows.map((row) => ({
    id: "row_" + crypto.randomBytes(6).toString("base64url"),
    providerRef: row.providerRef ?? "",
    utr: row.utr ?? null,
    amount: row.amount,
    currency: row.currency || "INR",
    settledOn: row.settledOn ?? null,
    ...classify(report, row),
    feeMinor: row.feeMinor ?? null,
    gstMinor: row.gstMinor ?? null,
  }));

  const proposals: Proposal[] = rows
    .filter((r) => r.verdict === "matched" && r.paymentId !== null && !weak.has(r.paymentId)
      && UNRESOLVED.has(byId.get(r.paymentId)?.status ?? ""))
    .map((r) => {
      const payment = byId.get(r.paymentId!)!;
      return {
        id: "prop_" + crypto.randomBytes(6).toString("base64url"),
        runId,
        paymentId: payment.id,
        providerRef: r.providerRef,
        currentStatus: String(payment.status),
        proposedStatus: "SUCCEEDED",
        amount: payment.amount,
        reason: `settlement row ${r.utr ?? r.providerRef} matches this payment and the amount reconciles`,
        state: "pending",
        decidedBy: null,
        decidedAt: null,
      };
    });

  const summary: RunSummary = {
    id: runId,
    sourceName: input.sourceName,
    fileName: input.fileName ?? "",
    rowsTotal: parsed.rows.length,
    matched: rows.filter((r) => r.verdict === "matched").length,
    unmatched: rows.filter((r) => r.verdict === "unmatched").length,
    mismatched: rows.filter((r) => r.verdict === "mismatched").length,
    proposed: proposals.length,
    feesRecorded: 0,
    createdBy: input.actor,
    createdAt: (input.now ?? new Date()).toISOString(),
  };

  // Persist the run, its rows and its proposals together: a run that half-exists is a report
  // nobody can trust later.
  await query(input.tenantId,
    `INSERT INTO recon_run (id, merchant_id, source_name, file_name, rows_total, matched, unmatched, mismatched, proposed, created_by, created_at)
     VALUES ($2,$1,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [summary.id, summary.sourceName, summary.fileName, summary.rowsTotal, summary.matched, summary.unmatched,
     summary.mismatched, summary.proposed, summary.createdBy, summary.createdAt]);

  for (const r of rows) {
    await query(input.tenantId,
      `INSERT INTO recon_row (id, run_id, merchant_id, provider_ref, utr, amount, currency, settled_on, verdict, payment_id, difference, note, fee_minor, gst_minor)
       VALUES ($2,$3,$1,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [r.id, runId, r.providerRef, r.utr, r.amount, r.currency, r.settledOn, r.verdict, r.paymentId, r.difference, r.note, r.feeMinor, r.gstMinor]);
  }
  for (const p of proposals) {
    await query(input.tenantId,
      `INSERT INTO recon_proposal (id, run_id, merchant_id, payment_id, provider_ref, current_status, proposed_status, amount, reason)
       VALUES ($2,$3,$1,$4,$5,$6,$7,$8,$9)`,
      [p.id, runId, p.paymentId, p.providerRef, p.currentStatus, p.proposedStatus, p.amount, p.reason]);
  }

  // Record observed fees only from certain matched rows that explicitly carried a fee or GST
  // column. Never infer an absent fee as zero, and never copy a guessed weak match's fee.
  let feesRecorded = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const src = parsed.rows[i]!;
    if (r.verdict !== "matched" || !r.paymentId || weak.has(r.paymentId)) continue;
    if (src.feeMinor === undefined && src.gstMinor === undefined) continue;
    const feeMinor = src.feeMinor ?? 0;
    const gstMinor = src.gstMinor ?? 0;
    const total = feeMinor + gstMinor;
    const payment = byId.get(r.paymentId);
    await query(input.tenantId,
      `INSERT INTO payment_fee_evidence
         (id, merchant_id, payment_id, run_id, provider, fee_minor, gst_minor, total_fee_minor, source, recorded_by, recorded_at)
       VALUES ($2,$1,$3,$4,$5,$6,$7,$8,'settlement_file',$9,$10)
       ON CONFLICT (run_id, payment_id) DO NOTHING`,
      ["fee_" + crypto.randomBytes(6).toString("base64url"), r.paymentId, runId,
        payment?.provider ?? "unknown", feeMinor, gstMinor, total, input.actor,
        (input.now ?? new Date()).toISOString()]);
    feesRecorded += 1;
  }

  summary.feesRecorded = feesRecorded;
  await query(input.tenantId,
    `UPDATE recon_run SET fees_recorded = $3 WHERE merchant_id = $1 AND id = $2`,
    [runId, feesRecorded]);

  return { run: summary, report, rows, proposals, skipped: parsed.skipped, feesRecorded };
}

export async function listRuns(tenantId: TenantId, limit = 50): Promise<RunSummary[]> {
  const n = Math.min(5000, Math.max(1, Math.trunc(limit)));
  const rows = await query(tenantId,
    `SELECT id, source_name, file_name, rows_total, matched, unmatched, mismatched, proposed, fees_recorded, created_by, created_at
       FROM recon_run WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT $2`, [n]);
  return rows.map((r) => ({
    id: String(r.id),
    sourceName: String(r.source_name),
    fileName: String(r.file_name ?? ""),
    rowsTotal: Number(r.rows_total),
    matched: Number(r.matched),
    unmatched: Number(r.unmatched),
    mismatched: Number(r.mismatched),
    proposed: Number(r.proposed),
    feesRecorded: Number(r.fees_recorded ?? 0),
    createdBy: String(r.created_by),
    createdAt: new Date(String(r.created_at)).toISOString(),
  }));
}

export async function runDetail(tenantId: TenantId, runId: string): Promise<{ rows: RunRow[]; proposals: Proposal[] } | null> {
  const run = await query(tenantId, `SELECT id FROM recon_run WHERE merchant_id = $1 AND id = $2`, [runId]);
  if (run.length === 0) return null;
  const rows = await query(tenantId,
    `SELECT id, provider_ref, utr, amount, currency, settled_on, verdict, payment_id, difference, note, fee_minor, gst_minor
       FROM recon_row WHERE merchant_id = $1 AND run_id = $2 ORDER BY verdict, amount DESC`, [runId]);
  const proposals = await query(tenantId,
    `SELECT id, run_id, payment_id, provider_ref, current_status, proposed_status, amount, reason, state, decided_by, decided_at
       FROM recon_proposal WHERE merchant_id = $1 AND run_id = $2 ORDER BY created_at ASC`, [runId]);
  return {
    rows: rows.map((r) => ({
      id: String(r.id ?? ""),
      providerRef: String(r.provider_ref),
      utr: (r.utr as string | null) ?? null,
      amount: Number(r.amount),
      currency: String(r.currency),
      settledOn: (r.settled_on as string | null) ?? null,
      verdict: String(r.verdict) as Verdict,
      paymentId: (r.payment_id as string | null) ?? null,
      difference: r.difference === null ? null : Number(r.difference),
      note: (r.note as string | null) ?? null,
      feeMinor: r.fee_minor === null || r.fee_minor === undefined ? null : Number(r.fee_minor),
      gstMinor: r.gst_minor === null || r.gst_minor === undefined ? null : Number(r.gst_minor),
    })),
    proposals: proposals.map(toProposal),
  };
}

const toProposal = (r: Record<string, unknown>): Proposal => ({
  id: String(r.id),
  runId: String(r.run_id),
  paymentId: String(r.payment_id),
  providerRef: String(r.provider_ref),
  currentStatus: String(r.current_status),
  proposedStatus: String(r.proposed_status),
  amount: Number(r.amount),
  reason: String(r.reason),
  state: String(r.state) as Proposal["state"],
  decidedBy: (r.decided_by as string | null) ?? null,
  decidedAt: r.decided_at ? new Date(String(r.decided_at)).toISOString() : null,
});

export async function listVerifiedPaymentFees(tenantId: TenantId, limit = 5000): Promise<VerifiedPaymentFee[]> {
  const n = Math.min(20_000, Math.max(1, Math.trunc(limit)));
  const rows = await query<{
    payment_id: string; provider: string; fee_minor: string | number; gst_minor: string | number;
    total_fee_minor: string | number; run_id: string; recorded_by: string; recorded_at: Date | string;
  }>(tenantId, `
    SELECT DISTINCT ON (payment_id)
           payment_id, provider, fee_minor, gst_minor, total_fee_minor, run_id, recorded_by, recorded_at
      FROM payment_fee_evidence
     WHERE merchant_id = $1
     ORDER BY payment_id, recorded_at DESC, id DESC
     LIMIT $2`, [n]);
  return rows.map((r) => ({
    paymentId: r.payment_id, provider: r.provider, feeMinor: Number(r.fee_minor),
    gstMinor: Number(r.gst_minor), totalFeeMinor: Number(r.total_fee_minor),
    runId: r.run_id, recordedBy: r.recorded_by,
    recordedAt: r.recorded_at instanceof Date ? r.recorded_at.toISOString() : new Date(String(r.recorded_at)).toISOString(),
  }));
}

export async function listPendingProposals(tenantId: TenantId): Promise<Proposal[]> {
  const rows = await query(tenantId,
    `SELECT id, run_id, payment_id, provider_ref, current_status, proposed_status, amount, reason, state, decided_by, decided_at
       FROM recon_proposal WHERE merchant_id = $1 AND state = 'pending' ORDER BY created_at ASC LIMIT 100`);
  return rows.map(toProposal);
}

export class ProposalNotFound extends Error {}
export class ProposalAlreadyDecided extends Error {}
export class TransitionNotAllowed extends Error {}

/**
 * Approval applies the state change, and only the change that was proposed.
 *
 * The check is re-done against the payment as it stands now, not as it stood when the run was
 * created: between the two, someone may have verified it, or it may have failed. A proposal
 * from a stale run must not overwrite a newer truth.
 */
export async function decideProposal(input: {
  tenantId: TenantId;
  proposalId: string;
  approve: boolean;
  actor: string;
  store: PaymentStore;
  now?: Date;
}): Promise<{ proposal: Proposal; applied: boolean }> {
  const found = await query(input.tenantId,
    `SELECT id, run_id, payment_id, provider_ref, current_status, proposed_status, amount, reason, state, decided_by, decided_at
       FROM recon_proposal WHERE merchant_id = $1 AND id = $2`, [input.proposalId]);
  if (found.length === 0) throw new ProposalNotFound("no such proposal");
  const proposal = toProposal(found[0]!);
  if (proposal.state !== "pending") throw new ProposalAlreadyDecided(`this proposal is already ${proposal.state}`);

  let applied = false;
  if (input.approve) {
    const payment = await input.store.get(input.tenantId, proposal.paymentId);
    if (!payment) throw new ProposalNotFound("the payment this proposal refers to no longer exists");
    if (!UNRESOLVED.has(payment.status)) {
      throw new TransitionNotAllowed(`this payment is now ${payment.status}; the proposal was made against ${proposal.currentStatus}`);
    }
    const updated: Payment = { ...payment, status: proposal.proposedStatus as Payment["status"],
      stateVersion: payment.stateVersion + 1, lastVerifiedAt: (input.now ?? new Date()).toISOString() };
    await input.store.insert(input.tenantId, updated);
    applied = true;
  }

  const at = (input.now ?? new Date()).toISOString();
  await query(input.tenantId,
    `UPDATE recon_proposal SET state = $3, decided_by = $4, decided_at = $5
      WHERE merchant_id = $1 AND id = $2 AND state = 'pending'`,
    [proposal.id, input.approve ? "approved" : "rejected", input.actor, at]);

  return { proposal: { ...proposal, state: input.approve ? "approved" : "rejected", decidedBy: input.actor, decidedAt: at }, applied };
}

export async function systemCount(tenantId: TenantId): Promise<number> {
  const rows = await systemQuery<{ n: string }>("SELECT count(*)::text AS n FROM recon_run WHERE merchant_id = $1", [tenantId]);
  return Number(rows[0]?.n ?? 0);
}
