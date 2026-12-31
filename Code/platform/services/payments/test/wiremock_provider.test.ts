import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { createWireMockHarnessApp, WireMockTestReader } from "../test-support/wiremock/wiremock_harness.js";
import { WireMockProviderClient } from "../test-support/wiremock/wiremock_provider.js";
import { seedKey } from "../src/auth.js";
import { list, resetAudit } from "../src/audit.js";
import { PermissionGate } from "../src/permissions.js";
import { loadPermissionSnapshot, SnapshotRegistry } from "../src/registry_pg.js";
import { PgPaymentStore } from "../src/store.js";
import { PgUpiRoutingPolicyStore } from "../src/upi_routing_policy.js";
import { PgUpiShadowReader } from "../src/upi_routing_shadow.js";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, systemQuery } from "../src/db.js";
import { UnknownOutcome } from "../src/engine.js";
import { EngineError } from "../src/engine_client.js";
import { verifyPayPageToken } from "../src/pay_token.js";

const OWNER = "key_wm_owner";
const TENANT = "tnt_wm_harness";
seedKey(OWNER, TENANT, "owner", "wiremock owner");

const now = new Date("2026-12-22T10:00:00.000Z");

interface Stub {
  url: string;
  requests: Array<{ method: string; url: string; headers: http.IncomingHttpHeaders; body: unknown }>;
  close(): Promise<void>;
}

async function startProviderStub(handler: (req: {
  method: string; url: string; headers: http.IncomingHttpHeaders; body: unknown;
}) => { status: number; body: unknown }): Promise<Stub> {
  const requests: Stub["requests"] = [];
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString("utf8");
    let body: unknown = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { body = raw; }
    const entry = { method: req.method ?? "GET", url: req.url ?? "/", headers: req.headers, body };
    requests.push(entry);
    const out = handler(entry);
    res.writeHead(out.status, { "content-type": "application/json" });
    res.end(JSON.stringify(out.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => e ? reject(e) : resolve())),
  };
}

async function seedTestProvider(env: "test" | "live" = "test") {
  await systemQuery(`DELETE FROM provider_connection WHERE merchant_id = $1`, [TENANT]);
  await systemQuery(`DELETE FROM provider_permission WHERE merchant_id = $1`, [TENANT]);
  await systemQuery(`DELETE FROM provider_fee WHERE merchant_id = $1`, [TENANT]);
  await systemQuery(`DELETE FROM upi_routing_policy WHERE merchant_id = $1`, [TENANT]);
  await systemQuery(`DELETE FROM payment_event WHERE merchant_id = $1`, [TENANT]);
  await systemQuery(`DELETE FROM idempotency_key WHERE merchant_id = $1`, [TENANT]);
  await systemQuery(`DELETE FROM payment WHERE merchant_id = $1`, [TENANT]);
  await systemQuery(`DELETE FROM upi_vpa WHERE merchant_id = $1`, [TENANT]);
  await systemQuery(`INSERT INTO merchant (id, name, status) VALUES ($1, 'WireMock Tenant', 'active')
    ON CONFLICT (id) DO NOTHING`, [TENANT]);
  await systemQuery(`INSERT INTO provider_connection
    (id, merchant_id, provider, account_ref, env, key_fingerprint, evidence_ref, methods, flows, verified_at, expires_on, state)
    VALUES ('pc_wm', $1, 'wiremock', 'wm_acc_1', $2, 'fp_wm', 'ev_wm', ARRAY['upi_collect'], ARRAY['one_time'],
            now(), CURRENT_DATE + 30, 'connected')`, [TENANT, env]);
  await systemQuery(`INSERT INTO provider_permission
    (id, merchant_id, provider, method, flow, action, status, effective_from, expires_on, evidence_ref, evidence_kind, granted_by)
    VALUES ('pp_wm', $1, 'wiremock', 'upi_collect', 'one_time', 'create', 'active',
            DATE '2020-01-01', DATE '2099-12-31', 'ev_wm', 'provider_letter', 'test-harness')`, [TENANT]);
  await systemQuery(`INSERT INTO provider_fee (merchant_id, provider, rate_bps, fixed_paise, declared_by)
    VALUES ($1, 'wiremock', 100, 0, 'test-harness')`, [TENANT]);
}

const policies = new PgUpiRoutingPolicyStore();

beforeAll(async () => {
  const url = testDatabaseUrl();
  if (!url) throw new Error("test database URL is not configured");
  poolFor(url);
  await migrate();
});

afterAll(async () => {
  await closePool();
});

beforeEach(async () => {
  resetAudit();
  await seedTestProvider("test");
  await policies.save(TENANT, {
    mode: "priority", priority: ["provider:wiremock"], minimumSample: 30, allowDegraded: false,
  }, "test-harness", now);
});

describe("WireMockProviderClient (test-only adapter)", () => {
  it("refuses to construct in production", () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      expect(() => new WireMockProviderClient({ baseUrl: "http://127.0.0.1:1" })).toThrow(/test-only/);
    } finally {
      process.env.NODE_ENV = prev;
    }
  });

  it("sends the provider request with idempotency key and maps a success response", async () => {
    const stub = await startProviderStub(() => ({
      status: 200,
      body: { provider_payment_id: "wm_pay_001", status: "succeeded", amount_minor: 10_000, currency: "INR" },
    }));
    try {
      const client = new WireMockProviderClient({ baseUrl: stub.url });
      const res = await client.createPayment({
        amount: 10_000, currency: "INR", merchantId: "mch_wm", connector: "wiremock",
        reference: "ORDER-WM-1", idempotencyKey: "idem-wm-1",
      });
      expect(res).toMatchObject({ payment_id: "wm_pay_001", status: "succeeded", connector: "wiremock" });
      expect(stub.requests).toHaveLength(1);
      expect(stub.requests[0]?.method).toBe("POST");
      expect(stub.requests[0]?.url).toBe("/v1/payments");
      expect(stub.requests[0]?.headers["idempotency-key"]).toBe("idem-wm-1");
      expect(stub.requests[0]?.body).toMatchObject({
        merchant_id: "mch_wm", amount_minor: 10_000, method: "upi_collect", reference: "ORDER-WM-1",
      });
    } finally {
      await stub.close();
    }
  });

  it("maps 4xx to EngineError and 5xx to UnknownOutcome without retrying", async () => {
    const stub400 = await startProviderStub(() => ({ status: 400, body: { error: "bad_request" } }));
    try {
      const client = new WireMockProviderClient({ baseUrl: stub400.url });
      await expect(client.createPayment({
        amount: 1_000, currency: "INR", merchantId: "mch_wm", connector: "wiremock", idempotencyKey: "idem-400",
      })).rejects.toBeInstanceOf(EngineError);
      expect(stub400.requests).toHaveLength(1);
    } finally {
      await stub400.close();
    }

    const stub500 = await startProviderStub(() => ({ status: 500, body: { error: "server_error" } }));
    try {
      const client = new WireMockProviderClient({ baseUrl: stub500.url });
      await expect(client.createPayment({
        amount: 1_000, currency: "INR", merchantId: "mch_wm", connector: "wiremock", idempotencyKey: "idem-500",
      })).rejects.toBeInstanceOf(UnknownOutcome);
      expect(stub500.requests).toHaveLength(1);
    } finally {
      await stub500.close();
    }
  });
});

describe("WireMock as isolated test provider through the real routing path", () => {
  let stub: Stub | null = null;
  afterEach(async () => {
    if (stub) { await stub.close(); stub = null; }
  });

  function harness(stubUrl: string, gate: PermissionGate) {
    const reader = new WireMockTestReader(new PgUpiShadowReader(gate));
    return createWireMockHarnessApp({
      wiremockBaseUrl: stubUrl,
      gate,
      policyStore: policies,
      reader,
      store: new PgPaymentStore(),
      payPageSecret: "test-pay-page-secret",
    });
  }

  it("selects provider:wiremock via the shared policy selector and calls WireMock, not Hyperswitch", async () => {
    stub = await startProviderStub((req) => ({
      status: 200,
      body: {
        provider_payment_id: "wm_pay_001", status: "succeeded",
        amount_minor: (req.body as { amount_minor?: number }).amount_minor ?? 0, currency: "INR",
      },
    }));
    const gate = new PermissionGate(new SnapshotRegistry(await loadPermissionSnapshot()), () => now);
    const app = harness(stub.url, gate);

    const res = await request(app).post("/v1/payments")
      .set("X-Api-Key", OWNER).set("Idempotency-Key", "idem-wm-live-1")
      .send({ amount: 10_000, currency: "INR", method: "upi_collect", reference: "ORDER-WM-LIVE" });

    expect(res.status).toBe(201);
    expect(res.body.provider).toBe("wiremock");
    expect(res.body.status).toBe("SUCCEEDED");
    expect(res.body.enginePaymentId).toBe("wm_pay_001");

    expect(stub.requests).toHaveLength(1);
    expect(stub.requests[0]?.method).toBe("POST");
    expect(stub.requests[0]?.url).toBe("/v1/payments");
    expect(stub.requests[0]?.headers["idempotency-key"]).toBe("idem-wm-live-1");

    const audit = list(TENANT).find((e) => e.action === "routing.intelligent_provider_selected");
    expect(audit?.after).toMatchObject({
      provider: "wiremock", selection_reason: "merchant_priority", applied_live: true, policy_version: 1,
    });
  });

  it("selects own UPI at ₹100 and falls back to WireMock provider when own UPI is paused", async () => {
    await systemQuery(`INSERT INTO upi_vpa
      (id, merchant_id, vpa, label, holder_name, evidence_kind, evidence_ref, status, accepting, daily_limit_minor)
      VALUES ('vpa_wm_own', $1, 'own@okaxis', 'Own store', 'Own Merchant', 'bank_statement', 'ev-wm-own', 'active', true, NULL)`, [TENANT]);
    await systemQuery(`INSERT INTO provider_permission
      (id, merchant_id, provider, method, flow, action, status, effective_from, expires_on, evidence_ref, evidence_kind, granted_by)
      VALUES ('pp_wm_own', $1, 'upi_vpa', 'upi_collect', 'one_time', 'create', 'active',
              DATE '2020-01-01', DATE '2099-12-31', 'ev-wm-own', 'bank_statement', 'test-harness')`, [TENANT]);
    await policies.save(TENANT, {
      mode: "auto_balanced", priority: [], minimumSample: 30, allowDegraded: false,
    }, "test-harness", now);
    stub = await startProviderStub((req) => ({
      status: 200,
      body: {
        provider_payment_id: "wm_pay_fallback",
        status: "succeeded",
        amount_minor: (req.body as { amount_minor?: number }).amount_minor ?? 0,
        currency: "INR",
      },
    }));
    const gate = new PermissionGate(new SnapshotRegistry(await loadPermissionSnapshot()), () => now);
    const app = harness(stub.url, gate);

    const own = await request(app).post("/v1/payments")
      .set("X-Api-Key", OWNER).set("Idempotency-Key", "idem-wm-own-first")
      .send({ amount: 10_000, currency: "INR", method: "upi_collect", reference: "OWN-100" });
    expect(own.status).toBe(201);
    expect(own.body.provider).toBe("upi_vpa");
    expect(own.body.status).toBe("CREATED");
    expect(own.body.uri).toContain("am=100.00");
    expect(own.body.routing).toMatchObject({ route_kind: "upi_vpa", route_key: "upi_vpa:vpa_wm_own" });
    // Website redirects to this hosted Nelabs checkout page instead of building its own QR UI.
    expect(own.body.checkout_url).toMatch(/^http:\/\/localhost:8787\/pay\/[A-Za-z0-9._-]+$/);
    const token = String(own.body.checkout_url).split("/pay/")[1]!;
    expect(verifyPayPageToken(token, "test-pay-page-secret").ok).toBe(true);
    const payload = JSON.parse(Buffer.from(token.split(".")[0]!, "base64url").toString("utf8")) as Record<string, unknown>;
    expect(payload).toMatchObject({
      kind: "hosted", env: "live", paymentId: own.body.id, amountMinor: 10000,
      currency: "INR", vpa: "own@okaxis", merchantName: "WireMock Tenant",
    });
    expect(stub.requests).toHaveLength(0);

    await systemQuery(`UPDATE upi_vpa SET accepting = false WHERE merchant_id = $1 AND id = 'vpa_wm_own'`, [TENANT]);
    const fallback = await request(app).post("/v1/payments")
      .set("X-Api-Key", OWNER).set("Idempotency-Key", "idem-wm-own-fallback")
      .send({ amount: 10_000, currency: "INR", method: "upi_collect", reference: "FALLBACK-100" });
    expect(fallback.status).toBe(201);
    expect(fallback.body.provider).toBe("wiremock");
    expect(fallback.body.status).toBe("SUCCEEDED");
    expect(fallback.body.routing).toMatchObject({ route_kind: "provider", route_key: "provider:wiremock" });
    expect(stub.requests).toHaveLength(1);
    expect(stub.requests[0]?.headers["idempotency-key"]).toBe("idem-wm-own-fallback");
    const audits = list(TENANT).filter((e) => e.action === "routing.intelligent_provider_selected");
    expect(audits.some((e) => (e.after as Record<string, unknown>)?.route_kind === "upi_vpa")).toBe(true);
    expect(audits.some((e) => (e.after as Record<string, unknown>)?.route_kind === "provider"
      && (e.after as Record<string, unknown>)?.provider === "wiremock")).toBe(true);
  });

  it("maps a WireMock 5xx to PENDING_VERIFICATION and never retries create", async () => {
    stub = await startProviderStub(() => ({ status: 500, body: { error: "provider_down" } }));
    const gate = new PermissionGate(new SnapshotRegistry(await loadPermissionSnapshot()), () => now);
    const app = harness(stub.url, gate);

    const res = await request(app).post("/v1/payments")
      .set("X-Api-Key", OWNER).set("Idempotency-Key", "idem-wm-live-2")
      .send({ amount: 10_000, currency: "INR", method: "upi_collect" });

    expect(res.status).toBe(201);
    expect(res.body.provider).toBe("wiremock");
    expect(res.body.status).toBe("PENDING_VERIFICATION");
    expect(stub.requests).toHaveLength(1);
    const audit = list(TENANT).find((e) => e.action === "routing.intelligent_provider_selected");
    expect(audit?.after).toMatchObject({ provider: "wiremock", applied_live: true, payment_status: "PENDING_VERIFICATION" });
  });

  it("records the intelligent routing audit even when a provider payment fails", async () => {
    stub = await startProviderStub(() => ({ status: 422, body: { error: "rejected" } }));
    const gate = new PermissionGate(new SnapshotRegistry(await loadPermissionSnapshot()), () => now);
    const app = harness(stub.url, gate);
    const res = await request(app).post("/v1/payments")
      .set("X-Api-Key", OWNER).set("Idempotency-Key", "idem-wm-live-audit-fail")
      .send({ amount: 10_000, currency: "INR", method: "upi_collect" });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("FAILED");
    const audit = list(TENANT).find((e) => e.action === "routing.intelligent_provider_selected");
    expect(audit?.after).toMatchObject({ provider: "wiremock", applied_live: true, payment_status: "FAILED" });
  });

  it("maps a WireMock 4xx to FAILED without retrying", async () => {
    stub = await startProviderStub(() => ({ status: 422, body: { error: "rejected" } }));
    const gate = new PermissionGate(new SnapshotRegistry(await loadPermissionSnapshot()), () => now);
    const app = harness(stub.url, gate);

    const res = await request(app).post("/v1/payments")
      .set("X-Api-Key", OWNER).set("Idempotency-Key", "idem-wm-live-3")
      .send({ amount: 10_000, currency: "INR", method: "upi_collect" });

    expect(res.status).toBe(201);
    expect(res.body.provider).toBe("wiremock");
    expect(res.body.status).toBe("FAILED");
    expect(stub.requests).toHaveLength(1);
  });
});
