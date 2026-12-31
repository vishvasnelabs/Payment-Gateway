import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { paymentRepo } from "../src/repo.js";
import { PgWebhookStore } from "../src/webhook_store.js";
import { ingestEngineEvent, postgresDedupe, signEngineBody } from "../src/engine_webhooks.js";
import { memoryAudit } from "../src/audit_store.js";
import { list as listAudit, resetAudit } from "../src/audit.js";

/**
 * Webhook order.
 *
 * Two facts a receiver needs and a signature cannot give: which delivery came first, and whether an
 * event arrived after a newer one had already been applied. The first is a per-merchant sequence sent
 * as a header; the second is an audit row, because "our integration saw events out of order" is a fact
 * worth keeping.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

describeDb("webhook event sequence", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  beforeEach(async () => {
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_a','A')");
    await paymentRepo.insert({
      tenantId: "tnt_a", id: "pay_w1", status: "PROCESSING", amount: 1000, currency: "INR",
      method: "upi_collect", reference: "REF-W", createdAt: new Date().toISOString(), stateVersion: 1,
    } as never);
  });
  afterAll(async () => { await closePool(); });

  it("increments per merchant, so a receiver can order by it", async () => {
    const store = new PgWebhookStore();
    const ep = await store.addEndpoint("tnt_a", "https://example.com/hook");

    await paymentRepo.appendEvent("tnt_a", "pay_w1", "CREATED", "PROCESSING", 1, "api");
    await paymentRepo.appendEvent("tnt_a", "pay_w1", "PROCESSING", "SUCCEEDED", 2, "verification");

    const rows = await systemQuery<{ event_sequence: number }>(
      "SELECT event_sequence FROM webhook_delivery WHERE merchant_id = 'tnt_a' ORDER BY event_sequence");
    expect(rows.map((r) => r.event_sequence)).toEqual([1, 2]);
    expect(ep.id).toBeTruthy();
  });

  it("records an out-of-order engine event instead of applying it", async () => {
    resetAudit();
    const body = JSON.stringify({
      // Unique per run: the engine_event table is not truncated between tests, and a repeated id would
      // short-circuit as a duplicate before the ordering check ever runs.
      event_id: "evt_old_" + Date.now(), event_type: "payment_succeeded", payment_id: "pay_w1",
      status: "succeeded", state_version: 1, occurred_at: new Date().toISOString(),
    });
    // The engine signs "t=<seconds>,v1=<hmac>", and the verifier enforces a 300-second tolerance.
    const ts = Math.floor(Date.now() / 1000);
    const signature = `t=${ts},v1=${signEngineBody("secret", ts, body)}`;
    const outcome = await ingestEngineEvent(body, signature, {
      store: {
        findByPublicId: async () => ({
          tenantId: "tnt_a", id: "pay_w1", status: "SUCCEEDED", amount: 1000, currency: "INR",
          method: "upi_collect", createdAt: new Date().toISOString(), stateVersion: 5,
        }),
        insert: async () => {},
        get: async () => null,
      } as never,
      dedupe: postgresDedupe,
      secret: "secret",
      now: () => new Date(),
      audit: memoryAudit,
    });

    expect(outcome).toMatchObject({ result: "stale" });
    const entries = listAudit("tnt_a");
    expect(entries.some((e) => e.action === "webhook.out_of_order")).toBe(true);
  });
});
