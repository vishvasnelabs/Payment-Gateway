import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { hashPassword, verifyPassword, passwordProblem, MIN_PASSWORD_LENGTH } from "../src/password.js";

/**
 * Console sign-in.
 *
 * Three promises: a wrong password and an unknown email are indistinguishable, a suspended person or a
 * closed workspace cannot get in, and the password itself never leaves its hash.
 */

describe("password hashing", () => {
  it("round-trips, and rejects anything that is not the password", () => {
    const hash = hashPassword("correct horse battery");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(hash).not.toContain("correct horse battery");
    expect(verifyPassword("correct horse battery", hash)).toBe(true);
    expect(verifyPassword("correct horse battery ", hash)).toBe(false);
    expect(verifyPassword("", hash)).toBe(false);
    expect(verifyPassword("x", null)).toBe(false);
    expect(verifyPassword("x", "not-a-hash")).toBe(false);
  });

  it("salts each hash, so the same password is stored differently twice", () => {
    expect(hashPassword("same-password-123")).not.toBe(hashPassword("same-password-123"));
  });

  it("states what is wrong with a weak password", () => {
    expect(passwordProblem("short")).toMatch(new RegExp(`at least ${MIN_PASSWORD_LENGTH}`));
    expect(passwordProblem("my-owner-secret", "owner@login.example")).toMatch(/must not contain the email/i);
    expect(passwordProblem("aaaaaaaaaaaaaa")).toMatch(/repeated/i);
    expect(passwordProblem("a proper passphrase")).toBeNull();
  });
});

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

describeDb("console sign-in over the database", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  beforeEach(async () => { await truncateAll(); });
  afterAll(async () => { await closePool(); });

  async function member(merchantId: string, email: string, opts: {
    role?: string; status?: string; password?: string | null; merchantStatus?: string;
  } = {}) {
    await systemQuery(`INSERT INTO merchant (id, name, status) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [merchantId, merchantId, opts.merchantStatus ?? "active"]);
    const id = "usr_" + Math.random().toString(36).slice(2, 8);
    await systemQuery(
      `INSERT INTO console_user (id, merchant_id, email, name, role, status, totp_secret, password_hash)
       VALUES ($1,$2,$3,'Person',$4,$5,'seed',$6)`,
      [id, merchantId, email, opts.role ?? "owner", opts.status ?? "active",
        opts.password ? hashPassword(opts.password) : null]);
    return id;
  }

  it("signs in with the right password and returns a working session", async () => {
    await member("tnt_login", "owner@login.example", { password: "a proper passphrase", role: "owner" });
    const res = await request(createApp()).post("/v1/auth/login")
      .send({ email: "owner@login.example", password: "a proper passphrase" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ email: "owner@login.example", role: "owner", tenantId: "tnt_login" });
    expect(res.body.session.token).toMatch(/^cs_/);
    expect(res.body.actions).toContain("payment:create");
    expect(JSON.stringify(res.body)).not.toContain("a proper passphrase");

    const who = await request(createApp()).get("/v1/whoami").set("X-Console-Session", res.body.session.token);
    expect(who.status).toBe(200);
    expect(who.body.role).toBe("owner");
    expect(who.body.actions).toContain("audit:read");
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    await member("tnt_login", "owner@login.example", { password: "a proper passphrase" });
    const wrong = await request(createApp()).post("/v1/auth/login")
      .send({ email: "owner@login.example", password: "wrong password here" });
    const unknown = await request(createApp()).post("/v1/auth/login")
      .send({ email: "nobody@login.example", password: "wrong password here" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.code).toBe("invalid_credentials");
    expect(unknown.body.code).toBe("invalid_credentials");
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it("refuses a suspended person and a closed workspace", async () => {
    await member("tnt_login", "susp@login.example", { password: "a proper passphrase", status: "suspended" });
    const susp = await request(createApp()).post("/v1/auth/login")
      .send({ email: "susp@login.example", password: "a proper passphrase" });
    expect(susp.status).toBe(403);
    expect(susp.body.code).toBe("account_suspended");

    await member("tnt_closed", "closed@login.example", { password: "a proper passphrase", merchantStatus: "suspended" });
    const closed = await request(createApp()).post("/v1/auth/login")
      .send({ email: "closed@login.example", password: "a proper passphrase" });
    expect(closed.status).toBe(403);
    expect(closed.body.code).toBe("workspace_suspended");
  });

  it("throttles repeated failures instead of answering forever", async () => {
    await member("tnt_login", "owner@login.example", { password: "a proper passphrase" });
    const app = createApp();
    for (let i = 0; i < 5; i++) {
      await request(app).post("/v1/auth/login").send({ email: "owner@login.example", password: "wrong password" });
    }
    const sixth = await request(app).post("/v1/auth/login")
      .send({ email: "owner@login.example", password: "a proper passphrase" });
    expect(sixth.status).toBe(429);
    expect(sixth.body.code).toBe("too_many_attempts");
    expect(sixth.headers["retry-after"]).toBeDefined();
  });

  it("changes the password with the current one, for every membership of that email", async () => {
    const first = await member("tnt_login", "owner@login.example", { password: "a proper passphrase" });
    await member("tnt_second", "owner@login.example", { password: "a proper passphrase" });
    const app = createApp();
    const login = await request(app).post("/v1/auth/login")
      .send({ email: "owner@login.example", password: "a proper passphrase" });
    expect(login.body.workspaces).toHaveLength(2);
    const token = login.body.session.token;

    const wrongCurrent = await request(app).put("/v1/me/password").set("X-Console-Session", token)
      .send({ current_password: "not it at all", new_password: "a newer passphrase" });
    expect(wrongCurrent.status).toBe(403);
    expect(wrongCurrent.body.code).toBe("invalid_password");

    const changed = await request(app).put("/v1/me/password").set("X-Console-Session", token)
      .send({ current_password: "a proper passphrase", new_password: "a newer passphrase" });
    expect(changed.status).toBe(200);

    const oldFails = await request(app).post("/v1/auth/login")
      .send({ email: "owner@login.example", password: "a proper passphrase" });
    expect(oldFails.status).toBe(401);
    const fresh = await request(app).post("/v1/auth/login")
      .send({ email: "owner@login.example", password: "a newer passphrase" });
    expect(fresh.status).toBe(200);
    // The second merchant row got the same new password, or the person could not sign into it.
    const hashes = await systemQuery<{ password_hash: string }>(
      `SELECT password_hash FROM console_user WHERE email = 'owner@login.example'`);
    expect(new Set(hashes.map((h) => h.password_hash)).size).toBe(1);
    expect(first).toBeTruthy();
  });

  it("a password somebody else chose only buys the change screen until it is replaced", async () => {
    const id = await member("tnt_login", "invited@login.example",
      { password: "handover-pass-2027", status: "invited" });
    await systemQuery(`UPDATE console_user SET must_change_password = true WHERE id = $1`, [id]);
    const app = createApp();

    const login = await request(app).post("/v1/auth/login")
      .send({ email: "invited@login.example", password: "handover-pass-2027" });
    expect(login.status).toBe(200);
    expect(login.body.mustChangePassword).toBe(true);
    const token = login.body.session.token;
    expect((await request(app).get("/v1/whoami").set("X-Console-Session", token)).body.mustChangePassword).toBe(true);

    const changed = await request(app).put("/v1/me/password").set("X-Console-Session", token)
      .send({ current_password: "handover-pass-2027", new_password: "my-own-passphrase-2027" });
    expect(changed.status).toBe(200);
    expect(changed.body.mustChangePassword).toBe(false);

    const again = await request(app).post("/v1/auth/login")
      .send({ email: "invited@login.example", password: "my-own-passphrase-2027" });
    expect(again.body.mustChangePassword).toBe(false);
    const old = await request(app).post("/v1/auth/login")
      .send({ email: "invited@login.example", password: "handover-pass-2027" });
    expect(old.status).toBe(401);
  });

  it("an admin may reset an operator, but never an owner", async () => {
    await member("tnt_login", "owner@login.example", { password: "owner-passphrase-2027", role: "owner" });
    await member("tnt_login", "admin@login.example", { password: "admin-passphrase-2027", role: "admin" });
    const operatorId = await member("tnt_login", "ops@login.example",
      { password: "ops-passphrase-2027", role: "operator" });
    const app = createApp();
    const owner = await request(app).post("/v1/auth/login")
      .send({ email: "owner@login.example", password: "owner-passphrase-2027" });
    const admin = await request(app).post("/v1/auth/login")
      .send({ email: "admin@login.example", password: "admin-passphrase-2027" });
    const ownerId = (await systemQuery<{ id: string }>(
      `SELECT id FROM console_user WHERE email = 'owner@login.example'`))[0]!.id;

    const escalates = await request(app).put(`/v1/users/${ownerId}/password`)
      .set("X-Console-Session", admin.body.session.token)
      .send({ password: "attacker-pass-2027" });
    expect(escalates.status).toBe(403);
    expect(escalates.body.code).toBe("forbidden_role");

    const reset = await request(app).put(`/v1/users/${operatorId}/password`)
      .set("X-Console-Session", owner.body.session.token)
      .send({ password: "reset-passphrase-2027" });
    expect(reset.status).toBe(200);
    const afterReset = await request(app).post("/v1/auth/login")
      .send({ email: "ops@login.example", password: "reset-passphrase-2027" });
    // A password an owner issued is still somebody else's password.
    expect(afterReset.body.mustChangePassword).toBe(true);
  });

  it("marks an invited person active on first successful sign-in", async () => {
    const id = await member("tnt_login", "invited@login.example", { password: "a proper passphrase", status: "invited" });
    const res = await request(createApp()).post("/v1/auth/login")
      .send({ email: "invited@login.example", password: "a proper passphrase" });
    expect(res.status).toBe(200);
    const rows = await systemQuery<{ status: string }>(`SELECT status FROM console_user WHERE id = $1`, [id]);
    expect(rows[0]!.status).toBe("active");
  });
});
