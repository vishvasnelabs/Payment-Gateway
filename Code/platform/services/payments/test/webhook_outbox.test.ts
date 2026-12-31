import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { merchantRepo, paymentRepo } from "../src/repo.js";
import { PgWebhookStore, MAX_ATTEMPTS, sign } from "../src/webhook_store.js";
import { drainOnce } from "../src/webhook_worker.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import request from "supertest";

/**
 * The outbox.
 *
 * The claim worth proving is atomicity: a payment that commits has its webhook row in the
 * same transaction, and a payment that never commits leaves no delivery behind. Then the
 * worker: one attempt per pass, backoff between passes, dead after the last rung.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;
const OWNER = "key_outbox_owner";

/** A payment row has to exist before an event can reference it. */
async function aPayment(id: string) {
  await paymentRepo.insert({
    tenantId: "tnt_a", id, status: "CREATED", amount: 150000, currency: "INR",
    method: "upi_collect", createdAt: new Date().toISOString(), stateVersion: 1,
  } as never);
}


seedKey(OWNER, "tnt_a", "owner", "outbox owner");

describeDb("webhook outbox", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  afterAll(async () => { await closePool(); });
  beforeEach(async () => {
    await truncateAll();
    await merchantRepo.upsert("tnt_a", "Tenant A");
    await merchantRepo.upsert("tnt_b", "Tenant B");
  });

  it("writes the delivery in the same transaction as the payment event", async () => {
    const store = new PgWebhookStore();
    await store.addEndpoint("tnt_a", "https://merchant.example/hooks");

    await aPayment("pay_outbox_1");
    await paymentRepo.appendEvent("tnt_a", "pay_outbox_1", null, "CREATED", 1, "api");

    const rows = await systemQuery<{ event_id: string; event_type: string; state: string }>(
      "SELECT event_id, event_type, state FROM webhook_delivery WHERE merchant_id = $1", ["tnt_a"]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.event_id).toBe("pay_outbox_1:1");
    expect(rows[0]!.event_type).toBe("payment.created");
    expect(rows[0]!.state).toBe("pending");
  });

  it("leaves no delivery when the event cannot be written", async () => {
    const store = new PgWebhookStore();
    await store.addEndpoint("tnt_a", "https://merchant.example/hooks");

    // A merchant that does not exist violates the foreign key inside the same transaction.
    await expect(paymentRepo.appendEvent("tnt_missing", "pay_orphan", null, "CREATED", 1, "api")).rejects.toThrow();

    const rows = await systemQuery("SELECT 1 FROM webhook_delivery WHERE merchant_id = $1", ["tnt_missing"]);
    expect(rows).toHaveLength(0);
  });

  it("turns a repeated emit into a no-op", async () => {
    const store = new PgWebhookStore();
    await store.addEndpoint("tnt_a", "https://merchant.example/hooks");
    const event = { id: "evt_1", type: "payment.created", payload: { payment_id: "p1" } };

    const first = await store.emit("tnt_a", event, new Date());
    const second = await store.emit("tnt_a", event, new Date());

    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);
  });

  it("claims a due row once, even with two workers asking together", async () => {
    const store = new PgWebhookStore();
    await store.addEndpoint("tnt_a", "https://merchant.example/hooks");
    await aPayment("pay_claim");
    await paymentRepo.appendEvent("tnt_a", "pay_claim", null, "CREATED", 1, "api");

    const now = new Date(Date.now() + 1000);
    const [a, b] = await Promise.all([store.claimDue(10, now), store.claimDue(10, now)]);
    expect(a.length + b.length).toBe(1);
  });

  it("delivers, then stops claiming the row", async () => {
    const store = new PgWebhookStore();
    await store.addEndpoint("tnt_a", "https://merchant.example/hooks");
    await aPayment("pay_deliver");
    await paymentRepo.appendEvent("tnt_a", "pay_deliver", null, "CREATED", 1, "api");

    const sent: string[] = [];
    const out = await drainOnce({
      store, now: () => new Date(Date.now() + 1000),
      sender: async (u) => { sent.push(u); return 200; },
    });

    expect(out).toEqual({ claimed: 1, delivered: 1, retrying: 0, dead: 0 });
    expect(sent).toEqual(["https://merchant.example/hooks"]);

    const after = await systemQuery<{ state: string }>("SELECT state FROM webhook_delivery");
    expect(after[0]!.state).toBe("delivered");
  });

  it("backs off after a failure, and dies after the last rung", async () => {
    const store = new PgWebhookStore();
    await store.addEndpoint("tnt_a", "https://merchant.example/hooks");
    await aPayment("pay_retry");
    await paymentRepo.appendEvent("tnt_a", "pay_retry", null, "CREATED", 1, "api");

    const failing = async () => 503;
    await drainOnce({ store, sender: failing, now: () => new Date(Date.now() + 1000) });

    const afterFirst = await systemQuery<{ state: string; attempts: number; last_error: string }>(
      "SELECT state, attempts, last_error FROM webhook_delivery");
    expect(afterFirst[0]!.state).toBe("pending");
    expect(afterFirst[0]!.attempts).toBe(1);
    expect(afterFirst[0]!.last_error).toContain("503");

    // Not due yet: a second pass immediately after must claim nothing.
    const early = await drainOnce({ store, sender: failing, now: () => new Date(Date.now() + 2000) });
    expect(early.claimed).toBe(0);

    // Force every remaining rung, then it is dead.
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await systemQuery("UPDATE webhook_delivery SET next_attempt_at = now() - interval '1 second'");
      await drainOnce({ store, sender: failing, now: () => new Date() });
    }
    const afterAll = await systemQuery<{ state: string; attempts: number }>("SELECT state, attempts FROM webhook_delivery");
    expect(afterAll[0]!.state).toBe("dead");
    expect(afterAll[0]!.attempts).toBe(MAX_ATTEMPTS);
  });

  it("survives a restart: a new store sees the pending rows", async () => {
    const first = new PgWebhookStore();
    await first.addEndpoint("tnt_a", "https://merchant.example/hooks");
    await aPayment("pay_restart");
    await paymentRepo.appendEvent("tnt_a", "pay_restart", null, "CREATED", 1, "api");

    const second = new PgWebhookStore();
    const due = await second.claimDue(10, new Date(Date.now() + 1000));
    expect(due).toHaveLength(1);
    expect(due[0]!.eventId).toBe("pay_restart:1");
  });

  it("keeps deliveries inside their merchant", async () => {
    const store = new PgWebhookStore();
    await store.addEndpoint("tnt_a", "https://a.example/hooks");
    await store.addEndpoint("tnt_b", "https://b.example/hooks");
    await aPayment("pay_iso");
    await paymentRepo.appendEvent("tnt_a", "pay_iso", null, "CREATED", 1, "api");

    expect(await store.deliveries("tnt_a")).toHaveLength(1);
    expect(await store.deliveries("tnt_b")).toHaveLength(0);
  });

  it("signs with the endpoint secret a buyer can verify", async () => {
    const store = new PgWebhookStore();
    const ep = await store.addEndpoint("tnt_a", "https://merchant.example/hooks");
    const body = JSON.stringify({ hello: "world" });
    const header = sign(ep.secret, 1_766_000_000, body);
    expect(header).toMatch(/^t=1766000000,v1=[0-9a-f]{64}$/);
  });

  it("never returns the endpoint secret on a list", async () => {
    const app = createApp({});
    const store = new PgWebhookStore();
    // Wire the same durable store the app will use.
    const { setWebhookStore } = await import("../src/app.js");
    setWebhookStore(store);
    await store.addEndpoint("tnt_a", "https://merchant.example/hooks");

    const res = await request(app).get("/v1/webhooks/endpoints").set("X-Api-Key", OWNER);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain("whsec_");
  });
});
