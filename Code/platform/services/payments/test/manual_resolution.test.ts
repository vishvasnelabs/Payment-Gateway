import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import crypto from "node:crypto";
import { createApp } from "../src/app.js";
import { MemoryUtrSubmissionStore } from "../src/utr_store.js";
import { MemoryManualResolutionStore } from "../src/manual_resolution.js";
import { memoryUpiSettings } from "../src/upi_settings.js";
import { reset } from "../src/payments.js";
import { seedKey } from "../src/auth.js";

/**
 * Manual resolution is an explicit, permissioned human record — not automatic verification.
 * These tests pin the gates: Owner-only permission, typed confirmation, reason/evidence,
 * state-machine transition, idempotency, and that rejecting a UTR never moves status.
 */

const OWNER = "key_manual_owner";
const OPERATOR = "key_manual_operator";
const VIEWER = "key_manual_viewer";
seedKey(OWNER, "tnt_manual", "owner", "manual owner");
seedKey(OPERATOR, "tnt_manual", "operator", "manual operator");
seedKey(VIEWER, "tnt_manual", "viewer", "manual viewer");

const future = () => Math.floor((Date.now() + 3600_000) / 1000);
function sign(paymentId: string, secret: string) {
  const payload = Buffer.from(JSON.stringify({ v: 1, env: "live", paymentId, expiresAt: future(), kind: "upi" })).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

let utrStore: MemoryUtrSubmissionStore;
let resolutionStore: MemoryManualResolutionStore;

beforeEach(() => {
  reset();
  utrStore = new MemoryUtrSubmissionStore();
  resolutionStore = new MemoryManualResolutionStore();
});

const appWith = (secret = "pay-secret-test") => createApp({
  utrStore, manualResolutions: resolutionStore, upiSettings: memoryUpiSettings, payPageSecret: secret,
});

async function createPayment(app: ReturnType<typeof createApp>, amount = 49900) {
  const key = "idem_" + Math.random().toString(36).slice(2);
  const res = await request(app).post("/v1/payments").set("X-Api-Key", OWNER).set("Idempotency-Key", key)
    .send({ amount, currency: "INR", method: "upi_collect", reference: "INV-1" });
  expect(res.status).toBe(201);
  return res.body as { id: string; status: string; stateVersion: number };
}

describe("manual payment resolution", () => {
  it("requires Owner override permission; operator and viewer are refused", async () => {
    const app = appWith();
    const p = await createPayment(app);
    const body = { action: "mark_paid", reason: "Checked bank statement", evidence_kind: "bank_statement",
      evidence_ref: "HDFC row 12", confirmation: "MARK PAID" };
    const op = await request(app).post(`/v1/payments/${p.id}/manual-resolution`).set("X-Api-Key", OPERATOR).send(body);
    expect(op.status).toBe(403);
    const viewer = await request(app).post(`/v1/payments/${p.id}/manual-resolution`).set("X-Api-Key", VIEWER).send(body);
    expect(viewer.status).toBe(403);
  });

  it("requires typed confirmation, reason and evidence before moving status", async () => {
    const app = appWith();
    const p = await createPayment(app);
    const base = { action: "mark_paid", reason: "Checked statement", evidence_kind: "bank_statement",
      evidence_ref: "HDFC row 12", confirmation: "MARK PAID" };
    const wrongConfirm = await request(app).post(`/v1/payments/${p.id}/manual-resolution`).set("X-Api-Key", OWNER)
      .send({ ...base, confirmation: "yes" });
    expect(wrongConfirm.status).toBe(422);
    expect(wrongConfirm.body.code).toBe("confirmation_required");
    const noReason = await request(app).post(`/v1/payments/${p.id}/manual-resolution`).set("X-Api-Key", OWNER)
      .send({ ...base, reason: "" });
    expect(noReason.status).toBe(422);
    expect(noReason.body.code).toBe("reason_required");
    const noEvidence = await request(app).post(`/v1/payments/${p.id}/manual-resolution`).set("X-Api-Key", OWNER)
      .send({ ...base, evidence_ref: "" });
    expect(noEvidence.status).toBe(422);
    expect(noEvidence.body.code).toBe("evidence_required");
    const before = await request(app).get(`/v1/payments/${p.id}`).set("X-Api-Key", OWNER);
    expect(before.body.status).toBe("CREATED");
  });

  it("moves CREATED to SUCCEEDED through the state machine, records audit, and is idempotent", async () => {
    const app = appWith();
    const p = await createPayment(app);
    const body = { action: "mark_paid", reason: "Checked bank statement credit", evidence_kind: "bank_statement",
      evidence_ref: "HDFC row 12", confirmation: "MARK PAID" };
    const first = await request(app).post(`/v1/payments/${p.id}/manual-resolution`).set("X-Api-Key", OWNER)
      .set("Idempotency-Key", "manual-key-1").send(body);
    expect(first.status).toBe(201);
    expect(first.body.status).toBe("SUCCEEDED");
    expect(first.body.label).toBe("Manually marked paid");
    expect(first.body.automatic).toBe(false);
    expect(first.body.resolution.outcome).toBe("paid");
    expect(first.body.resolution.actorRole).toBe("owner");

    const replay = await request(app).post(`/v1/payments/${p.id}/manual-resolution`).set("X-Api-Key", OWNER)
      .set("Idempotency-Key", "manual-key-1").send(body);
    expect(replay.status).toBe(200);
    expect(replay.body.replayed).toBe(true);
    expect(replay.body.status).toBe("SUCCEEDED");

    const again = await request(app).post(`/v1/payments/${p.id}/manual-resolution`).set("X-Api-Key", OWNER)
      .set("Idempotency-Key", "manual-key-2").send(body);
    expect(again.status).toBe(409);

    const audit = await request(app).get("/v1/audit").set("X-Api-Key", OWNER);
    expect(audit.body.data.some((e: { action: string }) => e.action === "payment.manual_resolution")).toBe(true);
    const stored = await resolutionStore.forPayment("tnt_manual", p.id);
    expect(stored).toHaveLength(1);
    expect(stored[0]!.reason).toContain("bank statement");
  });

  it("approves a UTR claim only for Owner and records the claim id", async () => {
    const app = appWith();
    const p = await createPayment(app);
    const submitted = await request(app).post(`/v1/payments/${p.id}/utr`).set("X-Api-Key", OWNER)
      .send({ utr: "401234567890" });
    expect(submitted.status).toBe(202);
    const claim = (await utrStore.forPayment("tnt_manual", p.id))[0]!;
    const body = { action: "approve_utr", claim_id: claim.id, reason: "Bank statement confirms credit",
      evidence_kind: "bank_statement", evidence_ref: "HDFC row 18", confirmation: "APPROVE UTR" };
    const res = await request(app).post(`/v1/payments/${p.id}/manual-resolution`).set("X-Api-Key", OWNER).send(body);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("SUCCEEDED");
    expect(res.body.resolution.claimId).toBe(claim.id);
    expect(res.body.resolution.action).toBe("approve_utr");
  });

  it("rejects a UTR claim without changing payment status", async () => {
    const app = appWith();
    const p = await createPayment(app);
    await request(app).post(`/v1/payments/${p.id}/utr`).set("X-Api-Key", OWNER).send({ utr: "401234567891" });
    const claim = (await utrStore.forPayment("tnt_manual", p.id))[0]!;
    const res = await request(app).post(`/v1/payments/${p.id}/manual-resolution`).set("X-Api-Key", OWNER)
      .send({ action: "reject_utr", claim_id: claim.id, reason: "No matching bank credit",
        evidence_kind: "bank_statement", evidence_ref: "HDFC statement searched", confirmation: "REJECT UTR" });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("CREATED");
    expect(res.body.status_unchanged).toBe(true);
    expect(res.body.resolution.outcome).toBe("rejected");
  });

  it("has a public signed-token page path that records a claim only, never marks paid", async () => {
    const app = appWith("secret-xyz");
    const p = await createPayment(app);
    const token = sign(p.id, "secret-xyz");
    const inspect = await request(app).post("/v1/public/pay-page/inspect").send({ token });
    expect(inspect.status).toBe(200);
    expect(inspect.body.status).toBe("CREATED");
    expect(inspect.body.awaiting_verification).toBe(true);

    const bad = await request(app).post("/v1/public/pay-page/utr").send({ token: token.slice(0, -2) + "zz", utr: "123456789012" });
    expect(bad.status).toBe(404);

    const ok = await request(app).post("/v1/public/pay-page/utr").send({ token, utr: "123456789012" });
    expect(ok.status).toBe(202);
    expect(ok.body.received).toBe(true);
    expect(ok.body.status_unchanged).toBe(true);
    const after = await request(app).get(`/v1/payments/${p.id}`).set("X-Api-Key", OWNER);
    expect(after.body.status).toBe("CREATED");
    const claims = await utrStore.forPayment("tnt_manual", p.id);
    expect(claims).toHaveLength(1);
    expect(claims[0]!.submittedBy).toBe("customer_page");

    const dup = await request(app).post("/v1/public/pay-page/utr").send({ token, utr: "123456789012" });
    expect(dup.status).toBe(202);
    expect(dup.body.outcome).toBe("duplicate");
    expect(await utrStore.forPayment("tnt_manual", p.id)).toHaveLength(1);
  });
});
