import { describe, it, expect } from "vitest";
import { applyFilters, isDecided, DECIDED_STATUSES, type Row } from "../server/filters.js";

/**
 * The "Needs checking" contract.
 *
 * A KPI once counted pending + undecided but linked to a pending-only filter, so the card
 * said 1 and the page it opened was empty. These tests pin the rule the card counts with
 * and the rule its link filters with to the same definition.
 */

const row = (over: Partial<Record<string, unknown>> = {}) => ({
  id: "pay_" + Math.random().toString(36).slice(2, 8),
  status: "CREATED", amount: 100, currency: "INR", method: "upi_collect",
  provider: "razorpay", reference: "REF", createdAt: "2026-12-08T10:00:00.000Z",
  refunded: 0, ...over,
});

const url = (qs: string) => new URL("http://local/api/payments?" + qs);

describe("undecided filter", () => {
  it("selects everything that is not decided", () => {
    const rows: Row[] = [
      row({ status: "CREATED" }),
      row({ status: "PROCESSING" }),
      row({ status: "PENDING_VERIFICATION" }),
      row({ status: "REQUIRES_ACTION" }),
      row({ status: "SUCCEEDED" }),
      row({ status: "FAILED" }),
      row({ status: "REVERSED" }),
    ] as Row[];
    const got = applyFilters(rows, url("status=UNDECIDED"));
    expect(got.map((r) => r.status).sort()).toEqual(
      ["CREATED", "PENDING_VERIFICATION", "PROCESSING", "REQUIRES_ACTION"],
    );
  });

  it("counts a decided payment as decided, and nothing else", () => {
    for (const s of DECIDED_STATUSES) expect(isDecided(s)).toBe(true);
    for (const s of ["CREATED", "PROCESSING", "PENDING_VERIFICATION", "REQUIRES_ACTION", "nonsense"]) {
      expect(isDecided(s)).toBe(false);
    }
  });

  it("matches the number the Home card would show", () => {
    // Same arithmetic the Overview screen uses: total minus the four named buckets.
    const rows: Row[] = [
      row({ status: "CREATED" }), row({ status: "FAILED" }), row({ status: "PENDING_VERIFICATION" }),
      row({ status: "SUCCEEDED" }), row({ status: "REVERSED" }), row({ status: "PROCESSING" }),
    ] as Row[];
    const succeeded = rows.filter((r) => r.status === "SUCCEEDED").length;
    const failed = rows.filter((r) => r.status === "FAILED").length;
    const pending = rows.filter((r) => r.status === "PENDING_VERIFICATION").length;
    const reversed = rows.filter((r) => r.status === "REVERSED").length;
    const otherStates = Math.max(0, rows.length - (succeeded + failed + pending + reversed));
    const card = otherStates + pending;

    expect(applyFilters(rows, url("status=UNDECIDED")).length).toBe(card);
  });

  it("still honours an exact status filter", () => {
    const rows: Row[] = [row({ status: "FAILED" }), row({ status: "CREATED" })] as Row[];
    expect(applyFilters(rows, url("status=FAILED")).length).toBe(1);
  });

  it("leaves an unfiltered list alone", () => {
    const rows: Row[] = [row({ status: "FAILED" }), row({ status: "CREATED" })] as Row[];
    expect(applyFilters(rows, url(""))).toHaveLength(2);
    expect(applyFilters(rows, url("status=all"))).toHaveLength(2);
  });

  it("combines with the date range", () => {
    const rows: Row[] = [
      row({ status: "CREATED", createdAt: "2026-12-01T00:00:00.000Z" }),
      row({ status: "CREATED", createdAt: "2026-11-01T00:00:00.000Z" }),
    ] as Row[];
    expect(applyFilters(rows, url("status=UNDECIDED&from=2026-12-05")).length).toBe(0);
    expect(applyFilters(rows, url("status=UNDECIDED&from=2026-11-15")).length).toBe(1);
  });
});
