import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { reset } from "../src/payments.js";

const KEY = "key_tenant_a";
// One app per test: the UTR store lives inside the app (see the persistence note
// in src/utr.ts), so a fresh app cannot see claims made through another instance.
let app: ReturnType<typeof createApp>;

const makePayment = async () => {
  const res = await request(app)
    .post("/v1/payments")
    .set("x-api-key", KEY)
    .set("Idempotency-Key", `idem-${Math.random()}`)
    .send({ amount: 149900, currency: "INR", method: "upi_intent", provider: "razorpay", reference: "UTR-1" });
  return res.body.id as string;
};

describe("POST /v1/payments/:id/utr", () => {
  beforeEach(() => { reset(); app = createApp(); });

  it("records the claim and leaves the payment exactly as it was", async () => {
    const id = await makePayment();
    const before = await request(app).get(`/v1/payments/${id}`).set("x-api-key", KEY);

    const res = await request(app)
      .post(`/v1/payments/${id}/utr`)
      .set("x-api-key", KEY)
      .send({ utr: "123456789012" });

    expect(res.status).toBe(202);
    expect(res.body.status_unchanged).toBe(true);
    expect(res.body.status).toBe(before.body.status);
    expect(res.body.outcome).toBe("recorded");
  });

  it("rejects anything that is not twelve digits", async () => {
    const id = await makePayment();
    const res = await request(app).post(`/v1/payments/${id}/utr`).set("x-api-key", KEY).send({ utr: "12345" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("utr_invalid");
  });

  it("flags a UTR already attached to another payment", async () => {
    const first = await makePayment();
    const second = await makePayment();
    await request(app).post(`/v1/payments/${first}/utr`).set("x-api-key", KEY).send({ utr: "999888777666" });
    const res = await request(app).post(`/v1/payments/${second}/utr`).set("x-api-key", KEY).send({ utr: "999888777666" });
    expect(res.body.outcome).toBe("duplicate");
    expect(res.body.note).toContain(first);
  });

  it("cannot mark a payment succeeded, whatever the UTR says", async () => {
    const id = await makePayment();
    await request(app).post(`/v1/payments/${id}/utr`).set("x-api-key", KEY).send({ utr: "111122223333" });
    const after = await request(app).get(`/v1/payments/${id}`).set("x-api-key", KEY);
    expect(after.body.status).not.toBe("SUCCEEDED");
  });

  it("is refused for a viewer", async () => {
    const id = await makePayment();
    const res = await request(app).post(`/v1/payments/${id}/utr`).set("x-api-key", "key_viewer_a").send({ utr: "123456789012" });
    expect(res.status).toBe(403);
  });

  it("404s for a payment that does not exist", async () => {
    const res = await request(app).post("/v1/payments/pay_nope/utr").set("x-api-key", KEY).send({ utr: "123456789012" });
    expect(res.status).toBe(404);
  });
});
