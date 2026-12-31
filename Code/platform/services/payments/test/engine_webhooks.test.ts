import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { ingestEngineEvent, signEngineBody, verifyEngineSignature, memoryDedupe, resetMemoryDedupe, BadSignature } from "../src/engine_webhooks.js";
import { memoryStore } from "../src/store.js";
import { reset, payments } from "../src/payments.js";
import type { Payment } from "../src/payments.js";

const SECRET = "whsec_engine_test";
const now = new Date("2026-12-08T10:00:00Z");
const nowSeconds = Math.floor(now.getTime() / 1000);
const T0 = Date.parse("2026-12-08T09:59:00Z");

const payment = (over: Partial<Payment> = {}): Payment => ({
  tenantId: "tnt_a", id: "pay_hook_1", status: "PROCESSING", amount: 3000, currency: "INR",
  method: "upi_collect", createdAt: new Date(T0).toISOString(), stateVersion: T0, ...over,
});

const deps = () => ({ store: memoryStore, dedupe: memoryDedupe, secret: SECRET, now: () => now });

function signed(payload: object) {
  const body = JSON.stringify(payload);
  const sig = `t=${nowSeconds},v1=${signEngineBody(SECRET, nowSeconds, body)}`;
  return { body, sig };
}

beforeEach(async () => {
  reset();
  resetMemoryDedupe();
  await memoryStore.insert("tnt_a", payment());
});

describe("signature", () => {
  it("accepts a body signed with the shared secret", async () => {
    const { body, sig } = signed({ event_id: "e1", event_type: "payment_succeeded", payment_id: "pay_hook_1", status: "succeeded", modified_at: "2026-12-08T10:00:10Z" });
    const out = await ingestEngineEvent(body, sig, deps());
    expect(out.result).toBe("applied");
  });

  it("rejects a tampered body", async () => {
    const { sig } = signed({ event_id: "e2", payment_id: "pay_hook_1", status: "succeeded" });
    await expect(ingestEngineEvent(JSON.stringify({ event_id: "e2", payment_id: "pay_hook_1", status: "failed" }), sig, deps()))
      .rejects.toBeInstanceOf(BadSignature);
  });

  it("rejects a signature outside the five-minute window", async () => {
    const body = JSON.stringify({ event_id: "e3", payment_id: "pay_hook_1", status: "succeeded" });
    const old = nowSeconds - 400;
    const sig = `t=${old},v1=${signEngineBody(SECRET, old, body)}`;
    expect(verifyEngineSignature(SECRET, sig, body, nowSeconds)).toBe(false);
  });

  it("rejects a missing signature header", async () => {
    const body = JSON.stringify({ event_id: "e4", payment_id: "pay_hook_1", status: "succeeded" });
    await expect(ingestEngineEvent(body, undefined, deps())).rejects.toBeInstanceOf(BadSignature);
  });
});

describe("applying an event", () => {
  it("moves the payment and records it", async () => {
    const { body, sig } = signed({ event_id: "e5", event_type: "payment_succeeded", payment_id: "pay_hook_1", status: "succeeded", modified_at: "2026-12-08T10:00:10Z" });
    const out = await ingestEngineEvent(body, sig, deps());
    expect(out).toMatchObject({ result: "applied", from: "PROCESSING", to: "SUCCEEDED" });
    expect(payments.findGlobally((p) => p.id === "pay_hook_1")?.status).toBe("SUCCEEDED");
  });

  it("applies the same event only once", async () => {
    const { body, sig } = signed({ event_id: "e6", payment_id: "pay_hook_1", status: "succeeded", modified_at: "2026-12-08T10:00:10Z" });
    await ingestEngineEvent(body, sig, deps());
    const second = await ingestEngineEvent(body, sig, deps());
    expect(second.result).toBe("duplicate_event");
  });

  it("ignores a stale event without moving the payment backwards", async () => {
    const newer = signed({ event_id: "e7", payment_id: "pay_hook_1", status: "succeeded", modified_at: "2026-12-08T10:00:10Z" });
    await ingestEngineEvent(newer.body, newer.sig, deps());
    const older = signed({ event_id: "e8", payment_id: "pay_hook_1", status: "processing", modified_at: "2026-12-08T09:58:00Z" });
    const out = await ingestEngineEvent(older.body, older.sig, deps());
    expect(out.result).toBe("stale");
    expect(payments.findGlobally((p) => p.id === "pay_hook_1")?.status).toBe("SUCCEEDED");
  });

  it("does not turn an unknown status into a failure", async () => {
    const { body, sig } = signed({ event_id: "e9", payment_id: "pay_hook_1", status: "awaiting_nodal_reconciliation", modified_at: "2026-12-08T10:00:10Z" });
    const out = await ingestEngineEvent(body, sig, deps());
    expect(out.result).toBe("unknown_status");
    expect(payments.findGlobally((p) => p.id === "pay_hook_1")?.status).toBe("PROCESSING");
  });

  it("ignores an event for a payment it does not know", async () => {
    const { body, sig } = signed({ event_id: "e10", payment_id: "pay_absent", status: "succeeded" });
    const out = await ingestEngineEvent(body, sig, deps());
    expect(out.result).toBe("unknown_payment");
  });

  it("does not re-apply anything to a terminal payment", async () => {
    await memoryStore.insert("tnt_a", payment({ id: "pay_hook_1", status: "SUCCEEDED" }));
    const { body, sig } = signed({ event_id: "e11", payment_id: "pay_hook_1", status: "failed", modified_at: "2026-12-08T10:00:10Z" });
    const out = await ingestEngineEvent(body, sig, deps());
    expect(out.result).toBe("terminal");
    expect(payments.findGlobally((p) => p.id === "pay_hook_1")?.status).toBe("SUCCEEDED");
  });

  it("flags a late success after a failure as a correction with an incident", async () => {
    await memoryStore.insert("tnt_a", payment({ id: "pay_hook_1", status: "FAILED", stateVersion: T0 }));
    const { body, sig } = signed({ event_id: "e12", payment_id: "pay_hook_1", status: "succeeded", modified_at: "2026-12-08T10:00:10Z" });
    const out = await ingestEngineEvent(body, sig, deps());
    expect(out).toMatchObject({ result: "correction", incident: true, to: "SUCCEEDED" });
  });
});

describe("the HTTP endpoint", () => {
  it("applies a signed event and answers 200", async () => {
    const { createApp } = await import("../src/app.js");
    const app = createApp({ engineWebhookSecret: SECRET, clock: () => now });
    const { body, sig } = signed({ event_id: "h1", event_type: "payment_succeeded", payment_id: "pay_hook_1", status: "succeeded", modified_at: "2026-12-08T10:00:10Z" });
    const r = await request(app).post("/webhooks/engine").set("x-webhook-signature", sig)
      .set("content-type", "application/json").send(body);
    expect(r.status).toBe(200);
    expect(r.body.outcome.result).toBe("applied");
  });

  it("rejects an unsigned or wrongly signed body with 401", async () => {
    const { createApp } = await import("../src/app.js");
    const app = createApp({ engineWebhookSecret: SECRET, clock: () => now });
    const body = JSON.stringify({ event_id: "h2", payment_id: "pay_hook_1", status: "succeeded" });
    const r = await request(app).post("/webhooks/engine").set("content-type", "application/json").send(body);
    expect(r.status).toBe(401);
    expect(r.body.code).toBe("unauthenticated");
  });

  it("answers 503 when the deployment has no webhook secret configured", async () => {
    const { createApp } = await import("../src/app.js");
    const app = createApp({ clock: () => now });
    const r = await request(app).post("/webhooks/engine").set("content-type", "application/json")
      .send(JSON.stringify({ event_id: "h3" }));
    expect(r.status).toBe(503);
  });
});
