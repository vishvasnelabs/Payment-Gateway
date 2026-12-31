import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { PgPaymentStore } from "../src/store.js";
import { PgUtrSubmissionStore, PgUtrReviewStore } from "../src/utr_store.js";

/**
 * Verification history and manual review.
 *
 * The history must be an assembly of what is recorded — claims, verdicts, queue attempts, audited
 * events — not a separate story that can drift. And a human confirming they saw the money is still
 * evidence: it is recorded with a name and it does not move the payment.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;
const OWNER = "key_history_owner";
const OTHER = "key_history_other";
seedKey(OWNER, "tnt_a", "owner", "history owner");
seedKey(OTHER, "tnt_b", "owner", "history other");

const claims = new PgUtrSubmissionStore();
const reviews = new PgUtrReviewStore();

describeDb("verification history", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_a','A'), ('tnt_b','B')");
    await systemQuery(
      `INSERT INTO payment (merchant_id, id, status, amount, currency, method, state_version, reference, created_at)
       VALUES ('tnt_a','pay_h1','PENDING_VERIFICATION', 10000, 'INR', 'upi_collect', 0, 'REF-H1', now())`);
  });
  afterAll(async () => { await closePool(); });

  const app = () => createApp({ store: new PgPaymentStore(), utrStore: claims, utrReviewStore: reviews });

  it("returns claims, their verdicts, the queue state and only this payment's events", async () => {
    const c = await claims.submit({ tenantId: "tnt_a", paymentId: "pay_h1", utr: "123456789012", submittedBy: "api" });
    await reviews.record({ tenantId: "tnt_a", claimId: c.id, verifier: "manual", verdict: "ambiguous",
      detail: "no automated verifier", reviewedBy: "api" });
    await systemQuery(
      `INSERT INTO verification_pending (merchant_id, payment_id, since, next_attempt_at, attempts)
       VALUES ('tnt_a','pay_h1', now(), now(), 3)`);

    const res = await request(app()).get("/v1/payments/pay_h1/verification-history").set("X-Api-Key", OWNER);
    expect(res.status).toBe(200);
    expect(res.body.claims).toHaveLength(1);
    expect(res.body.claims[0]).toMatchObject({ utr: "123456789012", review: { verdict: "ambiguous" } });
    expect(res.body.attempts).toMatchObject({ attempts: 3, escalated: false });
    expect(res.body.expiresAt).toBeNull();
  });

  it("is empty but honest when nothing has been claimed", async () => {
    const res = await request(app()).get("/v1/payments/pay_h1/verification-history").set("X-Api-Key", OWNER);
    expect(res.body.claims).toEqual([]);
    expect(res.body.attempts).toBeNull();   // no row = nothing owed, not "zero attempts"
    expect(res.body.events).toEqual([]);
  });

  it("does not read another merchant's payment", async () => {
    const res = await request(app()).get("/v1/payments/pay_h1/verification-history").set("X-Api-Key", OTHER);
    expect(res.status).toBe(404);
  });

  it("records a manual review with a name, and leaves the payment alone", async () => {
    const a = app();
    const res = await request(a).post("/v1/payments/pay_h1/review").set("X-Api-Key", OWNER)
      .send({ outcome: "confirmed", note: "credit visible in HDFC statement 14 Dec" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status_unchanged: true, status: "PENDING_VERIFICATION" });

    const history = await request(a).get("/v1/payments/pay_h1/verification-history").set("X-Api-Key", OWNER);
    const entry = (history.body.events as Array<{ action: string; after?: { outcome?: string; note?: string } }>)
      .find((e) => e.action === "payment.manual_review");
    expect(entry?.after?.outcome).toBe("confirmed");
    expect(entry?.after?.note).toMatch(/HDFC/);

    const payment = await request(a).get("/v1/payments/pay_h1").set("X-Api-Key", OWNER);
    expect(payment.body.status).toBe("PENDING_VERIFICATION");
  });

  it("refuses an outcome nobody defined", async () => {
    const res = await request(app()).post("/v1/payments/pay_h1/review").set("X-Api-Key", OWNER)
      .send({ outcome: "probably" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("invalid_outcome");
  });
});
