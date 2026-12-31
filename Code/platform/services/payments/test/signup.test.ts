import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import request from "supertest";
import fs from "node:fs";
import path from "node:path";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";

/**
 * Self-service registration → verification → business onboarding → merchant + owner.
 *
 * Runs against a real Postgres with the file mail transport: the verification token is read from the
 * outbox row exactly as a person would read it from their inbox, so no step can be faked.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;
const OPERATOR = "key_platform_operator_signup";
seedKey(OPERATOR, "platform", "platform_admin", "operator");

const MAIL_DIR = path.join(process.cwd(), ".mail-outbox-test");

describeDb("self-service signup and onboarding", () => {
  const app = createApp();
  const previous = process.env.REGISTRATION_ENABLED;
  const previousMode = process.env.FIREBASE_AUTH_MODE;

  beforeAll(async () => {
    process.env.REGISTRATION_ENABLED = "true";
    process.env.FIREBASE_AUTH_MODE = "legacy";
    process.env.MAIL_OUTBOX_DIR = MAIL_DIR;
    process.env.PUBLIC_BASE_URL = "http://localhost:8787";
    poolFor(url!);
    await migrate();
    fs.rmSync(MAIL_DIR, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_platform','Platform')");
  });
  afterAll(async () => {
    process.env.REGISTRATION_ENABLED = previous;
    if (previousMode === undefined) delete process.env.FIREBASE_AUTH_MODE; else process.env.FIREBASE_AUTH_MODE = previousMode;
    await closePool();
  });

  const body = {
    name: "Meera Shah", email: "meera@example.com", password: "first-owner-pass-2027", termsAccepted: true,
  };
  const business = {
    legalName: "Meera Textiles Private Limited", displayName: "Meera Textiles",
    businessType: "private_limited", country: "IN", businessEmail: "accounts@meeratextiles.example",
    phone: "+919876543210", website: "https://meeratextiles.example",
    addressLine1: "12 MG Road", addressLine2: "Near Clock Tower", city: "Ahmedabad", state: "Gujarat",
    pincode: "380001", gstin: "24ABCDE1234F1Z5", pan: "ABCDE1234F", category: "ecommerce",
    expectedVolume: "5l_50l",
  };

  async function latestLink(email: string): Promise<string> {
    const rows = await systemQuery<{ body_text: string }>(
      `SELECT body_text FROM mail_outbox WHERE lower(to_email) = lower($1) ORDER BY created_at DESC LIMIT 1`, [email]);
    const match = /\/verify\?token=([A-Za-z0-9_-]+)/.exec(rows[0]?.body_text ?? "");
    if (!match) throw new Error("no verification link in outbox");
    return match[1]!;
  }

  it("registers, verifies from the inbox, onboards and creates merchant + owner atomically", async () => {
    const signup = await request(app).post("/v1/signup").send(body);
    expect(signup.status).toBe(202);
    expect(signup.body.status).toBe("check_email");
    // The response never says whether the email was known, and never returns a token.
    expect(JSON.stringify(signup.body)).not.toContain("meera@example.com");

    const token = await latestLink("meera@example.com");
    const verified = await request(app).post("/v1/signup/verify").send({ token });
    expect(verified.status).toBe(200);
    const signupToken = verified.body.signupToken as string;
    expect(signupToken.length).toBeGreaterThan(20);

    // The same link cannot be used twice.
    const reused = await request(app).post("/v1/signup/verify").send({ token });
    expect(reused.status).toBe(410);

    // Without business details, completion is refused with the field list.
    const early = await request(app).post("/v1/signup/complete").set("X-Signup-Token", signupToken);
    expect(early.status).toBe(422);
    expect(early.body.code).toBe("business_incomplete");
    expect(early.body.problems.length).toBeGreaterThan(3);

    const badPan = await request(app).put("/v1/signup/business").set("X-Signup-Token", signupToken)
      .send({ ...business, pan: "NOTAPAN" });
    expect(badPan.status).toBe(422);
    expect(badPan.body.message).toMatch(/PAN/);

    const saved = await request(app).put("/v1/signup/business").set("X-Signup-Token", signupToken).send(business);
    expect(saved.status).toBe(200);

    // Draft survives a reload.
    const draft = await request(app).get("/v1/signup/business").set("X-Signup-Token", signupToken);
    expect(draft.body.business.legalName).toBe(business.legalName);

    const done = await request(app).post("/v1/signup/complete").set("X-Signup-Token", signupToken);
    expect(done.status).toBe(201);
    expect(done.body.role).toBe("owner");
    expect(done.body.merchantId).toMatch(/^tnt_/);
    expect(done.body.session.token).toMatch(/^cs_/);
    expect(JSON.stringify(done.body)).not.toContain(body.password);

    const rows = await systemQuery<{ id: string; role: string; status: string; must_change_password: boolean }>(
      `SELECT id, role, status, must_change_password FROM console_user WHERE merchant_id = $1`, [done.body.merchantId]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ role: "owner", status: "active", must_change_password: false });
    const profiles = await systemQuery<{ legal_name: string }>(
      `SELECT legal_name FROM merchant_profile WHERE merchant_id = $1`, [done.body.merchantId]);
    expect(profiles[0]?.legal_name).toBe(business.legalName);

    // The owner can sign in with the password they chose; nothing forces a change.
    const login = await request(app).post("/v1/auth/login")
      .send({ email: body.email, password: body.password });
    expect(login.status).toBe(200);
    expect(login.body.role).toBe("owner");
    expect(login.body.mustChangePassword).toBe(false);

    // Second submit with the same token is idempotent: still one merchant, one owner.
    const twice = await request(app).post("/v1/signup/complete").set("X-Signup-Token", signupToken);
    expect(twice.status).toBe(200);
    expect(twice.body.already).toBe(true);
    expect(twice.body.merchantId).toBe(done.body.merchantId);
    const count = await systemQuery<{ n: string }>(`SELECT count(*)::text AS n FROM merchant`);
    expect(Number(count[0]!.n)).toBe(2); // platform + the new one
  });

  it("does not reveal an existing account and sends a sign-in note instead", async () => {
    await request(app).post("/v1/signup").send(body);
    const token = await latestLink("meera@example.com");
    const verified = await request(app).post("/v1/signup/verify").send({ token });
    await request(app).put("/v1/signup/business").set("X-Signup-Token", verified.body.signupToken).send(business);
    await request(app).post("/v1/signup/complete").set("X-Signup-Token", verified.body.signupToken);

    const again = await request(app).post("/v1/signup").send({ ...body, name: "Someone Else" });
    expect(again.status).toBe(202);
    expect(again.body.status).toBe("check_email");
    const mails = await systemQuery<{ template: string; body_text: string }>(
      `SELECT template, body_text FROM mail_outbox WHERE lower(to_email) = 'meera@example.com' ORDER BY created_at DESC`);
    expect(mails[0]?.template).toBe("already_registered");
    expect(mails[0]?.body_text).toContain("/login");
    expect(mails[0]?.body_text).not.toContain("/verify?token=");
    // No second signup row was created.
    const signups = await systemQuery<{ n: string }>(`SELECT count(*)::text AS n FROM signup`);
    expect(Number(signups[0]!.n)).toBe(1);
  });

  it("refuses weak passwords, missing terms and disabled registration", async () => {
    const weak = await request(app).post("/v1/signup").send({ ...body, password: "short" });
    expect(weak.status).toBe(422);
    expect(weak.body.code).toBe("weak_password");
    const noTerms = await request(app).post("/v1/signup").send({ ...body, termsAccepted: false });
    expect(noTerms.status).toBe(422);
    expect(noTerms.body.code).toBe("terms_required");

    process.env.REGISTRATION_ENABLED = "false";
    const off = await request(app).post("/v1/signup").send(body);
    expect(off.status).toBe(404);
    expect(off.body.code).toBe("registration_disabled");
    process.env.REGISTRATION_ENABLED = "true";
  });

  it("refuses an expired verification link", async () => {
    await request(app).post("/v1/signup").send(body);
    const token = await latestLink("meera@example.com");
    await systemQuery(`UPDATE email_token SET expires_at = now() - interval '1 minute'`);
    const late = await request(app).post("/v1/signup/verify").send({ token });
    expect(late.status).toBe(410);
    expect(late.body.code).toBe("token_invalid");
  });

  it("keeps payment activation separate: request by owner, approval only by an operator", async () => {
    await request(app).post("/v1/signup").send(body);
    const token = await latestLink("meera@example.com");
    const verified = await request(app).post("/v1/signup/verify").send({ token });
    await request(app).put("/v1/signup/business").set("X-Signup-Token", verified.body.signupToken).send(business);
    const done = await request(app).post("/v1/signup/complete").set("X-Signup-Token", verified.body.signupToken);
    const session = done.body.session.token as string;
    const merchantId = done.body.merchantId as string;

    const before = await request(app).get("/v1/onboarding/status").set("X-Console-Session", session);
    expect(before.body).toMatchObject({ businessProfileComplete: true, teamMembers: 1, verifiedProviders: 0 });
    expect(before.body.activation.state).toBe("not_requested");

    const asked = await request(app).post("/v1/activation/request").set("X-Console-Session", session);
    expect(asked.status).toBe(200);
    expect(asked.body.state).toBe("requested");

    // The merchant's own owner cannot approve it.
    const selfApprove = await request(app).post(`/v1/admin/merchants/${merchantId}/activation`)
      .set("X-Console-Session", session).send({ decision: "approve" });
    expect(selfApprove.status).toBe(403);

    const rejected = await request(app).post(`/v1/admin/merchants/${merchantId}/activation`)
      .set("X-Api-Key", OPERATOR).send({ decision: "reject", reason: "" });
    expect(rejected.status).toBe(422);
    const approved = await request(app).post(`/v1/admin/merchants/${merchantId}/activation`)
      .set("X-Api-Key", OPERATOR).send({ decision: "approve" });
    expect(approved.status).toBe(200);
    expect(approved.body.state).toBe("approved");

    const after = await request(app).get("/v1/onboarding/status").set("X-Console-Session", session);
    expect(after.body.activation.state).toBe("approved");
  });

  it("accepts onboarding with no GSTIN/PAN and a bare website", async () => {
    const email = "optional@example.com";
    const signup = await request(app).post("/v1/signup").send({
      name: "Optional Owner", email, password: "first-owner-pass-2027", termsAccepted: true });
    expect(signup.status).toBe(202);
    const token = await latestLink(email);
    const verified = await request(app).post("/v1/signup/verify").send({ token });
    expect(verified.status).toBe(200);
    const signupToken = verified.body.signupToken as string;

    const saved = await request(app).put("/v1/signup/business").set("X-Signup-Token", signupToken).send({
      ...business, businessEmail: email, website: "nelabs.in", gstin: "", pan: "",
    });
    expect(saved.status).toBe(200);
    expect(saved.body.business).toMatchObject({ website: "https://nelabs.in", gstin: "", pan: "" });

    const done = await request(app).post("/v1/signup/complete").set("X-Signup-Token", signupToken).send({});
    expect(done.status).toBe(201);
    const profile = await systemQuery<{ gstin: string | null; pan: string | null }>(
      `SELECT gstin, pan FROM merchant_profile WHERE merchant_id = $1`, [done.body.merchantId]);
    expect(profile[0]).toEqual({ gstin: null, pan: null });
  });
});
