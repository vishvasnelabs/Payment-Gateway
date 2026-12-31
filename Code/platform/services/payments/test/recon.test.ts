import { describe, it, expect } from "vitest";
import { reconcile, parseSettlementCsv, parseAmount, AMOUNT_WINDOW_DAYS } from "../src/recon.js";

const pay = (over: Partial<Parameters<typeof reconcile>[1][number]> = {}) => ({
  id: "pay_1", reference: "INV-1042", amount: 50_000, currency: "INR",
  status: "SUCCEEDED", createdAt: "2026-12-08T10:00:00.000Z", ...over,
});

describe("matching", () => {
  it("matches on UTR, which is the only certain identity", () => {
    const r = reconcile(
      [{ utr: "UTR12345", amount: 50_000, settledOn: "2026-12-09" }],
      [pay({ utr: "utr12345" })],
    );
    expect(r.matched[0]!.outcome).toBe("matched_utr");
    expect(r.verdict).toBe("clean");
  });

  it("reports an amount mismatch instead of calling it matched", () => {
    // Same reference, different money: that is the case a reconciliation must never hide.
    const r = reconcile(
      [{ utr: "UTR1", amount: 49_000, settledOn: "2026-12-09" }],
      [pay({ utr: "UTR1" })],
    );
    expect(r.matched).toHaveLength(0);
    expect(r.amountMismatch[0]!.difference).toBe(-1_000);
    expect(r.verdict).toBe("attention");
  });

  it("finds our reference inside the narration", () => {
    const r = reconcile(
      [{ narration: "NEFT CR INV-1042 RAZORPAY", amount: 50_000, settledOn: "2026-12-09" }],
      [pay()],
    );
    expect(r.matched[0]!.outcome).toBe("matched_reference");
  });

  it("labels an amount-and-date match as weak, because it is a guess", () => {
    const r = reconcile(
      [{ amount: 50_000, settledOn: "2026-12-09" }],
      [pay({ reference: "DIFFERENT" })],
    );
    expect(r.matched[0]!.outcome).toBe("matched_by_amount");
    expect(r.summary.matchedWeak).toBe(1);
  });

  it("does not make a weak match outside the date window", () => {
    const r = reconcile(
      [{ amount: 50_000, settledOn: "2026-12-20" }],
      [pay({ reference: "DIFFERENT", createdAt: "2026-12-08T10:00:00.000Z" })],
    );
    expect(r.matched).toHaveLength(0);
    expect(r.settledNotRecorded).toHaveLength(1);
  });

  it("reports money that arrived with no payment behind it", () => {
    const r = reconcile([{ amount: 25_000, settledOn: "2026-12-09", narration: "unknown" }], []);
    expect(r.settledNotRecorded).toHaveLength(1);
    expect(r.summary.unaccountedTotal).toBe(25_000);
    expect(r.verdict).toBe("attention");
  });

  it("calls a succeeded payment with no settlement a shortfall", () => {
    const r = reconcile([], [pay()]);
    expect(r.recordedNotSettled).toHaveLength(1);
    expect(r.verdict).toBe("shortfall");
    expect(r.headline).toMatch(/no settlement line/i);
  });

  it("flags duplicates in the file and does not match both", () => {
    const r = reconcile(
      [
        { utr: "UTR9", amount: 50_000, settledOn: "2026-12-09" },
        { utr: "UTR9", amount: 50_000, settledOn: "2026-12-09" },
      ],
      [pay({ utr: "UTR9" })],
    );
    expect(r.summary.matched).toBe(1);
    expect(r.duplicatesInFile).toHaveLength(1);
  });

  it("never matches one payment to two settlement lines", () => {
    const r = reconcile(
      [
        { utr: "UTR1", amount: 50_000, settledOn: "2026-12-09" },
        { utr: "UTR1", amount: 50_000, settledOn: "2026-12-10" },
      ],
      [pay({ utr: "UTR1" })],
    );
    expect(r.matched).toHaveLength(1);
    expect(r.duplicatesInFile).toHaveLength(1);
    expect(r.settledNotRecorded).toHaveLength(0);
  });

  it("accounts for every payment in exactly one bucket", () => {
    const payments = [pay({ id: "a", utr: "U1" }), pay({ id: "b", utr: "U2" }), pay({ id: "c" })];
    const r = reconcile([{ utr: "U1", amount: 50_000, settledOn: "2026-12-09" }], payments);
    const accounted = r.summary.matched + r.summary.amountMismatch + r.summary.recordedNotSettled;
    expect(accounted).toBe(payments.length);
  });

  it("keeps totals: settled total equals matched plus unaccounted", () => {
    const r = reconcile(
      [{ utr: "U1", amount: 30_000, settledOn: "2026-12-09" }, { amount: 20_000, settledOn: "2026-12-09" }],
      [pay({ utr: "U1", amount: 30_000 })],
    );
    expect(r.summary.matchedTotal + r.summary.unaccountedTotal).toBe(r.file.total);
  });

  it("says the file is clean only when it genuinely is", () => {
    const r = reconcile([{ utr: "U1", amount: 50_000, settledOn: "2026-12-09" }], [pay({ utr: "U1" })]);
    expect(r.verdict).toBe("clean");
    expect(r.headline).toMatch(/every one of the 1 settled lines/i);
  });

  it("has a documented window for the weak match", () => {
    expect(AMOUNT_WINDOW_DAYS).toBe(3);
  });
});

describe("CSV parsing", () => {
  it("reads a provider-shaped export", () => {
    const csv = [
      "settlement_id,utr,amount,currency,settlement_date,narration",
      "stl_1,UTR123,500.00,INR,2026-12-09,INV-1042 razorpay",
      "stl_2,UTR124,\"1,250.50\",INR,2026-12-10,INV-1043",
    ].join("\n");
    const { rows, columns } = parseSettlementCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.amount).toBe(50_000);
    expect(rows[1]!.amount).toBe(125_050);        // quoted thousands separator
    expect(rows[0]!.currency).toBe("INR");
    expect(columns.amount).toBe("amount");
  });

  it("handles quoted commas in narration", () => {
    const csv = "utr,amount,narration\nU1,100,\"INV-1, part payment\"";
    const { rows } = parseSettlementCsv(csv);
    expect(rows[0]!.narration).toBe("INV-1, part payment");
  });

  it("skips a row with an unparseable amount and says which line", () => {
    const csv = "utr,amount\nU1,100\nU2,not-a-number";
    const { rows, skipped } = parseSettlementCsv(csv);
    expect(rows).toHaveLength(1);
    expect(skipped[0]).toMatchObject({ line: 3, reason: "amount not a number" });
  });

  it("refuses a file with no recognisable amount column", () => {
    const { rows, skipped } = parseSettlementCsv("foo,bar\n1,2");
    expect(rows).toHaveLength(0);
    expect(skipped[0]!.reason).toMatch(/no amount column/i);
  });

  it("treats paise and rupees as different magnitudes on purpose", () => {
    expect(parseAmount("500.00")).toBe(50_000);
    expect(parseAmount("50000")).toBe(50_000);
    expect(parseAmount("₹1,250.50")).toBe(125_050);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
  });
});
