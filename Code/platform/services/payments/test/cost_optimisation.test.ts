import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { MemoryRegistry, PermissionGate, type Permission } from "../src/permissions.js";
import { optimiseCost, costAt, type CostProviderInput } from "../src/cost_optimisation.js";

/**
 * Cost optimisation.
 *
 * Two claims matter, and both are about refusing to overstate: a saving is only counted against a
 * provider the merchant may actually route to, and a routing order is only suggested when both sides
 * have enough decided payments to mean something.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

const base = (over: Partial<CostProviderInput> = {}): CostProviderInput => ({
  provider: "razorpay", count: 100, volume: 10_000_000, succeeded: 95, failed: 5,
  rateBps: 200, fixedPaise: 0, permitted: true, ...over,
});

describe("optimiseCost — the arithmetic", () => {
  it("charges a declared rate on volume and a fixed fee per payment", () => {
    expect(costAt(200, 0, 10_000_000, 100)).toBe(200_000);
    expect(costAt(200, 500, 10_000, 2)).toBe(1_200); // 200 + 2×500
  });

  it("picks the cheapest permitted provider and only counts savings that are real", () => {
    const out = optimiseCost(30, [
      base({ provider: "razorpay", rateBps: 200 }),
      base({ provider: "iatapay", rateBps: 180 }),
    ]);
    expect(out.best?.provider).toBe("iatapay");
    // Razorpay's 1,00,000 volume would cost 2,00,000; at iatapay's 180 bps it costs 1,80,000.
    const row = out.savings!.rows.find((r) => r.provider === "razorpay")!;
    expect(row.savingPaise).toBe(20_000);
    expect(out.savings!.totalPaise).toBe(20_000); // the cheapest provider saves nothing against itself
  });

  it("does not call a cheaper quote a saving when the merchant may not route there", () => {
    const out = optimiseCost(30, [
      base({ provider: "razorpay", rateBps: 200 }),
      base({ provider: "iatapay", rateBps: 180, permitted: false }),
    ]);
    expect(out.best?.provider).toBe("razorpay");
    expect(out.savings!.totalPaise).toBe(0);
    expect(out.providers.find((p) => p.provider === "iatapay")!.reason).toBe("not_permitted");
  });

  it("leaves a provider with no declared rate out of every comparison", () => {
    const out = optimiseCost(30, [
      base({ provider: "razorpay", rateBps: 200 }),
      base({ provider: "paytm", rateBps: null, fixedPaise: null }),
    ]);
    expect(out.providers.find((p) => p.provider === "paytm")!.estimatedCost).toBeNull();
    expect(out.savings!.rows.map((r) => r.provider)).toEqual(["razorpay"]);
    expect(out.suggestion.excluded).toContainEqual({ provider: "paytm", reason: "no_declared_rate" });
  });

  it("will not rank a provider on fewer than 20 decided payments", () => {
    const out = optimiseCost(30, [
      base({ provider: "razorpay", rateBps: 200 }),
      base({ provider: "iatapay", rateBps: 180, succeeded: 8, failed: 2 }),
    ]);
    expect(out.suggestion.excluded).toContainEqual({ provider: "iatapay", reason: "thin_sample" });
    expect(out.suggestion.order).toEqual([]);
    expect(out.suggestion.insufficient).toBe(true);
    expect(out.suggestion.why).toMatch(/at least two providers/i);
  });

  it("ranks by cost per rupee collected, so a cheap provider that fails is not ranked first", () => {
    // razorpay: 200 bps at 95% success → ~210 bps per rupee collected
    // iatapay: 180 bps at 60% success → ~300 bps per rupee collected
    const out = optimiseCost(30, [
      base({ provider: "razorpay", rateBps: 200, succeeded: 95, failed: 5 }),
      base({ provider: "iatapay", rateBps: 180, succeeded: 60, failed: 40 }),
    ]);
    expect(out.suggestion.order).toEqual(["razorpay", "iatapay"]);
    expect(out.suggestion.ranked[0]!.costPerCollectedBps).toBe(211);
  });

  it("never claims to have applied the order", () => {
    const out = optimiseCost(30, [base({ provider: "razorpay" }), base({ provider: "iatapay", rateBps: 180 })]);
    expect(out.applied).toBe(false);
    expect(out.note).toMatch(/not an invoice/i);
  });
});

const OWNER = "key_cost_owner";
seedKey(OWNER, "tnt_cost", "owner", "cost owner");
seedKey("key_cost_other", "tnt_other", "owner", "other tenant");

function permission(provider: string, tenantId = "tnt_cost"): Permission {
  return {
    merchantId: tenantId, provider, methods: ["any"], flows: ["any"], actions: ["create"],
    status: "active", evidenceKind: "merchant_authorisation", evidenceRef: "ev_test",
    effectiveFrom: "2026-01-01", expiresOn: "2027-01-01",
  } as unknown as Permission;
}

describeDb("cost optimisation over the ledger", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  beforeEach(async () => {
    await truncateAll();
    // provider_fee carries no merchant FK, so TRUNCATE … CASCADE does not reach it.
    await systemQuery(`DELETE FROM provider_fee`);
  });
  afterAll(async () => { await closePool(); });

  async function pay(id: string, provider: string | null, amount: number, status: string) {
    await systemQuery(
      `INSERT INTO payment (id, merchant_id, status, amount, currency, method, provider)
       VALUES ($1,'tnt_cost',$2,$3,'INR','upi_collect',$4)`, [id, status, amount, provider]);
  }

  function appWith(...providers: string[]) {
    const registry = new MemoryRegistry();
    for (const p of providers) registry.add(permission(p));
    return createApp({ gate: new PermissionGate(registry) });
  }

  it("reads the ledger, the declared rates and the gate, and reports all three", async () => {
    await systemQuery(`INSERT INTO merchant (id, name) VALUES ('tnt_cost','Cost Co')`);
    for (let i = 0; i < 22; i++) await pay(`pay_r_${i}`, "razorpay", 100_000, i < 21 ? "SUCCEEDED" : "FAILED");
    for (let i = 0; i < 24; i++) await pay(`pay_i_${i}`, "iatapay", 100_000, i < 23 ? "SUCCEEDED" : "FAILED");
    await pay("pay_u_1", null, 50_000, "SUCCEEDED");
    await systemQuery(
      `INSERT INTO provider_fee (merchant_id, provider, rate_bps, fixed_paise, declared_by)
       VALUES ('tnt_cost','razorpay',200,0,'test'), ('tnt_cost','iatapay',180,0,'test')`);

    const res = await request(appWith("razorpay", "iatapay")).get("/v1/cost/optimisation?days=30").set("X-Api-Key", OWNER);
    expect(res.status).toBe(200);
    const body = res.body as {
      best: { provider: string }; savings: { totalPaise: number };
      suggestion: { order: string[]; excluded: Array<{ provider: string; reason: string }> };
      providers: Array<{ provider: string; estimatedCost: number | null; permitted: boolean }>;
    };
    expect(body.best.provider).toBe("iatapay");
    // The unrouted row is an absence: it is counted in the ledger but never compared or routed.
    const unrouted = body.providers.find((p) => p.provider === "unrouted")!;
    expect(unrouted.permitted).toBe(false);
    expect(unrouted.estimatedCost).toBeNull();
    expect(body.suggestion.order).toEqual(["iatapay", "razorpay"]);
    expect(body.suggestion.excluded.map((e) => e.provider)).toContain("unrouted");
    expect(body.savings.totalPaise).toBeGreaterThan(0);
  });

  it("will not route to a provider this merchant has no permission for, however cheap", async () => {
    await systemQuery(`INSERT INTO merchant (id, name) VALUES ('tnt_cost','Cost Co')`);
    for (let i = 0; i < 25; i++) await pay(`pay_r_${i}`, "razorpay", 100_000, "SUCCEEDED");
    for (let i = 0; i < 25; i++) await pay(`pay_i_${i}`, "iatapay", 100_000, "SUCCEEDED");
    await systemQuery(
      `INSERT INTO provider_fee (merchant_id, provider, rate_bps, fixed_paise, declared_by)
       VALUES ('tnt_cost','razorpay',200,0,'test'), ('tnt_cost','iatapay',180,0,'test')`);

    // Only razorpay is permitted. iatapay's 180 bps is cheaper and must not appear as a saving.
    const res = await request(appWith("razorpay")).get("/v1/cost/optimisation?days=30").set("X-Api-Key", OWNER);
    expect(res.body.best.provider).toBe("razorpay");
    expect(res.body.savings.totalPaise).toBe(0);
    expect(res.body.suggestion.excluded).toContainEqual({ provider: "iatapay", reason: "not_permitted" });
  });

  it("answers only for the caller's merchant", async () => {
    await systemQuery(`INSERT INTO merchant (id, name) VALUES ('tnt_cost','Cost Co'), ('tnt_other','Other')`);
    for (let i = 0; i < 25; i++) {
      await pay(`pay_r_${i}`, "razorpay", 100_000, "SUCCEEDED");
    }
    await systemQuery(
      `INSERT INTO provider_fee (merchant_id, provider, rate_bps, fixed_paise, declared_by)
       VALUES ('tnt_cost','razorpay',200,0,'test'), ('tnt_other','razorpay',150,0,'test')`);
    await systemQuery(
      `INSERT INTO payment (id, merchant_id, status, amount, currency, method, provider)
       VALUES ('pay_o_1','tnt_other','SUCCEEDED',999_999,'INR','upi_collect','razorpay')`);

    const res = await request(appWith("razorpay")).get("/v1/cost/optimisation?days=30").set("X-Api-Key", "key_cost_other");
    const mine = res.body.providers.find((p: { provider: string }) => p.provider === "razorpay");
    // 999_999 paise × 150 bps = 15,000 (rounded), not the other merchant's 25-row ledger at 200 bps.
    expect(mine.estimatedCost).toBe(15_000);
    expect(mine.count).toBe(1);
  });
});
