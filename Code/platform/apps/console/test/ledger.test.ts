import { describe, it, expect, vi } from "vitest";
import { collectPayments } from "../server/ledger.js";

const page = (total: number, rows: number[]) => ({ total, data: rows });

describe("reading the whole ledger", () => {
  it("walks every page instead of trusting the first", async () => {
    // 250 payments with a page size of 100 is exactly the case that used to report 100.
    const fetchPage = vi.fn(async (_limit: number, offset: number) => {
      const remaining = 250 - offset;
      const size = Math.min(100, Math.max(0, remaining));
      return page(250, Array.from({ length: size }, (_, i) => offset + i));
    });

    const collected = await collectPayments<number>(fetchPage, 100);
    expect(collected.rows).toHaveLength(250);
    expect(collected.truncated).toBe(false);
    expect(collected.reportedTotal).toBe(250);
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(collected.rows[249]).toBe(249);
  });

  it("stops at an empty page rather than looping forever", async () => {
    // A platform that reports a total but returns nothing must not hang the request.
    const fetchPage = vi.fn(async () => page(500, []));
    const collected = await collectPayments<number>(fetchPage, 100);
    expect(collected.rows).toHaveLength(0);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("says it is truncated when its own cap is reached", async () => {
    const fetchPage = vi.fn(async (_l: number, offset: number) =>
      page(10_000, Array.from({ length: 100 }, (_, i) => offset + i)));
    const collected = await collectPayments<number>(fetchPage, 100, 250);
    expect(collected.rows).toHaveLength(250);
    expect(collected.truncated).toBe(true);       // 10,000 exist, 250 read
    expect(collected.reportedTotal).toBe(10_000);
  });

  it("marks truncation when the platform stalls before its own total", async () => {
    // Returns three rows, then nothing, while claiming 400 exist: exactly the case where
    // a screen would otherwise present three payments as the whole period.
    let calls = 0;
    const fetchPage = vi.fn(async () => (calls++ === 0 ? page(400, [1, 2, 3]) : page(400, [])));
    const collected = await collectPayments<number>(fetchPage, 100);
    expect(collected.truncated).toBe(true);
  });

  it("lets a failed read throw, so the caller answers 502 and not an empty ledger", async () => {
    const fetchPage = vi.fn(async () => { throw new Error("platform 503"); });
    await expect(collectPayments<number>(fetchPage)).rejects.toThrow("platform 503");
  });
});
