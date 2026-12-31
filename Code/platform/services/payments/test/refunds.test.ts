import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { resetForTests, setReaderForTests, setClockForTests } from "../src/app.js";
import { FixedReader } from "../src/engine.js";
import { UnknownOutcome } from "../src/engine.js";
import { EngineError } from "../src/engine_client.js";
import { createRefund, memoryRefundStore, resetMemoryRefunds, RefundNotPermitted } from "../src/refunds.js";
import type { Payment } from "../src/payments.js";
import type { EngineClient } from "../src/engine_client.js";

const OWNER = "key_tenant_a";
const at = new Date("2026-12-08T10:00:00Z");
const body = { amount: 5000, currency: "INR", method: "upi_collect", reference: "REF-1" };

class FakeEngine {
  refunds: Array<{ paymentId: string; amount: number }> = [];
  mode: "ok" | "timeout" | "reject" = "ok";
  async createPayment(i: { amount: number; idempotencyKey: string }) {
    return { payment_id: "pay_engine_" + i.idempotencyKey, status: "requires_customer_action",
             amount: i.amount, currency: "INR", merchant_id: "mch_tnt_a", modified_at: at.toISOString() };
  }
  refundReads = 0;
  readStatus: string | null = null;
  async readRefund() {
    this.refundReads += 1;
    if (this.readStatus === null) throw new UnknownOutcome("no answer");
    return { refund_id: "re_1", status: this.readStatus, payment_id: "pay_s1" };
  }
  async createRefund(i: { paymentId: string; amount: number }) {
    if (this.mode === "timeout") throw new UnknownOutcome("ETIMEDOUT");
    if (this.mode === "reject") throw new EngineError(400, "refund not allowed");
    this.refunds.push({ paymentId: i.paymentId, amount: i.amount });
    return { refund_id: "re_1", status: "pending", payment_id: i.paymentId };
  }
}

const succeeded = (over: Partial<Payment> = {}): Payment => ({
  tenantId: "tnt_a", id: "pay_s1", status: "SUCCEEDED", amount: 5000, currency: "INR",
  method: "upi_collect", createdAt: at.toISOString(), stateVersion: 1, ...over,
});

beforeEach(() => {
  resetForTests();
  resetMemoryRefunds();
  setClockForTests(() => at);
});

describe("refund eligibility, before the engine is asked", () => {
  it("refuses a payment that is not SUCCEEDED", async () => {
    const engine = new FakeEngine();
    await expect(createRefund({ store: memoryRefundStore, engine: engine as unknown as EngineClient,
      tenantId: "tnt_a", payment: succeeded({ status: "PROCESSING" }) }))
      .rejects.toThrow(RefundNotPermitted);
    expect(engine.refunds).toHaveLength(0);
  });

  it("refuses a second refund for the same payment", async () => {
    const engine = new FakeEngine();
    await createRefund({ store: memoryRefundStore, engine: engine as unknown as EngineClient,
      tenantId: "tnt_a", payment: succeeded() });
    await expect(createRefund({ store: memoryRefundStore, engine: engine as unknown as EngineClient,
      tenantId: "tnt_a", payment: succeeded() })).rejects.toThrow(/already exists/);
    expect(engine.refunds).toHaveLength(1);
  });

  it("refunds the full captured amount", async () => {
    const engine = new FakeEngine();
    const r = await createRefund({ store: memoryRefundStore, engine: engine as unknown as EngineClient,
      tenantId: "tnt_a", payment: succeeded() });
    expect(r.amount).toBe(5000);
    expect(engine.refunds[0]!.amount).toBe(5000);
  });
});

describe("an unanswered refund is ambiguous, never failed and never resubmitted", () => {
  it("marks AMBIGUOUS on a timeout", async () => {
    const engine = new FakeEngine();
    engine.mode = "timeout";
    const r = await createRefund({ store: memoryRefundStore, engine: engine as unknown as EngineClient,
      tenantId: "tnt_a", payment: succeeded() });
    expect(r.status).toBe("AMBIGUOUS");
    expect(r.engineStatus).toBe("unanswered");
  });

  it("marks FAILED only on a definite refusal", async () => {
    const engine = new FakeEngine();
    engine.mode = "reject";
    const r = await createRefund({ store: memoryRefundStore, engine: engine as unknown as EngineClient,
      tenantId: "tnt_a", payment: succeeded() });
    expect(r.status).toBe("FAILED");
    expect(r.engineStatus).toBe("rejected_400");
  });

  it("a pending engine answer stays PENDING rather than being promoted to success", async () => {
    const engine = new FakeEngine();
    const r = await createRefund({ store: memoryRefundStore, engine: engine as unknown as EngineClient,
      tenantId: "tnt_a", payment: succeeded() });
    expect(r.status).toBe("PENDING");
  });
});

describe("refund API", () => {
  async function appWithPermission() {
    const engine = new FakeEngine();
    const app = createApp({
      engine: engine as unknown as EngineClient,
      candidates: [{ provider: "razorpay", priority: 1, capabilities: ["upi_collect", "card"] }],
    });
    const perm = await request(app).post("/v1/permissions").set("X-Api-Key", OWNER).send({
      provider: "razorpay", method: "upi_collect", flow: "one_time", action: "create",
      evidence_kind: "merchant_authorisation", evidence_ref: "MA-TEST", expires_on: "2027-12-01",
    });
    expect(perm.status).toBe(201);
    return { app, engine };
  }

  async function paidPayment(app: ReturnType<typeof createApp>) {
    const created = await request(app).post("/v1/payments").set("X-Api-Key", OWNER)
      .set("Idempotency-Key", "ref-" + Math.random()).send(body);
    const id = created.body.id as string;
    // Engine versions are epoch-ms (modified_at), so the fixture must be too.
    const v1 = Date.parse("2026-12-08T10:00:30Z");
    setReaderForTests(new FixedReader(new Map([[id, { status: "PROCESSING", stateVersion: v1 }]])));
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", OWNER);
    setClockForTests(() => new Date("2026-12-08T10:01:00Z"));
    setReaderForTests(new FixedReader(new Map([[id, { status: "SUCCEEDED", stateVersion: Date.parse("2026-12-08T10:01:30Z") }]])));
    await request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", OWNER);
    return id;
  }

  it("refunds a succeeded payment and reads it back", async () => {
    const { app } = await appWithPermission();
    const paymentId = await paidPayment(app);

    const r = await request(app).post("/v1/refunds").set("X-Api-Key", OWNER).send({ payment_id: paymentId, reason: "customer request" });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe("PENDING");
    expect(r.body.paymentId).toBe(paymentId);

    const read = await request(app).get(`/v1/refunds/${r.body.id}`).set("X-Api-Key", OWNER);
    expect(read.status).toBe(200);
    expect(read.body.id).toBe(r.body.id);
  });

  it("lists refunds for the tenant, newest paging respected", async () => {
    const { app } = await appWithPermission();
    const paymentId = await paidPayment(app);
    const made = await request(app).post("/v1/refunds").set("X-Api-Key", OWNER).send({ payment_id: paymentId });

    const list = await request(app).get("/v1/refunds").set("X-Api-Key", OWNER);
    expect(list.status).toBe(200);
    expect(list.body.total).toBeGreaterThanOrEqual(1);
    expect(list.body.data.some((r: { id: string }) => r.id === made.body.id)).toBe(true);

    const paged = await request(app).get("/v1/refunds?limit=1&offset=0").set("X-Api-Key", OWNER);
    expect(paged.body.data.length).toBe(1);
  });

  it("filters refunds to a single payment", async () => {
    const { app } = await appWithPermission();
    const paymentId = await paidPayment(app);
    const other = await paidPayment(app);
    const mine = await request(app).post("/v1/refunds").set("X-Api-Key", OWNER).send({ payment_id: paymentId });
    await request(app).post("/v1/refunds").set("X-Api-Key", OWNER).send({ payment_id: other });

    const one = await request(app).get(`/v1/refunds?payment_id=${paymentId}`).set("X-Api-Key", OWNER);
    expect(one.status).toBe(200);
    expect(one.body.total).toBe(1);
    expect(one.body.data[0].id).toBe(mine.body.id);

    // A payment with no refunds reports zero for that payment, not the tenant's total.
    const none = await request(app).get("/v1/refunds?payment_id=pay_none").set("X-Api-Key", OWNER);
    expect(none.body.total).toBe(0);
  });

  it("does not leak another tenant's refunds", async () => {
    const { app } = await appWithPermission();
    const paymentId = await paidPayment(app);
    await request(app).post("/v1/refunds").set("X-Api-Key", OWNER).send({ payment_id: paymentId });

    // Tenant B holds a valid key, so this is a scoping test, not an auth test.
    const list = await request(app).get("/v1/refunds").set("X-Api-Key", "key_tenant_b");
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(0);
  });

  it("refuses a refund for a payment that is not succeeded with 409", async () => {
    const { app } = await appWithPermission();
    const created = await request(app).post("/v1/payments").set("X-Api-Key", OWNER)
      .set("Idempotency-Key", "ref-pending").send(body);
    const r = await request(app).post("/v1/refunds").set("X-Api-Key", OWNER).send({ payment_id: created.body.id });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("state_conflict");
  });

  it("another tenant cannot see the refund", async () => {
    const { app } = await appWithPermission();
    const paymentId = await paidPayment(app);
    const r = await request(app).post("/v1/refunds").set("X-Api-Key", OWNER).send({ payment_id: paymentId });
    const foreign = await request(app).get(`/v1/refunds/${r.body.id}`).set("X-Api-Key", "key_tenant_b");
    expect(foreign.status).toBe(404);
  });
});

describe("a refund is resolved by asking the engine, not by waiting", () => {
  it("an ambiguous refund becomes SUCCEEDED when the engine says so", async () => {
    const engine = new FakeEngine();
    engine.mode = "timeout";
    const created = await createRefund({ store: memoryRefundStore, engine: engine as unknown as EngineClient,
      tenantId: "tnt_a", payment: succeeded() });
    expect(created.status).toBe("AMBIGUOUS");

    engine.readStatus = "succeeded";
    const { verifyRefund } = await import("../src/refunds.js");
    const resolved = await verifyRefund(memoryRefundStore, engine as unknown as EngineClient, "tnt_a", created.id);
    expect(resolved?.status).toBe("SUCCEEDED");
    expect(engine.refundReads).toBe(1);
  });

  it("stays AMBIGUOUS when the engine still cannot answer", async () => {
    const engine = new FakeEngine();
    engine.mode = "timeout";
    const created = await createRefund({ store: memoryRefundStore, engine: engine as unknown as EngineClient,
      tenantId: "tnt_a", payment: succeeded({ id: "pay_s2" }) });
    const { verifyRefund } = await import("../src/refunds.js");
    const again = await verifyRefund(memoryRefundStore, engine as unknown as EngineClient, "tnt_a", created.id);
    expect(again?.status).toBe("AMBIGUOUS");
    expect(again?.engineStatus).toBe("unanswered");
  });

  it("does not re-read a settled refund", async () => {
    const engine = new FakeEngine();
    const created = await createRefund({ store: memoryRefundStore, engine: engine as unknown as EngineClient,
      tenantId: "tnt_a", payment: succeeded({ id: "pay_s3" }) });
    created.status = "SUCCEEDED";
    await memoryRefundStore.update("tnt_a", created);
    engine.refundReads = 0;
    const { verifyRefund } = await import("../src/refunds.js");
    await verifyRefund(memoryRefundStore, engine as unknown as EngineClient, "tnt_a", created.id);
    expect(engine.refundReads).toBe(0);
  });
});
