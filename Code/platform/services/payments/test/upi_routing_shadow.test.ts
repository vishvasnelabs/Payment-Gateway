import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { list, resetAudit } from "../src/audit.js";
import { PermissionGate, MemoryRegistry } from "../src/permissions.js";
import { MemoryUpiRoutingPolicyStore } from "../src/upi_routing_policy.js";
import {
  MemoryUpiShadowDecisionStore, PgUpiShadowDecisionStore, PgUpiShadowReader,
  buildRealShadowDecision, deriveProviderHealth, UPI_HEALTH_MIN_DECIDED,
  type ShadowEnvironment, type UpiShadowReader, type UpiShadowSourceData,
} from "../src/upi_routing_shadow.js";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, query, systemQuery } from "../src/db.js";

const OWNER = "key_shadow_owner";
const VIEWER = "key_shadow_viewer";
const TENANT = "tnt_shadow_api";
seedKey(OWNER, TENANT, "owner", "shadow owner");
seedKey(VIEWER, TENANT, "viewer", "shadow viewer");

const now = new Date("2026-12-22T10:00:00.000Z");

function source(over: Partial<UpiShadowSourceData> = {}): UpiShadowSourceData {
  return {
    environment: "live",
    vpas: [{
      id: "vpa_1", vpa: "shadow@okaxis", label: "Shadow store", active: true, accepting: true,
      evidenceRef: "ev-vpa", dailyLimitMinor: 500000, usedTodayMinor: 10000,
    }],
    connections: [{ provider: "razorpay", env: "live", state: "connected", connected: true }],
    fees: [{ provider: "razorpay", rateBps: 200, fixedPaise: 0 }],
    providerOutcomes: { razorpay: { succeeded: 95, failed: 5, pending: 10 } },
    vpaOutcomes: { vpa_1: { succeeded: 24, failed: 6, pending: 2 } },
    permissions: { vpa: true, providers: { razorpay: true } },
    capabilities: { razorpay: true },
    health: { razorpay: "healthy" },
    notes: ["Real shadow notes."],
    ...over,
  };
}

const policy = { mode: "auto_balanced" as const, priority: [], minimumSample: 30, allowDegraded: false };

class FakeReader implements UpiShadowReader {
  calls: Array<{ tenantId: string; environment: ShadowEnvironment; now: Date }> = [];
  constructor(private data: UpiShadowSourceData) {}
  async read(tenantId: string, environment: ShadowEnvironment, at: Date): Promise<UpiShadowSourceData> {
    this.calls.push({ tenantId, environment, now: at });
    return this.data;
  }
}

describe("provider health from verified outcomes", () => {
  const base = { connected: true, permissionActive: true, capabilitySupported: true };
  it("stays unknown until the minimum decided sample exists", () => {
    expect(deriveProviderHealth({ ...base, outcome: { succeeded: 29, failed: 0, pending: 10 } })).toBe("unknown");
    expect(deriveProviderHealth({ ...base, outcome: { succeeded: UPI_HEALTH_MIN_DECIDED, failed: 0, pending: 0 } })).toBe("healthy");
  });
  it("requires a strong verified success rate; pending is never in the denominator", () => {
    expect(deriveProviderHealth({ ...base, outcome: { succeeded: 25, failed: 5, pending: 0 } })).toBe("unknown");
    expect(deriveProviderHealth({ ...base, outcome: { succeeded: 27, failed: 3, pending: 0 } })).toBe("healthy");
    expect(deriveProviderHealth({ ...base, outcome: { succeeded: 29, failed: 0, pending: 100 } })).toBe("unknown");
  });
  it("never calls a disconnected or unpermitted provider healthy", () => {
    const enough = { succeeded: 30, failed: 0, pending: 0 };
    expect(deriveProviderHealth({ ...base, connected: false, outcome: enough })).toBe("unknown");
    expect(deriveProviderHealth({ ...base, permissionActive: false, outcome: enough })).toBe("unknown");
    expect(deriveProviderHealth({ ...base, capabilitySupported: false, outcome: enough })).toBe("unknown");
  });
});

describe("real-data shadow candidate builder (pure)", () => {
  it("builds candidates from real VPA/provider snapshots and selects expected net × verified success", () => {
    const built = buildRealShadowDecision({ amountMinor: 100_000, policy, source: source(), environment: "live" });
    expect(built.decision.shadow).toBe(true);
    expect(built.decision.chosen?.routeKey).toBe("provider:razorpay");
    expect(built.decision.chosen?.estimatedFeeMinor).toBe(2000);
    expect(built.decision.chosen?.expectedNetMinor).toBe(98000);
    expect(built.decision.chosen?.verifiedDecided).toBe(100);
    expect(built.decision.chosen?.verifiedPending).toBe(10);
    expect(built.routeLabels["provider:razorpay"]).toContain("razorpay");
    expect(built.routeLabels["upi_vpa:vpa_1"]).toContain("shadow@okaxis");
    expect(built.notes).toContain("Real shadow notes.");
  });

  it("keeps unknown health unproven, filters wrong environment, and exposes fee/capability gates", () => {
    const unknown = buildRealShadowDecision({
      amountMinor: 100_000, policy, environment: "live",
      source: source({
        vpaOutcomes: { vpa_1: { succeeded: 0, failed: 0, pending: 0 } },
        health: { razorpay: "unknown" },
        connections: [
          { provider: "razorpay", env: "live", state: "connected", connected: true },
          { provider: "iatapay", env: "test", state: "connected", connected: true },
        ],
        fees: [{ provider: "razorpay", rateBps: 200, fixedPaise: 0 }],
        capabilities: { razorpay: true, iatapay: true },
        permissions: { vpa: true, providers: { razorpay: true, iatapay: true } },
      }),
    });
    // No route is proven healthy with sufficient history; cold start picks lowest declared fee (VPA = 0).
    expect(unknown.decision.selectionReason).toBe("cold_start_lowest_fee");
    expect(unknown.decision.chosen?.routeKey).toBe("upi_vpa:vpa_1");
    expect(unknown.decision.evaluations.some((e) => e.routeKey === "provider:iatapay")).toBe(false);
    const providerEval = unknown.decision.evaluations.find((e) => e.routeKey === "provider:razorpay")!;
    expect(providerEval.health).toBe("unknown");
    expect(providerEval.sampleSufficient).toBe(true);

    const missingFee = buildRealShadowDecision({
      amountMinor: 100_000, policy, environment: "live",
      source: source({ fees: [], capabilities: { razorpay: false } }),
    });
    const pe = missingFee.decision.evaluations.find((e) => e.routeKey === "provider:razorpay")!;
    expect(pe.excludedReasons).toContain("fee_not_configured");
    expect(pe.excludedReasons).toContain("upi_collect_unsupported");
  });
});

describe("real-data shadow API and decision log", () => {
  beforeEach(() => resetAudit());

  it("evaluates actual-source data, persists applied_live=false, writes audit, and lists decisions", async () => {
    const policies = new MemoryUpiRoutingPolicyStore();
    await policies.save(TENANT, policy, "setup", now);
    const log = new MemoryUpiShadowDecisionStore();
    const reader = new FakeReader(source());
    const app = createApp({ upiRoutingPolicy: policies, upiShadowDecisions: log, upiShadowReader: reader });

    const res = await request(app).post("/v1/upi-routing/shadow-decisions").set("X-Api-Key", OWNER)
      .send({ amount_minor: 100_000, environment: "live" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      shadow: true, applied_live: false, source: "real", environment: "live",
      amount_minor: 100_000, policy_version: 1, chosen_route_key: "provider:razorpay",
      selection_reason: "auto_balanced", cold_start: false,
      route_labels: { "provider:razorpay": expect.stringContaining("razorpay") },
    });
    expect(res.body.decision.chosen.expectedNetMinor).toBe(98000);
    expect(res.body.notes).toContain("Real shadow notes.");
    expect(res.body.decision_id).toMatch(/^sdc_/);
    expect(reader.calls[0]).toMatchObject({ tenantId: TENANT, environment: "live" });

    const entries = list(TENANT).filter((e) => e.action === "upi_routing.shadow_evaluated");
    expect(entries).toHaveLength(1);
    expect(entries[0]?.after).toMatchObject({ decision_id: res.body.decision_id, applied_live: false });

    const listed = await request(app).get("/v1/upi-routing/shadow-decisions").set("X-Api-Key", OWNER);
    expect(listed.status).toBe(200);
    expect(listed.body).toMatchObject({ shadow: true, applied_live: false });
    expect(listed.body.data).toHaveLength(1);
    expect(listed.body.data[0].id).toBe(res.body.decision_id);
    expect(listed.body.data[0].applied_live).toBe(false);
  });

  it("refuses invalid input, missing reader, and roles without routing:manage", async () => {
    const app = createApp({
      upiRoutingPolicy: new MemoryUpiRoutingPolicyStore(),
      upiShadowDecisions: new MemoryUpiShadowDecisionStore(),
      upiShadowReader: new FakeReader(source()),
    });
    expect((await request(app).post("/v1/upi-routing/shadow-decisions").set("X-Api-Key", OWNER).send({ amount_minor: 0 })).status).toBe(422);
    expect((await request(app).post("/v1/upi-routing/shadow-decisions").set("X-Api-Key", OWNER).send({ amount_minor: 100, environment: "sandbox" })).status).toBe(422);
    expect((await request(app).post("/v1/upi-routing/shadow-decisions").set("X-Api-Key", VIEWER).send({ amount_minor: 100 })).status).toBe(403);

    const noSource = createApp({ upiRoutingPolicy: new MemoryUpiRoutingPolicyStore() });
    const res = await request(noSource).post("/v1/upi-routing/shadow-decisions").set("X-Api-Key", OWNER)
      .send({ amount_minor: 100, environment: "live" });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("shadow_source_unavailable");
  });
});

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

describeDb("PostgreSQL real shadow reader and decision store", () => {
  const DB_TENANT = "tnt_shadow_db";
  const gate = new PermissionGate((() => {
    const reg = new MemoryRegistry();
    for (const provider of ["upi_vpa", "razorpay"]) {
      reg.add({
        id: "pp_" + provider, merchantId: DB_TENANT, provider, method: "upi_collect",
        flow: "one_time", action: "create", status: "active", effectiveFrom: "2026-01-01",
        expiresOn: "2099-12-31", evidenceRef: "ev_" + provider, evidenceKind: "provider_letter",
      } as never);
    }
    return reg;
  })());

  beforeAll(async () => {
    poolFor(url!);
    await migrate();
  });
  afterAll(async () => { await closePool(); });
  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ($1, $2)", [DB_TENANT, "Shadow DB Merchant"]);
    await systemQuery(`INSERT INTO upi_vpa
      (id, merchant_id, vpa, label, holder_name, evidence_kind, evidence_ref, status, accepting, daily_limit_minor)
      VALUES ('vpa_db_1', $1, 'db@okaxis', 'DB store', 'DB Merchant', 'bank_statement', 'ev-db-vpa', 'active', true, 500000)`, [DB_TENANT]);
    await systemQuery(`INSERT INTO provider_connection
      (id, merchant_id, provider, account_ref, env, key_fingerprint, evidence_ref, methods, flows, verified_at, expires_on, state)
      VALUES ('pc_db_1', $1, 'razorpay', 'acc_1', 'live', 'fp_1', 'ev_conn', ARRAY['upi_collect'], ARRAY['one_time'], now(), CURRENT_DATE + 30, 'connected')`, [DB_TENANT]);
    await systemQuery("INSERT INTO provider_fee (merchant_id, provider, rate_bps, fixed_paise, declared_by) VALUES ($1, 'razorpay', 200, 0, 'test')", [DB_TENANT]);
    await systemQuery(`INSERT INTO payment (id, merchant_id, status, amount, currency, method, provider, vpa_id) VALUES
      ('p_ok', $1, 'SUCCEEDED', 100000, 'INR', 'upi_collect', 'razorpay', NULL),
      ('p_fail', $1, 'FAILED', 50000, 'INR', 'upi_collect', 'razorpay', NULL),
      ('p_pending', $1, 'PENDING_VERIFICATION', 75000, 'INR', 'upi_collect', 'razorpay', NULL),
      ('p_manual', $1, 'SUCCEEDED', 90000, 'INR', 'upi_collect', 'razorpay', NULL),
      ('p_direct', $1, 'PENDING_VERIFICATION', 60000, 'INR', 'upi_collect', 'upi_vpa', 'vpa_db_1')`, [DB_TENANT]);
    await systemQuery(`INSERT INTO payment_manual_resolution
      (id, merchant_id, payment_id, action, outcome, from_status, to_status, reason, evidence_kind,
       evidence_ref, actor, actor_role, confirmation, idempotency_key)
      VALUES ('mr_1', $1, 'p_manual', 'mark_paid', 'paid', 'PENDING_VERIFICATION', 'SUCCEEDED',
              'manual test', 'manual_review', 'ev-manual', 'ops', 'owner', 'MARK PAID', 'idem-1')`, [DB_TENANT]);
  });

  it("reads real VPA/connection/fee/outcome data, excludes manual confirmations and tags health unknown", async () => {
    const reader = new PgUpiShadowReader(gate);
    const data = await reader.read(DB_TENANT, "live", now);
    expect(data.vpas).toHaveLength(1);
    expect(data.vpas[0]).toMatchObject({ id: "vpa_db_1", active: true, accepting: true, evidenceRef: "ev-db-vpa" });
    expect(data.vpas[0]?.usedTodayMinor).toBe(60000);
    expect(data.connections).toEqual([{ provider: "razorpay", env: "live", state: "connected", connected: true }]);
    expect(data.fees).toEqual([{ provider: "razorpay", rateBps: 200, fixedPaise: 0 }]);
    expect(data.providerOutcomes.razorpay).toEqual({ succeeded: 1, failed: 1, pending: 1 });
    expect(data.vpaOutcomes.vpa_db_1).toEqual({ succeeded: 0, failed: 0, pending: 1 });
    expect(data.permissions).toMatchObject({ vpa: true, providers: { razorpay: true } });
    expect(data.capabilities.razorpay).toBe(true);
    expect(data.health.razorpay).toBe("unknown");
    expect(data.notes.join(" ")).toMatch(/reconciled bank-statement evidence/i);

    const built = buildRealShadowDecision({ amountMinor: 100_000, policy, source: data, environment: "live" });
    expect(built.decision.chosen?.routeKey).toBe("upi_vpa:vpa_db_1"); // cold-start lowest fee
    expect(built.decision.selectionReason).toBe("cold_start_lowest_fee");
  });

  it("persists and lists shadow decisions in PostgreSQL", async () => {
    const data = await new PgUpiShadowReader(gate).read(DB_TENANT, "live", now);
    const built = buildRealShadowDecision({ amountMinor: 100_000, policy, source: data, environment: "live" });
    const store = new PgUpiShadowDecisionStore();
    const saved = await store.save({
      merchantId: DB_TENANT, amountMinor: 100_000, environment: "live", policyVersion: 1,
      policy, decision: built.decision, routeLabels: built.routeLabels, notes: built.notes,
      createdBy: "test", now,
    });
    expect(saved.appliedLive).toBe(false);
    expect(saved.chosenRouteKey).toBe("upi_vpa:vpa_db_1");
    const rows = await store.list(DB_TENANT, 10);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(saved.id);
    expect(rows[0]?.appliedLive).toBe(false);
    expect(rows[0]?.routeLabels["upi_vpa:vpa_db_1"]).toContain("db@okaxis");
  });
});
