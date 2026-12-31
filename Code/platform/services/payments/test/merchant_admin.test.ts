import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp, getUserStoreForTests } from "../src/app.js";
import { seedKey, hashKey } from "../src/auth.js";
import { apiKeyRepo } from "../src/repo.js";

/**
 * Managing merchant accounts.
 *
 * Suspension is the interesting half: a merchant marked suspended whose key still works is not
 * suspended, it is decorated. These tests hold a key in the database and watch it stop resolving.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;
const OPERATOR = "key_platform_operator";
const MERCHANT_KEY = "key_merchant_a";
seedKey(OPERATOR, "platform", "platform_admin", "operator");

describeDb("merchant administration", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_platform','Platform')");
  });
  afterAll(async () => { await closePool(); });

  const app = () => createApp();

  it("creates a merchant and lists it with its key and payment counts", async () => {
    const created = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", OPERATOR)
      .send({ name: "Acme Retail" });
    expect(created.status).toBe(201);
    expect(created.body.id).toMatch(/^tnt_/);

    const list = await request(app()).get("/v1/admin/merchants").set("X-Api-Key", OPERATOR);
    expect(list.status).toBe(200);
    const row = (list.body.data as Array<{ id: string; name: string; activeKeys: number }>)
      .find((m) => m.id === created.body.id)!;
    expect(row).toMatchObject({ name: "Acme Retail", activeKeys: 0 });
  });

  it("refuses a merchant key the operator permission", async () => {
    const created = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", OPERATOR).send({ name: "Acme" });
    await apiKeyRepo.upsert(created.body.id, "key_merchant_a_id", hashKey(MERCHANT_KEY), "merchant key");
    const res = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", MERCHANT_KEY).send({ name: "Sneaky" });
    expect(res.status).toBe(403);
  });

  it("suspends by moving the merchant's keys, and says so in its own words", async () => {
    const created = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", OPERATOR).send({ name: "Acme" });
    await apiKeyRepo.upsert(created.body.id, "key_a", hashKey(MERCHANT_KEY), "merchant key");

    const before = await request(app()).get("/v1/whoami").set("X-Api-Key", MERCHANT_KEY);
    expect(before.status).toBe(200);

    const suspended = await request(app()).patch(`/v1/admin/merchants/${created.body.id}`)
      .set("X-Api-Key", OPERATOR).send({ status: "suspended" });
    expect(suspended.body).toMatchObject({ status: "suspended", keys_moved: 1 });

    const after = await request(app()).get("/v1/whoami").set("X-Api-Key", MERCHANT_KEY);
    expect(after.status).toBe(403);
    expect(after.body.code).toBe("key_suspended");
    expect(after.body.message).toMatch(/suspended/);
  });

  it("restores the same keys on reactivation", async () => {
    const created = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", OPERATOR).send({ name: "Acme" });
    await apiKeyRepo.upsert(created.body.id, "key_a", hashKey(MERCHANT_KEY), "merchant key");
    await request(app()).patch(`/v1/admin/merchants/${created.body.id}`).set("X-Api-Key", OPERATOR).send({ status: "suspended" });
    await request(app()).patch(`/v1/admin/merchants/${created.body.id}`).set("X-Api-Key", OPERATOR).send({ status: "active" });

    const back = await request(app()).get("/v1/whoami").set("X-Api-Key", MERCHANT_KEY);
    expect(back.status).toBe(200);
  });

  it("archives once, revokes the keys, and refuses later changes", async () => {
    const created = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", OPERATOR).send({ name: "Acme" });
    await apiKeyRepo.upsert(created.body.id, "key_a", hashKey(MERCHANT_KEY), "merchant key");

    const archived = await request(app()).patch(`/v1/admin/merchants/${created.body.id}`)
      .set("X-Api-Key", OPERATOR).send({ archive: true });
    expect(archived.body).toMatchObject({ archived: true, status: "closed", keys_revoked: 1 });

    const key = await request(app()).get("/v1/whoami").set("X-Api-Key", MERCHANT_KEY);
    expect(key.status).toBe(403);
    expect(key.body.code).toBe("key_revoked");

    const again = await request(app()).patch(`/v1/admin/merchants/${created.body.id}`)
      .set("X-Api-Key", OPERATOR).send({ status: "active" });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("merchant_archived");
  });

  it("refuses a status nobody defined", async () => {
    const created = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", OPERATOR).send({ name: "Acme" });
    const res = await request(app()).patch(`/v1/admin/merchants/${created.body.id}`)
      .set("X-Api-Key", OPERATOR).send({ status: "deleted" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("invalid_status");
  });

  it("reconciles keys when suspended twice, so a key issued in between cannot stay usable", async () => {
    const created = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", OPERATOR).send({ name: "Acme" });
    await request(app()).patch(`/v1/admin/merchants/${created.body.id}`).set("X-Api-Key", OPERATOR).send({ status: "suspended" });
    // A key that appeared after the first suspension: the merchant is already suspended, so a naive
    // "status unchanged, nothing to do" would leave this key active for the whole suspension.
    await apiKeyRepo.upsert(created.body.id, "key_late", hashKey("key_late_value"), "late key");
    const again = await request(app()).patch(`/v1/admin/merchants/${created.body.id}`)
      .set("X-Api-Key", OPERATOR).send({ status: "suspended" });
    expect(again.body).toMatchObject({ status: "suspended", changed: false, keys_moved: 1 });

    const late = await request(app()).get("/v1/whoami").set("X-Api-Key", "key_late_value");
    expect(late.status).toBe(403);
    expect(late.body.code).toBe("key_suspended");
  });

  it("can create a merchant together with its first owner, so it is reachable at once", async () => {
    const res = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", OPERATOR)
      .send({ name: "Reachable", ownerEmail: "owner@reachable.example", ownerPassword: "reachable-pass-2027" });
    expect(res.status).toBe(201);
    expect(res.body.owner).toMatchObject({ email: "owner@reachable.example", role: "owner" });
    // The seed is shown once, at creation, so the owner can enrol.
    expect(String(res.body.owner.secret).length).toBeGreaterThan(10);
    expect(String(res.body.owner.otpauth)).toContain("otpauth://totp/");

    // Tests run the in-memory user store; production writes console_user, which is what the workspace
    // list reads. Either way the owner exists in the merchant from the moment it is created.
    const members = await getUserStoreForTests().list(res.body.id);
    expect(members.map((m) => m.email)).toContain("owner@reachable.example");
    expect(members[0]!.role).toBe("owner");
  });

  it("won't create an owner with a password nobody could keep to the rules", async () => {
    const weak = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", OPERATOR)
      .send({ name: "Weak", ownerEmail: "owner@weak.example", ownerPassword: "short" });
    expect(weak.status).toBe(422);
    expect(weak.body.code).toBe("weak_password");

    const orphan = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", OPERATOR)
      .send({ name: "Orphan", ownerPassword: "long-enough-pass-1" });
    expect(orphan.status).toBe(422);
    expect(orphan.body.code).toBe("invalid_request");

    const noPassword = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", OPERATOR)
      .send({ name: "No Password", ownerEmail: "owner@nopassword.example" });
    expect(noPassword.status).toBe(422);
    expect(noPassword.body.code).toBe("password_required");
  });

  it("accepts a first owner password, so the owner can sign in with it", async () => {
    const res = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", OPERATOR)
      .send({ name: "Signin Retail", ownerEmail: "owner@signin.example", ownerName: "Sign In",
        ownerPassword: "correct-horse-2027" });
    expect(res.status).toBe(201);
    expect(res.body.owner).toMatchObject({ email: "owner@signin.example", role: "owner" });
    // The plaintext is never echoed back.
    expect(JSON.stringify(res.body)).not.toContain("correct-horse-2027");
  });

  it("rejects an owner email that is not an address", async () => {
    const res = await request(app()).post("/v1/admin/merchants").set("X-Api-Key", OPERATOR)
      .send({ name: "Bad", ownerEmail: "not-an-email" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("invalid_email");
  });
});

