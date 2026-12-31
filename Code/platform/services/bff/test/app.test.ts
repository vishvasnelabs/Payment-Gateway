import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { createLogger } from "../src/log.js";
import type { Config } from "../src/config.js";

const config: Config = {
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

describe("liveness and readiness", () => {
  it("reports itself alive", async () => {
    const app = createApp({ config, log: quiet });
    const res = await request(app).get("/healthz");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "ok", service: "nelabs-bff" });
  });

  it("is ready only when the platform answers", async () => {
    const platformFetch = vi.fn(async () => new Response("{}", { status: 200 }));
    const app = createApp({ config, log: quiet, platformFetch: platformFetch as unknown as typeof fetch });
    const res = await request(app).get("/readyz");
    expect(res.status).toBe(200);
    expect(platformFetch).toHaveBeenCalledOnce();
  });

  it("is not ready when the platform returns an error", async () => {
    const platformFetch = vi.fn(async () => new Response("{}", { status: 500 }));
    const app = createApp({ config, log: quiet, platformFetch: platformFetch as unknown as typeof fetch });
    const res = await request(app).get("/readyz");
    expect(res.status).toBe(503);
    expect(res.body.upstream).toBe(500);
  });

  it("treats an unreachable platform as unavailable, never as ready", async () => {
    const platformFetch = vi.fn(async () => { throw new Error("ECONNREFUSED"); });
    const app = createApp({ config, log: quiet, platformFetch: platformFetch as unknown as typeof fetch });
    const res = await request(app).get("/readyz");
    expect(res.status).toBe(503);
    expect(res.body.status).toBe("unavailable");
  });

  it("sends the credential to the platform and not into the response", async () => {
    const seen: Array<Record<string, string>> = [];
    const platformFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      seen.push(init?.headers as Record<string, string>);
      return new Response("{}", { status: 200 });
    });
    const app = createApp({ config, log: quiet, platformFetch: platformFetch as unknown as typeof fetch });
    const res = await request(app).get("/readyz");
    expect(seen[0]?.authorization).toBe("Bearer server-side-only");
    expect(JSON.stringify(res.body)).not.toContain("server-side-only");
  });
});

describe("routing and tracing", () => {
  it("answers unknown routes with JSON and a request id, not an HTML error page", async () => {
    const app = createApp({ config, log: quiet });
    const res = await request(app).get("/nope");
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("not_found");
    expect(res.headers["x-request-id"]).toBeTruthy();
    expect(res.body.requestId).toBe(res.headers["x-request-id"]);
  });

  it("honours an inbound request id so support can trace one call", async () => {
    const app = createApp({ config, log: quiet });
    const res = await request(app).get("/healthz").set("x-request-id", "abc-123");
    expect(res.headers["x-request-id"]).toBe("abc-123");
  });
});

describe("adapter boundary", () => {
  // Refunds now have an adapter, so the 501 "not built" path is only reachable for a
  // declared route without a handler - and there are none. What a caller meets today
  // for an unknown /api path is a refusal, which is the safer of the two answers.
  it("refuses an unknown route rather than pretending the resource exists", async () => {
    const app = createApp({ config, log: quiet });
    // Authorisation now runs first, so an anonymous call is refused before routing;
    // the 501 is for a signed-in caller whose adapter genuinely does not exist yet.
    // Refunds are implemented now, so the example is a resource still without an adapter.
    const anon = await request(app).get("/api/settlements-x/list");
    expect(anon.status).toBe(401);

    const signIn = await request(app).post("/api/_dev/session").send({ tenant: "tnt_a", actor: "vishvas" });
    const cookie = signIn.headers["set-cookie"];
    const res = await request(app).get("/api/settlements-x/list").set("Cookie", Array.isArray(cookie) ? cookie[0] : cookie);
    expect(res.status).toBe(403);
    expect(typeof res.body.error).toBe("string");
  });

  it("forbids the browser from reaching any origin but ours", async () => {
    const app = createApp({ config, log: quiet });
    const res = await request(app).get("/healthz");
    const csp = res.headers["content-security-policy"];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    // nothing in the policy may whitelist another origin
    expect(csp).not.toMatch(/http:\/\//);
  });
});

describe("log hygiene", () => {
  it("redacts credentials even when a caller passes them in", () => {
    const lines: string[] = [];
    const log = createLogger("debug", (l) => lines.push(l));
    log.info({
      requestId: "r1",
      authorization: "Bearer secret-token",
      detail: { apiKey: "k-123", cookie: "sess=abc", safe: "visible" },
    } as never);
    const out = lines.join("");
    expect(out).not.toContain("secret-token");
    expect(out).not.toContain("k-123");
    expect(out).not.toContain("sess=abc");
    expect(out).toContain("visible");
    expect(out).toContain("r1");
  });

  it("drops lines below the configured level", () => {
    const lines: string[] = [];
    const log = createLogger("warn", (l) => lines.push(l));
    log.info({ message: "not printed" });
    log.error({ message: "printed" });
    expect(lines.length).toBe(1);
    expect(lines[0]).toContain("printed");
  });
});
