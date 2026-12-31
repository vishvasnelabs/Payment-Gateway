import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app, resetForTests, getWebhookStoreForTests } from "../src/app.js";
import {
  resetWebhooks, registerEndpoint, enqueue, attempt, replay, sign, verifySignature,
  BACKOFF_SECONDS, MAX_ATTEMPTS, listDeliveries, type Sender, type Delivery,
} from "../src/webhooks.js";

const KEY = "key_tenant_a";
const now = new Date("2026-12-08T10:00:00Z");
const event = { id: "evt_1", type: "payment.succeeded", payload: { payment_id: "pay_1", amount: 5000 } };

beforeEach(() => {
  resetForTests();
  resetWebhooks();
});

const ok: Sender = async () => 200;
const down: Sender = async () => 500;

describe("signing", () => {
  it("produces a signature the receiver can verify", () => {
    const header = sign("whsec_test", 1_800_000_000, '{"a":1}');
    expect(verifySignature("whsec_test", header, '{"a":1}', 1_800_000_000)).toBe(true);
  });

  it("refuses a tampered body", () => {
    const header = sign("whsec_test", 1_800_000_000, '{"a":1}');
    expect(verifySignature("whsec_test", header, '{"a":2}', 1_800_000_000)).toBe(false);
  });

  it("refuses a wrong secret", () => {
    const header = sign("whsec_test", 1_800_000_000, '{"a":1}');
    expect(verifySignature("whsec_other", header, '{"a":1}', 1_800_000_000)).toBe(false);
  });

  it("refuses a signature older than five minutes", () => {
    const header = sign("whsec_test", 1_800_000_000, '{"a":1}');
    expect(verifySignature("whsec_test", header, '{"a":1}', 1_800_000_301)).toBe(false);
  });
});

describe("outbox behaviour", () => {
  it("queues one delivery per active endpoint and dedupes the same event", () => {
    registerEndpoint("tnt_a", "https://merchant.example/hook");
    expect(enqueue("tnt_a", event, now)).toHaveLength(1);
    expect(enqueue("tnt_a", event, now)).toHaveLength(0); // same event id, no second delivery
    expect(listDeliveries("tnt_a")).toHaveLength(1);
  });

  it("marks delivered on 2xx", async () => {
    registerEndpoint("tnt_a", "https://merchant.example/hook");
    const [d] = enqueue("tnt_a", event, now) as [Delivery];
    expect(await attempt(d, ok, now)).toBe("delivered");
  });

  it("walks the retry ladder and lands in dead letter after eight attempts", async () => {
    registerEndpoint("tnt_a", "https://merchant.example/hook");
    const [d] = enqueue("tnt_a", event, now) as [Delivery];
    let clock = now.getTime();
    for (let i = 1; i <= MAX_ATTEMPTS; i++) {
      clock += (BACKOFF_SECONDS[i - 1] ?? 0) * 1000;
      const state = await attempt(d, down, new Date(clock));
      if (i < MAX_ATTEMPTS) {
        expect(state).toBe("pending");
        expect(d.attempts).toBe(i);
      } else {
        expect(state).toBe("dead");
        expect(d.attempts).toBe(8);
      }
    }
  });

  it("does not queue for an inactive endpoint", () => {
    const ep = registerEndpoint("tnt_a", "https://merchant.example/hook");
    ep.active = false;
    expect(enqueue("tnt_a", event, now)).toHaveLength(0);
  });

  it("replays as a new delivery that keeps the original untouched", async () => {
    registerEndpoint("tnt_a", "https://merchant.example/hook");
    const [d] = enqueue("tnt_a", event, now) as [Delivery];
    await attempt(d, down, now);
    const copy = replay("tnt_a", d.id, now)!;
    expect(copy.id).not.toBe(d.id);
    expect(copy.replayedFrom).toBe(d.id);
    expect(copy.attempts).toBe(0);
    expect(copy.eventId).toBe(d.eventId);
    expect(d.attempts).toBe(1);
  });
});

describe("webhook API", () => {
  it("registers an endpoint and shows the secret once", async () => {
    const r = await request(app).post("/v1/webhooks/endpoints").set("X-Api-Key", KEY)
      .send({ url: "https://merchant.example/hook" });
    expect(r.status).toBe(201);
    expect(r.body.secret).toMatch(/^whsec_/);
    const list = await request(app).get("/v1/webhooks/endpoints").set("X-Api-Key", KEY);
    expect(list.body.data[0].secret).toBeUndefined(); // never listed again
  });

  it("rejects a non-https endpoint", async () => {
    const r = await request(app).post("/v1/webhooks/endpoints").set("X-Api-Key", KEY)
      .send({ url: "http://merchant.example/hook" });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("invalid_endpoint_url");
  });

  it("lists deliveries for the caller's tenant only", async () => {
    const store = getWebhookStoreForTests();
    await store.addEndpoint("tnt_b", "https://other.example/hook");
    await store.emit("tnt_b", event, now);
    const r = await request(app).get("/v1/webhooks/deliveries").set("X-Api-Key", KEY);
    expect(r.status).toBe(200);
    expect(r.body.data).toHaveLength(0);
  });

  it("replays a delivery with 202, and 404 for another tenant's", async () => {
    const store = getWebhookStoreForTests();
    await store.addEndpoint("tnt_a", "https://merchant.example/hook");
    const [d] = await store.emit("tnt_a", event, now) as [Delivery];
    const okRes = await request(app).post(`/v1/webhooks/deliveries/${d.id}/replay`).set("X-Api-Key", KEY);
    expect(okRes.status).toBe(202);
    expect(okRes.body.replayedFrom).toBe(d.id);

    const bad = await request(app).post(`/v1/webhooks/deliveries/${d.id}/replay`).set("X-Api-Key", "key_tenant_b");
    expect(bad.status).toBe(404);
    expect(d.endpointId).toBeTruthy();
  });
});
