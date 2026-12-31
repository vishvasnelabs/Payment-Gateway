import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import { EngineError } from "../src/engine_client.js";

/**
 * Subscriptions.
 *
 * A subscription is a standing instruction to take money later, so the tests care about two
 * things: the amount and interval are pinned at creation, and every lifecycle change is
 * refused to roles that cannot move money — and is never reported as done unless the engine
 * said so.
 */

const OWNER = "key_sub_owner";
const OPERATOR = "key_sub_operator";
const VIEWER = "key_sub_viewer";

seedKey(OWNER, "tnt_a", "owner", "sub owner");
seedKey(OPERATOR, "tnt_a", "operator", "sub operator");
seedKey(VIEWER, "tnt_a", "viewer", "sub viewer");

class FakeEngine {
  calls: Array<{ path: string; body?: unknown }> = [];
  failWith: Error | null = null;
  createResponse: unknown = { subscription_id: "sub_abc", status: "created" };

  async listSubscriptions() { this.calls.push({ path: "/subscriptions/list" }); return { data: [{ subscription_id: "sub_abc", status: "active" }] }; }
  async getSubscription(id: string) { this.calls.push({ path: `/subscriptions/${id}` }); return { subscription_id: id }; }
  async createSubscription(body: Record<string, unknown>) { this.calls.push({ path: "/subscriptions/create", body }); if (this.failWith) throw this.failWith; return this.createResponse; }
  async subscriptionAction(id: string, action: string) { this.calls.push({ path: `/subscriptions/${id}/${action}` }); if (this.failWith) throw this.failWith; return { subscription_id: id, status: action === "cancel" ? "cancelled" : action === "pause" ? "paused" : "active" }; }
}

const appWith = (engine: FakeEngine | null) => createApp({ engine: engine as never });

describe("subscriptions", () => {
  let engine: FakeEngine;
  beforeEach(() => { engine = new FakeEngine(); });

  it("refuses everything with no engine, and says so", async () => {
    const app = appWith(null);
    expect((await request(app).get("/v1/subscriptions").set("X-Api-Key", OWNER)).status).toBe(409);
    expect((await request(app).post("/v1/subscriptions").set("X-Api-Key", OWNER).send({ amount: 1000, interval: "month" })).status).toBe(409);
    expect((await request(app).post("/v1/subscriptions/sub_1/cancel").set("X-Api-Key", OWNER)).status).toBe(409);
  });

  it("creates one with a pinned amount and interval", async () => {
    const app = appWith(engine);
    const res = await request(app).post("/v1/subscriptions").set("X-Api-Key", OWNER)
      .send({ amount: 49900, interval: "month", description: "Pro plan" });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe("sub_abc");
    expect(engine.calls[0]!.body).toMatchObject({ amount: 49900, currency: "INR", interval: "month", description: "Pro plan" });
  });

  it("refuses an unpinned or nonsensical cadence", async () => {
    const app = appWith(engine);
    for (const body of [{ amount: 0, interval: "month" }, { amount: 12.5, interval: "month" }, { amount: 1000 }, { amount: 1000, interval: "fortnight" }]) {
      const res = await request(app).post("/v1/subscriptions").set("X-Api-Key", OWNER).send(body);
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
    expect(engine.calls).toHaveLength(0);
  });

  it("does not call a subscription created when the engine returned no id", async () => {
    engine.createResponse = { status: "created" };
    const app = appWith(engine);
    const res = await request(app).post("/v1/subscriptions").set("X-Api-Key", OWNER).send({ amount: 1000, interval: "month" });
    expect(res.status).toBe(502);
    expect(res.body.message).toMatch(/without a subscription id/i);
  });

  it("lets an operator pause and resume, and refuses a viewer", async () => {
    const app = appWith(engine);
    expect((await request(app).post("/v1/subscriptions/sub_abc/pause").set("X-Api-Key", OPERATOR)).status).toBe(200);
    expect((await request(app).post("/v1/subscriptions/sub_abc/resume").set("X-Api-Key", OPERATOR)).status).toBe(200);
    expect((await request(app).post("/v1/subscriptions/sub_abc/pause").set("X-Api-Key", VIEWER)).status).toBe(403);
  });

  it("reserves cancellation for roles that can move money", async () => {
    const app = appWith(engine);
    expect((await request(app).post("/v1/subscriptions/sub_abc/cancel").set("X-Api-Key", VIEWER)).status).toBe(403);
    const ok = await request(app).post("/v1/subscriptions/sub_abc/cancel").set("X-Api-Key", OPERATOR);
    expect(ok.status).toBe(200);
    expect(ok.body.cancelled).toBe(true);
  });

  it("passes an engine refusal through, and never as a success", async () => {
    engine.failWith = new EngineError(400, "mandate limit reached");
    const app = appWith(engine);
    const create = await request(app).post("/v1/subscriptions").set("X-Api-Key", OWNER).send({ amount: 1000, interval: "month" });
    expect(create.status).toBe(502);
    expect(create.body.message).toContain("mandate limit reached");
    const pause = await request(app).post("/v1/subscriptions/sub_abc/pause").set("X-Api-Key", OWNER);
    expect(pause.status).toBe(502);
    expect(pause.body).not.toHaveProperty("paused", true);
  });

  it("records creation and each lifecycle change with a name on it", async () => {
    const app = appWith(engine);
    await request(app).post("/v1/subscriptions").set("X-Api-Key", OWNER).send({ amount: 50000, interval: "month" });
    await request(app).post("/v1/subscriptions/sub_abc/pause").set("X-Api-Key", OWNER);
    await request(app).post("/v1/subscriptions/sub_abc/cancel").set("X-Api-Key", OWNER);

    const audit = await request(app).get("/v1/audit").set("X-Api-Key", OWNER);
    const actions = audit.body.data.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["subscription.created", "subscription.paused", "subscription.cancelled"]));
    const created = audit.body.data.filter((e: { action: string }) => e.action === "subscription.created").at(-1);
    expect(created.after).toMatchObject({ amount: 50000, interval: "month" });
  });
});
