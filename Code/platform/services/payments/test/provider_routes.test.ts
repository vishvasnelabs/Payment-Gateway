import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp, type ProviderProvisioner, type ProviderAccount } from "../src/app.js";
import { ProvisioningError } from "../src/provisioning.js";

const OWNER = "key_tenant_a";
const OPERATOR = "key_operator_a";

class FakeProvisioner implements ProviderProvisioner {
  accounts = new Map<string, ProviderAccount>();
  connectCalls: Array<{ tenantId: string; provider: string }> = [];
  failWith: Error | null = null;

  async connect(tenantId: string, provider: string): Promise<ProviderAccount> {
    this.connectCalls.push({ tenantId, provider });
    if (this.failWith) throw this.failWith;
    const account: ProviderAccount = {
      provider, engineMerchantId: `mch_${tenantId}`,
      connectorAccountId: `mca_${tenantId}_${provider}`, credentialVersion: 1, status: "active",
    };
    this.accounts.set(`${tenantId}:${provider}`, account);
    return account;
  }

  async list(tenantId: string): Promise<ProviderAccount[]> {
    return [...this.accounts.entries()].filter(([k]) => k.startsWith(`${tenantId}:`)).map(([, v]) => v);
  }

  async disconnect(tenantId: string, provider: string): Promise<boolean> {
    const key = `${tenantId}:${provider}`;
    if (!this.accounts.has(key)) return false;
    this.accounts.delete(key);
    return true;
  }
}

let app: ReturnType<typeof createApp>;
let provisioner: FakeProvisioner;

beforeEach(() => {
  provisioner = new FakeProvisioner();
  app = createApp({ provisioner });
});

describe("provider onboarding", () => {
  it("connects a provider and returns what was installed, never the credentials", async () => {
    const r = await request(app).post("/v1/providers").set("X-Api-Key", OWNER)
      .send({ provider: "razorpay", credentials: { key_id: "rzp_test_1", key_secret: "shhh" } });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ provider: "razorpay", status: "active", credentialVersion: 1 });
    expect(JSON.stringify(r.body)).not.toContain("shhh");
    expect(JSON.stringify(r.body)).not.toContain("rzp_test_1");
  });

  it("refuses a request with no credentials object", async () => {
    const r = await request(app).post("/v1/providers").set("X-Api-Key", OWNER).send({ provider: "razorpay" });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("invalid_credentials");
    expect(provisioner.connectCalls).toHaveLength(0);
  });

  it("keeps onboarding away from operators", async () => {
    const r = await request(app).post("/v1/providers").set("X-Api-Key", OPERATOR)
      .send({ provider: "razorpay", credentials: { k: "v" } });
    expect(r.status).toBe(403);
    expect(provisioner.connectCalls).toHaveLength(0);
  });

  it("lists only this tenant's accounts", async () => {
    await request(app).post("/v1/providers").set("X-Api-Key", OWNER)
      .send({ provider: "razorpay", credentials: { k: "v" } });
    const mine = await request(app).get("/v1/providers").set("X-Api-Key", OWNER);
    expect(mine.body.data).toHaveLength(1);
    const other = await request(app).get("/v1/providers").set("X-Api-Key", "key_tenant_b");
    expect(other.body.data).toHaveLength(0);
  });

  it("disconnects with 204, and 404 for a provider that is not connected", async () => {
    await request(app).post("/v1/providers").set("X-Api-Key", OWNER)
      .send({ provider: "razorpay", credentials: { k: "v" } });
    const done = await request(app).delete("/v1/providers/razorpay").set("X-Api-Key", OWNER);
    expect(done.status).toBe(204);
    const again = await request(app).delete("/v1/providers/razorpay").set("X-Api-Key", OWNER);
    expect(again.status).toBe(404);
  });

  it("answers 503 rather than 404 when provisioning is not configured on this deployment", async () => {
    const bare = createApp();
    const r = await request(bare).post("/v1/providers").set("X-Api-Key", OWNER)
      .send({ provider: "razorpay", credentials: { k: "v" } });
    expect(r.status).toBe(503);
    expect(r.body.code).toBe("engine_unavailable");
  });

  it("refuses PayU India with the reason instead of installing the wrong connector", async () => {
    const r = await request(app).post("/v1/providers").set("X-Api-Key", OWNER)
      .send({ provider: "payu", credentials: { merchant_key: "k", salt: "s" } });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("provider_not_supported");
    expect(r.body.message).toMatch(/payu global/i);
    expect(provisioner.connectCalls).toHaveLength(0);
  });

  it("says the engine is unreachable when the network call fails, not an internal error", async () => {
    provisioner.failWith = new Error("fetch failed");
    const r = await request(app).post("/v1/providers").set("X-Api-Key", OWNER)
      .send({ provider: "razorpay", credentials: { key_id: "k", key_secret: "s" } });
    expect(r.status).toBe(503);
    expect(r.body.code).toBe("engine_unavailable");
    expect(r.body.message).toMatch(/not reachable/i);
  });

  it("reports a refused connector install as 502 and does not claim activation", async () => {
    provisioner.failWith = new ProvisioningError("connector install failed for razorpay: 401");
    const r = await request(app).post("/v1/providers").set("X-Api-Key", OWNER)
      .send({ provider: "razorpay", credentials: { key_id: "k", key_secret: "s" } });
    expect(r.status).toBe(502);
    expect(r.body.code).toBe("connector_install_failed");
    expect(r.body.message).toMatch(/nothing was activated/i);
    expect(r.body.message).not.toContain("401");
  });
});
