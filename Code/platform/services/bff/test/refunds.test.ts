import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { createLogger } from "../src/log.js";
import { createSessionStore } from "../src/session.js";
import { UpstreamUnknown } from "../src/platform.js";
import type { Config } from "../src/config.js";

const config: Config = {
  port: 8788, env: "test", platformUrl: "http://p", platformKey: "k",
  sessionSecret: "s".repeat(32), consoleOrigin: "http://localhost:9110",
  upstreamTimeoutMs: 50, webRoot: "", themeFile: "", featureFile: "", defaultTenant: "tnt_a", allowDevSession: true,
};

const quiet = createLogger("error", () => {});

const appWith = (get: ReturnType<typeof vi.fn>, post: ReturnType<typeof vi.fn> = vi.fn()) =>
  createApp({ config, log: quiet, platform: { get, post } as never, sessions: createSessionStore() });

const signIn = async (a: ReturnType<typeof createApp>, roles: string[] = ["admin"]) => {
  const res = await request(a).post("/api/_dev/session").send({ tenant: "tnt_a", actor: "v", roles });
  const c = res.headers["set-cookie"];
  return Array.isArray(c) ? c[0] : c;
};

describe("refunds proxy", () => {
  it("lists refunds with the platform's total, not the page length", async () => {
    const get = vi.fn().mockResolvedValue({ total: 42, data: [{ id: "ref_1", status: "PENDING" }] });
    const a = appWith(get);
    const cookie = await signIn(a);

    const res = await request(a).get("/api/refunds").set("Cookie", cookie!);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(42);           // total is the tenant's, not the page's
    expect(res.body.data).toHaveLength(1);
    expect(get).toHaveBeenCalledWith("/v1/refunds", expect.objectContaining({ limit: 50, offset: 0 }));
  });

  it("caps the page size so a caller cannot ask for everything", async () => {
    const get = vi.fn().mockResolvedValue({ total: 0, data: [] });
    const a = appWith(get);
    const cookie = await signIn(a);
    const res = await request(a).get("/api/refunds?limit=5000").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(get).toHaveBeenCalledWith("/v1/refunds", expect.objectContaining({ limit: 100 }));
  });

  it("says the outcome is unknown rather than showing an empty list when the read fails", async () => {
    const get = vi.fn().mockRejectedValue(new UpstreamUnknown("timeout", "upstream timed out"));
    const a = appWith(get);
    const cookie = await signIn(a);
    const res = await request(a).get("/api/refunds").set("Cookie", cookie);
    expect(res.status).toBe(503);
    expect(res.body.error).toBe("outcome_unknown");
    expect(res.body.data).toBeUndefined();     // no empty array that reads as "no refunds"
  });

  it("refuses refund creation for a read-only role", async () => {
    const post = vi.fn();
    const a = appWith(vi.fn(), post);
    const cookie = await signIn(a, ["viewer"]);
    const res = await request(a).post("/api/refunds").set("Cookie", cookie).send({ payment_id: "pay_1" });
    expect(res.status).toBe(403);
    expect(post).not.toHaveBeenCalled();
  });

  it("creates a refund for a writer and records it", async () => {
    const post = vi.fn().mockResolvedValue({ id: "ref_9", status: "PENDING" });
    const a = appWith(vi.fn(), post);
    const cookie = await signIn(a);
    const res = await request(a).post("/api/refunds").set("Cookie", cookie).send({ payment_id: "pay_1" });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe("ref_9");
  });
});
