import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";

/**
 * The debugger view and the sandbox simulation.
 *
 * Two refusals carry the weight: the exchange must say it holds no payloads rather than look like a
 * packet capture, and a simulation must be impossible once a real engine is attached.
 */

const OWNER = "key_exch_owner";
seedKey(OWNER, "tnt_a", "owner", "exchange owner");

async function makePayment(app: ReturnType<typeof createApp>) {
  const res = await request(app).post("/v1/payments").set("X-Api-Key", OWNER)
    .set("Idempotency-Key", `idem-${Math.random().toString(36).slice(2)}`)
    .send({ amount: 2500, currency: "INR", method: "upi_collect", reference: "EX-1" });
  return res.body as { id: string };
}

describe("provider exchange", () => {
  let app: ReturnType<typeof createApp>;
  beforeEach(() => { app = createApp(); });

  it("reports what was recorded, and that it holds no payload bodies", async () => {
    const payment = await makePayment(app);
    const res = await request(app).get(`/v1/payments/${payment.id}/exchange`).set("X-Api-Key", OWNER);
    expect(res.status).toBe(200);
    expect(res.body.raw_payloads).toBe(false);
    expect(res.body.note).toMatch(/retained/);
    // No database in this run: the trail is honestly reported as not persisted, with an array present.
    expect(Array.isArray(res.body.exchanges)).toBe(true);
    expect(res.body.persisted).toBe(false);
    if (res.body.exchanges.length) expect(res.body.exchanges[0]).toHaveProperty("state_version");
  });

  it("404s for a payment that does not exist", async () => {
    const res = await request(app).get("/v1/payments/pay_nope/exchange").set("X-Api-Key", OWNER);
    expect(res.status).toBe(404);
  });
});

describe("sandbox simulation", () => {
  it("moves the payment and marks it simulated", async () => {
    const app = createApp();
    const payment = await makePayment(app);
    const res = await request(app).post(`/v1/payments/${payment.id}/simulate`).set("X-Api-Key", OWNER)
      .send({ outcome: "SUCCEEDED" });
    expect(res.status).toBe(200);
    expect(res.body.simulated).toBe(true);
    expect(res.body.payment?.status ?? res.body.status).toBe("SUCCEEDED");
    expect(res.body.note).toMatch(/no provider was asked/);
  });

  it("refuses to invent a confirmation once an engine is attached", async () => {
    // A stub engine is enough: the rule is about being attached at all, not about the stub's answers.
    const app = createApp({ engine: { baseUrl: "http://localhost:8080" } as never });
    const payment = await makePayment(app).catch(() => ({ id: "pay_unknown" }));
    const res = await request(app).post(`/v1/payments/${payment.id}/simulate`).set("X-Api-Key", OWNER).send({});
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("sandbox_only");
  });

  it("refuses an outcome nobody defined", async () => {
    const app = createApp();
    const payment = await makePayment(app);
    const res = await request(app).post(`/v1/payments/${payment.id}/simulate`).set("X-Api-Key", OWNER)
      .send({ outcome: "PROBABLY" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("invalid_outcome");
  });
});
