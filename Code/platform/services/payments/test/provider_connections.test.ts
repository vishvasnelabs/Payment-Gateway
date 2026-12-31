import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { MemoryProviderConnectionStore, isUsable } from "../src/provider_connections.js";

/**
 * Connecting a provider.
 *
 * Three rules this covers, because each one is a way a connect screen can lie:
 * a failed verification must leave nothing behind; the secret must never come back; and revoking has to
 * stop authorising, not merely stop displaying.
 */

const OWNER = "key_conn_owner";
const OTHER = "key_conn_other";
seedKey(OWNER, "tnt_a", "owner", "conn owner");
seedKey(OTHER, "tnt_b", "owner", "conn other");

// The verifier only knows Razorpay, and it reaches the network. These tests drive the refusal paths,
// which is the half that must be exactly right — a success path here would be a fabricated provider.
const makeApp = (store = new MemoryProviderConnectionStore()) =>
  createApp({ connections: store });

describe("provider connections", () => {
  let app: ReturnType<typeof makeApp>;
  beforeEach(() => { app = makeApp(); });

  it("refuses a provider this build cannot verify, and writes no connection", async () => {
    const res = await request(app).post("/v1/providers/paytm_business/connections")
      .set("X-Api-Key", OWNER).send({ env: "live", key_id: "x", key_secret: "y" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("unsupported_provider");

    const list = await request(app).get("/v1/providers/paytm_business/connections").set("X-Api-Key", OWNER);
    expect(list.body.data).toEqual([]);
  });

  it("refuses incomplete credentials before asking anyone", async () => {
    const res = await request(app).post("/v1/providers/razorpay/connections")
      .set("X-Api-Key", OWNER).send({ env: "live", key_id: "rzp_live_x" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("malformed_credentials");
  });

  it("refuses an environment nobody defined", async () => {
    const res = await request(app).post("/v1/providers/razorpay/connections")
      .set("X-Api-Key", OWNER).send({ env: "staging", key_id: "a", key_secret: "b" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("invalid_env");
  });

  it("does not show another merchant's connections", async () => {
    const store = new MemoryProviderConnectionStore();
    await store.save({ merchantId: "tnt_a", provider: "razorpay", accountRef: "rzp_live_9k", env: "live",
      keyFingerprint: "abc12345", evidenceRef: "rzp_live_9k#abc12345", methods: ["upi_collect"], flows: ["authorize"],
      verifiedAt: new Date().toISOString(), expiresOn: "2027-12-14" });
    const app2 = makeApp(store);
    const mine = await request(app2).get("/v1/providers/razorpay/connections").set("X-Api-Key", OWNER);
    const theirs = await request(app2).get("/v1/providers/razorpay/connections").set("X-Api-Key", OTHER);
    expect(mine.body.data).toHaveLength(1);
    expect(theirs.body.data).toEqual([]);
  });

  it("keeps the secret out of every response", async () => {
    const store = new MemoryProviderConnectionStore();
    await store.save({ merchantId: "tnt_a", provider: "razorpay", accountRef: "rzp_live_9k", env: "live",
      keyFingerprint: "fp_9f2c1a", evidenceRef: "rzp_live_9k#fp_9f2c1a", methods: ["upi_collect"], flows: ["authorize"],
      verifiedAt: new Date().toISOString(), expiresOn: "2027-12-14" });
    const app2 = makeApp(store);
    const res = await request(app2).get("/v1/providers/razorpay/connections").set("X-Api-Key", OWNER);
    expect(JSON.stringify(res.body)).not.toMatch(/key_secret|rzp_live_9k_secret/);
    expect(res.body.data[0].keyFingerprint).toBe("fp_9f2c1a");
  });

  it("revokes, keeps the row for history, and refuses to re-verify it", async () => {
    const store = new MemoryProviderConnectionStore();
    const saved = await store.save({ merchantId: "tnt_a", provider: "razorpay", accountRef: "rzp_live_9k", env: "live",
      keyFingerprint: "fp_1", evidenceRef: "rzp_live_9k#fp_1", methods: ["upi_collect"], flows: ["authorize"],
      verifiedAt: new Date().toISOString(), expiresOn: "2027-12-14" });
    const app2 = makeApp(store);

    const del = await request(app2).delete(`/v1/providers/razorpay/connections/${saved.id}`).set("X-Api-Key", OWNER);
    expect(del.status).toBe(200);
    expect(del.body.connection.state).toBe("revoked");
    expect(del.body.connection.usable).toBe(false);
    expect(del.body.connection.revokedAt).toBeTruthy();

    const list = await request(app2).get("/v1/providers/razorpay/connections").set("X-Api-Key", OWNER);
    expect(list.body.data).toHaveLength(1);            // history stays
    expect(list.body.data[0].state).toBe("revoked");

    const again = await request(app2).patch(`/v1/providers/razorpay/connections/${saved.id}`)
      .set("X-Api-Key", OWNER).send({ key_id: "rzp_live_new", key_secret: "s" });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("connection_revoked");
  });
});

describe("isUsable", () => {
  const base = { id: "pc_1", merchantId: "t", provider: "razorpay", accountRef: "a", env: "live" as const,
    keyFingerprint: "f", evidenceRef: "e", verifierId: null, methods: [], flows: [],
    verifiedAt: "2026-01-01T00:00:00.000Z", state: "connected" as const, revokedAt: null, createdAt: "2026-01-01T00:00:00.000Z" };

  it("is usable while connected and before its expiry date", () => {
    expect(isUsable({ ...base, expiresOn: "2027-01-01" }, new Date("2026-06-01"))).toBe(true);
  });
  it("is not usable after the expiry date, even though the row still says connected", () => {
    expect(isUsable({ ...base, expiresOn: "2026-05-31" }, new Date("2026-06-01"))).toBe(false);
  });
  it("is never usable once revoked", () => {
    expect(isUsable({ ...base, expiresOn: "2027-01-01", state: "revoked" }, new Date("2026-06-01"))).toBe(false);
  });
});

describe("capabilities", () => {
  it("says what is unavailable and why, rather than omitting it", async () => {
    const res = await request(createApp()).get("/v1/upi/capabilities").set("X-Api-Key", OWNER);
    expect(res.status).toBe(200);
    type Cap = { id: string; available: boolean; reason: string | null };
    const byId = Object.fromEntries((res.body.capabilities as Cap[]).map((c) => [c.id, c])) as Record<string, Cap>;
    expect(byId.upi_collect!.available).toBe(false);
    expect(byId.upi_collect!.reason).toMatch(/no provider is connected/);
    expect(byId.upi_intent!.available).toBe(false);
    expect(byId.upi_intent!.reason).toMatch(/engine pin/);
    expect(byId.dynamic_qr!.reason).toMatch(/engine pin/);
    expect(res.body.connectable).toContain("razorpay");
  });
});
