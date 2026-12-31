import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/password.js";
import type { FirebasePort, FirebaseSignIn, FirebaseStatus, FirebaseUserRecord, VerifiedFirebaseUser } from "../src/firebase.js";

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

function googleFake(email = "google@example.com"): FirebasePort & { uid: string } {
  const uid = "fb_google_1";
  return {
    uid,
    status: (): FirebaseStatus => ({ mode: "hybrid", adminConfigured: true, restConfigured: true, ready: true,
      projectId: "payment-gateway-test", problem: null }),
    signUp: async (e, _p) => ({ uid, idToken: "id:google", email: e, emailVerified: true }),
    signIn: async (e) => ({ uid, idToken: "id:google", email: e, emailVerified: true }),
    sendVerification: async () => {},
    sendPasswordReset: async () => {},
    ensureResetAccount: async () => {},
    generateVerificationLink: async () => "https://example.firebaseapp.com/action",
    signInWithIdp: async (_idToken, _requestUri): Promise<FirebaseSignIn> => ({
      uid, idToken: "id:google", email, emailVerified: true,
    }),
    verifyIdToken: async (): Promise<VerifiedFirebaseUser> => ({
      uid, email, emailVerified: true, disabled: false, signInProvider: "google.com",
    }),
    getUser: async (): Promise<FirebaseUserRecord> => ({
      uid, email, emailVerified: true, disabled: false, tokensValidAfter: null,
    }),
  };
}

describeDb("Google OAuth sign-in", () => {
  const previous = {
    mode: process.env.FIREBASE_AUTH_MODE, id: process.env.GOOGLE_OAUTH_CLIENT_ID,
    secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET, redirect: process.env.GOOGLE_OAUTH_REDIRECT_URI,
  };
  beforeAll(async () => {
    process.env.FIREBASE_AUTH_MODE = "hybrid";
    process.env.GOOGLE_OAUTH_CLIENT_ID = "google-client-id";
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "google-client-secret";
    process.env.GOOGLE_OAUTH_REDIRECT_URI = "http://localhost:8787/api/auth/google/callback";
    poolFor(url!); await migrate();
  });
  beforeEach(async () => { await truncateAll(); });
  afterAll(async () => {
    for (const [k, v] of Object.entries(previous)) {
      const envKey = k === "mode" ? "FIREBASE_AUTH_MODE" : k === "id" ? "GOOGLE_OAUTH_CLIENT_ID"
        : k === "secret" ? "GOOGLE_OAUTH_CLIENT_SECRET" : "GOOGLE_OAUTH_REDIRECT_URI";
      if (v === undefined) delete process.env[envKey]; else process.env[envKey] = v;
    }
    await closePool();
  });

  async function startState(app: ReturnType<typeof createApp>): Promise<{ state: string; url: string }> {
    const start = await request(app).get("/v1/auth/google/start");
    expect(start.status).toBe(200);
    expect(start.body.url).toContain("accounts.google.com");
    const parsed = new URL(start.body.url as string);
    return { state: parsed.searchParams.get("state")!, url: start.body.url as string };
  }

  it("returns the OAuth URL with a single-use state and reports Google capability", async () => {
    const app = createApp({ firebase: googleFake(), googleExchangeCode: async () => "google-id-token" });
    const cfg = await request(app).get("/v1/auth/config");
    expect(cfg.body.google.enabled).toBe(true);
    const { state, url: authUrl } = await startState(app);
    expect(state.length).toBeGreaterThan(20);
    expect(authUrl).toContain("redirect_uri=http%3A%2F%2Flocalhost%3A8787%2Fapi%2Fauth%2Fgoogle%2Fcallback");
    const first = await request(app).post("/v1/auth/google/callback").send({ code: "abc", state });
    expect(first.status).toBe(200);
    const replay = await request(app).post("/v1/auth/google/callback").send({ code: "abc", state });
    expect(replay.status).toBe(400);
    expect(replay.body.code).toBe("google_state_invalid");
  });

  it("links an existing Nelabs account and issues a session", async () => {
    await systemQuery(`INSERT INTO merchant (id, name, status) VALUES ('tnt_google', 'Google Merchant', 'active')`);
    await systemQuery(
      `INSERT INTO console_user (id, merchant_id, email, name, role, status, totp_secret, password_hash, must_change_password, auth_provider)
       VALUES ('usr_google', 'tnt_google', 'google@example.com', 'Google Owner', 'owner', 'active', 'legacy', $1, false, 'password')`,
      [hashPassword("internal-only-pass-1")]);
    const app = createApp({ firebase: googleFake(), googleExchangeCode: async () => "google-id-token" });
    const { state } = await startState(app);
    const done = await request(app).post("/v1/auth/google/callback").send({ code: "good-code", state });
    expect(done.status).toBe(200);
    expect(done.body.session.token).toMatch(/^cs_/);
    expect(done.body.email).toBe("google@example.com");
    const identity = await systemQuery<{ firebase_uid: string; linked_by: string }>(
      `SELECT firebase_uid, linked_by FROM firebase_identity WHERE lower(email) = 'google@example.com'`);
    expect(identity[0]).toMatchObject({ firebase_uid: "fb_google_1", linked_by: "google" });
    const user = await systemQuery<{ auth_provider: string }>(`SELECT auth_provider FROM console_user WHERE id = 'usr_google'`);
    expect(user[0]?.auth_provider).toBe("firebase");
  });

  it("stages a verified signup with an onboarding token for a brand-new Google user", async () => {
    const app = createApp({ firebase: googleFake("new-google@example.com"), googleExchangeCode: async () => "google-id-token" });
    const { state } = await startState(app);
    const done = await request(app).post("/v1/auth/google/callback").send({ code: "good-code", state });
    expect(done.status).toBe(200);
    expect(done.body.onboardingRequired).toBe(true);
    expect(done.body.signupToken).toBeTruthy();
    expect(done.body.session).toBeUndefined();
    const rows = await systemQuery<{ status: string; password_hash: string | null; firebase_uid: string }>(
      `SELECT status, password_hash, firebase_uid FROM signup WHERE lower(email) = 'new-google@example.com'`);
    expect(rows[0]).toMatchObject({ status: "email_verified", password_hash: null, firebase_uid: "fb_google_1" });
    const business = await request(app).get("/v1/signup/business").set("X-Signup-Token", done.body.signupToken);
    expect(business.status).toBe(200);
    expect(business.body.email).toBe("new-google@example.com");
  });
});
