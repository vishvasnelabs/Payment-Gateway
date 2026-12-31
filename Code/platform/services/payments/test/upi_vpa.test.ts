import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { merchantRepo } from "../src/repo.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";

/**
 * UPI VPAs and their evidence.
 *
 * The rule the product turns on: a VPA is only presentable once the merchant can show it is
 * theirs. These tests are mostly about the refusals — no evidence, revoked, someone else's,
 * and an amount that is not an amount.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

const OWNER = "key_vpa_owner";
const VIEWER = "key_vpa_viewer";
const OTHER = "key_vpa_other";

seedKey(OWNER, "tnt_a", "owner", "vpa owner");
seedKey(VIEWER, "tnt_a", "viewer", "vpa viewer");
seedKey(OTHER, "tnt_b", "owner", "vpa other");

const good = {
  vpa: "nelabs.store@okhdfcbank",
  label: "Store collections",
  holder_name: "Nelabs Retail",
  evidence_kind: "provider_letter",
  evidence_ref: "LETTER-2026-014",
};

describeDb("UPI VPAs", () => {
  const app = createApp({});

  beforeAll(async () => { poolFor(url!); await migrate(); });
  afterAll(async () => { await closePool(); });
  beforeEach(async () => {
    await truncateAll();
    await merchantRepo.upsert("tnt_a", "Tenant A");
    await merchantRepo.upsert("tnt_b", "Tenant B");
  });

  const register = (over: Record<string, unknown> = {}, key = OWNER) =>
    request(app).post("/v1/upi/vpas").set("X-Api-Key", key).send({ ...good, ...over });

  it("registers a VPA with its evidence", async () => {
    const res = await register();
    expect(res.status).toBe(201);
    expect(res.body.vpa).toBe("nelabs.store@okhdfcbank");
    expect(res.body.status).toBe("active");
    expect(res.body.evidenceRef).toBe("LETTER-2026-014");
  });

  it("refuses a VPA without a usable evidence reference", async () => {
    const none = await register({ evidence_ref: "" });
    expect(none.status).toBe(422);
    expect(none.body.code).toBe("evidence_required");

    const kind = await register({ evidence_kind: "verbal_ok" });
    expect(kind.body.code).toBe("invalid_evidence_kind");
  });

  it("refuses a VPA that is not shaped like one", async () => {
    for (const vpa of ["not-a-vpa", "a@b", "bad vpa@bank", "@bank"]) {
      const res = await register({ vpa });
      expect(res.status, vpa).toBe(422);
      expect(res.body.code).toBe("invalid_vpa");
    }
  });

  it("refuses a duplicate, case-insensitively", async () => {
    expect((await register()).status).toBe(201);
    const again = await register({ vpa: "Nelabs.Store@OKHDFCBANK".toLowerCase() });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("vpa_exists");
  });

  it("builds a payment request only because the evidence is on file", async () => {
    const created = await register();
    const res = await request(app).post(`/v1/upi/vpas/${created.body.id}/payment-uri`)
      .set("X-Api-Key", OWNER).send({ amount: 49900, reference: "Order 1042" });
    expect(res.status).toBe(200);
    expect(res.body.uri).toContain("upi://pay?");
    expect(res.body.uri).toContain("pa=nelabs.store%40okhdfcbank");
    expect(res.body.uri).toContain("am=499.00");
    expect(res.body.uri).toContain("cu=INR");
    expect(res.body.note).toMatch(/provider-authorised channel/i);
  });

  it("refuses a payment request when the evidence is missing on an existing row", async () => {
    const created = await register();
    // A row can lose its evidence through an import or a manual fix; the gate must hold anyway.
    await systemQuery("UPDATE upi_vpa SET evidence_ref = '' WHERE id = $1", [created.body.id]);
    const res = await request(app).post(`/v1/upi/vpas/${created.body.id}/payment-uri`)
      .set("X-Api-Key", OWNER).send({ amount: 1000 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("no_evidence");
  });

  it("refuses an amount that is not a positive integer", async () => {
    const created = await register();
    for (const amount of [0, -5, 12.5, "100", null]) {
      const res = await request(app).post(`/v1/upi/vpas/${created.body.id}/payment-uri`)
        .set("X-Api-Key", OWNER).send({ amount });
      expect(res.status, String(amount)).toBe(422);
      expect(res.body.code).toBe("invalid_amount");
    }
  });

  it("stops presenting a revoked VPA, and keeps the record", async () => {
    const created = await register();
    const revoked = await request(app).delete(`/v1/upi/vpas/${created.body.id}`).set("X-Api-Key", OWNER);
    expect(revoked.status).toBe(200);
    expect(revoked.body.status).toBe("revoked");

    const uri = await request(app).post(`/v1/upi/vpas/${created.body.id}/payment-uri`)
      .set("X-Api-Key", OWNER).send({ amount: 1000 });
    expect(uri.status).toBe(409);
    expect(uri.body.code).toBe("vpa_revoked");

    const list = await request(app).get("/v1/upi/vpas").set("X-Api-Key", OWNER);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].revokedAt).toBeTruthy();
  });

  it("keeps one merchant's VPA out of another's reach", async () => {
    const mine = await register();
    const theirs = await request(app).get("/v1/upi/vpas").set("X-Api-Key", OTHER);
    expect(theirs.body.data).toEqual([]);

    const steal = await request(app).post(`/v1/upi/vpas/${mine.body.id}/payment-uri`)
      .set("X-Api-Key", OTHER).send({ amount: 1000 });
    expect(steal.status).toBe(404);
  });

  it("lets a viewer read but not register or revoke", async () => {
    const created = await register();
    expect((await request(app).get("/v1/upi/vpas").set("X-Api-Key", VIEWER)).status).toBe(200);
    expect((await register({ vpa: "second@okicici" }, VIEWER)).status).toBe(403);
    expect((await request(app).delete(`/v1/upi/vpas/${created.body.id}`).set("X-Api-Key", VIEWER)).status).toBe(403);
  });

  it("records registration, issuance and revocation in the audit trail", async () => {
    const created = await register();
    await request(app).post(`/v1/upi/vpas/${created.body.id}/payment-uri`).set("X-Api-Key", OWNER).send({ amount: 2500 });
    await request(app).delete(`/v1/upi/vpas/${created.body.id}`).set("X-Api-Key", OWNER);

    const audit = await request(app).get("/v1/audit").set("X-Api-Key", OWNER);
    const actions = audit.body.data.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["upi.vpa_registered", "upi.payment_uri_issued", "upi.vpa_revoked"]));
    const reg = audit.body.data.find((e: { action: string }) => e.action === "upi.vpa_registered");
    expect(reg.after.evidence_kind).toBe("provider_letter");
  });
});
