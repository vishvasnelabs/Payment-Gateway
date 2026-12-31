import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import request from "supertest";
import fs from "node:fs";
import path from "node:path";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import type { FirebasePort, FirebaseStatus, FirebaseSignIn, FirebaseUserRecord } from "../src/firebase.js";

/**
 * Firebase signup (phase 2): the identity is created by Firebase, the workspace by Nelabs, and onboarding
 * is refused until Firebase says the address is verified. Driven through an injected port — no network.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;
const MAIL_DIR = path.join(process.cwd(), ".mail-outbox-fb-test");

function fakeFirebase(verified = false): FirebasePort & { sent: string[]; generated: string[]; uid: string; setVerified: (v: boolean) => void } {
  let emailVerified = verified;
  const sent: string[] = [];
  const generated: string[] = [];
  const uid = "fb_uid_phase2";
  const statusOf = (): FirebaseStatus => ({
    mode: (process.env.FIREBASE_AUTH_MODE === "firebase" ? "firebase"
      : process.env.FIREBASE_AUTH_MODE === "legacy" ? "legacy" : "hybrid"),
    adminConfigured: true, restConfigured: true, ready: true,
    projectId: "payment-gateway-test", problem: null });
  return {
    sent, generated, uid, setVerified: (v) => { emailVerified = v; },
    status: statusOf,
    signUp: async (email): Promise<FirebaseSignIn> => ({ uid, idToken: "fake-id-token", email, emailVerified: false }),
    signIn: async (email): Promise<FirebaseSignIn> => ({ uid, idToken: "fake-id-token", email, emailVerified }),
    sendVerification: async (_t, continueUrl) => { sent.push(continueUrl ?? ""); },
    sendPasswordReset: async () => {},
    ensureResetAccount: async () => {},
    generateVerificationLink: async (_email, continueUrl) => {
      generated.push(continueUrl ?? "");
      return "https://example.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=fake";
    },
    verifyIdToken: async (): Promise<never> => { throw new Error("not used"); },
    getUser: async (): Promise<FirebaseUserRecord> => ({ uid, email: "owner@firebase.example", emailVerified, disabled: false }),
  };
}

describeDb("Firebase signup and verification gate", () => {
  const previous = { reg: process.env.REGISTRATION_ENABLED, mode: process.env.FIREBASE_AUTH_MODE, dir: process.env.MAIL_OUTBOX_DIR };
  beforeAll(async () => {
    process.env.REGISTRATION_ENABLED = "true";
    process.env.FIREBASE_AUTH_MODE = "hybrid";
    process.env.MAIL_OUTBOX_DIR = MAIL_DIR;
    process.env.FIREBASE_CONTINUE_URL = "http://localhost:8786/verify?source=firebase";
    fs.rmSync(MAIL_DIR, { recursive: true, force: true });
    poolFor(url!); await migrate();
  });
  beforeEach(async () => { await truncateAll(); });
  afterAll(async () => {
    if (previous.reg === undefined) delete process.env.REGISTRATION_ENABLED; else process.env.REGISTRATION_ENABLED = previous.reg;
    if (previous.mode === undefined) delete process.env.FIREBASE_AUTH_MODE; else process.env.FIREBASE_AUTH_MODE = previous.mode;
    if (previous.dir === undefined) delete process.env.MAIL_OUTBOX_DIR; else process.env.MAIL_OUTBOX_DIR = previous.dir;
    await closePool();
  });

  const body = { name: "Firebase Owner", email: "owner@firebase.example", password: "firebase-pass-2027",
    termsAccepted: true };
  const business = {
    legalName: "Firebase Retail Private Limited", displayName: "Firebase Retail", businessType: "private_limited",
    country: "IN", businessEmail: "accounts@firebaseretail.example", phone: "+919876543210",
    addressLine1: "1 Test Road", city: "Ahmedabad", state: "Gujarat", pincode: "380001",
    gstin: "24ABCDE1234F1Z5", pan: "ABCDE1234F", category: "ecommerce",
  };

  it("creates a Firebase identity, stores no local password, and refuses onboarding until verified", async () => {
    const fb = fakeFirebase(false);
    const app = createApp({ firebase: fb });
    const signup = await request(app).post("/v1/signup").send(body);
    expect(signup.status).toBe(202);
    expect(signup.body.status).toBe("check_email");
    expect(signup.body.pendingToken).toBeTruthy();
    expect(JSON.stringify(signup.body)).not.toContain(body.password);
    expect(fb.sent[0]).toContain("/verify?source=firebase");
    const pending = signup.body.pendingToken as string;
    expect(new URL(fb.sent[0]!).searchParams.get("signup")).toBe(pending);

    const rows = await systemQuery<{ firebase_uid: string; password_hash: string | null }>(
      `SELECT firebase_uid, password_hash FROM signup WHERE email = $1`, [body.email]);
    expect(rows[0]).toMatchObject({ firebase_uid: fb.uid, password_hash: null });

    const unverified = await request(app).post("/v1/signup/firebase/confirm").send({ pendingToken: pending });
    expect(unverified.status).toBe(409);
    expect(unverified.body.code).toBe("email_unverified");

    fb.setVerified(true);
    const confirmed = await request(app).post("/v1/signup/firebase/confirm").send({ pendingToken: pending });
    expect(confirmed.status).toBe(200);
    const signupToken = confirmed.body.signupToken as string;
    expect(signupToken.length).toBeGreaterThan(20);

    await request(app).put("/v1/signup/business").set("X-Signup-Token", signupToken).send(business);
    const done = await request(app).post("/v1/signup/complete").set("X-Signup-Token", signupToken);
    expect(done.status).toBe(201);
    expect(done.body.session.token).toMatch(/^cs_/);

    const owner = await systemQuery<{ auth_provider: string; password_hash: string | null }>(
      `SELECT auth_provider, password_hash FROM console_user WHERE merchant_id = $1`, [done.body.merchantId]);
    expect(owner[0]).toMatchObject({ auth_provider: "firebase", password_hash: null });
    const identity = await systemQuery<{ firebase_uid: string; email: string }>(
      `SELECT firebase_uid, email FROM firebase_identity`);
    expect(identity).toEqual([{ firebase_uid: fb.uid, email: body.email }]);
  });

  it("will not confirm without the pending token, and a wrong token reveals nothing", async () => {
    const fb = fakeFirebase(false);
    const app = createApp({ firebase: fb });
    await request(app).post("/v1/signup").send(body);
    const nothing = await request(app).post("/v1/signup/firebase/confirm");
    expect(nothing.status).toBe(400);
    const wrong = await request(app).post("/v1/signup/firebase/confirm").set("X-Pending-Token", "not-the-token");
    expect(wrong.status).toBe(401);
    expect(wrong.body.code).toBe("onboarding_expired");
  });

  it("resend rotates the pending capability and puts it into the new verification link", async () => {
    const fb = fakeFirebase(true);
    const app = createApp({ firebase: fb });
    const signup = await request(app).post("/v1/signup").send(body);
    expect(signup.status).toBe(202);
    await systemQuery(`UPDATE signup SET firebase_verification_requested_at = now() - interval '2 minutes' WHERE email = $1`, [body.email]);
    const resent = await request(app).post("/v1/signup/resend").send({ email: body.email });
    expect(resent.status).toBe(202);
    expect(fb.generated).toHaveLength(1);
    const refreshed = new URL(fb.generated[0]!).searchParams.get("signup");
    expect(refreshed).toBeTruthy();
    expect(refreshed).not.toBe(signup.body.pendingToken);
    const confirmed = await request(app).post("/v1/signup/firebase/confirm").send({ pendingToken: refreshed });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.signupToken).toBeTruthy();
  });

  it("keeps the legacy local signup untouched when the mode is legacy", async () => {
    process.env.FIREBASE_AUTH_MODE = "legacy";
    const fb = fakeFirebase(true);
    const app = createApp({ firebase: fb });
    const signup = await request(app).post("/v1/signup").send({ ...body, email: "legacy-signup@example.com" });
    expect(signup.status).toBe(202);
    expect(signup.body.pendingToken).toBeUndefined();
    const rows = await systemQuery<{ firebase_uid: string | null; password_hash: string | null }>(
      `SELECT firebase_uid, password_hash FROM signup WHERE email = 'legacy-signup@example.com'`);
    expect(rows[0]?.firebase_uid).toBeNull();
    expect(rows[0]?.password_hash).toBeTruthy();
    process.env.FIREBASE_AUTH_MODE = "hybrid";
  });
});
