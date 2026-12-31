import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { createLogger } from "../src/log.js";
import { createSessionStore } from "../src/session.js";
import { createPlatformClient, UpstreamRefused, UpstreamUnknown } from "../src/platform.js";
import { toEngineStatus, toEnginePayment, toPlatformQuery, toEngineList } from "../src/adapters/payments.js";
import type { Config } from "../src/config.js";

const baseConfig: Config = {
  port: 8788,
  env: "test",
  platformUrl: "http://platform.test",
  platformKey: "server-side-only",
  sessionSecret: "s".repeat(32),
  consoleOrigin: "http://localhost:9110",
  upstreamTimeoutMs: 50,
  webRoot: "",
  themeFile: "",
  featureFile: "",
  defaultTenant: "tnt_a",
  allowDevSession: true,
};

const quiet = createLogger("error", () => {});

const payment = {
  id: "pay_1", tenantId: "tnt_demo", status: "SUCCEEDED" as const, amount: 150000,
  currency: "INR", method: "upi_intent", provider: "razorpay",
  createdAt: "2026-12-08T10:00:00.000Z", updatedAt: "2026-12-08T10:00:05.000Z",
};

describe("status translation", () => {
  it("never turns an unconfirmed payment into a failure", () => {
    expect(toEngineStatus("PENDING_VERIFICATION")).toBe("processing");
    expect(toEngineStatus("FAILED")).toBe("failed");
  });

  it("keeps our status alongside the engine one", () => {
    const mapped = toEnginePayment(payment);
    expect(mapped.status).toBe("succeeded");
    expect(mapped.nelabs_status).toBe("SUCCEEDED");
  });

  it("marks the record as adapted so support can tell it apart", () => {
    expect(toEnginePayment(payment).source).toBe("nelabs_platform");
  });

  it("carries the amount through untouched — the interface must not rescale money", () => {
    expect(toEnginePayment(payment).amount).toBe(150000);
  });
});

describe("query translation", () => {
  it("turns offset/limit into page/pageSize", () => {
    expect(toPlatformQuery({ offset: 20, limit: 10 })).toMatchObject({ page: 3, pageSize: 10 });
  });

  it("caps the page size so one screen cannot ask for the whole table", () => {
    expect(toPlatformQuery({ limit: 5000 }).pageSize).toBe(100);
  });

  it("uppercases status and keeps provider as the platform spells it", () => {
    expect(toPlatformQuery({ status: "succeeded", connector: "razorpay" }))
      .toMatchObject({ status: "SUCCEEDED", provider: "razorpay" });
  });

  it("ignores junk rather than forwarding it", () => {
    expect(toPlatformQuery({ limit: "abc", offset: -5 })).toMatchObject({ page: 1, pageSize: 10 });
  });
});

describe("list translation", () => {
  it("reports the platform total, not the page length", () => {
    const out = toEngineList({ total: 4231, data: [payment] });
    expect(out.total_count).toBe(4231);
    expect(out.size).toBe(1);
  });

  it("returns an empty page rather than undefined when the platform sends nothing", () => {
    expect(toEngineList({})).toEqual({ size: 0, data: [], total_count: 0 });
  });
});

describe("platform client failure classification", () => {
  it("treats a 4xx as a refusal we can explain", async () => {
    const client = createPlatformClient({
      baseUrl: "http://p", apiKey: "k", timeoutMs: 50,
      fetchImpl: (async () => new Response(JSON.stringify({ error: "forbidden" }), { status: 403 })) as unknown as typeof fetch,
    });
    await expect(client.get("/v1/payments")).rejects.toBeInstanceOf(UpstreamRefused);
  });

  it("treats a 5xx as unknown, not as a failure", async () => {
    const client = createPlatformClient({
      baseUrl: "http://p", apiKey: "k", timeoutMs: 50,
      fetchImpl: (async () => new Response("boom", { status: 500 })) as unknown as typeof fetch,
    });
    const error = (await client.get("/v1/payments").catch((e: unknown) => e)) as UpstreamUnknown;
    expect(error).toBeInstanceOf(UpstreamUnknown);
    expect(error.reason).toBe("server");
  });

  it("sends the credential and never returns it", async () => {
    let seen: Record<string, string> = {};
    const client = createPlatformClient({
      baseUrl: "http://p", apiKey: "secret-key", timeoutMs: 50,
      fetchImpl: (async (_u: string, init: RequestInit) => {
        seen = init.headers as Record<string, string>;
        return new Response(JSON.stringify({ total: 0, data: [] }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const body = await client.get("/v1/payments");
    expect(seen["x-api-key"]).toBe("secret-key");
    expect(JSON.stringify(body)).not.toContain("secret-key");
  });
});

describe("GET /api/payments/list", () => {
  const withSession = async (app: ReturnType<typeof createApp>) => {
    const res = await request(app).post("/api/_dev/session").send({ tenant: "tnt_demo", actor: "vishvas" });
    const cookie = res.headers["set-cookie"];
    return Array.isArray(cookie) ? cookie[0] : cookie;
  };

  it("refuses an unauthenticated request", async () => {
    const app = createApp({ config: baseConfig, log: quiet, platform: { get: vi.fn(), post: vi.fn() } as never });
    const res = await request(app).get("/api/payments/list");
    expect(res.status).toBe(401);
  });

  it("returns payments in the interface's shape for a signed-in merchant", async () => {
    const get = vi.fn(async () => ({ total: 1, data: [payment] }));
    const app = createApp({ config: baseConfig, log: quiet, platform: { get, post: vi.fn() } as never });
    const cookie = await withSession(app);
    const res = await request(app).get("/api/payments/list?offset=0&limit=10").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body.total_count).toBe(1);
    expect(res.body.data[0]).toMatchObject({ payment_id: "pay_1", status: "succeeded", nelabs_status: "SUCCEEDED" });
  });

  it("reports an unreadable platform as unknown, never as an empty list", async () => {
    const get = vi.fn(async () => { throw new UpstreamUnknown("timeout", "no answer"); });
    const app = createApp({ config: baseConfig, log: quiet, platform: { get, post: vi.fn() } as never });
    const cookie = await withSession(app);
    const res = await request(app).get("/api/payments/list").set("Cookie", cookie);
    expect(res.status).toBe(503);
    expect(res.body.error).toBe("outcome_unknown");
    expect(res.body.data).toBeUndefined();
  });

  it("passes a platform refusal through with its status", async () => {
    const get = vi.fn(async () => { throw new UpstreamRefused(403, "forbidden", "no permission"); });
    const app = createApp({ config: baseConfig, log: quiet, platform: { get, post: vi.fn() } as never });
    const cookie = await withSession(app);
    const res = await request(app).get("/api/payments/list").set("Cookie", cookie);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("forbidden");
  });
});

describe("development session bootstrap", () => {
  it("exists outside production so the adapter can be exercised", async () => {
    const app = createApp({ config: baseConfig, log: quiet, sessions: createSessionStore() });
    const res = await request(app).post("/api/_dev/session").send({ tenant: "tnt_demo", actor: "vishvas" });
    expect(res.status).toBe(200);
    expect(res.headers["set-cookie"]).toBeTruthy();
  });

  it("does not exist in production", async () => {
    const app = createApp({ config: { ...baseConfig, env: "production" }, log: quiet, sessions: createSessionStore() });
    const res = await request(app).post("/api/_dev/session").send({ tenant: "tnt_demo", actor: "vishvas" });
    expect(res.status).toBe(404);
  });
});
