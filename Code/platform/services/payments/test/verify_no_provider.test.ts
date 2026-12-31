import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { createPayment, getPayment, reset } from "../src/payments.js";

/**
 * Verification without a provider.
 *
 * The rule: if nothing was asked, nothing may be claimed. A 409 that changes nothing is
 * the honest answer; a 200 carrying the stored status, or a write of PENDING_VERIFICATION
 * caused by our own silence, would both be lies about a provider response.
 */

const OWNER_A = "key_no_provider_owner_a";
const OWNER_B = "key_no_provider_owner_b";

seedKey(OWNER_A, "tnt_a", "owner", "no-provider owner a");
seedKey(OWNER_B, "tnt_b", "owner", "no-provider owner b");

const app = createApp({}); // no engine: exactly the state this test is about

beforeEach(() => reset());

function aPayment() {
  return createPayment("tnt_a", "idem-no-provider-1", { amount: 250000, currency: "INR", method: "upi_collect", reference: "NP-1" }).payment;
}

describe("whoami", () => {
  it("answers with the tenant and role of the key, and never the key", async () => {
    const res = await request(app).get("/v1/whoami").set("X-Api-Key", OWNER_A);
    expect(res.status).toBe(200);
    expect(res.body.tenantId).toBe("tnt_a");
    expect(res.body.role).toBe("owner");
    expect(res.body.keyId).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toContain(OWNER_A);
  });

  it("is closed to an unknown key", async () => {
    const res = await request(app).get("/v1/whoami").set("X-Api-Key", "not-a-key");
    expect(res.status).toBe(401);
  });
});

describe("verify with an engine attached but no permission in force", () => {
  // The production wiring: an engine URL alone is not a connection.
  const liveish = createApp({ verifyRequiresPermission: true });

  it("refuses, because the merchant has no provider account to ask", async () => {
    const p = aPayment();
    const res = await request(liveish).post(`/v1/payments/${p.id}/verify`).set("X-Api-Key", OWNER_A);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("no_provider");
    expect(getPayment("tnt_a", p.id)!.status).toBe("CREATED");
  });
});

describe("verify with no provider connected", () => {
  it("refuses, says so, and changes nothing", async () => {
    const p = aPayment();
    const before = getPayment("tnt_a", p.id)!;

    const res = await request(app)
      .post(`/v1/payments/${p.id}/verify`)
      .set("X-Api-Key", OWNER_A);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("no_provider");
    expect(res.body.message).toBe("No provider connected — status unchanged");
    expect(res.body.status_unchanged).toBe(true);
    expect(res.body.status).toBe(before.status);

    const after = getPayment("tnt_a", p.id)!;
    expect(after.status).toBe(before.status);
    expect(after.lastVerifiedAt).toBeUndefined();
    expect(after.stateVersion).toBe(before.stateVersion);
  });

  it("writes no audit entry, because nothing happened worth auditing", async () => {
    const p = aPayment();
    const before = await request(app).get("/v1/audit").set("X-Api-Key", OWNER_A);
    const res = await request(app).post(`/v1/payments/${p.id}/verify`).set("X-Api-Key", OWNER_A);
    expect(res.status).toBe(409);
    const after = await request(app).get("/v1/audit").set("X-Api-Key", OWNER_A);
    expect((after.body as { data: unknown[] }).data.length).toBe((before.body as { data: unknown[] }).data.length);
  });

  it("still answers not found for an id that does not exist", async () => {
    const res = await request(app).post("/v1/payments/pay_does_not_exist/verify").set("X-Api-Key", OWNER_A);
    expect(res.status).toBe(404);
  });

  it("cannot verify another tenant's payment", async () => {
    const p = aPayment();
    const res = await request(app).post(`/v1/payments/${p.id}/verify`).set("X-Api-Key", OWNER_B);
    expect(res.status).toBe(404);
    expect(getPayment("tnt_a", p.id)!.status).toBe("CREATED");
  });
});
