import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app, resetForTests } from "../src/app.js";

const KEY_A = "key_tenant_a";
const KEY_B = "key_tenant_b";

const valid = { amount: 25000, currency: "INR", method: "upi_intent", reference: "ORDER-1" };

beforeEach(() => resetForTests());

describe("FR-P-01 create a payment", () => {
  it("returns 201 and one payment with a public id", async () => {
    const r = await request(app).post("/v1/payments").set("X-Api-Key", KEY_A)
      .set("Idempotency-Key", "idem-1").send(valid);
    expect(r.status).toBe(201);
    expect(r.body.status).toBe("CREATED");
    expect(r.body.id).toMatch(/^pay_/);
    expect(r.body.amount).toBe(25000);
  });

  it("replays the same response for the same key and body, never a second payment", async () => {
    const a = await request(app).post("/v1/payments").set("X-Api-Key", KEY_A)
      .set("Idempotency-Key", "idem-1").send(valid);
    const b = await request(app).post("/v1/payments").set("X-Api-Key", KEY_A)
      .set("Idempotency-Key", "idem-1").send(valid);
    expect(b.body.id).toBe(a.body.id);
    expect((await request(app).get("/v1/payments").set("X-Api-Key", KEY_A)).body.total).toBe(1);
  });

  it("refuses the same key with a different body", async () => {
    await request(app).post("/v1/payments").set("X-Api-Key", KEY_A)
      .set("Idempotency-Key", "idem-1").send(valid);
    const r = await request(app).post("/v1/payments").set("X-Api-Key", KEY_A)
      .set("Idempotency-Key", "idem-1").send({ ...valid, amount: 99000 });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("idempotency_conflict");
  });
});

describe("authentication and tenancy", () => {
  it("rejects a request with no key", async () => {
    const r = await request(app).post("/v1/payments").send(valid);
    expect(r.status).toBe(401);
    expect(r.body.code).toBe("unauthenticated");
  });

  it("FR-P-02 returns 404 for another tenant's payment, not 403", async () => {
    const a = await request(app).post("/v1/payments").set("X-Api-Key", KEY_A)
      .set("Idempotency-Key", "x").send(valid);
    const r = await request(app).get(`/v1/payments/${a.body.id}`).set("X-Api-Key", KEY_B);
    expect(r.status).toBe(404);
  });

  it("returns the payment to its own tenant", async () => {
    const a = await request(app).post("/v1/payments").set("X-Api-Key", KEY_A)
      .set("Idempotency-Key", "x").send(valid);
    const r = await request(app).get(`/v1/payments/${a.body.id}`).set("X-Api-Key", KEY_A);
    expect(r.status).toBe(200);
    expect(r.body.id).toBe(a.body.id);
  });
});

describe("FR-P-07 validation", () => {
  it("rejects an amount of zero with a field-level code", async () => {
    const r = await request(app).post("/v1/payments").set("X-Api-Key", KEY_A)
      .set("Idempotency-Key", "v1").send({ ...valid, amount: 0 });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("amount_out_of_range");
  });

  it("rejects a currency other than INR", async () => {
    const r = await request(app).post("/v1/payments").set("X-Api-Key", KEY_A)
      .set("Idempotency-Key", "v2").send({ ...valid, currency: "USD" });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("unsupported_currency");
  });

  it("rejects an unknown method", async () => {
    const r = await request(app).post("/v1/payments").set("X-Api-Key", KEY_A)
      .set("Idempotency-Key", "v3").send({ ...valid, method: "crypto" });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("unsupported_method");
  });
});
