import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { createWireMockHarnessApp, WireMockTestReader } from "../test-support/wiremock/wiremock_harness.js";
import { seedKey } from "../src/auth.js";
import { list, resetAudit } from "../src/audit.js";
import { PermissionGate } from "../src/permissions.js";
import { loadPermissionSnapshot, SnapshotRegistry } from "../src/registry_pg.js";
import { PgPaymentStore } from "../src/store.js";
import { PgUpiRoutingPolicyStore } from "../src/upi_routing_policy.js";
import { PgUpiShadowReader } from "../src/upi_routing_shadow.js";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, systemQuery } from "../src/db.js";

/**
 * Optional end-to-end routing tests against the real WireMock container.
 * Run while WireMock is running:
 *   WIREMOCK_BASE_URL=http://127.0.0.1:8099 npx vitest run test/wiremock_routing_container.test.ts
 */
const baseUrl = process.env.WIREMOCK_BASE_URL;
const containerSuite = baseUrl ? describe : describe.skip;

const OWNER = "key_wmc_owner";
const TENANT = "tnt_wm_container";
seedKey(OWNER, TENANT, "owner", "wiremock container owner");
const policies = new PgUpiRoutingPolicyStore();

async function seed() {
  for (const table of ["payment_event", "idempotency_key", "payment", "provider_connection",
    "provider_permission", "provider_fee", "upi_routing_policy", "upi_vpa"]) {
    await systemQuery(`DELETE FROM ${table} WHERE merchant_id = $1`, [TENANT]);
  }
  await systemQuery(`INSERT INTO merchant (id, name, status) VALUES ($1, 'WireMock Container Tenant', 'active')
    ON CONFLICT (id) DO NOTHING`, [TENANT]);
  await systemQuery(`INSERT INTO provider_connection
    (id, merchant_id, provider, account_ref, env, key_fingerprint, evidence_ref, methods, flows, verified_at, expires_on, state)
    VALUES ('pc_wmc', $1, 'wiremock', 'wm_acc_c', 'test', 'fp_wmc', 'ev_wmc', ARRAY['upi_collect'], ARRAY['one_time'],
            now(), CURRENT_DATE + 30, 'connected')`, [TENANT]);
  await systemQuery(`INSERT INTO provider_permission
    (id, merchant_id, provider, method, flow, action, status, effective_from, expires_on, evidence_ref, evidence_kind, granted_by)
    VALUES ('pp_wmc', $1, 'wiremock', 'upi_collect', 'one_time', 'create', 'active',
            DATE '2020-01-01', DATE '2099-12-31', 'ev_wmc', 'provider_letter', 'test-harness')`, [TENANT]);
  await systemQuery(`INSERT INTO provider_fee (merchant_id, provider, rate_bps, fixed_paise, declared_by)
    VALUES ($1, 'wiremock', 100, 0, 'test-harness')`, [TENANT]);
  await systemQuery(`INSERT INTO upi_vpa
    (id, merchant_id, vpa, label, holder_name, evidence_kind, evidence_ref, status, accepting, daily_limit_minor)
    VALUES ('vpa_wmc_own', $1, 'own@okaxis', 'Own store', 'Own Merchant', 'bank_statement', 'ev-wmc-own', 'active', true, NULL)`, [TENANT]);
  await systemQuery(`INSERT INTO provider_permission
    (id, merchant_id, provider, method, flow, action, status, effective_from, expires_on, evidence_ref, evidence_kind, granted_by)
    VALUES ('pp_wmc_own', $1, 'upi_vpa', 'upi_collect', 'one_time', 'create', 'active',
            DATE '2020-01-01', DATE '2099-12-31', 'ev-wmc-own', 'bank_statement', 'test-harness')`, [TENANT]);
}

beforeAll(async () => {
  const url = testDatabaseUrl();
  if (!url) throw new Error("test database URL is not configured");
  poolFor(url);
  await migrate();
});

afterAll(async () => { await closePool(); });
beforeEach(async () => {
  resetAudit();
  await seed();
  await policies.save(TENANT, { mode: "auto_balanced", priority: [], minimumSample: 30, allowDegraded: false }, "test-harness", new Date());
});
afterEach(() => resetAudit());

containerSuite("Intelligent UPI routing with the real WireMock container (TEST ONLY)", () => {
  it("chooses own UPI for ₹100, then falls back to WireMock when own UPI is paused", async () => {
    const gate = new PermissionGate(new SnapshotRegistry(await loadPermissionSnapshot()));
    const app = createWireMockHarnessApp({
      wiremockBaseUrl: baseUrl!,
      gate,
      policyStore: policies,
      reader: new WireMockTestReader(new PgUpiShadowReader(gate)),
      store: new PgPaymentStore(),
    });

    const own = await request(app).post("/v1/payments")
      .set("X-Api-Key", OWNER).set("Idempotency-Key", "wmc-own-1")
      .send({ amount: 10_000, currency: "INR", method: "upi_collect", reference: "OWN-100" });
    expect(own.status).toBe(201);
    expect(own.body.provider).toBe("upi_vpa");
    expect(own.body.status).toBe("CREATED");
    expect(own.body.uri).toContain("am=100.00");
    expect(own.body.routing).toMatchObject({ route_kind: "upi_vpa", route_key: "upi_vpa:vpa_wmc_own" });

    await systemQuery(`UPDATE upi_vpa SET accepting = false WHERE merchant_id = $1 AND id = 'vpa_wmc_own'`, [TENANT]);
    const fallback = await request(app).post("/v1/payments")
      .set("X-Api-Key", OWNER).set("Idempotency-Key", "wmc-fallback-1")
      .send({ amount: 10_000, currency: "INR", method: "upi_collect", reference: "ORDER-CONTAINER-OK" });
    expect(fallback.status).toBe(201);
    expect(fallback.body.provider).toBe("wiremock");
    expect(fallback.body.status).toBe("SUCCEEDED");
    expect(fallback.body.routing).toMatchObject({ route_kind: "provider", route_key: "provider:wiremock" });

    const audits = list(TENANT).filter((e) => e.action === "routing.intelligent_provider_selected");
    expect(audits.some((e) => (e.after as Record<string, unknown>)?.route_kind === "upi_vpa")).toBe(true);
    expect(audits.some((e) => (e.after as Record<string, unknown>)?.route_kind === "provider"
      && (e.after as Record<string, unknown>)?.provider === "wiremock")).toBe(true);
  });

  it("maps a real WireMock 500 fallback to PENDING_VERIFICATION without retry", async () => {
    await systemQuery(`UPDATE upi_vpa SET accepting = false WHERE merchant_id = $1 AND id = 'vpa_wmc_own'`, [TENANT]);
    const gate = new PermissionGate(new SnapshotRegistry(await loadPermissionSnapshot()));
    const app = createWireMockHarnessApp({
      wiremockBaseUrl: baseUrl!,
      gate,
      policyStore: policies,
      reader: new WireMockTestReader(new PgUpiShadowReader(gate)),
      store: new PgPaymentStore(),
    });
    const res = await request(app).post("/v1/payments")
      .set("X-Api-Key", OWNER).set("Idempotency-Key", "wmc-fallback-500")
      .send({ amount: 10_000, currency: "INR", method: "upi_collect", reference: "WM-SERVER-ERROR" });
    expect(res.status).toBe(201);
    expect(res.body.provider).toBe("wiremock");
    expect(res.body.status).toBe("PENDING_VERIFICATION");
  });
});
