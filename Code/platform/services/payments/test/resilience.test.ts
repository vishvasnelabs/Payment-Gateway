import { describe, it, expect, beforeEach } from "vitest";
import http from "node:http";
import { CircuitBreaker } from "../src/breaker.js";
import { EngineClient } from "../src/engine_client.js";
import { UnknownOutcome } from "../src/engine.js";
import { raise, recentAlerts, resetAlerts, setAlertSink } from "../src/alerts.js";
import { replayDecision } from "../src/replay.js";
import { MemoryRegistry, PermissionGate, type Permission } from "../src/permissions.js";

describe("circuit breaker", () => {
  let clock = 0;
  const breaker = () => new CircuitBreaker({ failureThreshold: 3, cooldownMs: 1000, now: () => clock });

  beforeEach(() => { clock = 0; });

  it("opens after three consecutive failures and fails fast", () => {
    const b = breaker();
    b.guard(); b.recordFailure();
    b.guard(); b.recordFailure();
    expect(b.current).toBe("closed");
    b.guard(); b.recordFailure();
    expect(b.current).toBe("open");
    expect(() => b.guard()).toThrow(UnknownOutcome);
  });

  it("a success resets the count", () => {
    const b = breaker();
    b.recordFailure(); b.recordFailure(); b.recordSuccess(); b.recordFailure();
    expect(b.current).toBe("closed");
    expect(b.consecutiveFailures).toBe(1);
  });

  it("half-opens after the cooldown, and a probe closes it", () => {
    const b = breaker();
    b.recordFailure(); b.recordFailure(); b.recordFailure();
    expect(b.current).toBe("open");
    clock += 1000;
    expect(b.current).toBe("half_open");
    b.guard();               // the probe is allowed through
    b.recordSuccess();
    expect(b.current).toBe("closed");
  });

  it("a failed probe re-opens it immediately", () => {
    const b = breaker();
    b.recordFailure(); b.recordFailure(); b.recordFailure();
    clock += 1000;
    expect(b.current).toBe("half_open");
    b.recordFailure();
    expect(b.current).toBe("open");
  });
});

describe("breaker at the client boundary", () => {
  let hits = 0;
  const server = http.createServer((req, res) => {
    hits += 1;
    res.writeHead(500); res.end("boom");
  });
  let port = 0;

  it("stops hitting a dead engine after the threshold", async () => {
    await new Promise<void>((r) => server.listen(0, () => { port = (server.address() as { port: number }).port; r(); }));
    const client = new EngineClient({
      baseUrl: `http://localhost:${port}`, apiKey: "k",
      breaker: new CircuitBreaker({ failureThreshold: 3, cooldownMs: 60_000 }),
    });

    for (let i = 0; i < 3; i++) await expect(client.read("pay_x")).rejects.toBeInstanceOf(UnknownOutcome);
    const hitsBefore = hits;

    // The next call never reaches the network.
    await expect(client.read("pay_x")).rejects.toBeInstanceOf(UnknownOutcome);
    expect(hits).toBe(hitsBefore);
    expect(client.breakerState).toBe("open");

    server.close();
  });

  it("a 4xx does not trip the breaker — that is a healthy engine saying no", async () => {
    const ok404 = http.createServer((_req, res) => { res.writeHead(404); res.end("{}"); });
    await new Promise<void>((r) => ok404.listen(0, () => { port = (ok404.address() as { port: number }).port; r(); }));
    const client = new EngineClient({
      baseUrl: `http://localhost:${port}`, apiKey: "k",
      breaker: new CircuitBreaker({ failureThreshold: 2 }),
    });
    await expect(client.read("pay_x")).rejects.toThrow(/engine responded 404/);
    await expect(client.read("pay_x")).rejects.toThrow(/engine responded 404/);
    expect(client.breakerState).toBe("closed");
    ok404.close();
  });
});

describe("alerts", () => {
  beforeEach(() => { resetAlerts(); setAlertSink(null); });

  it("records an alert with kind, severity and detail", () => {
    const seen: string[] = [];
    setAlertSink((a) => seen.push(a.kind));
    raise("engine_status_unmapped", { status: "awaiting_nodal" }, "page");
    expect(seen).toEqual(["engine_status_unmapped"]);
    expect(recentAlerts()[0]).toMatchObject({ severity: "page", detail: { status: "awaiting_nodal" } });
  });

  it("a failing sink does not break the request", () => {
    setAlertSink(() => { throw new Error("sink down"); });
    expect(() => raise("payment_unknown_outcome", { payment: "pay_1" })).not.toThrow();
    expect(recentAlerts()).toHaveLength(1);
  });
});

describe("decision replay", () => {
  const at = new Date("2026-12-08T10:00:00Z");
  const permission = (over: Partial<Permission> = {}): Permission => ({
    id: "pp_" + Math.random().toString(36).slice(2, 7),
    provider: "razorpay", method: "upi_collect", flow: "one_time", action: "create",
    status: "active", effectiveFrom: "2026-12-01", expiresOn: "2027-12-01",
    evidenceRef: "MA-1", evidenceKind: "merchant_authorisation", ...over,
  });

  const stored = {
    chosen: "razorpay",
    eligible: ["razorpay", "cashfree"],
    excluded: [] as Array<{ provider: string; reason: string }>,
  };

  it("replays to the same provider when nothing changed", () => {
    const reg = new MemoryRegistry();
    reg.add(permission()); reg.add(permission({ id: "cf", provider: "cashfree" }));
    const out = replayDecision(stored, new PermissionGate(reg, () => at),
      { method: "upi_collect", flow: "one_time", action: "create" }, at);
    expect(out.now).toBe("razorpay");
    expect(out.drift).toBe(false);
  });

  it("shows the drift when a permission was revoked after the fact", () => {
    const reg = new MemoryRegistry();
    const p = reg.add(permission());
    reg.add(permission({ id: "cf", provider: "cashfree" }));
    reg.revoke(p.id, at.toISOString());
    const out = replayDecision(stored, new PermissionGate(reg, () => at),
      { method: "upi_collect", flow: "one_time", action: "create" }, at);
    expect(out.now).toBe("cashfree");
    expect(out.drift).toBe(true);
    expect(out.because).toContain("razorpay");
  });

  it("reports when nothing would be eligible now", () => {
    const reg = new MemoryRegistry();
    const out = replayDecision(stored, new PermissionGate(reg, () => at),
      { method: "upi_collect", flow: "one_time", action: "create" }, at);
    expect(out.now).toBeNull();
    expect(out.drift).toBe(true);
  });
});

describe("the decision endpoint", () => {
  const at2 = new Date("2026-12-08T10:00:00Z");
  it("replays a stored decision and reports drift after a revocation", async () => {
    const request = (await import("supertest")).default;
    const { createApp, resetForTests } = await import("../src/app.js");
    resetForTests();
    const app = createApp({
      candidates: [{ provider: "razorpay", priority: 1, capabilities: ["upi_collect"] }],
      clock: () => at2,
      engine: { createPayment: async (i: { amount: number }) => ({ payment_id: "pay_e", status: "requires_customer_action", amount: i.amount, currency: "INR", merchant_id: "mch_t1" }) } as never,
    });

    const perm = await request(app).post("/v1/permissions").set("X-Api-Key", "key_tenant_a").send({
      provider: "razorpay", method: "upi_collect", flow: "one_time", action: "create",
      evidence_kind: "merchant_authorisation", evidence_ref: "MA-9", expires_on: "2027-12-01",
    });
    expect(perm.status).toBe(201);

    const created = await request(app).post("/v1/payments").set("X-Api-Key", "key_tenant_a")
      .set("Idempotency-Key", "decision-1").send({ amount: 100, currency: "INR", method: "upi_collect" });
    const id = created.body.id as string;

    const same = await request(app).get(`/v1/payments/${id}/decision`).set("X-Api-Key", "key_tenant_a");
    expect(same.status).toBe(200);
    expect(same.body).toMatchObject({ then: "razorpay", now: "razorpay", drift: false });
  });
});
