import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { PgUtrSubmissionStore } from "../src/utr_store.js";

/**
 * The review queue, and what can answer it.
 *
 * Two claims carry the whole design: the queue shows only this merchant's claims and never resolves
 * one (a claim is evidence), and the verifier list reports what is *configured*, not what the code
 * could do — "four verifiers" when none has credentials is the kind of screen that makes a support
 * call wrong.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

const OWNER = "key_claims_owner";
const VIEWER = "key_claims_viewer";
const OTHER = "key_claims_other";

seedKey(OWNER, "tnt_a", "owner", "claims owner");
seedKey(VIEWER, "tnt_a", "viewer", "claims viewer");
seedKey(OTHER, "tnt_b", "owner", "claims other");

const store = new PgUtrSubmissionStore();

describeDb("UTR claims", () => {
  beforeAll(async () => {
    poolFor(url!);
    await migrate();
  });

  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_a','A'), ('tnt_b','B')");
    await systemQuery(
      `INSERT INTO payment (merchant_id, id, status, amount, currency, method, state_version, created_at)
       VALUES ('tnt_a','pay_a1','PENDING_VERIFICATION', 10000, 'INR', 'upi_collect', 0, now()),
              ('tnt_a','pay_a2','SUCCEEDED', 50000, 'INR', 'upi_collect', 0, now()),
              ('tnt_b','pay_b1','PENDING_VERIFICATION', 7000, 'INR', 'upi_collect', 0, now())`,
    );
  });

  afterAll(async () => { await closePool(); });

  it("lists this merchant's claims, newest first, with attempts and status", async () => {
    await store.submit({ tenantId: "tnt_a", paymentId: "pay_a1", utr: "111111111111", submittedBy: "api" });
    await store.submit({ tenantId: "tnt_a", paymentId: "pay_a1", utr: "222222222222", submittedBy: "api" });
    await store.submit({ tenantId: "tnt_a", paymentId: "pay_a2", utr: "333333333333", submittedBy: "api" });

    const res = await request(createApp({})).get("/v1/upi/utr-claims").set("X-Api-Key", VIEWER);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(3);
    expect(res.body.totals).toMatchObject({ claims: 3, payments: 2, open: 2 });

    const a1 = (res.body.data as Array<{ payment_id: string; attempts: number; payment_status: string }>)
      .filter((c) => c.payment_id === "pay_a1");
    expect(a1).toHaveLength(2);
    expect(a1.every((c) => c.attempts === 2)).toBe(true);
    expect(a1[0]!.payment_status).toBe("PENDING_VERIFICATION");
  });

  it("never shows another merchant's claims", async () => {
    await store.submit({ tenantId: "tnt_b", paymentId: "pay_b1", utr: "999999999999", submittedBy: "api" });
    const mine = await request(createApp({})).get("/v1/upi/utr-claims").set("X-Api-Key", OWNER);
    expect(mine.status).toBe(200);
    expect(mine.body.data).toHaveLength(0);
    expect(mine.body.totals.claims).toBe(0);
  });

  it("surfaces a reference reused on more than one payment", async () => {
    await store.submit({ tenantId: "tnt_a", paymentId: "pay_a1", utr: "444444444444", submittedBy: "api" });
    await store.submit({ tenantId: "tnt_a", paymentId: "pay_a2", utr: "444444444444", submittedBy: "api" });

    const res = await request(createApp({})).get("/v1/upi/utr-claims").set("X-Api-Key", OWNER);
    const rows = res.body.data as Array<{ payment_id: string; reused_on: string[] }>;
    const onA1 = rows.find((r) => r.payment_id === "pay_a1")!;
    expect(onA1.reused_on).toEqual(["pay_a2"]);
  });

  it("bounds the page", async () => {
    for (let i = 1; i <= 3; i += 1) {
      await store.submit({ tenantId: "tnt_a", paymentId: "pay_a1", utr: String(500000000000 + i), submittedBy: "api" });
    }
    const res = await request(createApp({})).get("/v1/upi/utr-claims?limit=2").set("X-Api-Key", OWNER);
    expect(res.body.data).toHaveLength(2);
  });
});

describe("verifier readiness", () => {
  it("reports automated verifiers as not configured when no credentials are present", async () => {
    const saved = { ...process.env };
    for (const k of ["PAYTM_BUSINESS_CLIENT_ID", "PAYTM_BUSINESS_CLIENT_SECRET", "PAYTM_PG_MID",
                     "PAYTM_PG_KEY", "PHONEPE_MERCHANT_ID", "PHONEPE_SALT_KEY", "PHONEPE_SALT_INDEX"]) {
      delete process.env[k];
    }
    const res = await request(createApp({})).get("/v1/upi/verifiers").set("X-Api-Key", OWNER);
    process.env = saved;

    expect(res.status).toBe(200);
    const data = res.body.data as Array<{ id: string; automated: boolean; configured: boolean }>;
    expect(data.find((v) => v.id === "manual")).toMatchObject({ automated: false, configured: true });
    for (const v of data.filter((d) => d.automated)) expect(v.configured).toBe(false);
    expect(res.body.automated_configured).toBe(0);
    expect(res.body.note).toMatch(/claims stay open/i);
  });

  it("marks a verifier configured only when its credentials exist", async () => {
    const saved = { ...process.env };
    process.env.PAYTM_PG_MID = "mid_123";
    process.env.PAYTM_PG_KEY = "key_123";
    const res = await request(createApp({})).get("/v1/upi/verifiers").set("X-Api-Key", OWNER);
    process.env = saved;

    const paytmPg = (res.body.data as Array<{ id: string; configured: boolean }>).find((v) => v.id === "paytm_pg");
    expect(paytmPg?.configured).toBe(true);
    expect(res.body.automated_configured).toBe(1);
  });
});
