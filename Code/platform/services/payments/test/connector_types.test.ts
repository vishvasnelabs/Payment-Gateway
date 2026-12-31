import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";

/**
 * Connector categories.
 *
 * A 3DS authenticator, a fraud engine and a tax processor are not acquirers, and the platform
 * must carry the distinction through to provisioning instead of filing everything as a
 * payment processor. Only the four category types are accepted; anything else is refused.
 */

const OWNER = "key_ctype_owner";
seedKey(OWNER, "tnt_a", "owner", "connector type owner");

class FakeProvisioner {
  seen: Array<{ provider: string; type: string | undefined }> = [];
  async connect(_t: string, provider: string, _c: Record<string, string>, type?: string) {
    this.seen.push({ provider, type });
    return { provider, status: "active", engineMerchantId: "mch", connectorAccountId: "mca", credentialVersion: 1 };
  }
  async list() { return []; }
  async disconnect() { return true; }
}

const appWith = (p: FakeProvisioner) => createApp({ provisioner: p as never });

describe("connector types", () => {
  it("defaults to payment_processor when nothing is said", async () => {
    const prov = new FakeProvisioner();
    const res = await request(appWith(prov)).post("/v1/providers").set("X-Api-Key", OWNER)
      .send({ provider: "razorpay", credentials: { key_id: "k", key_secret: "s" } });
    expect(res.status).toBe(201);
    expect(prov.seen[0]!.type).toBe("payment_processor");
  });

  it("carries each category through to provisioning", async () => {
    const prov = new FakeProvisioner();
    const app = appWith(prov);
    for (const type of ["three_ds", "fraud_risk", "method_authentication", "tax"]) {
      const res = await request(app).post("/v1/providers").set("X-Api-Key", OWNER)
        .send({ provider: "vendor_" + type, connector_type: type, credentials: { key_id: "k", key_secret: "s" } });
      expect(res.status, type).toBe(201);
    }
    expect(prov.seen.map((s) => s.type)).toEqual(["three_ds", "fraud_risk", "method_authentication", "tax"]);
  });

  it("refuses a category it does not know", async () => {
    const prov = new FakeProvisioner();
    const res = await request(appWith(prov)).post("/v1/providers").set("X-Api-Key", OWNER)
      .send({ provider: "razorpay", connector_type: "settlement_engine", credentials: { key_id: "k", key_secret: "s" } });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("invalid_connector_type");
    expect(prov.seen).toHaveLength(0);
  });
});
