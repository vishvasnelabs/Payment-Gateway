import { describe, it, expect, beforeEach, beforeAll, afterAll } from "vitest";
import http from "node:http";
import { mapStatus, stateVersionOf, UnmappedStatus } from "../src/engine_map.js";
import { EngineClient, EngineError } from "../src/engine_client.js";
import { UnknownOutcome } from "../src/engine.js";
import { route, routeOrThrow, NoEligibleProvider, type Candidate } from "../src/routing.js";
import { MemoryRegistry, PermissionGate, type Permission } from "../src/permissions.js";

const at = new Date("2026-12-08T10:00:00Z");

describe("engine status mapping", () => {
  it("maps the states that mean something to a merchant", () => {
    expect(mapStatus("succeeded")).toBe("SUCCEEDED");
    expect(mapStatus("requires_customer_action")).toBe("REQUIRES_ACTION");
    expect(mapStatus("processing")).toBe("PROCESSING");
    expect(mapStatus("failed")).toBe("FAILED");
    expect(mapStatus("reversed")).toBe("REVERSED");
  });

  it("is case and whitespace tolerant, because engines are not tidy", () => {
    expect(mapStatus("  SUCCEEDED ")).toBe("SUCCEEDED");
  });

  it("refuses to guess: an unknown engine status is not a failure", () => {
    expect(() => mapStatus("awaiting_nodal_reconciliation")).toThrow(UnmappedStatus);
    expect(() => mapStatus("awaiting_nodal_reconciliation")).not.toThrow(TypeError);
  });

  it("uses modified_at as the state version so newer wins", () => {
    const v1 = stateVersionOf({ modified_at: "2026-12-08T10:00:00Z" });
    const v2 = stateVersionOf({ modified_at: "2026-12-08T10:00:05Z" });
    expect(v2).toBeGreaterThan(v1);
    expect(stateVersionOf({ attempt_count: 3 })).toBe(3);
  });
});

describe("engine client", () => {
  const server = http.createServer((req, res) => {
    if (req.url === "/payments/pay_ok") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ payment_id: "pay_ok", status: "succeeded", amount: 100, currency: "INR", merchant_id: "tnt_a", modified_at: "2026-12-08T10:00:00Z" }));
      return;
    }
    if (req.url === "/payments/pay_weird") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ payment_id: "pay_weird", status: "awaiting_nodal", amount: 100, currency: "INR", merchant_id: "tnt_a" }));
      return;
    }
    if (req.url === "/payments/pay_500") {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end("boom");
      return;
    }
    if (req.url === "/payments/slow") {
      setTimeout(() => { res.writeHead(200); res.end("{}"); }, 500);
      return;
    }
    res.writeHead(404); res.end("{}");
  });
  let port = 0;

  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, () => { port = (server.address() as { port: number }).port; r(); }));
  });
  afterAll(() => { server.close(); });

  it("reads a status and maps it", async () => {
    const client = new EngineClient({ baseUrl: `http://localhost:${port}`, apiKey: "k" });
    const reading = await client.read("pay_ok");
    expect(reading.status).toBe("SUCCEEDED");
    expect(reading.stateVersion).toBeGreaterThan(0);
  });

  it("turns an unrecognised status into an unknown outcome, not a failure", async () => {
    const client = new EngineClient({ baseUrl: `http://localhost:${port}`, apiKey: "k" });
    await expect(client.read("pay_weird")).rejects.toThrow(UnmappedStatus);
  });

  it("turns a 500 into an unknown outcome, not a failure", async () => {
    const client = new EngineClient({ baseUrl: `http://localhost:${port}`, apiKey: "k" });
    await expect(client.read("pay_500")).rejects.toBeInstanceOf(UnknownOutcome);
  });

  it("keeps a 4xx as a definite refusal, because a refusal is not an unknown", async () => {
    const client = new EngineClient({ baseUrl: `http://localhost:${port}`, apiKey: "k" });
    await expect(client.read("pay_absent")).rejects.toBeInstanceOf(EngineError);
  });

  it("turns a timeout into an unknown outcome", async () => {
    const client = new EngineClient({ baseUrl: `http://localhost:${port}`, apiKey: "k", timeoutMs: 50 });
    await expect(client.read("slow")).rejects.toBeInstanceOf(UnknownOutcome);
  });
});

describe("routing through the permission gate", () => {
  const candidates: Candidate[] = [
    { provider: "razorpay", priority: 1, capabilities: ["upi_collect", "card"] },
    { provider: "cashfree", priority: 2, capabilities: ["upi_collect", "upi_intent"] },
    { provider: "payu", priority: 3, capabilities: ["card"] },
  ];

  const permission = (over: Partial<Permission>): Permission => ({
    id: "pp_" + Math.random().toString(36).slice(2, 7),
    provider: "razorpay", method: "upi_collect", flow: "one_time", action: "create",
    status: "active", effectiveFrom: "2026-12-01", expiresOn: "2027-12-01",
    evidenceRef: "MA-001", evidenceKind: "merchant_authorisation", ...over,
  });

  let reg: MemoryRegistry;
  let gate: PermissionGate;

  beforeEach(() => {
    reg = new MemoryRegistry();
    gate = new PermissionGate(reg, () => at);
  });

  it("chooses the permitted provider with the best priority", () => {
    reg.add(permission({}));
    reg.add(permission({ id: "cf", provider: "cashfree" }));
    const d = route(candidates, { method: "upi_collect", flow: "one_time", action: "create" }, gate, at);
    expect(d.chosen).toBe("razorpay");
    expect(d.eligible).toEqual(["razorpay", "cashfree"]);
    expect(d.excluded).toEqual([{ provider: "payu", reason: "capability_absent" }]);
  });

  it("skips the preferred provider when its permission is revoked, and says why", () => {
    const p = reg.add(permission({}));
    reg.add(permission({ id: "cf", provider: "cashfree" }));
    reg.revoke(p.id, at.toISOString());
    const d = route(candidates, { method: "upi_collect", flow: "one_time", action: "create" }, gate, at);
    expect(d.chosen).toBe("cashfree");
    expect(d.excluded).toContainEqual({ provider: "razorpay", reason: "no_active_permission" });
  });

  it("fills the capability gap from the next provider when the preferred cannot do it", () => {
    reg.add(permission({ method: "upi_intent" }));
    reg.add(permission({ id: "cf", provider: "cashfree", method: "upi_intent" }));
    const d = route(candidates, { method: "upi_intent", flow: "one_time", action: "create" }, gate, at);
    // Razorpay holds the permission but not the capability, so the next provider
    // fills the gap — and the reason is recorded rather than the request failing.
    expect(d.chosen).toBe("cashfree");
    expect(d.excluded).toContainEqual({ provider: "razorpay", reason: "capability_absent" });
  });

  it("throws rather than returning a null provider into a payment call", () => {
    expect(() => routeOrThrow(candidates, { method: "upi_collect", flow: "one_time", action: "create" }, gate, at))
      .toThrow(NoEligibleProvider);
    try {
      routeOrThrow(candidates, { method: "upi_collect", flow: "one_time", action: "create" }, gate, at);
    } catch (e) {
      const err = e as NoEligibleProvider;
      expect(err.decision.excluded).toHaveLength(3);
      expect(err.decision.chosen).toBeNull();
    }
  });

  it("expires a permission out of the candidate list on the day it lapses", () => {
    reg.add(permission({ expiresOn: "2026-12-07" }));
    const d = route(candidates, { method: "upi_collect", flow: "one_time", action: "create" }, gate, at);
    expect(d.chosen).toBeNull();
  });
});
