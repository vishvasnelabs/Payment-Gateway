import { describe, it, expect } from "vitest";
import { refundsPage, refundSummary, toRefundRows } from "../server/refunds.js";

const refund = (id: string, status: string, amount: number) => ({
  id, paymentId: "pay_1", amount, status, createdAt: "2026-12-09T00:00:00.000Z",
});

describe("refund listing", () => {
  it("uses the platform's total, not the length of the page", () => {
    const page = refundsPage({ total: 137, data: [refund("ref_1", "SUCCEEDED", 500)] }, 1, 50);
    expect(page.total).toBe(137);
    expect(page.rows).toHaveLength(1);
    expect(page.pages).toBe(3);           // 137 over 50, not 1 page because one row came back
    expect(page.summary.count).toBe(137);
  });

  it("sums only refunds that succeeded", () => {
    // A pending or failed refund is money that has not moved. Counting it would
    // overstate what the merchant has been returned.
    const rows = toRefundRows([
      refund("ref_1", "SUCCEEDED", 500),
      refund("ref_2", "PENDING", 900),
      refund("ref_3", "FAILED", 100),
    ]);
    expect(refundSummary(rows, 3).amount).toBe(500);
  });

  it("counts ambiguous refunds separately rather than folding them into either side", () => {
    const rows = toRefundRows([refund("ref_1", "AMBIGUOUS", 700), refund("ref_2", "SUCCEEDED", 300)]);
    const summary = refundSummary(rows, 2);
    expect(summary.ambiguous).toBe(1);
    expect(summary.amount).toBe(300);
  });

  it("uses the payment id as the reference a merchant recognises", () => {
    const rows = toRefundRows([refund("ref_1", "SUCCEEDED", 500)]);
    expect(rows[0]!.reference).toBe("pay_1");
  });

  it("an absent payload yields an empty page, not a crash", () => {
    const page = refundsPage({}, 1, 50);
    expect(page.rows).toEqual([]);
    expect(page.total).toBe(0);
    expect(page.pages).toBe(1);
  });

  it("does not let a nonsense amount poison the total", () => {
    const rows = toRefundRows([
      { id: "ref_1", paymentId: "pay_1", amount: Number.NaN, status: "SUCCEEDED", createdAt: "" },
      refund("ref_2", "SUCCEEDED", 250),
    ]);
    expect(refundSummary(rows, 2).amount).toBe(250);
  });
});
