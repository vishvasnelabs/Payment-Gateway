import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { EngineError } from "../src/engine_client.js";

/**
 * Payment links.
 *
 * The engine owns the link; Nelabs owns the refusals. Nothing here may report a link as
 * created unless the engine returned one, and a link is never described as paid: that is
 * the payer's action, reported later by the engine.
 */

const OWNER = "key_link_owner";
const VIEWER = "key_link_viewer";

seedKey(OWNER, "tnt_a", "owner", "link owner");
seedKey(VIEWER, "tnt_a", "viewer", "link viewer");

class FakeEngine {
  calls: Array<{ path: string; body: unknown }> = [];
  response: unknown = { payment_link_id: "plink_abc123", link: "https://links.nelabs.test/plink_abc123",
    secure_link: "https://secure.nelabs.test/plink_abc123", payment_id: "pay_link_1" };
  failWith: Error | null = null;

  async createPaymentLink(body: Record<string, unknown>) {
    this.calls.push({ path: "/payments/payment_link", body });
    if (this.failWith) throw this.failWith;
    return this.response;
  }
  async listPaymentLinks(body: Record<string, unknown>) {
    this.calls.push({ path: "/payment_link/list", body });
    if (this.failWith) throw this.failWith;
    return { data: [{ payment_link_id: "plink_abc123", amount: 49900, status: "active" }] };
  }
}

const appWith = (engine: FakeEngine | null) => createApp({ engine: engine as never });

describe("payment links", () => {
  let engine: FakeEngine;
  beforeEach(() => { engine = new FakeEngine(); });

  it("refuses to create or list with no engine, and says why", async () => {
    const app = appWith(null);
    const create = await request(app).post("/v1/payment-links").set("X-Api-Key", OWNER).send({ amount: 49900 });
    expect(create.status).toBe(409);
    expect(create.body.error).toBe("no_engine");
    const list = await request(app).get("/v1/payment-links").set("X-Api-Key", OWNER);
    expect(list.status).toBe(409);
  });

  it("creates a link and returns the engine's own URLs", async () => {
    const app = appWith(engine);
    const res = await request(app).post("/v1/payment-links").set("X-Api-Key", OWNER)
      .send({ amount: 49900, description: "Invoice 1042" });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe("plink_abc123");
    expect(res.body.url).toContain("https://links.nelabs.test/");
    expect(res.body.secureUrl).toContain("https://secure.nelabs.test/");
    expect(engine.calls[0]!.body).toMatchObject({ amount: 49900, currency: "INR", description: "Invoice 1042" });
  });

  it("refuses an amount that is not a positive integer, and a non-INR currency", async () => {
    const app = appWith(engine);
    for (const amount of [0, -1, 12.5, "49900", null]) {
      const res = await request(app).post("/v1/payment-links").set("X-Api-Key", OWNER).send({ amount });
      expect(res.status, String(amount)).toBe(422);
      expect(res.body.code).toBe("invalid_amount");
    }
    const usd = await request(app).post("/v1/payment-links").set("X-Api-Key", OWNER).send({ amount: 1000, currency: "USD" });
    expect(usd.status).toBe(422);
    expect(usd.body.code).toBe("unsupported_currency");
    expect(engine.calls).toHaveLength(0);
  });

  it("does not call a link created when the engine answered without one", async () => {
    engine.response = { payment_link_id: "plink_x" }; // no link
    const app = appWith(engine);
    const res = await request(app).post("/v1/payment-links").set("X-Api-Key", OWNER).send({ amount: 1000 });
    expect(res.status).toBe(502);
    expect(res.body.error).toBe("engine_refused");
  });

  it("passes an engine refusal through as a refusal", async () => {
    engine.failWith = new EngineError(400, "amount below minimum");
    const app = appWith(engine);
    const res = await request(app).post("/v1/payment-links").set("X-Api-Key", OWNER).send({ amount: 100 });
    expect(res.status).toBe(502);
    expect(res.body.message).toContain("amount below minimum");
  });

  it("reports an unanswered engine as unknown, not as created", async () => {
    engine.failWith = new Error("socket hang up");
    const app = appWith(engine);
    const res = await request(app).post("/v1/payment-links").set("X-Api-Key", OWNER).send({ amount: 1000 });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe("engine_unknown");
    expect(res.body).not.toHaveProperty("url");
  });

  it("lets a viewer read the list but not create", async () => {
    const app = appWith(engine);
    expect((await request(app).get("/v1/payment-links").set("X-Api-Key", VIEWER)).status).toBe(200);
    const create = await request(app).post("/v1/payment-links").set("X-Api-Key", VIEWER).send({ amount: 1000 });
    expect(create.status).toBe(403);
  });

  it("records creation in the audit trail, with the amount and the payment it opened", async () => {
    const app = appWith(engine);
    await request(app).post("/v1/payment-links").set("X-Api-Key", OWNER).send({ amount: 25000 });
    const audit = await request(app).get("/v1/audit").set("X-Api-Key", OWNER);
    // The memory audit is process-wide, so take the newest entry for this action.
    const entry = audit.body.data.filter((e: { action: string }) => e.action === "payment_link.created").at(-1);
    expect(entry).toBeTruthy();
    expect(entry.target).toBe("plink_abc123");
    expect(entry.after).toMatchObject({ amount: 25000, currency: "INR", payment_id: "pay_link_1" });
  });
});
