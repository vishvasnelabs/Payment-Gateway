import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { createLogger } from "../src/log.js";
import { createSessionStore } from "../src/session.js";
import { UpstreamRefused, UpstreamUnknown } from "../src/platform.js";
import { toEngineConnector, toEngineApiKey, toEngineListOf } from "../src/adapters/screens.js";
import type { Config } from "../src/config.js";

const config: Config = {
  port: 8788, env: "test", platformUrl: "http://p", platformKey: "k",
  sessionSecret: "s".repeat(32), consoleOrigin: "http://localhost:9110",
  upstreamTimeoutMs: 50, webRoot: "", themeFile: "", featureFile: "", defaultTenant: "tnt_a", allowDevSession: true,
};

const quiet = createLogger("error", () => {});

const appWith = (get: ReturnType<typeof vi.fn>) =>
  createApp({ config, log: quiet, platform: { get, post: vi.fn() } as never, sessions: createSessionStore() });

const signIn = async (a: ReturnType<typeof createApp>, roles: string[] = ["operator"]) => {
  const res = await request(a).post("/api/_dev/session").send({ tenant: "tnt_a", actor: "v", roles });
  const c = res.headers["set-cookie"];
  return Array.isArray(c) ? c[0] : c;
};

describe("provider adapter", () => {
  it("never leaks connector credentials to a merchant", () => {
    const c = toEngineConnector({ provider: "razorpay", name: "Razorpay", status: "active", capabilities: ["card"] });
    expect(c.connector_account_details).toBeNull();
    expect(JSON.stringify(c)).not.toMatch(/secret|key|password/i);
  });

  it("reports a disabled provider as disabled rather than hiding it", () => {
    expect(toEngineConnector({ provider: "paytm", status: "disabled" }).disabled).toBe(true);
    expect(toEngineConnector({ provider: "paytm", status: "active" }).disabled).toBe(false);
  });

  it("names the provider even when the platform omits a display name", () => {
    expect(toEngineConnector({ provider: "iatapay" }).connector_label).toBe("iatapay");
  });
});

describe("api key adapter", () => {
  it("shows a prefix and never a usable key", () => {
    const k = toEngineApiKey({
      id: "key_1", label: "local-owner", role: "owner", prefix: "key_tenant_a",
      status: "active", createdAt: "2026-12-09T00:00:00Z",
    });
    expect(k.prefix).toBe("key_tenant_a");
    expect(JSON.stringify(k)).not.toMatch(/hash/i);
    expect(k.source).toBe("nelabs_platform");
  });

  it("treats anything but active as inactive", () => {
    expect(toEngineApiKey({ id: "k", label: "l", role: "r", prefix: "p", status: "revoked", createdAt: "" }).active).toBe(false);
  });
});

describe("list helper", () => {
  it("returns an empty page rather than undefined", () => {
    expect(toEngineListOf(undefined, (x: unknown) => x)).toEqual({ size: 0, data: [] });
  });
});

describe("GET /api/providers/list", () => {
  it("returns providers in the interface's envelope", async () => {
    const get = vi.fn(async () => ({ data: [{ provider: "razorpay", status: "active", capabilities: ["card"] }] }));
    const a = appWith(get);
    const cookie = await signIn(a);
    const res = await request(a).get("/api/providers/list").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body.size).toBe(1);
    expect(res.body.data[0]).toMatchObject({ connector_name: "razorpay", disabled: false });
  });

  it("distinguishes an unreadable platform from having no providers", async () => {
    const get = vi.fn(async () => { throw new UpstreamUnknown("timeout", "no answer"); });
    const a = appWith(get);
    const cookie = await signIn(a);
    const res = await request(a).get("/api/providers/list").set("Cookie", cookie);
    expect(res.status).toBe(503);
    expect(res.body.data).toBeUndefined();
  });
});

describe("GET /api/api_keys/list", () => {
  it("is refused for an operator and allowed for an admin", async () => {
    const get = vi.fn(async () => ({ data: [] }));
    const a = appWith(get);
    const operator = await signIn(a, ["operator"]);
    const refused = await request(a).get("/api/api_keys/list").set("Cookie", operator);
    expect(refused.status).toBe(403);

    const admin = await signIn(a, ["admin"]);
    const allowed = await request(a).get("/api/api_keys/list").set("Cookie", admin);
    expect(allowed.status).toBe(200);
  });

  it("passes a platform refusal through", async () => {
    const get = vi.fn(async () => { throw new UpstreamRefused(403, "forbidden", "no"); });
    const a = appWith(get);
    const cookie = await signIn(a, ["admin"]);
    const res = await request(a).get("/api/api_keys/list").set("Cookie", cookie);
    expect(res.status).toBe(403);
  });
});

describe("GET /api/webhooks/list", () => {
  it("returns configured endpoints", async () => {
    const get = vi.fn(async () => ({ data: [{ id: "wh_1", url: "https://m.example/hook" }] }));
    const a = appWith(get);
    const cookie = await signIn(a, ["operator"]);
    const res = await request(a).get("/api/webhooks/list").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ id: "wh_1" });
  });

  it("is closed to a viewer", async () => {
    const get = vi.fn(async () => ({ data: [] }));
    const a = appWith(get);
    const cookie = await signIn(a, ["viewer"]);
    const res = await request(a).get("/api/webhooks/list").set("Cookie", cookie);
    expect(res.status).toBe(403);
  });
});
