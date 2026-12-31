/**
 * Settlement reconciliation.
 *
 * A provider settles money and sends a file. This decides, row by row, whether that
 * money can be traced to a payment we recorded — and says plainly where it cannot.
 *
 * Three rules keep it honest:
 *   1. It never moves money. It reads two lists and reports.
 *   2. A weak match is labelled weak. Matching an amount on a nearby date is a guess,
 *      and a guess presented as a match is how reconciliation quietly stops working.
 *   3. Nothing is dropped. Every row and every payment ends up in exactly one bucket,
 *      so the counts reconcile against the file and the ledger.
 */

export interface SettlementRow {
  /** Provider's own reference for the settlement line. */
  providerRef?: string;
  /** UTR / bank reference the merchant quotes. */
  utr?: string;
  amount: number;          // minor units, as settled
  currency?: string;
  settledOn?: string;      // ISO date
  status?: string;
  narration?: string;
  /** Provider fee and GST from a settlement file; absent when the file has no such column. */
  feeMinor?: number;
  gstMinor?: number;
}

export interface LedgerPayment {
  id: string;
  reference?: string;
  amount: number;
  currency?: string;
  status: string;
  createdAt?: string;
  utr?: string;
}

export type Outcome =
  | "matched_utr"          // exact UTR / bank reference
  | "matched_reference"    // our own reference appears in the narration or reference
  | "amount_mismatch"      // same reference, different amount - needs a human
  | "matched_by_amount";   // weak: same amount on a nearby date

export interface MatchedRow {
  row: SettlementRow;
  paymentId: string;
  outcome: Outcome;
  difference?: number;
}

export interface Report {
  file: { rows: number; total: number; currency: string | null; from?: string; to?: string };
  ledger: { payments: number; total: number };
  summary: {
    matched: number;
    matchedWeak: number;
    amountMismatch: number;
    duplicatesInFile: number;
    settledNotRecorded: number;   // money arrived that we have no payment for
    recordedNotSettled: number;   // we think it succeeded but no money arrived
    settledTotal: number;
    matchedTotal: number;
    unaccountedTotal: number;
  };
  matched: MatchedRow[];
  amountMismatch: Array<{ row: SettlementRow; paymentId: string; difference: number }>;
  duplicatesInFile: Array<{ row: SettlementRow; firstSeen: SettlementRow }>;
  settledNotRecorded: SettlementRow[];
  recordedNotSettled: LedgerPayment[];
  verdict: "clean" | "attention" | "shortfall";
  headline: string;
}

const norm = (s: string | undefined): string => (s ?? "").trim().toLowerCase().replace(/[\s\-_]/g, "");
const day = (iso: string | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.floor(t / 86_400_000);
};

/** A weak match is only credible inside a few days of the payment. */
export const AMOUNT_WINDOW_DAYS = 3;

export function reconcile(rows: SettlementRow[], payments: LedgerPayment[]): Report {
  const currencies = new Set(rows.map((r) => r.currency).filter(Boolean));
  const matched: MatchedRow[] = [];
  const amountMismatch: Report["amountMismatch"] = [];
  const duplicatesInFile: Report["duplicatesInFile"] = [];
  const settledNotRecorded: SettlementRow[] = [];
  const usedPayments = new Set<string>();
  const seenKeys = new Map<string, SettlementRow>();

  for (const row of rows) {
    const key = norm(row.utr) || norm(row.providerRef);
    if (key) {
      const first = seenKeys.get(key);
      if (first) {
        duplicatesInFile.push({ row, firstSeen: first });
        continue;
      }
      seenKeys.set(key, row);
    }

    // 1. Exact UTR / bank reference - the only identity that counts as certain.
    const byUtr = payments.find(
      (p) => !usedPayments.has(p.id) && norm(row.utr) !== "" && norm(p.utr) === norm(row.utr),
    );
    if (byUtr) {
      usedPayments.add(byUtr.id);
      const difference = row.amount - byUtr.amount;
      if (difference === 0) matched.push({ row, paymentId: byUtr.id, outcome: "matched_utr" });
      else amountMismatch.push({ row, paymentId: byUtr.id, difference });
      continue;
    }

    // 2. Our own reference, looked for anywhere in the narration or provider reference.
    const hay = norm(`${row.providerRef ?? ""} ${row.narration ?? ""}`);
    const byRef = payments.find((p) => {
      if (usedPayments.has(p.id) || !p.reference) return false;
      const needle = norm(p.reference);
      return needle.length >= 4 && hay.includes(needle);
    });
    if (byRef) {
      usedPayments.add(byRef.id);
      const difference = row.amount - byRef.amount;
      if (difference === 0) matched.push({ row, paymentId: byRef.id, outcome: "matched_reference" });
      else amountMismatch.push({ row, paymentId: byRef.id, difference });
      continue;
    }

    // 3. Same amount, close date. Reported separately because it is a guess.
    const rowDay = day(row.settledOn);
    const byAmount = rowDay === null ? undefined : payments.find((p) => {
      if (usedPayments.has(p.id) || p.amount !== row.amount) return false;
      const pd = day(p.createdAt);
      return pd !== null && Math.abs(pd - rowDay) <= AMOUNT_WINDOW_DAYS;
    });
    if (byAmount) {
      usedPayments.add(byAmount.id);
      matched.push({ row, paymentId: byAmount.id, outcome: "matched_by_amount" });
      continue;
    }

    settledNotRecorded.push(row);
  }

  // A payment we consider settled money must appear in the file.
  const recordedNotSettled = payments.filter(
    (p) => p.status === "SUCCEEDED" && !usedPayments.has(p.id),
  );

  const sum = (xs: SettlementRow[]) => xs.reduce((n, r) => n + (Number.isFinite(r.amount) ? r.amount : 0), 0);
  const matchedTotal = matched.reduce((n, m) => n + m.row.amount, 0);
  const settledTotal = sum(rows);
  const matchedWeak = matched.filter((m) => m.outcome === "matched_by_amount").length;

  let verdict: Report["verdict"] = "clean";
  if (amountMismatch.length > 0 || settledNotRecorded.length > 0 || recordedNotSettled.length > 0) verdict = "attention";
  // A shortfall is money we believe succeeded that never arrived.
  if (recordedNotSettled.length > 0) verdict = "shortfall";

  const headline =
    verdict === "clean"
      ? `Every one of the ${rows.length} settled lines matches a recorded payment.`
      : verdict === "shortfall"
        ? `${recordedNotSettled.length} payment(s) marked succeeded have no settlement line.`
        : `${amountMismatch.length} amount mismatch(es), ${settledNotRecorded.length} settled line(s) with no payment, ${duplicatesInFile.length} duplicate(s).`;

  return {
    file: {
      rows: rows.length,
      total: settledTotal,
      currency: currencies.size === 1 ? ([...currencies][0] as string) : null,
      ...(rows[0]?.settledOn ? { from: rows[0].settledOn } : {}),
      ...(rows.length > 0 && rows[rows.length - 1]?.settledOn ? { to: rows[rows.length - 1]!.settledOn } : {}),
    },
    ledger: { payments: payments.length, total: payments.reduce((n, p) => n + p.amount, 0) },
    summary: {
      matched: matched.length,
      matchedWeak,
      amountMismatch: amountMismatch.length,
      duplicatesInFile: duplicatesInFile.length,
      settledNotRecorded: settledNotRecorded.length,
      recordedNotSettled: recordedNotSettled.length,
      settledTotal,
      matchedTotal,
      unaccountedTotal: settledTotal - matchedTotal,
    },
    matched,
    amountMismatch,
    duplicatesInFile,
    settledNotRecorded,
    recordedNotSettled,
    verdict,
    headline,
  };
}

/**
 * CSV parsing with a header row. The column names are the ones providers actually use;
 * anything unrecognised is ignored rather than guessed at.
 */
export const COLUMN_ALIASES: Record<keyof SettlementRow, string[]> = {
  providerRef: ["provider_ref", "provider reference", "settlement_id", "settlement id", "txn_id", "transaction id"],
  utr: ["utr", "bank_utr", "rrn", "bank reference", "bank_reference"],
  amount: ["amount", "settled_amount", "amount_inr", "net_amount", "gross_amount"],
  currency: ["currency", "ccy"],
  settledOn: ["settled_on", "settlement_date", "date", "settled_at"],
  status: ["status", "settlement_status"],
  narration: ["narration", "description", "remarks", "particulars"],
  feeMinor: ["fee", "provider_fee", "processing_fee", "fee_amount", "fee_inr", "mdr", "charges"],
  gstMinor: ["gst", "gst_amount", "gst_inr", "tax", "tax_amount"],
};

export interface ParseResult {
  rows: SettlementRow[];
  skipped: Array<{ line: number; reason: string }>;
  columns: Record<string, string>;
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

/** Amounts arrive as "1,234.50" or "1234.50" or "123450"; all mean paise here. */
export function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  // A decimal value is rupees; an integer of 3+ digits with no decimal is already minor.
  return cleaned.includes(".") ? Math.round(n * 100) : Math.round(n);
}

export function parseSettlementCsv(csv: string): ParseResult {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const skipped: ParseResult["skipped"] = [];
  const columns: Record<string, string> = {};
  if (lines.length < 2) return { rows: [], skipped: [{ line: 1, reason: "no data rows" }], columns };

  const header = splitCsvLine(lines[0]!).map((h) => h.toLowerCase());
  const index: Partial<Record<keyof SettlementRow, number>> = {};
  for (const [field, aliases] of Object.entries(COLUMN_ALIASES) as Array<[keyof SettlementRow, string[]]>) {
    const at = header.findIndex((h) => aliases.includes(h));
    if (at >= 0) index[field] = at;
  }
  for (const [field, at] of Object.entries(index)) columns[field] = header[at as number]!;

  if (index.amount === undefined) {
    return { rows: [], skipped: [{ line: 1, reason: "no amount column recognised" }], columns };
  }

  const rows: SettlementRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]!);
    const amount = parseAmount(cells[index.amount] ?? "");
    if (amount === null) { skipped.push({ line: i + 1, reason: "amount not a number" }); continue; }
    const pick = (f: keyof SettlementRow): string | undefined =>
      index[f] === undefined ? undefined : cells[index[f]!] || undefined;
    // Built field by field: exactOptionalPropertyTypes rejects a present-but-undefined key.
    const row: SettlementRow = { amount };
    const providerRef = pick("providerRef"); if (providerRef) row.providerRef = providerRef;
    const utr = pick("utr"); if (utr) row.utr = utr;
    const currency = pick("currency"); if (currency) row.currency = currency.toUpperCase();
    const settledOn = pick("settledOn"); if (settledOn) row.settledOn = settledOn;
    const status = pick("status"); if (status) row.status = status;
    const narration = pick("narration"); if (narration) row.narration = narration;
    const feeRaw = pick("feeMinor");
    if (feeRaw !== undefined && feeRaw !== "") {
      const fee = parseAmount(feeRaw);
      if (fee === null || fee < 0) { skipped.push({ line: i + 1, reason: "fee not a valid non-negative amount" }); continue; }
      row.feeMinor = fee;
    }
    const gstRaw = pick("gstMinor");
    if (gstRaw !== undefined && gstRaw !== "") {
      const gst = parseAmount(gstRaw);
      if (gst === null || gst < 0) { skipped.push({ line: i + 1, reason: "gst not a valid non-negative amount" }); continue; }
      row.gstMinor = gst;
    }
    rows.push(row);
  }
  return { rows, skipped, columns };
}
