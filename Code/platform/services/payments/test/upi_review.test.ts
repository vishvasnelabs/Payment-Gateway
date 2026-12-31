import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { PgUtrSubmissionStore, PgUtrReviewStore } from "../src/utr_store.js";
import { PgPaymentStore } from "../src/store.js";
import type { UtrVerifier, Verdict } from "../src/upi_verifiers.js";

/**
 * Asking a verifier about a claim.
 *
 * The claim and the verdict are separate rows, the payment is not touched, and the four refusals
 * (no verifier named, not configured, provider silent, provider says no) stay distinguishable — that
 * distinction is the whole reason a queue can be emptied without guessing.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

const OWNER = "key_review_owner";
const OTHER = "key_review_other";
seedKey(OWNER, "tnt_a", "owner", "review owner");
seedKey(OTHER, "tnt_b", "owner", "review other");

const claims = new PgUtrSubmissionStore();
const reviews = new PgUtrReviewStore();

function fake(id: string, verdict: Verdict): UtrVerifier {
  return {
    id, label: id, automated: true, needs: "nothing",
    configured: () => verdict !== "not_configured",
    verify: async () => ({ verdict, verifier: id, detail: `fake ${verdict}` }),
  };
}

describeDb("reviewing a claim", () => {
  beforeAll(async () => {
    poolFor(url!);
    await migrate();
  });

  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_a','A'), ('tnt_b','B')");
    await systemQuery(
      `INSERT INTO payment (merchant_id, id, status, amount, currency, method, state_version, reference, created_at)
       VALUES ('tnt_a','pay_r1','PENDING_VERIFICATION', 10000, 'INR', 'upi_collect', 0, 'REF-1', now())`);
  });

  afterAll(async () => { await closePool(); });

  // The payment lives in Postgres, so the app must read it from there — the default store is memory.
const appWith = (verifiers: UtrVerifier[]) => createApp({ store: new PgPaymentStore(), verifiers, utrReviewStore: reviews, utrStore: claims });

  it("records the verdict, leaves the payment alone, and audits it", async () => {
    const c = await claims.submit({ tenantId: "tnt_a", paymentId: "pay_r1", utr: "123456789012", submittedBy: "api" });
    const app = appWith([fake("paytm_business", "verified"), fake("manual", "ambiguous")]);

    const res = await request(app).post(`/v1/upi/utr-claims/${c.id}/review`).set("X-Api-Key", OWNER)
      .send({ verifier: "paytm_business" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ verdict: "verified", verifier: "paytm_business", status_unchanged: true });
    expect(res.body.payment_status).toBe("PENDING_VERIFICATION");

    const stored = await reviews.latest("tnt_a", [c.id]);
    expect(stored.get(c.id)?.verdict).toBe("verified");

    const audit = await request(app).get("/v1/audit").set("X-Api-Key", OWNER);
    const entry = (audit.body as { data: Array<{ action: string; after?: { verdict?: string } }> }).data.at(-1);
    expect(entry?.action).toBe("utr.reviewed");
    expect(entry?.after?.verdict).toBe("verified");
  });

  it("keeps 'not configured' and 'provider said no' apart", async () => {
    const c = await claims.submit({ tenantId: "tnt_a", paymentId: "pay_r1", utr: "123456789012", submittedBy: "api" });
    const app = appWith([fake("paytm_business", "not_configured"), fake("paytm_pg", "not_found")]);

    const notConfigured = await request(app).post(`/v1/upi/utr-claims/${c.id}/review`).set("X-Api-Key", OWNER)
      .send({ verifier: "paytm_business" });
    expect(notConfigured.body.verdict).toBe("not_configured");

    const notFound = await request(app).post(`/v1/upi/utr-claims/${c.id}/review`).set("X-Api-Key", OWNER)
      .send({ verifier: "paytm_pg" });
    expect(notFound.body.verdict).toBe("not_found");
  });

  it("refuses an unknown verifier and another merchant's claim", async () => {
    const c = await claims.submit({ tenantId: "tnt_a", paymentId: "pay_r1", utr: "123456789012", submittedBy: "api" });
    const app = appWith([fake("manual", "ambiguous")]);

    const unknown = await request(app).post(`/v1/upi/utr-claims/${c.id}/review`).set("X-Api-Key", OWNER)
      .send({ verifier: "not_a_verifier" });
    expect(unknown.status).toBe(422);
    expect(unknown.body.code).toBe("unknown_verifier");

    const foreign = await request(app).post(`/v1/upi/utr-claims/${c.id}/review`).set("X-Api-Key", OTHER).send({});
    expect(foreign.status).toBe(404);
  });

  it("shows the newest verdict on the queue", async () => {
    const c = await claims.submit({ tenantId: "tnt_a", paymentId: "pay_r1", utr: "123456789012", submittedBy: "api" });
    const app = appWith([fake("paytm_pg", "unreachable")]);
    await request(app).post(`/v1/upi/utr-claims/${c.id}/review`).set("X-Api-Key", OWNER).send({ verifier: "paytm_pg" });

    const list = await request(app).get("/v1/upi/utr-claims").set("X-Api-Key", OWNER);
    const row = (list.body.data as Array<{ id: string; review: { verdict: string } | null }>).find((r) => r.id === c.id);
    expect(row?.review?.verdict).toBe("unreachable");
  });
});
