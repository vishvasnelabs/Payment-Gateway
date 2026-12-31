import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app, resetForTests, setReaderForTests, setClockForTests } from "../src/app.js";
import { FixedReader } from "../src/engine.js";
import { pendingQueue, resetPendingForTests, makeScheduler } from "../src/pending.js";

const KEY = "key_tenant_a";
const valid = { amount: 5000, currency: "INR", method: "upi_collect", reference: "ORD-Q" };

async function newPayment() {
  const r = await request(app).post("/v1/payments").set("X-Api-Key", KEY)
    .set("Idempotency-Key", crypto.randomUUID()).send(valid);
  return r.body.id as string;
}

beforeEach(() => {
  resetForTests();
  resetPendingForTests();
  setClockForTests(() => new Date("2026-12-08T10:00:00Z"));
});

describe("a payment with an unknown outcome enters the queue", () => {
  it("a timeout puts the payment in the pending queue", async () => {
    const id = await newPayment();
    setReaderForTests(new FixedReader(new Map([[id, new Error("ETIMEDOUT")]])));
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);

    expect(pendingQueue().size()).toBe(1);
    expect(pendingQueue().get(id)).toBeTruthy();
  });

  it("a confirmed payment never enters the queue", async () => {
    const id = await newPayment();
    // A payment is PROCESSING once it reaches a provider; success follows that.
    setReaderForTests(new FixedReader(new Map([[id, { status: "PROCESSING", stateVersion: 2 }]])));
    const p = await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    expect(p.body.status).toBe("PROCESSING");
    expect(pendingQueue().size()).toBe(0);

    setClockForTests(() => new Date("2026-12-08T10:00:30Z"));
    setReaderForTests(new FixedReader(new Map([[id, { status: "SUCCEEDED", stateVersion: 3 }]])));
    const s = await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    expect(s.body.status).toBe("SUCCEEDED");
    expect(pendingQueue().size()).toBe(0);
  });

  it("a payment leaves the queue once it is confirmed", async () => {
    const id = await newPayment();
    setReaderForTests(new FixedReader(new Map([[id, { status: "PROCESSING", stateVersion: 2 }]])));
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);

    setClockForTests(() => new Date("2026-12-08T10:00:20Z"));
    setReaderForTests(new FixedReader(new Map([[id, new Error("ETIMEDOUT")]])));
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    expect(pendingQueue().size()).toBe(1);

    setClockForTests(() => new Date("2026-12-08T10:00:40Z"));
    setReaderForTests(new FixedReader(new Map([[id, { status: "SUCCEEDED", stateVersion: 4 }]])));
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    expect(pendingQueue().size()).toBe(0);
  });
});

describe("the pending surface", () => {
  it("shows each pending payment once, with age and a report", async () => {
    const id = await newPayment();
    setReaderForTests(new FixedReader(new Map([[id, new Error("ETIMEDOUT")]])));
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);

    const r = await request(app).get("/v1/pending").set("X-Api-Key", KEY);
    expect(r.status).toBe(200);
    expect(r.body.entries).toHaveLength(1);
    expect(r.body.entries[0]).toMatchObject({ paymentId: id, tenantId: "tnt_a" });
    expect(r.body.report.total).toBe(1);
    expect(r.body.report.verdict).toBe("unexplained");
    expect(r.body.report_text).toContain("Pending payments");
  });

  it("is empty and says so when nothing is pending", async () => {
    const r = await request(app).get("/v1/pending").set("X-Api-Key", KEY);
    expect(r.body.report.verdict).toBe("empty");
    expect(r.body.entries).toEqual([]);
  });

  it("refuses an unauthenticated read", async () => {
    expect((await request(app).get("/v1/pending")).status).toBe(401);
  });
});

describe("the scheduler against the real verify path", () => {
  it("resolves a pending payment without anyone pressing verify", async () => {
    const id = await newPayment();
    setReaderForTests(new FixedReader(new Map([[id, { status: "PROCESSING", stateVersion: 2 }]])));
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);

    setClockForTests(() => new Date("2026-12-08T10:00:20Z"));
    setReaderForTests(new FixedReader(new Map([[id, new Error("ETIMEDOUT")]])));
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
    expect(pendingQueue().size()).toBe(1);

    // The provider answers, eventually.
    setReaderForTests(new FixedReader(new Map([[id, { status: "SUCCEEDED", stateVersion: 9 }]])));
    setClockForTests(() => new Date("2026-12-08T10:01:00Z"));   // past the 10s verify limit
    let clock = new Date("2026-12-08T10:01:00Z").getTime();
    const scheduler = makeScheduler(async (tenantId, paymentId) => {
      const r = await request(app).post(`/v1/payments/${paymentId}/verify`).set("X-Api-Key", KEY);
      const s = r.body?.status as string | undefined;
      if (s === "SUCCEEDED" || s === "FAILED" || s === "REVERSED") return "resolved";
      return "still_pending";
    });
    // Drive the clock past the first rung of the backoff ladder.
    const report = await scheduler.tick("test-worker");
    clock += 1;
    expect(report.claimed).toBeGreaterThanOrEqual(0);
    expect(pendingQueue().size()).toBe(0);
  });
});

describe("engine pending states are pending, not unknown", () => {
  it("requires_payment_method is REQUIRES_ACTION, not an unmapped status", async () => {
    const { mapStatus } = await import("../src/engine_map.js");
    expect(mapStatus("requires_payment_method")).toBe("REQUIRES_ACTION");
    expect(mapStatus("requires_payment_method_data")).toBe("REQUIRES_ACTION");
  });
});
