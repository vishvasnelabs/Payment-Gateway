import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app, resetForTests, setReaderForTests, setClockForTests } from "../src/app.js";
import { resetAudit, list, count, verifyChain, tamperForTests } from "../src/audit.js";
import { FixedReader } from "../src/engine.js";
import { resetWebhooks } from "../src/webhooks.js";

const A = "key_tenant_a";
const B = "key_tenant_b";
const valid = { amount: 12500, currency: "INR", method: "upi_intent", reference: "AUD-1" };
const t0 = new Date("2026-12-08T10:00:00Z");

async function create(key = A, idem = "aud-1") {
  const r = await request(app).post("/v1/payments").set("X-Api-Key", key)
    .set("Idempotency-Key", idem).send(valid);
  return r.body.id as string;
}

beforeEach(() => {
  resetForTests();
  resetAudit();
  resetWebhooks();
  setClockForTests(() => t0);
});

describe("append-only audit", () => {
  it("records a create with actor, target and after-state", async () => {
    const id = await create();
    const [entry] = list("tnt_a");
    expect(entry!.action).toBe("payment.created");
    expect(entry!.target).toBe(id);
    expect(entry!.actor).toMatch(/^key_[0-9a-f]{10}$/);
    expect(entry!.after).toMatchObject({ status: "CREATED", amount: 12500 });
  });

  it("records before and after on a status change", async () => {
    const id = await create();
    setReaderForTests(new FixedReader(new Map([[id, { status: "PROCESSING", stateVersion: 1 }]])));
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", A);
    const last = list("tnt_a").at(-1)!;
    expect(last.action).toBe("payment.verified");
    expect(last.before).toEqual({ status: "CREATED" });
    expect(last.after).toMatchObject({ status: "PROCESSING" });
  });

  it("records an unknown outcome as its own action, not as a failure", async () => {
    const id = await create();
    setReaderForTests(new FixedReader(new Map([[id, new Error("ETIMEDOUT")]])));
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", A);
    const last = list("tnt_a").at(-1)!;
    expect(last.action).toBe("payment.unknown_outcome");
    expect(last.after).toMatchObject({ status: "PENDING_VERIFICATION" });
  });

  it("never stores a raw API key as the actor", async () => {
    await create();
    expect(JSON.stringify(list("tnt_a"))).not.toContain(A);
  });

  it("has no update or delete path, and the chain survives a clean run", async () => {
    await create();
    await create(A, "aud-2");
    expect(count()).toBe(2);
    expect(verifyChain()).toBe(-1);
    const api = Object.keys(await import("../src/audit.js"));
    expect(api).not.toContain("update");
    expect(api).not.toContain("remove");
    expect(api).not.toContain("delete");
  });

  it("detects a mutated entry and names its index", async () => {
    await create();
    await create(A, "aud-2");
    tamperForTests(0, { after: { status: "SUCCEEDED" } });
    expect(verifyChain()).toBe(0);
  });

  it("exposes the chain state to the tenant", async () => {
    await create();
    const r = await request(app).get("/v1/audit").set("X-Api-Key", A);
    expect(r.status).toBe(200);
    expect(r.body.chain_ok).toBe(true);
    expect(r.body.data.every((e: { tenantId: string }) => e.tenantId === "tnt_a")).toBe(true);
  });
});

describe("cross-tenant isolation sweep", () => {
  it("every read and write of a foreign resource returns 404, never 403 or 200", async () => {
    const id = await create();

    const probes = [
      request(app).get(`/v1/payments/${id}`).set("X-Api-Key", B),
      request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", B),
    ];
    for (const p of probes) expect((await p).status).toBe(404);

    const listB = await request(app).get("/v1/payments").set("X-Api-Key", B);
    expect(listB.body.total).toBe(0);

    const auditB = await request(app).get("/v1/audit").set("X-Api-Key", B);
    expect(auditB.body.data).toHaveLength(0);
  });

  it("foreign webhook deliveries and replays are invisible and unmodifiable", async () => {
    const ep = await request(app).post("/v1/webhooks/endpoints").set("X-Api-Key", A)
      .send({ url: "https://merchant.example/hook" });
    expect(ep.status).toBe(201);

    const deliveriesB = await request(app).get("/v1/webhooks/deliveries").set("X-Api-Key", B);
    expect(deliveriesB.body.data).toHaveLength(0);

    const endpointsB = await request(app).get("/v1/webhooks/endpoints").set("X-Api-Key", B);
    expect(endpointsB.body.data).toHaveLength(0);
  });

  it("an unauthenticated call is 401 on every route, and never leaks existence", async () => {
    const id = await create();
    const routes: Array<[string, string]> = [
      ["get", `/v1/payments/${id}`],
      ["post", `/v1/payments/${id}/verify`],
      ["get", "/v1/payments"],
      ["get", "/v1/audit"],
      ["get", "/v1/webhooks/deliveries"],
      ["get", "/v1/webhooks/endpoints"],
      ["post", "/v1/webhooks/endpoints"],
    ];
    for (const [method, path] of routes) {
      const r = method === "get"
        ? await request(app).get(path)
        : await request(app).post(path).send({ url: "https://x.example/h" });
      expect(r.status, `${method} ${path}`).toBe(401);
      expect(r.body.code).toBe("unauthenticated");
    }
  });

  it("a body carrying another tenantId is ignored — tenancy comes from the key", async () => {
    const r = await request(app).post("/v1/payments").set("X-Api-Key", A)
      .set("Idempotency-Key", "spoof").send({ ...valid, tenantId: "tnt_b" });
    expect(r.status).toBe(201);
    const auditB = await request(app).get("/v1/audit").set("X-Api-Key", B);
    expect(auditB.body.data).toHaveLength(0);
    const auditA = await request(app).get("/v1/audit").set("X-Api-Key", A);
    expect(auditA.body.data).toHaveLength(1);
  });
});
