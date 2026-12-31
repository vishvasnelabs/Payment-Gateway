import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll } from "../src/db.js";
import { merchantRepo } from "../src/repo.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { PgUserStore } from "../src/user_store.js";

/**
 * Team and roles.
 *
 * The rules that matter are the refusal rules: an admin cannot mint an owner, a merchant
 * cannot lose its last owner, and one merchant cannot see or touch another's people.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

const OWNER = "key_team_owner_a";
const ADMIN = "key_team_admin_a";
const VIEWER = "key_team_viewer_a";
const OTHER = "key_team_owner_b";

seedKey(OWNER, "tnt_a", "owner", "team owner a");
seedKey(ADMIN, "tnt_a", "admin", "team admin a");
seedKey(VIEWER, "tnt_a", "viewer", "team viewer a");
seedKey(OTHER, "tnt_b", "owner", "team owner b");

describeDb("merchant members", () => {
  const app = createApp({});

  beforeAll(async () => { poolFor(url!); await migrate(); });
  afterAll(async () => { await closePool(); });
  beforeEach(async () => {
    await truncateAll();
    await merchantRepo.upsert("tnt_a", "Tenant A");
    await merchantRepo.upsert("tnt_b", "Tenant B");
  });

  it("starts empty and invites the first member", async () => {
    const empty = await request(app).get("/v1/users").set("X-Api-Key", OWNER);
    expect(empty.status).toBe(200);
    expect(empty.body.data).toEqual([]);

    const created = await request(app).post("/v1/users").set("X-Api-Key", OWNER)
      .send({ email: "Priya@Example.com", name: "Priya Shah", role: "operator" });
    expect(created.status).toBe(201);
    expect(created.body.email).toBe("priya@example.com");
    expect(created.body.status).toBe("invited");
    expect(created.body.role).toBe("operator");
  });

  it("refuses a duplicate email rather than creating a second row for one person", async () => {
    await request(app).post("/v1/users").set("X-Api-Key", OWNER).send({ email: "a@b.com", name: "A", role: "viewer" });
    const again = await request(app).post("/v1/users").set("X-Api-Key", OWNER).send({ email: "A@B.com", name: "A", role: "viewer" });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("user_exists");
  });

  it("refuses a malformed email, a missing name and an unknown role", async () => {
    const bad = await request(app).post("/v1/users").set("X-Api-Key", OWNER).send({ email: "nope", name: "N", role: "viewer" });
    expect(bad.body.code).toBe("invalid_email");
    const noName = await request(app).post("/v1/users").set("X-Api-Key", OWNER).send({ email: "x@y.z", name: "", role: "viewer" });
    expect(noName.body.code).toBe("invalid_name");
    const badRole = await request(app).post("/v1/users").set("X-Api-Key", OWNER).send({ email: "x@y.z", name: "X", role: "root" });
    expect(badRole.body.code).toBe("invalid_role");
  });

  it("lets an owner add an admin, and refuses the same from an admin", async () => {
    const byOwner = await request(app).post("/v1/users").set("X-Api-Key", OWNER).send({ email: "adm@b.com", name: "Adm", role: "admin" });
    expect(byOwner.status).toBe(201);

    const byAdmin = await request(app).post("/v1/users").set("X-Api-Key", ADMIN)
      .send({ email: "adm2@b.com", name: "Adm2", role: "admin" });
    expect(byAdmin.status).toBe(403);
    expect(byAdmin.body.code).toBe("forbidden_role");
  });

  it("keeps at least one owner", async () => {
    const owner = await request(app).post("/v1/users").set("X-Api-Key", OWNER).send({ email: "own@b.com", name: "Own", role: "owner" });
    const demote = await request(app).patch(`/v1/users/${owner.body.id}`).set("X-Api-Key", OWNER).send({ role: "viewer" });
    expect(demote.status).toBe(409);
    expect(demote.body.code).toBe("last_owner");

    const removal = await request(app).delete(`/v1/users/${owner.body.id}`).set("X-Api-Key", OWNER);
    expect(removal.status).toBe(409);

    // With a second owner, the first may step down.
    await request(app).post("/v1/users").set("X-Api-Key", OWNER).send({ email: "own2@b.com", name: "Own2", role: "owner" });
    const demoteAgain = await request(app).patch(`/v1/users/${owner.body.id}`).set("X-Api-Key", OWNER).send({ role: "admin" });
    expect(demoteAgain.status).toBe(200);
    expect(demoteAgain.body.role).toBe("admin");
  });

  it("closes the member API to a viewer", async () => {
    expect((await request(app).get("/v1/users").set("X-Api-Key", VIEWER)).status).toBe(403);
    expect((await request(app).post("/v1/users").set("X-Api-Key", VIEWER).send({ email: "x@y.z", name: "X", role: "viewer" })).status).toBe(403);
  });

  it("keeps merchants apart", async () => {
    const mine = await request(app).post("/v1/users").set("X-Api-Key", OWNER).send({ email: "mine@b.com", name: "Mine", role: "operator" });
    const theirs = await request(app).get("/v1/users").set("X-Api-Key", OTHER);
    expect(theirs.body.data).toEqual([]);
    // ...and cannot be reached by id from the other merchant.
    const patch = await request(app).patch(`/v1/users/${mine.body.id}`).set("X-Api-Key", OTHER).send({ role: "admin" });
    expect(patch.status).toBe(404);
    const del = await request(app).delete(`/v1/users/${mine.body.id}`).set("X-Api-Key", OTHER);
    expect(del.status).toBe(404);
  });

  it("records every change in the audit trail", async () => {
    const created = await request(app).post("/v1/users").set("X-Api-Key", OWNER).send({ email: "aud@b.com", name: "Aud", role: "viewer" });
    await request(app).patch(`/v1/users/${created.body.id}`).set("X-Api-Key", OWNER).send({ role: "operator" });
    await request(app).delete(`/v1/users/${created.body.id}`).set("X-Api-Key", OWNER);

    const audit = await request(app).get("/v1/audit").set("X-Api-Key", OWNER);
    const actions = audit.body.data.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["user.invited", "user.role_changed", "user.removed"]));
    // The memory audit is process-wide, so scope the assertion to this member's row.
    const change = audit.body.data.find((e: { action: string; target: string }) =>
      e.action === "user.role_changed" && e.target === created.body.id);
    expect(change.before.role).toBe("viewer");
    expect(change.after.role).toBe("operator");
  });

  it("survives a restart, and never returns a TOTP seed on a read", async () => {
    const durable = createApp({ userStore: new PgUserStore() });
    const created = await request(durable).post("/v1/users").set("X-Api-Key", OWNER)
      .send({ email: "durable@b.com", name: "Durable", role: "operator" });
    expect(created.status).toBe(201);
    expect(created.body.secret).toBeTruthy();   // shown once, at creation
    expect(created.body.otpauth).toMatch(/^otpauth:\/\/totp\//);

    // A second store instance over the same database is what a restart builds.
    const afterRestart = await new PgUserStore().list("tnt_a");
    expect(afterRestart.map((m) => m.email)).toContain("durable@b.com");
    expect(afterRestart.every((m) => !("secret" in m))).toBe(true);

    const viaApi = await request(durable).get("/v1/users").set("X-Api-Key", OWNER);
    expect(JSON.stringify(viaApi.body)).not.toContain(created.body.secret);
  });
});
