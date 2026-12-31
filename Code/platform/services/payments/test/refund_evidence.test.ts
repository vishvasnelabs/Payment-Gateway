import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll } from "../src/db.js";
import { merchantRepo, paymentRepo } from "../src/repo.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

const OWNER = "key_refund_evidence_owner";
const VIEWER = "key_refund_evidence_viewer";
const OPERATOR = "key_refund_evidence_operator";
seedKey(OWNER, "tnt_ref", "owner", "refund owner");
seedKey(VIEWER, "tnt_ref", "viewer", "refund viewer");
seedKey(OPERATOR, "tnt_ref", "operator", "refund operator");

const app = createApp();

async function payment(id: string, over: Record<string, unknown> = {}) {
  await paymentRepo.insert({
    tenantId: "tnt_ref", id, status: "SUCCEEDED", amount: 10000, currency: "INR",
    method: "upi_collect", provider: "upi_vpa", reference: `ref-${id}`,
    createdAt: "2026-12-24T10:00:00.000Z", stateVersion: 1, ...over,
  } as never);
}

describeDb("own-UPI refund evidence trail", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  afterAll(async () => { await closePool(); });
  beforeEach(async () => {
    await truncateAll();
    await merchantRepo.upsert("tnt_ref", "Refund Evidence Merchant");
  });

  it("records partial external refund evidence without changing payment status", async () => {
    await payment("pay_refund_ok");
    const first = await request(app).post("/v1/upi/payments/pay_refund_ok/refund-evidence")
      .set("X-Api-Key", OWNER)
      .send({ amount: 4000, refund_ref: "REF00000001", evidence_kind: "bank_statement", note: "Refunded through bank app; statement shows transfer" });
    expect(first.status).toBe(201);
    expect(first.body.evidence).toMatchObject({
      paymentId: "pay_refund_ok", amount: 4000, refundRef: "REF00000001",
      evidenceKind: "bank_statement", status: "refunded_externally_recorded",
      payment_status_unchanged: true,
    });
    expect(typeof first.body.evidence.recordedBy).toBe("string");
    expect(first.body.evidence.recordedBy.length).toBeGreaterThan(0);
    expect(first.body.note).toMatch(/did not move money/i);

    const list = await request(app).get("/v1/upi/payments/pay_refund_ok/refund-evidence").set("X-Api-Key", OWNER);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.recorded_amount).toBe(4000);
    expect(list.body.refundable_amount).toBe(6000);

    const second = await request(app).post("/v1/upi/payments/pay_refund_ok/refund-evidence")
      .set("X-Api-Key", OWNER)
      .send({ amount: 6000, refund_ref: "REF00000002", evidence_kind: "upi_app_reference", note: "Second refund from UPI app reference" });
    expect(second.status).toBe(201);

    const over = await request(app).post("/v1/upi/payments/pay_refund_ok/refund-evidence")
      .set("X-Api-Key", OWNER)
      .send({ amount: 1, refund_ref: "REF00000003", evidence_kind: "merchant_record", note: "This one exceeds the payment" });
    expect(over.status).toBe(422);
    expect(over.body.code).toBe("refund_exceeds_refundable");

    // Payment status is untouched by the evidence trail.
    expect((await paymentRepo.findById("tnt_ref", "pay_refund_ok"))!.status).toBe("SUCCEEDED");
  });

  it("rejects duplicate references, non-own-UPI payments and pending own-UPI payments", async () => {
    await payment("pay_ref_dup");
    await payment("pay_ref_other", { provider: "razorpay", method: "card" });
    await payment("pay_ref_pending", { status: "PENDING_VERIFICATION" });

    const ok = await request(app).post("/v1/upi/payments/pay_ref_dup/refund-evidence").set("X-Api-Key", OWNER)
      .send({ amount: 1000, refund_ref: "REFDUP00001", evidence_kind: "merchant_record", note: "Recorded first refund reference" });
    expect(ok.status).toBe(201);
    const dup = await request(app).post("/v1/upi/payments/pay_ref_dup/refund-evidence").set("X-Api-Key", OWNER)
      .send({ amount: 1000, refund_ref: "REFDUP00001", evidence_kind: "merchant_record", note: "Trying the same refund reference again" });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe("duplicate_refund_ref");

    const other = await request(app).post("/v1/upi/payments/pay_ref_other/refund-evidence").set("X-Api-Key", OWNER)
      .send({ amount: 1000, refund_ref: "REFOTHER001", evidence_kind: "merchant_record", note: "Provider refund must use provider path" });
    expect(other.status).toBe(422);
    expect(other.body.code).toBe("not_own_upi");

    const pending = await request(app).post("/v1/upi/payments/pay_ref_pending/refund-evidence").set("X-Api-Key", OWNER)
      .send({ amount: 1000, refund_ref: "REFPEND0001", evidence_kind: "merchant_record", note: "Payment is not verified as succeeded yet" });
    expect(pending.status).toBe(409);
    expect(pending.body.code).toBe("payment_not_succeeded");
  });

  it("requires owner confirmation for high-value refund evidence (₹10,000 or more)", async () => {
    await payment("pay_refund_high", { amount: 1_000_000 });
    const operator = await request(app).post("/v1/upi/payments/pay_refund_high/refund-evidence").set("X-Api-Key", OPERATOR)
      .send({ amount: 1_000_000, refund_ref: "REFHIGH00001", evidence_kind: "bank_statement", note: "High value refund recorded by operator" });
    expect(operator.status).toBe(403);
    expect(operator.body.code).toBe("owner_confirmation_required");

    const noPhrase = await request(app).post("/v1/upi/payments/pay_refund_high/refund-evidence").set("X-Api-Key", OWNER)
      .send({ amount: 1_000_000, refund_ref: "REFHIGH00002", evidence_kind: "bank_statement", note: "High value refund without owner phrase" });
    expect(noPhrase.status).toBe(422);
    expect(noPhrase.body.code).toBe("owner_confirmation_required");

    const ownerConfirmed = await request(app).post("/v1/upi/payments/pay_refund_high/refund-evidence").set("X-Api-Key", OWNER)
      .send({ amount: 1_000_000, refund_ref: "REFHIGH00003", evidence_kind: "bank_statement",
        note: "Owner confirmed high value external refund", owner_confirmation: "RECORD EXTERNAL REFUND" });
    expect(ownerConfirmed.status).toBe(201);
    expect((await paymentRepo.findById("tnt_ref", "pay_refund_high"))!.status).toBe("SUCCEEDED");
  });

  it("requires refund permission and validates evidence fields", async () => {
    await payment("pay_ref_perm");
    const viewer = await request(app).post("/v1/upi/payments/pay_ref_perm/refund-evidence").set("X-Api-Key", VIEWER)
      .send({ amount: 1000, refund_ref: "REFVIEWER01", evidence_kind: "merchant_record", note: "Viewer must not record refund evidence" });
    expect(viewer.status).toBe(403);

    const short = await request(app).post("/v1/upi/payments/pay_ref_perm/refund-evidence").set("X-Api-Key", OWNER)
      .send({ amount: 1000, refund_ref: "REFNOTE0001", evidence_kind: "merchant_record", note: "short" });
    expect(short.status).toBe(422);
    expect(short.body.code).toBe("evidence_note_required");

    const badKind = await request(app).post("/v1/upi/payments/pay_ref_perm/refund-evidence").set("X-Api-Key", OWNER)
      .send({ amount: 1000, refund_ref: "REFKIND0001", evidence_kind: "made_up", note: "Evidence kind must be from the allow-list" });
    expect(badKind.status).toBe(422);
    expect(badKind.body.code).toBe("invalid_evidence_kind");
  });
});
