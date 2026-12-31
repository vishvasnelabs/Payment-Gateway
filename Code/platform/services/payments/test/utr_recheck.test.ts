import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { PgPaymentStore } from "../src/store.js";
import { PgUtrSubmissionStore, PgUtrReviewStore } from "../src/utr_store.js";
import type { UtrVerifier } from "../src/upi_verifiers.js";

/**
 * Asking a verifier on demand.
 *
 * Two things must hold: a refusal is reported as a refusal (not as "they did not pay"), and a bulk pass
 * counts what happened instead of reporting a number that reads like success.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;
const OWNER = "key_recheck_owner";
seedKey(OWNER, "tnt_a", "owner", "recheck owner");

const claims = new PgUtrSubmissionStore();
const reviews = new PgUtrReviewStore();

/** A verifier that answers whatever the test decides — the real adapters need credentials we do not have. */
function stubVerifier(verdict: "verified" | "not_found" | "not_configured" | "unreachable"): UtrVerifier {
  return {
    id: "stub", label: "Stub", automated: true, needs: "nothing", configured: () => verdict !== "not_configured",
    async verify() { return { verdict, detail: `stub said ${verdict}` } as never; },
  };
}

describeDb("UTR recheck", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_a','A')");
    await systemQuery(`INSERT INTO payment (merchant_id, id, status, amount, currency, method, state_version, reference, created_at)
      VALUES ('tnt_a','pay_r1','PENDING_VERIFICATION', 5000, 'INR', 'upi_collect', 0, 'REF-R1', now())`);
  });
  afterAll(async () => { await closePool(); });

  const appWith = (verdict: Parameters<typeof stubVerifier>[0]) => createApp({
    store: new PgPaymentStore(), utrStore: claims, utrReviewStore: reviews, verifiers: [stubVerifier(verdict)],
  });

  it("records the verdict and leaves the payment where it was", async () => {
    const claim = await claims.submit({ tenantId: "tnt_a", paymentId: "pay_r1", utr: "111222333444", submittedBy: "api" });
    const res = await request(appWith("verified")).post(`/v1/upi/utr-claims/${claim.id}/recheck`).set("X-Api-Key", OWNER);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ verdict: "verified", refused: false, status_unchanged: true, payment_status: "PENDING_VERIFICATION" });

    const stored = await reviews.latest("tnt_a", [claim.id]);
    expect(stored.get(claim.id)).toMatchObject({ verdict: "verified" });
  });

  it("calls a missing credential a refusal, not a verdict about the payer", async () => {
    const claim = await claims.submit({ tenantId: "tnt_a", paymentId: "pay_r1", utr: "555666777888", submittedBy: "api" });
    const res = await request(appWith("not_configured")).post(`/v1/upi/utr-claims/${claim.id}/recheck`).set("X-Api-Key", OWNER);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ verdict: "not_configured", refused: true });
    expect(res.body.detail).toMatch(/stub said not_configured/);
  });

  it("rechecks only the claims without a verdict, and counts what happened", async () => {
    const a = await claims.submit({ tenantId: "tnt_a", paymentId: "pay_r1", utr: "123123123123", submittedBy: "api" });
    await claims.submit({ tenantId: "tnt_a", paymentId: "pay_r1", utr: "321321321321", submittedBy: "api" });
    await reviews.record({ tenantId: "tnt_a", claimId: a.id, verifier: "stub", verdict: "not_found",
      detail: "already answered", reviewedBy: "api" });

    const app = appWith("not_found");
    const first = await request(app).post("/v1/upi/utr-claims/recheck-unanswered").set("X-Api-Key", OWNER).send({});
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ asked: 1, not_found: 1, verified: 0 });
    expect(first.body.note).toMatch(/0 of 1 could not be answered/);

    const second = await request(app).post("/v1/upi/utr-claims/recheck-unanswered").set("X-Api-Key", OWNER).send({});
    expect(second.body).toMatchObject({ asked: 0 });
    expect(second.body.note).toMatch(/already has a verdict/);
  });

  it("says how many could not be answered at all", async () => {
    await claims.submit({ tenantId: "tnt_a", paymentId: "pay_r1", utr: "999888777666", submittedBy: "api" });
    await claims.submit({ tenantId: "tnt_a", paymentId: "pay_r1", utr: "999888777667", submittedBy: "api" });
    const res = await request(appWith("unreachable")).post("/v1/upi/utr-claims/recheck-unanswered").set("X-Api-Key", OWNER).send({});
    expect(res.body).toMatchObject({ asked: 2, unreachable: 2, verified: 0 });
    expect(res.body.note).toMatch(/2 of 2 could not be answered/);
  });

  it("refuses a verifier nobody has", async () => {
    const claim = await claims.submit({ tenantId: "tnt_a", paymentId: "pay_r1", utr: "444555666777", submittedBy: "api" });
    const res = await request(appWith("verified")).post(`/v1/upi/utr-claims/${claim.id}/recheck`)
      .set("X-Api-Key", OWNER).send({ verifier: "ghost" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("unknown_verifier");
  });
});
