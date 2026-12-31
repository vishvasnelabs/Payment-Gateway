import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { list, resetAudit } from "../src/audit.js";
import { PermissionGate, MemoryRegistry } from "../src/permissions.js";
import { evaluateUpiRouting, type UpiRoutingDecision } from "../src/upi_routing.js";
import { MemoryUpiRoutingPolicyStore } from "../src/upi_routing_policy.js";
import { selectLiveUpiProvider } from "../src/upi_routing_live.js";
import type { UpiShadowReader, UpiShadowSourceData } from "../src/upi_routing_shadow.js";

const OWNER = "key_live_owner";
const TENANT = "tnt_live_sel";
seedKey(OWNER, TENANT, "owner", "live selector owner");

const now = new Date("2026-12-22T10:00:00.000Z");

function source(over: Partial<UpiShadowSourceData> = {}): UpiShadowSourceData {
  return {
    environment: "live",
    vpas: [{
      id: "vpa_1", vpa: "shop@okaxis", label: "Shop", active: true, accepting: true,
      evidenceRef: "ev-vpa", dailyLimitMinor: 500000, usedTodayMinor: 0,
    }],
    connections: [
      { provider: "razorpay", env: "live", state: "connected", connected: true },
      { provider: "iatapay", env: "live", state: "connected", connected: true },
    ],
    fees: [
      { provider: "razorpay", rateBps: 200, fixedPaise: 0 },
      { provider: "iatapay", rateBps: 150, fixedPaise: 0 },
    ],
    providerOutcomes: {
      razorpay: { succeeded: 90, failed: 10, pending: 0 },
      iatapay: { succeeded: 95, failed: 5, pending: 0 },
    },
    vpaOutcomes: { vpa_1: { succeeded: 100, failed: 0, pending: 0 } },
    permissions: { vpa: true, providers: { razorpay: true, iatapay: true } },
    capabilities: { razorpay: true, iatapay: true },
    health: { razorpay: "healthy", iatapay: "healthy" },
    notes: [],
    ...over,
  };
}

class FakeReader implements UpiShadowReader {
  constructor(private data: UpiShadowSourceData) {}
  async read(): Promise<UpiShadowSourceData> { return this.data; }
}

const policyStore = new MemoryUpiRoutingPolicyStore();

describe("live provider selection module", () => {
  it("stays inactive when the merchant has no live VPA and no live provider connection (legacy path preserved)", async () => {
    const out = await selectLiveUpiProvider({
      tenantId: "tnt_no_conn", amountMinor: 100000, policyStore,
      reader: new FakeReader(source({ vpas: [], connections: [], vpaOutcomes: {} })), now,
    });
    expect(out).toEqual({ active: false });
  });

  it("selects merchant own UPI first for ₹100 (zero fee) while keeping providers as next best", async () => {
    const out = await selectLiveUpiProvider({
      tenantId: TENANT, amountMinor: 10_000, policyStore, reader: new FakeReader(source()), now,
    });
    expect(out.active).toBe(true);
    if (!out.active) throw new Error("expected active");
    expect(out.routeKind).toBe("upi_vpa");
    expect(out.vpaId).toBe("vpa_1");
    expect(out.provider).toBeNull();
    expect(out.decision.chosen?.routeKey).toBe("upi_vpa:vpa_1");
    expect(out.decision.selectionReason).toBe("auto_balanced");
    expect(out.decision.evaluations.some((e) => e.routeKey === "provider:iatapay")).toBe(true);
  });

  it("evaluates provider routes when own UPI is not present", async () => {
    const out = await selectLiveUpiProvider({
      tenantId: TENANT, amountMinor: 100_000, policyStore,
      reader: new FakeReader(source({ vpas: [], vpaOutcomes: {} })), now,
    });
    expect(out.active).toBe(true);
    if (!out.active) throw new Error("expected active");
    expect(out.routeKind).toBe("provider");
    expect(out.provider).toBe("iatapay");
    expect(out.decision.selectionReason).toBe("auto_balanced");
    expect(out.decision.chosen?.routeKey).toBe("provider:iatapay");
  });

  it("falls back to the next best provider when the merchant own UPI is unavailable", async () => {
    const out = await selectLiveUpiProvider({
      tenantId: TENANT, amountMinor: 10_000, policyStore,
      reader: new FakeReader(source({ vpas: [{
        id: "vpa_1", vpa: "shop@okaxis", label: "Shop", active: false, accepting: true,
        evidenceRef: "ev-vpa", dailyLimitMinor: 500000, usedTodayMinor: 0,
      }] })), now,
    });
    expect(out.active).toBe(true);
    if (!out.active) throw new Error("expected active");
    expect(out.routeKind).toBe("provider");
    expect(out.provider).toBe("iatapay");
    expect(out.decision.evaluations.find((e) => e.routeKey === "upi_vpa:vpa_1")?.excludedReasons.length).toBeGreaterThan(0);
  });

  it("uses merchant priority and returns an own-VPA route for manual own-VPA policy", async () => {
    const store = new MemoryUpiRoutingPolicyStore();
    await store.save(TENANT, { mode: "priority", priority: ["provider:razorpay", "provider:iatapay"], minimumSample: 30, allowDegraded: false }, "owner", now);
    const priority = await selectLiveUpiProvider({
      tenantId: TENANT, amountMinor: 100_000, policyStore: store, reader: new FakeReader(source()), now,
    });
    expect(priority.active && priority.provider).toBe("razorpay");
    expect(priority.active && priority.policyVersion).toBe(1);

    await store.save(TENANT, { mode: "manual", priority: [], manualRouteKey: "upi_vpa:vpa_1", minimumSample: 30, allowDegraded: false }, "owner", now);
    const manualVpa = await selectLiveUpiProvider({
      tenantId: TENANT, amountMinor: 100_000, policyStore: store, reader: new FakeReader(source()), now,
    });
    expect(manualVpa.active).toBe(true);
    expect(manualVpa.active && manualVpa.routeKind).toBe("upi_vpa");
    expect(manualVpa.active && manualVpa.vpaId).toBe("vpa_1");
    expect(manualVpa.active && manualVpa.provider).toBeNull();
  });

  it("uses cold-start lowest declared fee among providers when no own UPI route exists and health is unknown", async () => {
    const out = await selectLiveUpiProvider({
      tenantId: TENANT, amountMinor: 100_000, policyStore,
      reader: new FakeReader(source({ vpas: [], vpaOutcomes: {}, health: { razorpay: "unknown", iatapay: "unknown" } })), now,
    });
    expect(out.active && out.provider).toBe("iatapay");
    expect(out.active && out.decision.selectionReason).toBe("cold_start_lowest_fee");
  });
});

class FakeEngine {
  calls: Array<{ connector: string; amount: number; idempotencyKey: string }> = [];
  async createPayment(input: { connector: string; amount: number; idempotencyKey: string }) {
    this.calls.push({ connector: input.connector, amount: input.amount, idempotencyKey: input.idempotencyKey });
    return { payment_id: "eng_pay_1", status: "PENDING", amount: input.amount, currency: "INR", merchant_id: "mch_x" };
  }
}

function setup(selector: Parameters<typeof createApp>[0] extends infer O ? O extends { upiLiveProviderSelector?: infer S } ? S : never : never) {
  const registry = new MemoryRegistry();
  for (const provider of ["razorpay", "paytm"]) {
    registry.add({
      id: "pp_" + provider, merchantId: TENANT, provider, method: "upi_collect",
      flow: "one_time", action: "create", status: "active", effectiveFrom: "2026-01-01",
      expiresOn: "2099-12-31", evidenceRef: "ev_" + provider, evidenceKind: "provider_letter",
    } as never);
  }
  const gate = new PermissionGate(registry);
  const engine = new FakeEngine();
  const app = createApp({
    engine: engine as never,
    gate,
    candidates: [{ provider: "razorpay", priority: 1, capabilities: ["upi_collect", "card"] }],
    upiLiveProviderSelector: selector,
  });
  return { app, engine };
}

function decisionForChosen(provider: string): UpiRoutingDecision {
  return evaluateUpiRouting({
    amountMinor: 10_000, policy: { mode: "auto_balanced", priority: [], minimumSample: 30, allowDegraded: false },
    routes: [{
      kind: "provider", routeKey: `provider:${provider}`, provider, connected: true, permissionActive: true,
      capabilitySupported: true, health: "healthy", fee: { rateBps: 200, fixedPaise: 0 },
      outcome: { succeeded: 30, failed: 0 },
    }],
  });
}

beforeEach(() => resetAudit());

describe("payment creation — Intelligent UPI provider selection", () => {
  it("routes payment creation to the selected live provider and audits applied_live=true", async () => {
    const { app, engine } = setup(async () => ({
      active: true, routeKind: "provider", provider: "paytm", vpaId: null, vpa: null,
      decision: decisionForChosen("paytm"), policyVersion: 2, notes: [],
    }));
    const res = await request(app).post("/v1/payments").set("X-Api-Key", OWNER).set("Idempotency-Key", "idem-live-1")
      .send({ amount: 10_000, currency: "INR", method: "upi_collect", reference: "ORDER-LIVE" });
    expect(res.status).toBe(201);
    expect(res.body.provider).toBe("paytm");
    expect(engine.calls).toEqual([{ connector: "paytm", amount: 10_000, idempotencyKey: "idem-live-1" }]);
    const entry = list(TENANT).find((e) => e.action === "routing.intelligent_provider_selected");
    expect(entry?.after).toMatchObject({ provider: "paytm", applied_live: true, policy_version: 2, selection_reason: "auto_balanced" });
  });

  it("fails closed when the policy yields no eligible provider, without calling the engine", async () => {
    const noEligible = evaluateUpiRouting({
      amountMinor: 10_000, policy: { mode: "manual", manualRouteKey: "provider:missing", minimumSample: 30, allowDegraded: false },
      routes: [{
        kind: "provider", routeKey: "provider:razorpay", provider: "razorpay", connected: true, permissionActive: true,
        capabilitySupported: true, health: "healthy", fee: { rateBps: 200, fixedPaise: 0 }, outcome: { succeeded: 30, failed: 0 },
      }],
    });
    const { app, engine } = setup(async () => ({
      active: true, routeKind: null, provider: null, vpaId: null, vpa: null,
      decision: noEligible, policyVersion: 1, notes: [],
    }));
    const res = await request(app).post("/v1/payments").set("X-Api-Key", OWNER).set("Idempotency-Key", "idem-live-2")
      .send({ amount: 10_000, currency: "INR", method: "upi_collect" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("no_eligible_provider");
    expect(res.body.details.reason).toBe("manual_route_unknown");
    expect(engine.calls).toHaveLength(0);
  });

  it("falls back to legacy candidates only when intelligent selection is inactive", async () => {
    const { app, engine } = setup(async () => ({ active: false }));
    const res = await request(app).post("/v1/payments").set("X-Api-Key", OWNER).set("Idempotency-Key", "idem-live-3")
      .send({ amount: 10_000, currency: "INR", method: "upi_collect" });
    expect(res.status).toBe(201);
    expect(res.body.provider).toBe("razorpay");
    expect(engine.calls[0]?.connector).toBe("razorpay");
    expect(list(TENANT).some((e) => e.action === "routing.intelligent_provider_selected")).toBe(false);
  });
});
