import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { createApp } from "../src/app.js";
import { authMode, firebaseStatus, verifyFirebaseIdToken, FirebaseNotConfigured } from "../src/firebase.js";

/** Firebase configuration and token-verification boundaries (no network, no credentials). */

const KEYS = ["FIREBASE_AUTH_MODE", "FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY",
  "FIREBASE_SERVICE_ACCOUNT_FILE", "FIREBASE_WEB_API_KEY"] as const;
const saved: Record<string, string | undefined> = {};
const accountFile = path.join(process.cwd(), ".firebase-test-service-account.json");

beforeEach(() => {
  for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
  fs.rmSync(accountFile, { force: true });
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
  }
  fs.rmSync(accountFile, { force: true });
});

describe("Firebase configuration", () => {
  it("defaults to legacy and ignores an unknown mode", () => {
    expect(authMode()).toBe("legacy");
    process.env.FIREBASE_AUTH_MODE = "something-else";
    expect(authMode()).toBe("legacy");
    process.env.FIREBASE_AUTH_MODE = "hybrid";
    expect(authMode()).toBe("hybrid");
    process.env.FIREBASE_AUTH_MODE = "firebase";
    expect(authMode()).toBe("firebase");
  });

  it("reports exactly what is missing, without any key material", () => {
    const none = firebaseStatus();
    expect(none).toMatchObject({ adminConfigured: false, restConfigured: false, ready: false, mode: "legacy" });
    expect(none.problem).toMatch(/service account is not configured/i);

    process.env.FIREBASE_PROJECT_ID = "payment-gateway-test";
    process.env.FIREBASE_CLIENT_EMAIL = "admin@payment-gateway-test.iam.gserviceaccount.com";
    process.env.FIREBASE_PRIVATE_KEY = "test-key-material";
    const adminOnly = firebaseStatus();
    expect(adminOnly).toMatchObject({ adminConfigured: true, restConfigured: false, ready: false });
    expect(adminOnly.problem).toMatch(/FIREBASE_WEB_API_KEY/);

    process.env.FIREBASE_WEB_API_KEY = "web-key";
    process.env.FIREBASE_AUTH_MODE = "hybrid";
    const ready = firebaseStatus();
    expect(ready).toMatchObject({ adminConfigured: true, restConfigured: true, ready: true, mode: "hybrid",
      projectId: "payment-gateway-test" });
    expect(JSON.stringify(ready)).not.toContain("test-key-material");
    expect(JSON.stringify(ready)).not.toContain("web-key");
  });

  it("reads a service-account file and treats an unreadable one as unconfigured", () => {
    fs.writeFileSync(accountFile, JSON.stringify({ project_id: "file-project", client_email: "x@y.z", private_key: "test-key-material" }));
    process.env.FIREBASE_SERVICE_ACCOUNT_FILE = accountFile;
    process.env.FIREBASE_WEB_API_KEY = "web-key";
    expect(firebaseStatus()).toMatchObject({ adminConfigured: true, projectId: "file-project", ready: true });

    process.env.FIREBASE_SERVICE_ACCOUNT_FILE = path.join(process.cwd(), "nope-not-here.json");
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    expect(firebaseStatus().adminConfigured).toBe(false);
  });

  it("refuses to verify anything that is not a well-formed ID token, and never calls Google without config", async () => {
    await expect(verifyFirebaseIdToken("not-a-token")).rejects.toBeInstanceOf(FirebaseNotConfigured);
    // Three segments but no service account: must refuse before any network call.
    await expect(verifyFirebaseIdToken("aaa.bbb.ccc")).rejects.toBeInstanceOf(FirebaseNotConfigured);
  });

  it("exposes the mode and readiness on /v1/auth/config without secrets", async () => {
    process.env.FIREBASE_AUTH_MODE = "legacy";
    const res = await request(createApp()).get("/v1/auth/config");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ mode: "legacy", passwordLogin: true, passwordResetEnabled: false,
      firebase: { adminConfigured: false, ready: false } });
    expect(JSON.stringify(res.body)).not.toMatch(/PRIVATE KEY|web-key/);
  });
});
