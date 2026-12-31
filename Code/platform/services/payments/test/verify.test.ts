import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app, resetForTests, setReaderForTests, setClockForTests } from "../src/app.js";
import { FixedReader } from "../src/engine.js";

const KEY = "key_tenant_a";
const valid = { amount: 5000, currency: "INR", method: "upi_collect", reference: "ORD-9" };

async function newPayment() {
  const r = await request(app).post("/v1/payments").set("X-Api-Key", KEY)
    .set("Idempotency-Key", crypto.randomUUID()).send(valid);
  return r.body.id as string;
}

beforeEach(() => {
  resetForTests();
  setClockForTests(() => new Date("2026-12-08T10:00:00Z"));
});

describe("FR-P-03 verify a payment", () => {
  it("applies a newer provider status and returns it", async () => {
    const id = await newPayment();
    setReaderForTests(new FixedReader(new Map([[id, { status: "PROCESSING", stateVersion: 2 }]])));
    const r = await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("PROCESSING");
  });

  it("turns a timeout into PENDING_VERIFICATION, never FAILED", async () => {
    const id = await newPayment();
    setReaderForTests(new FixedReader(new Map([[id, new Error("ETIMEDOUT")]])));
    const r = await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("PENDING_VERIFICATION");
    expect(r.body.status).not.toBe("FAILED");
  });

  it("refuses a second read within ten seconds with 429 and does not call the engine", async () => {
    const id = await newPayment();
    const reader = new FixedReader(new Map([[id, { status: "PENDING_VERIFICATION", stateVersion: 2 }]]));
    setReaderForTests(reader);
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    const second = await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    expect(second.status).toBe(429);
    expect(second.body.code).toBe("rate_limited");
    expect(reader.calls).toHaveLength(1);
  });

  it("does not re-read a terminal payment", async () => {
    const id = await newPayment();

    // CREATED → PROCESSING → SUCCEEDED, each step a later version and a later clock.
    setReaderForTests(new FixedReader(new Map([[id, { status: "PROCESSING", stateVersion: 1 }]])));
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);

    setClockForTests(() => new Date("2026-12-08T10:00:30Z"));
    const reader = new FixedReader(new Map([[id, { status: "SUCCEEDED", stateVersion: 2 }]]));
    setReaderForTests(reader);
    const done = await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    expect(done.body.status).toBe("SUCCEEDED");

    setClockForTests(() => new Date("2026-12-08T10:05:00Z"));
    const again = await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    expect(again.status).toBe(200);
    expect(again.body.status).toBe("SUCCEEDED");
    expect(reader.calls).toHaveLength(1);
  });

  it("treats an engine answer the machine refuses as unknown, not as truth", async () => {
    const id = await newPayment(); // CREATED
    setReaderForTests(new FixedReader(new Map([[id, { status: "SUCCEEDED", stateVersion: 9 }]])));
    const r = await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("PENDING_VERIFICATION");
  });

  it("ignores a stale reading instead of moving the payment backwards", async () => {
    const id = await newPayment();
    setReaderForTests(new FixedReader(new Map([[id, { status: "PROCESSING", stateVersion: 5 }]])));
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    setClockForTests(() => new Date("2026-12-08T10:01:00Z"));
    setReaderForTests(new FixedReader(new Map([[id, { status: "CREATED", stateVersion: 3 }]])));
    const r = await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    expect(r.body.status).toBe("PROCESSING");
  });

  it("returns 404 for a payment in another tenant, without calling the engine", async () => {
    const id = await newPayment();
    const reader = new FixedReader(new Map());
    setReaderForTests(reader);
    const r = await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", "key_tenant_b");
    expect(r.status).toBe(404);
    expect(reader.calls).toHaveLength(0);
  });
});
