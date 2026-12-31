/**
 * Reading the whole ledger, not the first page of it.
 *
 * Both the overview totals and the transaction list used to call /v1/payments once and
 * treat what came back as everything. Past the platform's page size that silently
 * understates volume, success rate and the row count - the one thing a financial
 * screen must never do. This collects every page, and reports honestly whether it had
 * to stop early.
 */

export interface PaymentPage {
  total?: number;
  data?: unknown[];
}

export interface Collected<T> {
  rows: T[];
  /** True when the cap was reached before the platform's total. Never silently dropped. */
  truncated: boolean;
  /** The platform's own count, so a caller can compare it with what arrived. */
  reportedTotal: number;
}

export const MAX_ROWS = 5_000;

/**
 * Walks the platform's pages until it has them all, the platform stops returning rows,
 * or the cap is reached. A thrown error is left to propagate: a failed read is not an
 * empty ledger, and the caller must answer 502 rather than render zeros.
 */
export async function collectPayments<T>(
  fetchPage: (limit: number, offset: number) => Promise<PaymentPage>,
  pageSize = 100,
  maxRows = MAX_ROWS,
): Promise<Collected<T>> {
  const rows: T[] = [];
  let offset = 0;
  let reportedTotal = 0;

  for (;;) {
    const body = await fetchPage(pageSize, offset);
    const data = (body.data ?? []) as T[];
    if (typeof body.total === "number") reportedTotal = body.total;

    if (data.length === 0) break;
    rows.push(...data);
    offset += data.length;

    if (rows.length >= maxRows) break;
    if (reportedTotal > 0 && rows.length >= reportedTotal) break;
  }

  const trimmed = rows.slice(0, maxRows);
  return {
    rows: trimmed,
    // Either we hit our cap, or the platform's total says there is more than arrived.
    truncated: trimmed.length < reportedTotal || rows.length > trimmed.length,
    reportedTotal: Math.max(reportedTotal, trimmed.length),
  };
}
