import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { createLogger } from "../src/log.js";
import { UpstreamRefused, UpstreamUnknown } from "../src/platform.js";
import { toEnginePaymentDetail } from "../src/adapters/payment_detail.js";
import type { Config } from "../src/config.js";

const config: Config = {
  port: 8788, env: "test", platformUrl: "http://platform.test",
  platformKey: "server-side-only", sessionSecret: "s".repeat(32),
  consoleOrigin: "http://localhost:9110", upstreamTimeoutMs: 50,
  webRoot: "", themeFile: "", featureFile: "", defaultTenant: "tnt_a", allowDevSession: true,
};

const quiet = createLogger("error", () => {});

const row = {
  id: "pay_1", tenantId: "tnt_a", status: "PENDING_VERIFICATION" as const, amount: 2500,
  currency: "INR", method: "upi_collect", provider: "razorpay", reference: "SMOKE",
  createdAt: "2026-12-08T08:14:49.321Z", stateVersion: 2,
  engineStatus: "requires_payment_method",
  routingDecision: { provider: "razorpay", because: "single eligible provider" },
};

const withSession = async (app: Parameters<typeof request>[0] extends never ? never : ReturnType<typeof createApp>) => {
  const res = await request(app).post("/api/_dev/session").send({ tenant: "tnt_a", actor: "vishvas" });
  const cookie = res.headers["set-cookie"];
  return Array.isArray(cookie) ? cookie[0] : cookie;
};

describe("detail translation", () => {
  it("does not invent attempts we do not hold", () => {
    const out = toEnginePaymentDetail(row);
    expect(out.attempts).toEqual([]);
    expect(out.attempt_count).toBe(0);
  });

  it("keeps our status and the engine's word for it", () => {
    const out = toEnginePaymentDetail(row);
    expect(out.status).toBe("processing");        // engine vocabulary
    expect(out.nelabs_status).toBe("PENDING_VERIFICATION");
    expect(out.engine_status).toBe("requires_payment_method");
  });

  it("builds the lifecycle from evidence, not from a template", () => {
    const out = toEnginePaymentDetail({ ...row, updatedAt: "2026-12-08T08:16:00.000Z" });
    expect(out.lifecycle).toHaveLength(2);
    expect(out.lifecycle[0]).toMatchObject({ at: row.createdAt, source: "nelabs" });
    expect(out.lifecycle[1]!.at).toBe("2026-12-08T08:16:00.000Z");
  });

  it("does not duplicate a lifecycle entry when nothing changed", () => {
    const out = toEnginePaymentDetail({ ...row, updatedAt: row.createdAt });
    expect(out.lifecycle).toHaveLength(1);
  });

  it("carries the routing decision so the screen can explain the provider", () => {
    expect(toEnginePaymentDetail(row).routing_decision).toMatchObject({ provider: "razorpay" });
  });
});

describe("GET /api/payments/:id", () => {
  it("requires a session", async () => {
    const app = createApp({ config, log: quiet, platform: { get: vi.fn(), post: vi.fn() } as never });
    const res = await request(app).get("/api/payments/pay_1");
    expect(res.status).toBe(401);
  });

  it("returns the payment in the interface's shape", async () => {
    const get = vi.fn(async () => row);
    const app = createApp({ config, log: quiet, platform: { get, post: vi.fn() } as never });
    const cookie = await withSession(app);
    const res = await request(app).get("/api/payments/pay_1").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ payment_id: "pay_1", nelabs_status: "PENDING_VERIFICATION" });
    expect(get).toHaveBeenCalledWith("/v1/payments/pay_1");
  });

  it("names a missing payment as missing", async () => {
    const get = vi.fn(async () => { throw new UpstreamRefused(404, "not_found", "no such payment"); });
    const app = createApp({ config, log: quiet, platform: { get, post: vi.fn() } as never });
    const cookie = await withSession(app);
    const res = await request(app).get("/api/payments/pay_missing").set("Cookie", cookie);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("payment_not_found");
  });

  it("does not report an unreadable platform as a missing payment", async () => {
    const get = vi.fn(async () => { throw new UpstreamUnknown("timeout", "no answer"); });
    const app = createApp({ config, log: quiet, platform: { get, post: vi.fn() } as never });
    const cookie = await withSession(app);
    const res = await request(app).get("/api/payments/pay_1").set("Cookie", cookie);
    expect(res.status).toBe(503);
    expect(res.body.error).toBe("outcome_unknown");
  });

  it("encodes the id rather than trusting it into the upstream path", async () => {
    const get = vi.fn(async () => row);
    const app = createApp({ config, log: quiet, platform: { get, post: vi.fn() } as never });
    const cookie = await withSession(app);
    await request(app).get("/api/payments/pay%2F..%2Fadmin").set("Cookie", cookie);
    const calls = get.mock.calls as unknown as Array<[string]>;
    expect(calls[0]?.[0]).toBe("/v1/payments/pay%2F..%2Fadmin");
  });
});
