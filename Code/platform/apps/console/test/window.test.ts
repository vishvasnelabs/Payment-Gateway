import { describe, it, expect } from "vitest";
import { windowDays, windowStart, matchesFilters, type Row } from "../server/filters.js";

/**
 * The reporting window.
 *
 * Every figure on the home page is computed from this one definition: the KPI totals, the chart
 * buckets, and the list a KPI opens. It used to start at "now minus N×24h" while bucketing by
 * date, so the Payments tile counted 6,666 and the list it opened showed 6,751.
 */

const row = (createdAt: string, status = "SUCCEEDED"): Row => ({
  id: "pay_1", status, amount: 1000, currency: "INR", method: "card",
  provider: "razorpay", reference: "R1", createdAt, refunded: 0,
});

describe("reporting window", () => {
  it("is a list of calendar days ending today", () => {
    const days = windowDays(30);
    expect(days).toHaveLength(30);
    expect(days.at(-1)).toBe(new Date().toISOString().slice(0, 10));
    expect(new Set(days).size).toBe(30);
    // Consecutive, so the chart has no gaps to explain.
    const gap = Date.parse(days.at(-1)! + "T00:00:00Z") - Date.parse(days[0]! + "T00:00:00Z");
    expect(gap).toBe(29 * 86_400_000);
  });

  it("starts at the first instant of the first day, not at this hour N days ago", () => {
    const start = windowStart(30);
    const first = windowDays(30)[0]!;
    expect(start).toBe(first + "T00:00:00.000Z");
    // A row from the first day, early in the morning, is inside the window.
    expect(matchesFilters(row(first + "T00:01:00.000Z"), new URL("http://x/?days=30"))).toBe(true);
    // A row from the day before is not.
    const before = new Date(Date.parse(first + "T00:00:00Z") - 60_000).toISOString();
    expect(matchesFilters(row(before), new URL("http://x/?days=30"))).toBe(false);
  });

  it("gives ?days= the same meaning the tiles use", () => {
    const inWindow = row(windowStart(7));
    expect(matchesFilters(inWindow, new URL("http://x/?days=7"))).toBe(true);
    expect(matchesFilters(inWindow, new URL("http://x/?from=" + windowDays(1)[0]))).toBe(false);
  });

  it("lets an explicit from date win over days, so the two cannot disagree", () => {
    const old = new Date(Date.now() - 200 * 86_400_000).toISOString();
    expect(matchesFilters(row(old), new URL("http://x/?days=30&from=" + old.slice(0, 10)))).toBe(true);
  });

  it("ignores a days value that is not a window", () => {
    const old = new Date(Date.now() - 400 * 86_400_000).toISOString();
    expect(matchesFilters(row(old), new URL("http://x/?days=abc"))).toBe(true);
    expect(matchesFilters(row(old), new URL("http://x/?days=0"))).toBe(true);
  });
});
