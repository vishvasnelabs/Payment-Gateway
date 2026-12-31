import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/password.js";
import type {
  AuthMode, FirebasePort, FirebaseSignIn, FirebaseStatus, FirebaseUserRecord, VerifiedFirebaseUser,
} from "../src/firebase.js";

/**
 * Firebase login and existing-user linking (phase 3).
 *
 * The platform authenticates against Firebase first when hybrid/firebase mode is on, verifies the ID token,
 * and only links an existing local identity after Firebase reports the email verified. A linked account can no
 * longer use its stored local password while Firebase is in use; rollback to legacy still has the hash.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

interface FakeUser { uid: string; email: string; pw: string; emailVerified: boolean; disabled: boolean; tokensValidAfter: string | null }

class FakeFirebase implements FirebasePort {
  mode: AuthMode = "hybrid";
  ready = true;
  users = new Map<string, FakeUser>();
  sent: string[] = [];
  resetSent: Array<{ email: string; continueUrl: string }> = [];
  resetPrepared: string[] = [];
  private seq = 0;

  addUser(email: string, password: string, opts: { emailVerified?: boolean; disabled?: boolean; uid?: string } = {}): FakeUser {
    const key = email.toLowerCase();
    const u: FakeUser = { uid: opts.uid ?? `fb_uid_${++this.seq}`, email: key, pw: password,
      emailVerified: opts.emailVerified ?? false, disabled: opts.disabled ?? false, tokensValidAfter: null };
    this.users.set(key, u);
    return u;
  }
  setPassword(email: string, pw: string): void {
    const u = this.users.get(email.toLowerCase());
    if (u) u.pw = pw;
  }
  private byToken(idToken: string): FakeUser {
    const uid = idToken.startsWith("id:") ? idToken.slice(3) : idToken;
    const u = [...this.users.values()].find((x) => x.uid === uid);
    if (!u) throw Object.assign(new Error("no such token"), { code: "firebase_token_invalid" });
    return u;
  }
  status(): FirebaseStatus {
    return { mode: this.mode, adminConfigured: true, restConfigured: true, ready: this.ready,
      projectId: "payment-gateway-test", problem: this.ready ? null : "test firebase is down" };
  }
  async signUp(email: string, password: string): Promise<FirebaseSignIn> {
    const key = email.toLowerCase();
    if (this.users.has(key)) throw Object.assign(new Error("email exists"), { code: "EMAIL_EXISTS" });
    const u = this.addUser(key, password);
    return { uid: u.uid, idToken: `id:${u.uid}`, email: key, emailVerified: false };
  }
  async signIn(email: string, password: string): Promise<FirebaseSignIn> {
    const u = this.users.get(email.toLowerCase());
    if (!u) throw Object.assign(new Error("email not found"), { code: "EMAIL_NOT_FOUND" });
    if (u.disabled) throw Object.assign(new Error("disabled"), { code: "USER_DISABLED" });
    if (u.pw !== password) throw Object.assign(new Error("wrong password"), { code: "INVALID_LOGIN_CREDENTIALS" });
    return { uid: u.uid, idToken: `id:${u.uid}`, email: u.email, emailVerified: u.emailVerified };
  }
  async sendVerification(idToken: string, continueUrl?: string): Promise<void> {
    this.byToken(idToken);
    this.sent.push(continueUrl ?? "");
  }
  async sendPasswordReset(email: string, continueUrl?: string): Promise<void> {
    const u = this.users.get(email.toLowerCase());
    if (!u) throw Object.assign(new Error("email not found"), { code: "EMAIL_NOT_FOUND" });
    this.resetSent.push({ email: email.toLowerCase(), continueUrl: continueUrl ?? "" });
  }
  async ensureResetAccount(email: string): Promise<void> {
    const key = email.toLowerCase();
    if (!this.users.has(key)) this.addUser(key, "", { emailVerified: false });
    this.resetPrepared.push(key);
  }
  async generateVerificationLink(): Promise<string> { return "https://example.firebaseapp.com/__/auth/action"; }
  async verifyIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
    const u = this.byToken(idToken);
    return { uid: u.uid, email: u.email, emailVerified: u.emailVerified, disabled: u.disabled, signInProvider: "password" };
  }
  async getUser(uid: string): Promise<FirebaseUserRecord> {
    const u = [...this.users.values()].find((x) => x.uid === uid);
    if (!u) throw Object.assign(new Error("no such user"), { code: "auth/user-not-found" });
    return { uid: u.uid, email: u.email, emailVerified: u.emailVerified, disabled: u.disabled,
      tokensValidAfter: u.tokensValidAfter };
  }
}

describeDb("Firebase login and linking", () => {
  const previousMode = process.env.FIREBASE_AUTH_MODE;

  beforeAll(async () => {
    poolFor(url!);
    await migrate();
  });
  beforeEach(async () => {
    await truncateAll();
    process.env.FIREBASE_AUTH_MODE = "hybrid";
  });
  afterAll(async () => {
    if (previousMode === undefined) delete process.env.FIREBASE_AUTH_MODE; else process.env.FIREBASE_AUTH_MODE = previousMode;
    await closePool();
  });

  async function member(merchantId: string, email: string, password: string, opts: { role?: string } = {}): Promise<string> {
    await systemQuery(`INSERT INTO merchant (id, name, status) VALUES ($1, $2, 'active') ON CONFLICT (id) DO NOTHING`,
      [merchantId, merchantId]);
    const id = "usr_" + Math.random().toString(36).slice(2, 8);
    await systemQuery(
      `INSERT INTO console_user (id, merchant_id, email, name, role, status, totp_secret, password_hash)
       VALUES ($1, $2, $3, 'Person', $4, 'active', 'seed', $5)`,
      [id, merchantId, email, opts.role ?? "owner", hashPassword(password)]);
    return id;
  }

  it("links an existing local owner after Firebase verifies the email, then refuses the old local password", async () => {
    await member("tnt_fb", "owner@link.example", "local-pass-2027");
    await member("tnt_fb2", "owner@link.example", "local-pass-2027", { role: "operator" });
    const fb = new FakeFirebase();
    const fbUser = fb.addUser("owner@link.example", "local-pass-2027", { emailVerified: true });
    const app = createApp({ firebase: fb });

    const first = await request(app).post("/v1/auth/login")
      .send({ email: "owner@link.example", password: "local-pass-2027" });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ email: "owner@link.example", role: "owner", tenantId: "tnt_fb" });
    expect(first.body.workspaces).toHaveLength(2);

    const ids = await systemQuery<{ firebase_uid: string; email: string; linked_by: string }>(
      `SELECT firebase_uid, email, linked_by FROM firebase_identity`);
    expect(ids).toEqual([{ firebase_uid: fbUser.uid, email: "owner@link.example", linked_by: "login" }]);
    const owners = await systemQuery<{ merchant_id: string; auth_provider: string; password_hash: string | null }>(
      `SELECT merchant_id, auth_provider, password_hash FROM console_user WHERE email = 'owner@link.example' ORDER BY merchant_id`);
    expect(owners.map((o) => o.auth_provider)).toEqual(["firebase", "firebase"]);
    expect(owners.every((o) => Boolean(o.password_hash))).toBe(true); // kept for rollback to legacy

    const who = await request(app).get("/v1/whoami").set("X-Console-Session", first.body.session.token);
    expect(who.body.authProvider).toBe("firebase");
    expect(who.body.firebaseLinked).toBe(true);

    // Now the Firebase password changes: the old local password must not be a second way in.
    fb.setPassword("owner@link.example", "firebase-only-pass-2027");
    const old = await request(app).post("/v1/auth/login")
      .send({ email: "owner@link.example", password: "local-pass-2027" });
    expect(old.status).toBe(401);
    expect(old.body.code).toBe("invalid_credentials");

    const again = await request(app).post("/v1/auth/login")
      .send({ email: "owner@link.example", password: "firebase-only-pass-2027" });
    expect(again.status).toBe(200);
    expect(again.body.email).toBe("owner@link.example");
  });

  it("keeps unlinked local login working in hybrid until Firebase verifies, then links; firebase mode refuses unverified", async () => {
    await member("tnt_unv", "unv@link.example", "local-pass-2027");
    const fb = new FakeFirebase();
    fb.addUser("unv@link.example", "local-pass-2027", { emailVerified: false });
    const app = createApp({ firebase: fb });

    const local = await request(app).post("/v1/auth/login")
      .send({ email: "unv@link.example", password: "local-pass-2027" });
    expect(local.status).toBe(200);
    expect((await systemQuery(`SELECT 1 FROM firebase_identity`)).length).toBe(0);
    const before = await systemQuery<{ auth_provider: string }>(
      `SELECT auth_provider FROM console_user WHERE email = 'unv@link.example'`);
    expect(before[0]?.auth_provider).toBe("password");

    const missing = await request(app).post("/v1/auth/login")
      .send({ email: "unv@link.example", password: "not-its-pass-2027" });
    expect(missing.status).toBe(401);
    expect(missing.body.code).toBe("invalid_credentials");

    fb.mode = "firebase";
    const noLocal = await request(app).post("/v1/auth/login")
      .send({ email: "unv@link.example", password: "local-pass-2027" });
    expect(noLocal.status).toBe(409);
    expect(noLocal.body.code).toBe("email_unverified");

    fb.mode = "hybrid";
    fb.users.get("unv@link.example")!.emailVerified = true;
    const linked = await request(app).post("/v1/auth/login")
      .send({ email: "unv@link.example", password: "local-pass-2027" });
    expect(linked.status).toBe(200);
    expect((await systemQuery(`SELECT 1 FROM firebase_identity`)).length).toBe(1);
  });

  it("refuses a disabled Firebase account without linking it", async () => {
    await member("tnt_dis", "dis@link.example", "local-pass-2027");
    const fb = new FakeFirebase();
    fb.addUser("dis@link.example", "local-pass-2027", { emailVerified: true, disabled: true });
    const app = createApp({ firebase: fb });
    const res = await request(app).post("/v1/auth/login")
      .send({ email: "dis@link.example", password: "local-pass-2027" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("account_disabled");
    expect((await systemQuery(`SELECT 1 FROM firebase_identity`)).length).toBe(0);
  });

  it("lets an unlinked local account sign in in hybrid when Firebase has no user, and refuses that in firebase mode", async () => {
    await member("tnt_local", "local@link.example", "local-pass-2027");
    const fb = new FakeFirebase();
    const app = createApp({ firebase: fb });
    const hybrid = await request(app).post("/v1/auth/login")
      .send({ email: "local@link.example", password: "local-pass-2027" });
    expect(hybrid.status).toBe(200);
    expect((await systemQuery(`SELECT 1 FROM firebase_identity`)).length).toBe(0);

    fb.mode = "firebase";
    const onlyFirebase = await request(app).post("/v1/auth/login")
      .send({ email: "local@link.example", password: "local-pass-2027" });
    expect(onlyFirebase.status).toBe(401);
    expect(onlyFirebase.body.code).toBe("invalid_credentials");
  });

  it("refuses to overwrite a different Firebase link for the same email", async () => {
    await member("tnt_conf", "conflict@link.example", "local-pass-2027");
    const fb = new FakeFirebase();
    fb.addUser("conflict@link.example", "local-pass-2027", { emailVerified: true });
    await systemQuery(`INSERT INTO firebase_identity (firebase_uid, email, linked_by) VALUES ('fb_other_uid', 'conflict@link.example', 'seed')`);
    const app = createApp({ firebase: fb });
    const res = await request(app).post("/v1/auth/login")
      .send({ email: "conflict@link.example", password: "local-pass-2027" });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("identity_conflict");
    const rows = await systemQuery<{ firebase_uid: string }>(`SELECT firebase_uid FROM firebase_identity`);
    expect(rows.map((r) => r.firebase_uid)).toEqual(["fb_other_uid"]);
  });

  it("connects an existing local account to Firebase with its current password, links after verification", async () => {
    await member("tnt_link", "start@link.example", "local-pass-2027");
    const fb = new FakeFirebase();
    const app = createApp({ firebase: fb });
    const login = await request(app).post("/v1/auth/login")
      .send({ email: "start@link.example", password: "local-pass-2027" });
    expect(login.status).toBe(200);
    const token = login.body.session.token as string;

    const wrong = await request(app).post("/v1/auth/firebase/start-link").set("X-Console-Session", token)
      .send({ current_password: "not-its-pass-2027" });
    expect(wrong.status).toBe(403);
    expect(wrong.body.code).toBe("invalid_password");

    const started = await request(app).post("/v1/auth/firebase/start-link").set("X-Console-Session", token)
      .send({ current_password: "local-pass-2027" });
    expect(started.status).toBe(202);
    expect(started.body.status).toBe("verification_sent");
    expect(fb.sent[0]).toContain("/login?firebase=verified");
    const created = fb.users.get("start@link.example");
    expect(created).toBeTruthy();
    expect(created!.emailVerified).toBe(false);
    // Not linked until Firebase says verified.
    expect((await systemQuery(`SELECT 1 FROM firebase_identity`)).length).toBe(0);

    created!.emailVerified = true;
    const final = await request(app).post("/v1/auth/login")
      .send({ email: "start@link.example", password: "local-pass-2027" });
    expect(final.status).toBe(200);
    expect((await systemQuery<{ auth_provider: string }>(`SELECT auth_provider FROM console_user WHERE email = 'start@link.example'`))[0]?.auth_provider)
      .toBe("firebase");
    expect((await systemQuery(`SELECT 1 FROM firebase_identity`)).length).toBe(1);
  });

  it("reports a clear conflict when start-link finds an existing Firebase account for the email", async () => {
    await member("tnt_dupfb", "exists@link.example", "local-pass-2027");
    const fb = new FakeFirebase();
    fb.addUser("exists@link.example", "another-pass-2027", { emailVerified: false });
    const app = createApp({ firebase: fb });
    const login = await request(app).post("/v1/auth/login")
      .send({ email: "exists@link.example", password: "local-pass-2027" });
    expect(login.status).toBe(200);
    const res = await request(app).post("/v1/auth/firebase/start-link")
      .set("X-Console-Session", login.body.session.token)
      .send({ current_password: "local-pass-2027" });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("firebase_account_exists");
  });

  it("sends a Firebase reset for any registered account, prepares missing Firebase users, and answers every valid email the same way", async () => {
    await member("tnt_reset", "local@reset.example", "local-pass-2027");
    await member("tnt_reset2", "linked@reset.example", "local-pass-2027");
    const fb = new FakeFirebase();
    const linked = fb.addUser("linked@reset.example", "local-pass-2027", { emailVerified: true });
    await systemQuery(
      `INSERT INTO firebase_identity (firebase_uid, email, linked_by) VALUES ($1, 'linked@reset.example', 'seed')`,
      [linked.uid]);
    const app = createApp({ firebase: fb });

    const unknown = await request(app).post("/v1/auth/forgot-password").send({ email: "nobody@reset.example" });
    const local = await request(app).post("/v1/auth/forgot-password").send({ email: "local@reset.example" });
    const known = await request(app).post("/v1/auth/forgot-password").send({ email: "LINKED@reset.example" });
    for (const r of [unknown, local, known]) {
      expect(r.status).toBe(202);
      expect(r.body.ok).toBe(true);
      expect(r.body.message).toMatch(/If that email belongs to a registered Nelabs account/i);
    }
    expect(unknown.body.message).toBe(local.body.message);
    expect(known.body.message).toBe(unknown.body.message);
    expect(fb.resetPrepared).toEqual(["local@reset.example", "linked@reset.example"]);
    expect(fb.users.get("local@reset.example")?.pw).toBe("");
    expect(fb.resetSent).toEqual([
      { email: "local@reset.example", continueUrl: "http://localhost:8787/login?reset=done" },
      { email: "linked@reset.example", continueUrl: "http://localhost:8787/login?reset=done" },
    ]);

    const invalid = await request(app).post("/v1/auth/forgot-password").send({ email: "not-an-email" });
    expect(invalid.status).toBe(422);
    expect(invalid.body.code).toBe("invalid_email");
  });

  it("completes a local-password account reset: new password works, old password fails, old sessions end", async () => {
    const userId = await member("tnt_localreset", "localreset@reset.example", "local-pass-2027");
    const fb = new FakeFirebase();
    const app = createApp({ firebase: fb, firebaseResetCheckMs: 0 });

    const oldLogin = await request(app).post("/v1/auth/login")
      .send({ email: "localreset@reset.example", password: "local-pass-2027" });
    expect(oldLogin.status).toBe(200);
    const oldToken = oldLogin.body.session.token as string;

    const forgot = await request(app).post("/v1/auth/forgot-password").send({ email: "localreset@reset.example" });
    expect(forgot.status).toBe(202);
    expect(fb.resetSent).toEqual([{ email: "localreset@reset.example", continueUrl: "http://localhost:8787/login?reset=done" }]);
    const firebaseUser = fb.users.get("localreset@reset.example")!;
    expect(firebaseUser.emailVerified).toBe(false);

    // The user opens the Firebase reset link (sets a new password, which verifies the email).
    firebaseUser.pw = "new-firebase-pass-2027";
    firebaseUser.emailVerified = true;
    firebaseUser.tokensValidAfter = "2026-12-17T11:30:00.000Z";

    const newLogin = await request(app).post("/v1/auth/login")
      .send({ email: "localreset@reset.example", password: "new-firebase-pass-2027" });
    expect(newLogin.status).toBe(200);
    expect(newLogin.body.email).toBe("localreset@reset.example");

    const identity = await systemQuery<{ linked_by: string }>(
      `SELECT linked_by FROM firebase_identity WHERE lower(email) = 'localreset@reset.example'`);
    expect(identity).toHaveLength(1);
    const providers = await systemQuery<{ auth_provider: string }>(
      `SELECT auth_provider FROM console_user WHERE id = $1`, [userId]);
    expect(providers[0]?.auth_provider).toBe("firebase");

    // The pre-reset session cannot keep reading, and the old local password is no longer a second way in.
    expect((await request(app).get("/v1/whoami").set("X-Console-Session", oldToken)).status).toBe(401);
    const old = await request(app).post("/v1/auth/login")
      .send({ email: "localreset@reset.example", password: "local-pass-2027" });
    expect(old.status).toBe(401);
    expect(old.body.code).toBe("invalid_credentials");
    const again = await request(app).post("/v1/auth/login")
      .send({ email: "localreset@reset.example", password: "new-firebase-pass-2027" });
    expect(again.status).toBe(200);
  });

  it("throttles repeated reset requests without exposing whether the address exists", async () => {
    const fb = new FakeFirebase();
    const app = createApp({ firebase: fb });
    for (let i = 0; i < 5; i++) {
      const r = await request(app).post("/v1/auth/forgot-password").send({ email: "many@reset.example" });
      expect(r.status).toBe(202);
    }
    const sixth = await request(app).post("/v1/auth/forgot-password").send({ email: "many@reset.example" });
    expect(sixth.status).toBe(429);
    expect(sixth.body.code).toBe("too_many_attempts");
    expect(sixth.headers["retry-after"]).toBeDefined();
  });

  it("refuses the reset endpoint honestly in legacy mode and never calls Firebase", async () => {
    await member("tnt_legacy", "legacy@reset.example", "local-pass-2027");
    const fb = new FakeFirebase();
    fb.mode = "legacy";
    const app = createApp({ firebase: fb });
    const res = await request(app).post("/v1/auth/forgot-password").send({ email: "legacy@reset.example" });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("password_reset_unavailable");
    expect(fb.resetSent).toHaveLength(0);
    const login = await request(app).post("/v1/auth/login")
      .send({ email: "legacy@reset.example", password: "local-pass-2027" });
    expect(login.status).toBe(200);
  });

  it("revokes every Nelabs session when Firebase reports a newer tokensValidAfterTime on the next request", async () => {
    const userId = await member("tnt_revoke", "revoke@reset.example", "local-pass-2027");
    const fb = new FakeFirebase();
    const fu = fb.addUser("revoke@reset.example", "local-pass-2027", { emailVerified: true });
    fu.tokensValidAfter = "2026-12-16T10:00:00.000Z";
    const app = createApp({ firebase: fb, firebaseResetCheckMs: 0 });

    const login = await request(app).post("/v1/auth/login")
      .send({ email: "revoke@reset.example", password: "local-pass-2027" });
    expect(login.status).toBe(200);
    const token = login.body.session.token as string;

    const baseline = await systemQuery<{ tokens_valid_after: string | Date }>(
      `SELECT tokens_valid_after FROM firebase_identity WHERE email = 'revoke@reset.example'`);
    expect(new Date(baseline[0]!.tokens_valid_after).toISOString()).toBe("2026-12-16T10:00:00.000Z");

    // A Firebase password reset completes: the password changes and tokensValidAfterTime moves.
    fu.pw = "new-reset-pass-2027";
    fu.tokensValidAfter = "2026-12-17T09:00:00.000Z";

    const old = await request(app).get("/v1/whoami").set("X-Console-Session", token);
    expect(old.status).toBe(401);
    expect(old.body.code).toBe("session_expired");
    const sessions = await systemQuery<{ revoked_at: string | Date | null }>(
      `SELECT revoked_at FROM console_session WHERE user_id = $1`, [userId]);
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every((s) => s.revoked_at !== null)).toBe(true);

    const again = await request(app).post("/v1/auth/login")
      .send({ email: "revoke@reset.example", password: "new-reset-pass-2027" });
    expect(again.status).toBe(200);
    expect((await request(app).get("/v1/whoami").set("X-Console-Session", token)).status).toBe(401);
    expect((await request(app).get("/v1/whoami").set("X-Console-Session", again.body.session.token)).status).toBe(200);
  });

  it("ends older sessions during the first login after a Firebase reset, before issuing the new session", async () => {
    const userId = await member("tnt_loginreset", "loginreset@reset.example", "local-pass-2027");
    const fb = new FakeFirebase();
    const fu = fb.addUser("loginreset@reset.example", "local-pass-2027", { emailVerified: true });
    fu.tokensValidAfter = "2026-12-16T10:00:00.000Z";
    const app = createApp({ firebase: fb, firebaseResetCheckMs: 0 });

    const first = await request(app).post("/v1/auth/login")
      .send({ email: "loginreset@reset.example", password: "local-pass-2027" });
    expect(first.status).toBe(200);
    const oldToken = first.body.session.token as string;

    fu.pw = "new-reset-pass-2027";
    fu.tokensValidAfter = "2026-12-17T09:00:00.000Z";
    const second = await request(app).post("/v1/auth/login")
      .send({ email: "loginreset@reset.example", password: "new-reset-pass-2027" });
    expect(second.status).toBe(200);

    const active = await systemQuery<{ count: number }>(
      `SELECT count(*)::int AS count FROM console_session
        WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()`, [userId]);
    expect(active[0]?.count).toBe(1);
    expect((await request(app).get("/v1/whoami").set("X-Console-Session", oldToken)).status).toBe(401);
    expect((await request(app).get("/v1/whoami").set("X-Console-Session", second.body.session.token)).status).toBe(200);
  });
});
