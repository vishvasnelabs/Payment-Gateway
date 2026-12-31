import { createHash, randomUUID } from "node:crypto";
import { query, withTransaction } from "./db.js";
import type { TenantId } from "./tenancy.js";

/**
 * Direct-UPI bank-statement import and reconciliation.
 *
 * Evidence, not verdict: importing a statement never changes payment status, never moves
 * funds and never creates a payment. A statement credit is marked as verified evidence only
 * when it matches one of this merchant's direct-UPI payments by exact UTR+amount or by
 * unique payment reference+amount within a bounded date window. Amount-only matching is
 * deliberately refused.
 *
 * Human confirmation can record a reviewed link for an unmatched row, but it is always
 * labelled "Human confirmation — not verified bank evidence", stored with verified=false,
 * and excluded from routing success outcomes. All produces are kept with import, row and
 * match references plus actor/time for audit.
 */

export const BANK_STATEMENT_CREDIT_WINDOW_DAYS = 3;
export const HUMAN_CONFIRMATION_LABEL = "Human confirmation — not verified bank evidence";

export class BankStatementError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
    this.name = "BankStatementError";
  }
}

export type BankRowState = "unmatched" | "matched" | "amount_mismatch" | "ambiguous" | "already_matched" | "human_confirmed";
export type BankMatchRule = "utr_and_amount" | "reference_and_amount" | "human_confirmation";

export interface ParsedBankStatementRow {
  rowNumber: number;
  utr: string | null;
  amountMinor: number;
  currency: "INR";
  creditedOn: string;
  narration: string;
  reference: string | null;
}

export interface BankParseResult {
  rows: ParsedBankStatementRow[];
  issues: Array<{ line: number; reason: string }>;
  ignoredDebitRows: number;
}

export interface DirectUpiPayment {
  id: string;
  amountMinor: number;
  status: string;
  reference: string | null;
  utr: string | null;
  createdAt: string;
  vpaId: string | null;
}

export interface ReconciledBankRow extends ParsedBankStatementRow {
  state: BankRowState;
  matchedPaymentId: string | null;
  matchRule: BankMatchRule | null;
  note: string | null;
  /** For amount_mismatch only: statement_amount - payment_amount, in paise. */
  varianceMinor?: number | null;
  varianceKind?: "underpayment" | "overpayment" | null;
}

export interface VerifiedBankCredit {
  rowNumber: number;
  paymentId: string;
  rule: "utr_and_amount" | "reference_and_amount";
  label: string;
}

export interface ReconciliationResult {
  rows: ReconciledBankRow[];
  verified: VerifiedBankCredit[];
  summary: {
    rows: number;
    matched: number;
    unmatched: number;
    amountMismatch: number;
    ambiguous: number;
    alreadyMatched: number;
    ignoredDebitRows: number;
  };
}

const norm = (s: string | null | undefined): string => (s ?? "").trim().toLowerCase().replace(/[\s\-_]/g, "");
const dayMs = 86_400_000;

function parseDate(raw: string): string | null {
  const s = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return null;
  return s;
}

function dayNumber(iso: string): number | null {
  const t = Date.parse(`${iso}T00:00:00.000Z`);
  return Number.isNaN(t) ? null : Math.floor(t / dayMs);
}

function parseRupeesToMinor(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ""] = cleaned.split(".");
  const minor = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
  if (!Number.isSafeInteger(minor) || minor <= 0) return null;
  return minor;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted;
    } else if (ch === "," && !quoted) {
      out.push(cur); cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

const HEADER_ALIASES = {
  utr: ["utr", "bank_utr", "rrn", "bank_reference", "bank reference"],
  amount: ["amount", "credit_amount", "amount_inr", "credit amount"],
  amountMinor: ["amount_minor", "credit_amount_minor", "amount_paise"],
  currency: ["currency", "ccy"],
  creditedOn: ["credited_on", "credit_date", "date", "value_date", "txn_date"],
  narration: ["narration", "description", "remarks", "particulars"],
  reference: ["reference", "payment_reference", "merchant_reference", "ref"],
  type: ["type", "dr_cr", "credit_debit", "transaction_type"],
} as const;

type HeaderField = keyof typeof HEADER_ALIASES;

export interface BankCsvParseResult {
  rows: ParsedBankStatementRow[];
  issues: Array<{ line: number; reason: string }>;
  ignoredDebitRows: number;
}

/** Parse a credit statement CSV. Any malformed row rejects the whole import (no partial evidence). */
export function parseBankStatementCsv(csv: string): BankCsvParseResult {
  const issues: Array<{ line: number; reason: string }> = [];
  const rows: ParsedBankStatementRow[] = [];
  let ignoredDebitRows = 0;
  if (typeof csv !== "string" || !csv.trim()) {
    return { rows, issues: [{ line: 1, reason: "CSV content is empty." }], ignoredDebitRows };
  }
  const lines = csv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return { rows, issues: [{ line: 1, reason: "CSV needs a header row and at least one data row." }], ignoredDebitRows };
  }
  if (lines.length > 2001) {
    return { rows, issues: [{ line: 1, reason: "CSV exceeds the 2000-row import limit." }], ignoredDebitRows };
  }
  const header = splitCsvLine(lines[0]!).map((h) => h.toLowerCase());
  const index: Partial<Record<HeaderField, number>> = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES) as Array<[HeaderField, readonly string[]]>) {
    const at = header.findIndex((h) => aliases.includes(h));
    if (at >= 0) index[field] = at;
  }
  if (index.amount === undefined && index.amountMinor === undefined) issues.push({ line: 1, reason: "No amount or amount_minor column found." });
  if (index.currency === undefined) issues.push({ line: 1, reason: "No currency column found." });
  if (index.creditedOn === undefined) issues.push({ line: 1, reason: "No credited_on/date column found." });
  if (index.utr === undefined && index.reference === undefined && index.narration === undefined) {
    issues.push({ line: 1, reason: "No utr, reference or narration column found; a row cannot be matched." });
  }
  if (issues.length > 0) return { rows, issues, ignoredDebitRows };

  const seenUtrs = new Set<string>();
  for (let i = 1; i < lines.length; i++) {
    const line = i + 1;
    const cells = splitCsvLine(lines[i]!);
    const pick = (field: HeaderField): string => {
      const at = index[field];
      return at === undefined ? "" : (cells[at] ?? "").trim();
    };
    const type = pick("type").toLowerCase();
    if (type && !["credit", "cr", "in", "c", "credit_inr"].includes(type)) {
      ignoredDebitRows++;
      continue;
    }
    const currencyRaw = pick("currency").toUpperCase();
    if (currencyRaw !== "INR") {
      issues.push({ line, reason: `currency must be INR (got "${currencyRaw || "empty"}").` });
      continue;
    }
    const creditedOn = parseDate(pick("creditedOn"));
    if (!creditedOn) {
      issues.push({ line, reason: "credited_on must be a valid YYYY-MM-DD date." });
      continue;
    }
    let amountMinor: number | null;
    if (index.amountMinor !== undefined) {
      const rawMinor = pick("amountMinor").replace(/,/g, "");
      amountMinor = /^\d+$/.test(rawMinor) && Number.isSafeInteger(Number(rawMinor)) && Number(rawMinor) > 0
        ? Number(rawMinor) : null;
      if (amountMinor === null) {
        issues.push({ line, reason: "amount_minor must be a positive whole number of paise." });
        continue;
      }
    } else {
      amountMinor = parseRupeesToMinor(pick("amount"));
      if (amountMinor === null) {
        issues.push({ line, reason: "amount must be a positive INR decimal with at most 2 decimal places." });
        continue;
      }
      if (amountMinor > 10_000_000) {
        issues.push({ line, reason: "amount exceeds the platform payment limit of 10000000 paise." });
        continue;
      }
    }
    const utrRaw = pick("utr");
    let utr = utrRaw ? utrRaw.replace(/\s+/g, "") : null;
    if (utr !== null && !/^\d{12}$/.test(utr)) {
      issues.push({ line, reason: "utr must be exactly 12 digits when supplied." });
      continue;
    }
    const narrationForUtr = pick("narration");
    if (!utr && narrationForUtr) {
      // Some bank exports only put the UTR inside the narration. Extract it only when it
      // is a standalone 12-digit token; matching still requires the exact payment amount.
      const foundUtr = narrationForUtr.match(/(?:^|\D)(\d{12})(?:\D|$)/)?.[1] ?? null;
      if (foundUtr) utr = foundUtr;
    }
    if (utr) {
      if (seenUtrs.has(utr)) {
        issues.push({ line, reason: `duplicate UTR ${utr} in this file.` });
        continue;
      }
      seenUtrs.add(utr);
    }
    const referenceRaw = pick("reference");
    const narration = pick("narration");
    if (!utr && !referenceRaw && !narration) {
      issues.push({ line, reason: "row has no UTR, reference or narration to match." });
      continue;
    }
    const row: ParsedBankStatementRow = {
      rowNumber: rows.length + 1,
      utr,
      amountMinor,
      currency: "INR",
      creditedOn,
      narration,
      reference: referenceRaw || null,
    };
    rows.push(row);
  }
  if (rows.length === 0 && issues.length === 0) {
    issues.push({ line: 1, reason: "No credit rows found in the file." });
  }
  return { rows, issues, ignoredDebitRows };
}

function isTerminalFailure(status: string): boolean {
  return status === "FAILED" || status === "REVERSED";
}

/**
 * Pure reconciliation. Used by the import service and tests. It never matches by amount alone.
 */
export function reconcileBankStatementRows(
  rows: readonly ParsedBankStatementRow[],
  payments: readonly DirectUpiPayment[],
  alreadyVerifiedPaymentIds: ReadonlySet<string>,
  ignoredDebitRows: number = 0,
): ReconciliationResult {
  const eligiblePayments = payments.filter((p) => !isTerminalFailure(p.status));
  const matchedPayments = new Set(alreadyVerifiedPaymentIds);
  const out: ReconciledBankRow[] = [];
  const verified: VerifiedBankCredit[] = [];

  for (const row of rows) {
    const base = { ...row };
    const rowDay = dayNumber(row.creditedOn);
    const utrCandidates = row.utr
      ? eligiblePayments.filter((p) => p.utr && norm(p.utr) === norm(row.utr))
      : [];
    if (utrCandidates.length > 1) {
      out.push({ ...base, state: "ambiguous", matchedPaymentId: null, matchRule: null,
        note: `multiple direct UPI payments carry UTR ${row.utr}; not verified` });
      continue;
    }
    if (utrCandidates.length === 1) {
      const p = utrCandidates[0]!;
      if (p.amountMinor !== row.amountMinor) {
        const variance = row.amountMinor - p.amountMinor;
        out.push({ ...base, state: "amount_mismatch", matchedPaymentId: p.id, matchRule: null,
          varianceMinor: variance, varianceKind: variance < 0 ? "underpayment" : "overpayment",
          note: `UTR matches payment ${p.id} but statement amount ${row.amountMinor} differs from payment amount ${p.amountMinor}` });
        continue;
      }
      if (matchedPayments.has(p.id)) {
        out.push({ ...base, state: "already_matched", matchedPaymentId: p.id, matchRule: null,
          note: `payment ${p.id} already has verified bank-statement evidence` });
        continue;
      }
      matchedPayments.add(p.id);
      out.push({ ...base, state: "matched", matchedPaymentId: p.id, matchRule: "utr_and_amount",
        note: "exact UTR and amount match" });
      verified.push({ rowNumber: row.rowNumber, paymentId: p.id, rule: "utr_and_amount",
        label: "Verified bank-statement match (UTR + amount)" });
      continue;
    }

    // Reference match: explicit reference or merchant reference inside narration; bounded date window.
    const hay = norm(`${row.reference ?? ""} ${row.narration ?? ""}`);
    const refCandidates = hay
      ? eligiblePayments.filter((p) => {
        if (!p.reference || norm(p.reference).length < 4 || !hay.includes(norm(p.reference))) return false;
        const pDay = dayNumber(p.createdAt.slice(0, 10));
        if (rowDay === null || pDay === null) return false;
        const diff = rowDay - pDay;
        return diff >= 0 && diff <= BANK_STATEMENT_CREDIT_WINDOW_DAYS;
      })
      : [];
    if (refCandidates.length > 1) {
      out.push({ ...base, state: "ambiguous", matchedPaymentId: null, matchRule: null,
        note: "multiple direct UPI payments match this reference; not verified" });
      continue;
    }
    if (refCandidates.length === 1) {
      const p = refCandidates[0]!;
      if (matchedPayments.has(p.id)) {
        out.push({ ...base, state: "already_matched", matchedPaymentId: p.id, matchRule: null,
          note: `payment ${p.id} already has verified bank-statement evidence` });
        continue;
      }
      if (p.amountMinor !== row.amountMinor) {
        const variance = row.amountMinor - p.amountMinor;
        out.push({ ...base, state: "amount_mismatch", matchedPaymentId: p.id, matchRule: null,
          varianceMinor: variance, varianceKind: variance < 0 ? "underpayment" : "overpayment",
          note: `reference matches payment ${p.id} but statement amount ${row.amountMinor} differs from payment amount ${p.amountMinor}` });
        continue;
      }
      matchedPayments.add(p.id);
      out.push({ ...base, state: "matched", matchedPaymentId: p.id, matchRule: "reference_and_amount",
        note: "unique payment reference and amount match within credit window" });
      verified.push({ rowNumber: row.rowNumber, paymentId: p.id, rule: "reference_and_amount",
        label: "Verified bank-statement match (reference + amount)" });
      continue;
    }
    out.push({ ...base, state: "unmatched", matchedPaymentId: null, matchRule: null,
      note: "no exact UTR or reference match; amount-only matching is not treated as verified" });
  }

  const summary = {
    rows: out.length,
    matched: out.filter((r) => r.state === "matched").length,
    unmatched: out.filter((r) => r.state === "unmatched").length,
    amountMismatch: out.filter((r) => r.state === "amount_mismatch").length,
    ambiguous: out.filter((r) => r.state === "ambiguous").length,
    alreadyMatched: out.filter((r) => r.state === "already_matched").length,
    ignoredDebitRows,
  };
  return { rows: out, verified, summary };
}

export interface BankStatementImportRecord {
  id: string;
  fileName: string;
  sourceLabel: string;
  fileHash: string | null;
  rowsTotal: number;
  matchedCount: number;
  unmatchedCount: number;
  mismatchCount: number;
  ambiguousCount: number;
  alreadyMatchedCount: number;
  ignoredDebitRows: number;
  importedBy: string;
  importedAt: string;
}

export interface BankStatementRowRecord {
  id: string;
  importId: string;
  rowNumber: number;
  utr: string | null;
  amountMinor: number;
  currency: "INR";
  creditedOn: string;
  narration: string;
  reference: string | null;
  matchState: BankRowState;
  matchedPaymentId: string | null;
  matchRule: BankMatchRule | null;
  note: string | null;
  varianceMinor: number | null;
  varianceKind: "underpayment" | "overpayment" | null;
  matchedAt: string | null;
  matchedBy: string | null;
}

export interface UnresolvedBankRowRecord extends BankStatementRowRecord {
  fileName: string;
  sourceLabel: string;
  importedAt: string;
}

export interface BankStatementMatchRecord {
  id: string;
  importId: string;
  rowId: string;
  paymentId: string;
  matchRule: BankMatchRule;
  verified: boolean;
  label: string;
  amountMinor: number;
  creditedOn: string;
  utr: string | null;
  matchedBy: string;
  matchedAt: string;
}

export interface BankImportResponse {
  imported: BankStatementImportRecord;
  rows: BankStatementRowRecord[];
  matches: BankStatementMatchRecord[];
  summary: ReconciliationResult["summary"] & { verifiedCredits: number; humanConfirmations: number };
}

type ImportRow = {
  id: string; file_name: string; source_label: string; file_hash?: string | null; rows_total: number; matched_count: number;
  unmatched_count: number; mismatch_count: number; ambiguous_count: number; already_matched_count: number;
  ignored_debit_rows: number; imported_by: string; imported_at: Date | string;
};
type StatementRowDb = {
  id: string; import_id: string; row_number: number; utr: string | null; amount_minor: string | number;
  currency: "INR"; credited_on: Date | string; narration: string; reference: string | null;
  match_state: BankRowState; matched_payment_id: string | null; match_rule: BankMatchRule | null;
  note: string | null; variance_minor?: string | number | null; variance_kind?: string | null;
  matched_at: Date | string | null; matched_by: string | null;
};
type MatchRow = {
  id: string; import_id: string; row_id: string; payment_id: string; match_rule: BankMatchRule;
  verified: boolean; label: string; amount_minor: string | number; credited_on: Date | string;
  utr: string | null; matched_by: string; matched_at: Date | string;
};

const iso = (v: Date | string): string => (v instanceof Date ? v.toISOString() : String(v));
const dateOnly = (v: Date | string): string => {
  if (typeof v === "string") return v.slice(0, 10);
  const m = String(v.getMonth() + 1).padStart(2, "0");
  const d = String(v.getDate()).padStart(2, "0");
  return `${v.getFullYear()}-${m}-${d}`;
};

function mapImport(r: ImportRow): BankStatementImportRecord {
  return {
    id: r.id, fileName: r.file_name, sourceLabel: r.source_label,
    fileHash: r.file_hash ?? null,
    rowsTotal: Number(r.rows_total),
    matchedCount: Number(r.matched_count), unmatchedCount: Number(r.unmatched_count),
    mismatchCount: Number(r.mismatch_count), ambiguousCount: Number(r.ambiguous_count),
    alreadyMatchedCount: Number(r.already_matched_count), ignoredDebitRows: Number(r.ignored_debit_rows ?? 0),
    importedBy: r.imported_by, importedAt: iso(r.imported_at),
  };
}
function mapRow(r: StatementRowDb): BankStatementRowRecord {
  return {
    id: r.id, importId: r.import_id, rowNumber: Number(r.row_number), utr: r.utr,
    amountMinor: Number(r.amount_minor), currency: r.currency, creditedOn: dateOnly(r.credited_on),
    narration: r.narration, reference: r.reference, matchState: r.match_state,
    matchedPaymentId: r.matched_payment_id, matchRule: r.match_rule, note: r.note,
    varianceMinor: r.variance_minor === null || r.variance_minor === undefined ? null : Number(r.variance_minor),
    varianceKind: r.variance_kind === "underpayment" || r.variance_kind === "overpayment" ? r.variance_kind : null,
    matchedAt: r.matched_at ? iso(r.matched_at) : null, matchedBy: r.matched_by,
  };
}
function mapMatch(r: MatchRow): BankStatementMatchRecord {
  return {
    id: r.id, importId: r.import_id, rowId: r.row_id, paymentId: r.payment_id, matchRule: r.match_rule,
    verified: r.verified === true, label: r.label, amountMinor: Number(r.amount_minor),
    creditedOn: dateOnly(r.credited_on), utr: r.utr, matchedBy: r.matched_by, matchedAt: iso(r.matched_at),
  };
}

const IMPORT_COLS = `id, file_name, source_label, file_hash, rows_total, matched_count, unmatched_count,
  mismatch_count, ambiguous_count, already_matched_count, ignored_debit_rows, imported_by, imported_at`;
const ROW_COLS = `id, import_id, row_number, utr, amount_minor, currency, credited_on, narration, reference,
  match_state, matched_payment_id, match_rule, note, variance_minor, variance_kind, matched_at, matched_by`;
const MATCH_COLS = `id, import_id, row_id, payment_id, match_rule, verified, label, amount_minor,
  credited_on, utr, matched_by, matched_at`;

/**
 * Import a credit statement and immediately reconcile it against direct-UPI payments.
 * Fails atomically on any malformed row or duplicate UTR; nothing partial is stored.
 */
export async function importUpiBankStatement(input: {
  tenantId: TenantId;
  csv: string;
  fileName: string;
  sourceLabel?: string;
  actor: string;
  now?: Date;
}): Promise<BankImportResponse> {
  const fileName = input.fileName?.trim();
  if (!fileName) throw new BankStatementError(422, "invalid_file_name", "file_name is required.");
  if (typeof input.csv !== "string" || input.csv.length > 1_000_000) {
    throw new BankStatementError(422, "invalid_statement_file", "csv must be a string no larger than 1,000,000 characters.");
  }
  const parsed = parseBankStatementCsv(input.csv);
  if (parsed.issues.length > 0) {
    throw new BankStatementError(422, "invalid_statement",
      `Bank statement rejected: ${parsed.issues.length} issue(s). Line ${parsed.issues[0]!.line}: ${parsed.issues[0]!.reason}`);
  }
  const fileHash = createHash("sha256").update(input.csv.replace(/\r\n/g, "\n").trim()).digest("hex");
  const duplicateFile = await query<{ id: string; file_name: string }>(input.tenantId,
    `SELECT id, file_name FROM bank_statement_import WHERE merchant_id = $1 AND file_hash = $2 LIMIT 1`,
    [fileHash]);
  if (duplicateFile[0]) {
    throw new BankStatementError(409, "duplicate_statement_file",
      `This bank statement was already imported as "${duplicateFile[0].file_name}" (${duplicateFile[0].id}). Existing evidence is not overwritten.`);
  }
  const inFileUtrs = parsed.rows.map((r) => r.utr).filter((u): u is string => Boolean(u));
  if (inFileUtrs.length > 0) {
    const existing = await query<{ utr: string }>(input.tenantId,
      `SELECT utr FROM bank_statement_row WHERE merchant_id = $1 AND utr = ANY($2::text[]) LIMIT 1`,
      [inFileUtrs]);
    if (existing[0]) {
      throw new BankStatementError(409, "duplicate_statement_utr",
        `Statement row with UTR ${existing[0].utr} has already been imported. Existing evidence is not overwritten.`);
    }
  }

  const paymentRows = await query<{
    id: string; amount: string | number; status: string; reference: string | null; utr: string | null;
    created_at: Date | string; vpa_id: string | null;
  }>(input.tenantId, `
    SELECT id, amount, status, reference, utr, created_at, vpa_id
      FROM payment
     WHERE merchant_id = $1 AND provider = 'upi_vpa' AND method = 'upi_collect'
     ORDER BY created_at DESC`, []);
  const payments: DirectUpiPayment[] = paymentRows.map((p) => ({
    id: p.id, amountMinor: Number(p.amount), status: p.status, reference: p.reference, utr: p.utr,
    createdAt: iso(p.created_at), vpaId: p.vpa_id,
  }));
  const verifiedRows = await query<{ payment_id: string }>(input.tenantId,
    `SELECT payment_id FROM bank_statement_match WHERE merchant_id = $1 AND verified = true`, []);
  const alreadyVerified = new Set(verifiedRows.map((r) => r.payment_id));
  const result = reconcileBankStatementRows(parsed.rows, payments, alreadyVerified, parsed.ignoredDebitRows);

  const importId = "bsi_" + randomUUID().replace(/-/g, "").slice(0, 16);
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const sourceLabel = input.sourceLabel?.trim() || "bank_statement";
  const rowIds = result.rows.map(() => "bsr_" + randomUUID().replace(/-/g, "").slice(0, 16));

  await withTransaction(async (c) => {
    await c.query(
      `INSERT INTO bank_statement_import
         (id, merchant_id, file_name, source_label, file_hash, rows_total, matched_count, unmatched_count,
          mismatch_count, ambiguous_count, already_matched_count, ignored_debit_rows, imported_by, imported_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [importId, input.tenantId, fileName, sourceLabel, fileHash, result.summary.rows, result.summary.matched,
        result.summary.unmatched, result.summary.amountMismatch, result.summary.ambiguous,
        result.summary.alreadyMatched, result.summary.ignoredDebitRows, input.actor, nowIso]);
    for (let i = 0; i < result.rows.length; i++) {
      const r = result.rows[i]!;
      await c.query(
        `INSERT INTO bank_statement_row
           (id, import_id, merchant_id, row_number, utr, amount_minor, currency, credited_on, narration,
            reference, match_state, matched_payment_id, match_rule, note, variance_minor, variance_kind,
            matched_at, matched_by)
         VALUES ($1,$2,$3,$4,$5,$6,'INR',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [rowIds[i], importId, input.tenantId, r.rowNumber, r.utr, r.amountMinor, r.creditedOn, r.narration,
          r.reference, r.state, r.matchedPaymentId, r.matchRule, r.note,
          r.state === "amount_mismatch" ? (r.varianceMinor ?? null) : null,
          r.state === "amount_mismatch" ? (r.varianceKind ?? null) : null,
          r.state === "matched" ? nowIso : null, r.state === "matched" ? input.actor : null]);
    }
    for (const v of result.verified) {
      const idx = result.rows.findIndex((r) => r.rowNumber === v.rowNumber);
      if (idx < 0) continue;
      const r = result.rows[idx]!;
      await c.query(
        `INSERT INTO bank_statement_match
           (id, merchant_id, import_id, row_id, payment_id, match_rule, verified, label, amount_minor,
            credited_on, utr, matched_by, matched_at)
         VALUES ($1,$2,$3,$4,$5,$6,true,$7,$8,$9,$10,$11,$12)`,
        ["bsm_" + randomUUID().replace(/-/g, "").slice(0, 16), input.tenantId, importId, rowIds[idx]!,
          v.paymentId, v.rule, v.label, r.amountMinor, r.creditedOn, r.utr, input.actor, nowIso]);
    }
  });

  const detail = await getUpiBankStatement(input.tenantId, importId);
  if (!detail) throw new BankStatementError(500, "statement_import_missing", "Imported statement could not be read back.");
  return {
    imported: detail.imported,
    rows: detail.rows,
    matches: detail.matches,
    summary: { ...result.summary, verifiedCredits: result.verified.length, humanConfirmations: 0 },
  };
}

export async function listUpiBankStatements(tenantId: TenantId, limit = 20): Promise<BankStatementImportRecord[]> {
  const n = Math.min(100, Math.max(1, Math.trunc(limit)));
  const rows = await query<ImportRow>(tenantId, `
    SELECT ${IMPORT_COLS} FROM bank_statement_import
     WHERE merchant_id = $1 ORDER BY imported_at DESC LIMIT $2`, [n]);
  return rows.map(mapImport);
}

export async function listUnresolvedUpiBankStatementRows(
  tenantId: TenantId, limit = 200,
): Promise<{ rows: UnresolvedBankRowRecord[]; summary: { unmatched: number; amountMismatch: number; ambiguous: number; underpayment: number; overpayment: number } }> {
  const n = Math.min(500, Math.max(1, Math.trunc(limit)));
  type JoinedRow = StatementRowDb & { file_name: string; source_label: string; imported_at: Date | string };
  const rows = await query<JoinedRow>(tenantId, `
    SELECT r.id, r.import_id, r.row_number, r.utr, r.amount_minor, r.currency, r.credited_on,
           r.narration, r.reference, r.match_state, r.matched_payment_id, r.match_rule, r.note,
           r.variance_minor, r.variance_kind, r.matched_at, r.matched_by,
           i.file_name, i.source_label, i.imported_at
      FROM bank_statement_row r
      JOIN bank_statement_import i ON i.merchant_id = r.merchant_id AND i.id = r.import_id
     WHERE r.merchant_id = $1
       AND r.match_state IN ('unmatched', 'amount_mismatch', 'ambiguous')
       AND r.match_state <> 'human_confirmed'
     ORDER BY i.imported_at DESC, r.row_number ASC
     LIMIT $2`, [n]);
  const summaryRows = await query<{ match_state: string; variance_kind: string | null; n: string }>(tenantId, `
    SELECT match_state, variance_kind, count(*)::text AS n
      FROM bank_statement_row
     WHERE merchant_id = $1 AND match_state IN ('unmatched', 'amount_mismatch', 'ambiguous')
     GROUP BY match_state, variance_kind`, []);
  const summary = { unmatched: 0, amountMismatch: 0, ambiguous: 0, underpayment: 0, overpayment: 0 };
  for (const s of summaryRows) {
    const count = Number(s.n) || 0;
    if (s.match_state === "unmatched") summary.unmatched += count;
    if (s.match_state === "amount_mismatch") {
      summary.amountMismatch += count;
      if (s.variance_kind === "underpayment") summary.underpayment += count;
      if (s.variance_kind === "overpayment") summary.overpayment += count;
    }
    if (s.match_state === "ambiguous") summary.ambiguous += count;
  }
  return {
    summary,
    rows: rows.map((r) => ({
      ...mapRow(r),
      fileName: r.file_name,
      sourceLabel: r.source_label,
      importedAt: iso(r.imported_at),
    })),
  };
}

export async function getUpiBankStatement(tenantId: TenantId, importId: string): Promise<{
  imported: BankStatementImportRecord; rows: BankStatementRowRecord[]; matches: BankStatementMatchRecord[];
} | null> {
  const imports = await query<ImportRow>(tenantId, `
    SELECT ${IMPORT_COLS} FROM bank_statement_import WHERE merchant_id = $1 AND id = $2`, [importId]);
  if (!imports[0]) return null;
  const rowRows = await query<StatementRowDb>(tenantId, `
    SELECT ${ROW_COLS} FROM bank_statement_row WHERE merchant_id = $1 AND import_id = $2 ORDER BY row_number`, [importId]);
  const matches = await query<MatchRow>(tenantId, `
    SELECT ${MATCH_COLS} FROM bank_statement_match WHERE merchant_id = $1 AND import_id = $2 ORDER BY matched_at`, [importId]);
  return { imported: mapImport(imports[0]), rows: rowRows.map(mapRow), matches: matches.map(mapMatch) };
}

/**
 * Human confirmation of a row/payment link for a row that is not already verified/matched.
 * Stored as verified=false with an explicit label; payment status and routing outcomes are untouched.
 */
export async function confirmUpiBankStatementRowHuman(input: {
  tenantId: TenantId;
  rowId: string;
  paymentId: string;
  actor: string;
  note?: string | null;
  now?: Date;
}): Promise<{ match: BankStatementMatchRecord; row: BankStatementRowRecord; appliedToPaymentStatus: false }> {
  const rows = await query<StatementRowDb>(input.tenantId, `
    SELECT ${ROW_COLS} FROM bank_statement_row WHERE merchant_id = $1 AND id = $2`, [input.rowId]);
  const row = rows[0];
  if (!row) throw new BankStatementError(404, "statement_row_not_found", "No such bank statement row in this workspace.");
  if (row.match_state === "matched") {
    throw new BankStatementError(409, "row_already_verified", "This row already has verified bank-statement evidence.");
  }
  if (row.match_state === "human_confirmed") {
    throw new BankStatementError(409, "row_already_confirmed", "A human confirmation is already recorded for this row.");
  }
  const payments = await query<{
    id: string; amount: string | number; status: string; provider: string | null; method: string;
  }>(input.tenantId, `
    SELECT id, amount, status, provider, method FROM payment WHERE merchant_id = $1 AND id = $2`, [input.paymentId]);
  const payment = payments[0];
  if (!payment || payment.provider !== "upi_vpa" || payment.method !== "upi_collect") {
    throw new BankStatementError(404, "direct_payment_not_found",
      "Human confirmation only records a link to a direct-UPI payment in this workspace.");
  }
  if (Number(payment.amount) !== Number(row.amount_minor)) {
    throw new BankStatementError(422, "amount_mismatch",
      "Human confirmation requires the statement amount to equal the payment amount; mismatches are not confirmed.");
  }
  const existingVerified = await query<{ id: string }>(input.tenantId, `
    SELECT id FROM bank_statement_match
     WHERE merchant_id = $1 AND payment_id = $2 AND verified = true LIMIT 1`, [input.paymentId]);
  if (existingVerified[0]) {
    throw new BankStatementError(409, "payment_already_verified",
      "This payment already has verified bank-statement evidence.");
  }
  const existingRowMatch = await query<{ id: string }>(input.tenantId, `
    SELECT id FROM bank_statement_match WHERE merchant_id = $1 AND row_id = $2 LIMIT 1`, [input.rowId]);
  if (existingRowMatch[0]) {
    throw new BankStatementError(409, "row_already_confirmed", "A match record already exists for this statement row.");
  }
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const matchId = "bsm_" + randomUUID().replace(/-/g, "").slice(0, 16);
  const note = input.note?.trim()
    ? `${HUMAN_CONFIRMATION_LABEL}. ${input.note.trim()}`
    : HUMAN_CONFIRMATION_LABEL;
  await withTransaction(async (c) => {
    await c.query(`
      INSERT INTO bank_statement_match
        (id, merchant_id, import_id, row_id, payment_id, match_rule, verified, label, amount_minor,
         credited_on, utr, matched_by, matched_at)
      VALUES ($1,$2,$3,$4,$5,'human_confirmation',false,$6,$7,$8,$9,$10,$11)`,
      [matchId, input.tenantId, row.import_id, row.id, input.paymentId, HUMAN_CONFIRMATION_LABEL,
        Number(row.amount_minor), dateOnly(row.credited_on), row.utr, input.actor, nowIso]);
    await c.query(`
      UPDATE bank_statement_row
         SET match_state = 'human_confirmed', matched_payment_id = $3, match_rule = 'human_confirmation',
             note = $4, matched_at = $5, matched_by = $6
       WHERE merchant_id = $1 AND id = $2`,
      [input.tenantId, input.rowId, input.paymentId, note, nowIso, input.actor]);
  });
  const matches = await query<MatchRow>(input.tenantId, `
    SELECT ${MATCH_COLS} FROM bank_statement_match WHERE merchant_id = $1 AND id = $2`, [matchId]);
  const updatedRows = await query<StatementRowDb>(input.tenantId, `
    SELECT ${ROW_COLS} FROM bank_statement_row WHERE merchant_id = $1 AND id = $2`, [input.rowId]);
  return {
    match: mapMatch(matches[0]!),
    row: mapRow(updatedRows[0]!),
    appliedToPaymentStatus: false,
  };
}

export async function listUpiBankStatementRowsForPayment(
  tenantId: TenantId, paymentId: string,
): Promise<Array<{ rowId: string; importId: string; verified: boolean; humanConfirmation: boolean; label: string }>> {
  const rows = await query<{ row_id: string; import_id: string; verified: boolean; match_rule: BankMatchRule; label: string }>(tenantId, `
    SELECT row_id, import_id, verified, match_rule, label FROM bank_statement_match
     WHERE merchant_id = $1 AND payment_id = $2 ORDER BY matched_at DESC`, [paymentId]);
  return rows.map((r) => ({
    rowId: r.row_id, importId: r.import_id, verified: r.verified === true,
    humanConfirmation: r.match_rule === "human_confirmation", label: r.label,
  }));
}
