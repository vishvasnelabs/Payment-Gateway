import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import {
  generatePayments, generateRefunds, aggregate, filterBy, mulberry32,
  type PaymentStatus,
} from "../src/fixtures.js";

const NOW = new Date("2026-12-08T10:00:00Z");
const N = 100_000;

const payments = generatePayments({ count: N, seed: 20261208, now: NOW });
const refunds = generateRefunds(payments, { seed: 20261209 });

function digest(rows: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

describe("the 100k-row set", () => {
  it("has exactly 100,000 payments", () => {
    expect(payments).toHaveLength(N);
  });

  it("is deterministic — same seed, same bytes", () => {
    const again = generatePayments({ count: 1000, seed: 20261208, now: NOW });
    const first = generatePayments({ count: 1000, seed: 20261208, now: NOW });
    expect(digest(again)).toBe(digest(first));
  });

  it("changes when the seed changes — so a test cannot silently reuse one case", () => {
    const a = generatePayments({ count: 500, seed: 1, now: NOW });
    const b = generatePayments({ count: 500, seed: 2, now: NOW });
    expect(digest(a)).not.toBe(digest(b));
  });

  it("has unique ids", () => {
    expect(new Set(payments.map((p) => p.id)).size).toBe(N);
  });

  it("uses only contract values for status, method and currency", () => {
    const statuses = new Set<PaymentStatus>(payments.map((p) => p.status));
    for (const s of statuses) {
      expect(["CREATED", "REQUIRES_ACTION", "PROCESSING", "PENDING_VERIFICATION", "SUCCEEDED", "FAILED", "REVERSED"]).toContain(s);
    }
    for (const p of payments.slice(0, 5000)) {
      expect(["upi_collect", "upi_intent", "card"]).toContain(p.method);
      expect(p.currency).toBe("INR");
    }
  });

  it("never contains upi_qr — no connector in this build can serve it", () => {
    expect(payments.some((p) => (p.method as string) === "upi_qr")).toBe(false);
  });

  it("amounts are integers inside the contract's bounds", () => {
    for (const p of payments.slice(0, 20_000)) {
      expect(Number.isInteger(p.amount)).toBe(true);
      expect(p.amount).toBeGreaterThanOrEqual(1);
      expect(p.amount).toBeLessThanOrEqual(10_000_000);
    }
  });

  it("timestamps sit inside the 90-day window and never go backwards", () => {
    const start = NOW.getTime() - 90 * 86_400_000;
    let previous = 0;
    for (const p of payments) {
      const t = Date.parse(p.createdAt);
      expect(t).toBeGreaterThanOrEqual(start);
      expect(t).toBeLessThanOrEqual(NOW.getTime());
      expect(t).toBeGreaterThanOrEqual(previous);
      previous = t;
    }
  });

  it("carries no personal data — no emails, phone numbers or card numbers", () => {
    const pii = [/[\w.+-]+@[\w-]+\.[\w.]+/, /\b[6-9]\d{9}\b/, /\b\d{13,19}\b/];
    for (const p of payments.slice(0, 20_000)) {
      for (const pattern of pii) expect(p.reference).not.toMatch(pattern);
    }
  });
});

describe("refunds are only where a refund could exist", () => {
  it("refunds only succeeded payments", () => {
    const byId = new Map(payments.map((p) => [p.id, p]));
    for (const r of refunds) {
      const p = byId.get(r.paymentId);
      expect(p, r.paymentId).toBeTruthy();
      expect(p!.status).toBe("SUCCEEDED");
    }
  });

  it("never refunds more than the payment", () => {
    const byId = new Map(payments.map((p) => [p.id, p]));
    for (const r of refunds) {
      expect(r.amount).toBeLessThanOrEqual(byId.get(r.paymentId)!.amount);
      expect(r.amount).toBeGreaterThan(0);
    }
  });

  it("is a small share of volume, not a second dataset", () => {
    expect(refunds.length).toBeGreaterThan(100);
    expect(refunds.length).toBeLessThan(payments.length * 0.1);
  });

  it("is deterministic too", () => {
    const again = generateRefunds(generatePayments({ count: 2000, seed: 7, now: NOW }), { seed: 8 });
    const first = generateRefunds(generatePayments({ count: 2000, seed: 7, now: NOW }), { seed: 8 });
    expect(digest(again)).toBe(digest(first));
  });
});

describe("every number drills to the rows behind it", () => {
  const agg = aggregate(payments, refunds);

  it("status counts sum to the total", () => {
    const sum = Object.values(agg.byStatus).reduce((n, s) => n + s.count, 0);
    expect(sum).toBe(agg.count);
  });

  it("status amounts sum to the total", () => {
    const sum = Object.values(agg.byStatus).reduce((n, s) => n + s.amount, 0);
    expect(sum).toBe(agg.total);
  });

  it("method counts and amounts agree with the same rows", () => {
    expect(Object.values(agg.byMethod).reduce((n, m) => n + m.count, 0)).toBe(agg.count);
    expect(Object.values(agg.byMethod).reduce((n, m) => n + m.amount, 0)).toBe(agg.total);
  });

  it("the SUCCEEDED figure equals filtering the payments by status", () => {
    const succeeded = filterBy(payments, "status", "SUCCEEDED");
    expect(succeeded).toHaveLength(agg.byStatus.SUCCEEDED.count);
    expect(succeeded.reduce((n, p) => n + p.amount, 0)).toBe(agg.byStatus.SUCCEEDED.amount);
  });

  it("the success rate counts decided payments only", () => {
    const decided = agg.byStatus.SUCCEEDED.count + agg.byStatus.FAILED.count + agg.byStatus.REVERSED.count;
    expect(agg.successRate).toBeCloseTo(agg.byStatus.SUCCEEDED.count / decided, 10);
    expect(agg.successRate).toBeGreaterThan(0);
    expect(agg.successRate).toBeLessThan(1);
  });

  it("refunded amount counts successful refunds only", () => {
    const expected = refunds.filter((r) => r.status === "SUCCEEDED").reduce((n, r) => n + r.amount, 0);
    expect(agg.refundedAmount).toBe(expected);
  });
});

describe("the PRNG is the same one every run", () => {
  it("produces a fixed first value for a fixed seed", () => {
    const rnd = mulberry32(42);
    const first = rnd();
    const again = mulberry32(42)();
    expect(first).toBe(again);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(1);
  });
});
