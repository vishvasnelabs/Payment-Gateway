import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/password.js";
import { totp } from "../src/auth.js";
import { decryptSecret, encryptSecret, verifyTotpCode } from "../src/mfa.js";

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

describe("MFA primitives", () => {
  it("encrypts secrets at rest and refuses a modified envelope", () => {
    const encrypted = encryptSecret("JBSWY3DPEHPK3PXP");
    expect(encrypted).not.toContain("JBSWY3DPEHPK3PXP");
    expect(decryptSecret(encrypted)).toBe("JBSWY3DPEHPK3PXP");
    expect(() => decryptSecret(encrypted.slice(0, -2) + "xx")).toThrow();
  });

  it("verifies a TOTP code once per step", () => {
    const secret = "JBSWY3DPEHPK3PXP";
    const now = 1_800_000_000;
    const step = Math.floor(now / 30);
    const code = totp(secret, step * 30);
    expect(verifyTotpCode(secret, code, now, null)).toBe(step);
    expect(verifyTotpCode(secret, code, now, step)).toBeNull();
  });
});

describeDb("MFA enrolment and login challenge", () => {
  const previousMode = process.env.FIREBASE_AUTH_MODE;
  beforeAll(async () => {
    process.env.FIREBASE_AUTH_MODE = "legacy";
    poolFor(url!); await migrate();
  });
  beforeEach(async () => { await truncateAll(); });
  afterAll(async () => {
    if (previousMode === undefined) delete process.env.FIREBASE_AUTH_MODE; else process.env.FIREBASE_AUTH_MODE = previousMode;
    await closePool();
  });

  async function seed() {
    const email = "mfa@example.com";
    const pw = "strong-mfa-pass-2027";
    await systemQuery(`INSERT INTO merchant (id, name, status) VALUES ('tnt_mfa', 'MFA Merchant', 'active')`);
    await systemQuery(
      `INSERT INTO console_user (id, merchant_id, email, name, role, status, totp_secret, password_hash, must_change_password, auth_provider)
       VALUES ('usr_mfa', 'tnt_mfa', $1, 'MFA Owner', 'owner', 'active', 'legacy', $2, false, 'password')`,
      [email, hashPassword(pw)]);
    const app = createApp();
    const login = await request(app).post("/v1/auth/login").send({ email, password: pw });
    expect(login.status).toBe(200);
    return { app, email, pw, token: login.body.session.token as string };
  }

  it("enrols TOTP, requires MFA at login, accepts the next code and disables via recovery code", async () => {
    const { app, email, pw, token } = await seed();
    const auth = { "X-Console-Session": token };

    const before = await request(app).get("/v1/me/mfa").set(auth);
    expect(before.status).toBe(200);
    expect(before.body.enabled).toBe(false);

    const start = await request(app).post("/v1/me/mfa/start").set(auth).send({});
    expect(start.status).toBe(201);
    expect(start.body.secret).toBeTruthy();
    expect(start.body.otpauthUrl).toContain("otpauth://totp/");

    const step = Math.floor(Date.now() / 30_000);
    const confirm = await request(app).post("/v1/me/mfa/confirm").set(auth)
      .send({ code: totp(start.body.secret, step * 30) });
    expect(confirm.status).toBe(200);
    expect(confirm.body.enabled).toBe(true);
    expect(confirm.body.recoveryCodes).toHaveLength(10);
    const recoveryCode = confirm.body.recoveryCodes[0] as string;

    const secondLogin = await request(app).post("/v1/auth/login").send({ email, password: pw });
    expect(secondLogin.status).toBe(200);
    expect(secondLogin.body.mfaRequired).toBe(true);
    expect(secondLogin.body.session).toBeUndefined();
    const challenge = secondLogin.body.challengeToken as string;

    const wrong = await request(app).post("/v1/auth/mfa/verify").set("X-MFA-Token", challenge)
      .send({ code: "000000" });
    expect(wrong.status).toBe(401);

    const nextCode = totp(start.body.secret, (step + 1) * 30);
    const verified = await request(app).post("/v1/auth/mfa/verify").set("X-MFA-Token", challenge)
      .send({ code: nextCode });
    expect(verified.status).toBe(200);
    expect(verified.body.session.token).toMatch(/^cs_/);
    expect(verified.body.email).toBe(email);

    const disable = await request(app).post("/v1/me/mfa/disable")
      .set({ "X-Console-Session": verified.body.session.token }).send({ code: recoveryCode });
    expect(disable.status).toBe(200);
    expect(disable.body.enabled).toBe(false);

    const thirdLogin = await request(app).post("/v1/auth/login").send({ email, password: pw });
    expect(thirdLogin.status).toBe(200);
    expect(thirdLogin.body.session.token).toMatch(/^cs_/);
  });
});
