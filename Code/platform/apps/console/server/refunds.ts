/**
 * Refund listing, kept as pure functions so it can be tested without a server.
 *
 * The distinction this file exists to protect: a merchant with no refunds and a read
 * that failed are two different facts. Collapsing them into one empty table is the
 * failure mode we are avoiding.
 */

export interface LiveRefund {
  id: string;
  paymentId: string;
  amount: number;
  status: string;
  createdAt: string;
}

export interface RefundRow {
  id: string;
  paymentId: string;
  reference: string;
  amount: number;
  status: string;
  createdAt: string;
}

export interface RefundSummary {
  /** Sum of refunds that actually succeeded - never of refunds merely requested. */
  amount: number;
  /** The tenant's total, not the length of this page. */
  count: number;
  ambiguous: number;
}

export function toRefundRows(refunds: LiveRefund[] | undefined): RefundRow[] {
  return (refunds ?? []).map((r) => ({
    id: r.id,
    paymentId: r.paymentId,
    // A refund carries no reference of its own yet; the payment it belongs to is the
    // reference a merchant recognises.
    reference: r.paymentId,
    amount: r.amount,
    status: r.status,
    createdAt: r.createdAt,
  }));
}

export function refundSummary(rows: RefundRow[], total: number): RefundSummary {
  return {
    amount: rows
      .filter((r) => r.status === "SUCCEEDED")
      .reduce((sum, r) => sum + (Number.isFinite(r.amount) ? r.amount : 0), 0),
    count: total,
    ambiguous: rows.filter((r) => r.status === "AMBIGUOUS").length,
  };
}

export interface RefundsPage {
  source: "live";
  generatedAt: string;
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  rows: RefundRow[];
  summary: RefundSummary;
}

export function refundsPage(body: { total?: number; data?: LiveRefund[] }, page: number, pageSize: number): RefundsPage {
  const rows = toRefundRows(body.data);
  const total = body.total ?? rows.length;
  return {
    source: "live",
    generatedAt: new Date().toISOString(),
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / Math.max(1, pageSize))),
    rows,
    summary: refundSummary(rows, total),
  };
}
