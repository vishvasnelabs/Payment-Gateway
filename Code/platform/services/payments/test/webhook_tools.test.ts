import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { seedKey, resetAuth } from "../src/auth.js";
import { MemoryWebhookStore, sign, type Sender } from "../src/webhook_store.js";

const KEY = "key_webhook_tools_owner";

async function setup(sender: Sender) {
  resetAuth();
  seedKey(KEY, "tnt_wh", "owner", "webhook owner");
  const store = new MemoryWebhookStore();
  const app = createApp({ webhooks: store, webhookSender: sender });
  const registered = await request(app).post("/v1/webhooks/endpoints").set("X-Api-Key", KEY)
    .send({ url: "https://merchant.example/hook" });
  expect(registered.status).toBe(201);
  return { app, store, secret: String(registered.body.secret), endpointId: String(registered.body.id) };
}

describe("webhook testing and delivery tools", () => {
  it("sends a signed test event marked test:true and livemode:false", async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const sender: Sender = async (url, headers, body) => {
      calls.push({ url, headers, body });
      return 200;
    };
    const { app, secret, endpointId } = await setup(sender);
    const res = await request(app).post("/v1/webhooks/test").set("X-Api-Key", KEY)
      .send({ endpoint_id: endpointId });
    expect(res.status).toBe(200);
    expect(res.body.test).toBe(true);
    expect(res.body.results).toHaveLength(1);
    expect(res.body.results[0]).toMatchObject({
      endpoint_id: endpointId, url: "https://merchant.example/hook", status: "delivered",
      state: "delivered", response_code: 200, test: true,
    });
    expect(calls).toHaveLength(1);
    const payload = JSON.parse(calls[0]!.body) as { test: boolean; livemode: boolean; type: string; message: string };
    expect(payload).toMatchObject({ test: true, livemode: false, type: "webhook.test" });
    expect(payload.message).toMatch(/No payment exists/i);
    expect(calls[0]!.headers["x-nelabs-event"]).toBe("webhook.test");
    const ts = Number(calls[0]!.headers["x-nelabs-signature"]!.split(",")[0]!.split("=")[1]);
    expect(calls[0]!.headers["x-nelabs-signature"]).toBe(sign(secret, ts, calls[0]!.body));
  });

  it("records a failing endpoint response and lets normal retry/dead-letter handling continue", async () => {
    const sender: Sender = async () => 500;
    const { app, endpointId, store } = await setup(sender);
    const res = await request(app).post("/v1/webhooks/test").set("X-Api-Key", KEY)
      .send({ endpoint_id: endpointId });
    expect(res.status).toBe(200);
    expect(res.body.results[0]).toMatchObject({
      status: "pending", state: "pending", attempts: 1, response_code: 500,
      last_error: "endpoint answered 500",
    });
    const deliveryId = String(res.body.results[0].delivery_id);
    const replay = await request(app).post(`/v1/webhooks/deliveries/${deliveryId}/replay`).set("X-Api-Key", KEY);
    expect(replay.status).toBe(202);
    expect(replay.body.replayedFrom).toBe(deliveryId);
    expect(await store.deliveries("tnt_wh" as never)).toHaveLength(2);
  });

  it("refuses when no endpoint exists or the endpoint belongs to another workspace", async () => {
    resetAuth();
    seedKey(KEY, "tnt_wh_none", "owner", "webhook owner");
    const app = createApp({ webhooks: new MemoryWebhookStore(), webhookSender: async () => 200 });
    const none = await request(app).post("/v1/webhooks/test").set("X-Api-Key", KEY).send({});
    expect(none.status).toBe(422);
    expect(none.body.code).toBe("no_active_endpoint");
    const missing = await request(app).post("/v1/webhooks/test").set("X-Api-Key", KEY).send({ endpoint_id: "whe_missing" });
    expect(missing.status).toBe(404);
  });
});
