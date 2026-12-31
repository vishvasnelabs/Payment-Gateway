import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { createLogger } from "../src/log.js";
import { createSessionStore } from "../src/session.js";
import { createAuditLog } from "../src/audit.js";
import { decide, ROUTES } from "../src/authz.js";
import { UpstreamRefused, UpstreamUnknown } from "../src/platform.js";
import type { Config } from "../src/config.js";

const config: Config = {
  port: 8788, env: "test", platformUrl: "http://platform.test",
  platformKey: "server-only", sessionSecret: "s".repeat(32),
  consoleOrigin: "http://localhost:9110", upstreamTimeoutMs: 50,
  webRoot: "", themeFile: "", featureFile: "", defaultTenant: "tnt_a", allowDevSession: true,
};

const quiet = createLogger("error", () => {});

const session = (roles: Array<"admin" | "operator" | "viewer">, tenant = "tnt_a") => ({
  id: "x".repeat(43), tenant, actor: "vishvas", roles,
  createdAt: Date.now(), lastSeenAt: Date.now(),
});

/* ── Decision 2, test 1: every route declares a role, undeclared are refused ── */

describe("test 1 · route authorisation", () => {
  it("refuses a path that is not in the registry, rather than allowing by default", () => {
    const d = decide({ method: "GET", path: "/api/who-knows", session: session(["admin"]), isProduction: false });
    expect(d).toMatchObject({ allowed: false, status: 403, code: "route_undeclared" });
  });

  it("refuses any method not declared on a declared path", () => {
    const d = decide({ method: "DELETE", path: "/api/payments/list", session: session(["admin"]), isProduction: false });
    expect(d.allowed).toBe(false);
  });

  it("allows a declared read for every merchant role", () => {
    for (const role of ["admin", "operator", "viewer"] as const) {
      expect(decide({ method: "GET", path: "/api/payments/list", session: session([role]), isProduction: false }))
        .toEqual({ allowed: true });
    }
  });

  it("refuses a write to a role without it", () => {
    expect(decide({ method: "POST", path: "/api/refunds/create", session: session(["viewer"]), isProduction: false }))
      .toMatchObject({ allowed: false, status: 403 });
    expect(decide({ method: "POST", path: "/api/refunds/create", session: session(["operator"]), isProduction: false }))
      .toEqual({ allowed: true });
  });

  it("every rule names at least one role, unless it is an admin-only surface", () => {
    for (const rule of ROUTES) {
      if (rule.adminOnly) continue;
      expect(rule.roles.length, `${rule.method} ${rule.path}`).toBeGreaterThan(0);
    }
  });
});

/* ── Decision 2, test 2: tenant comes from the session ─────────────────────── */

describe("test 2 · tenant scoping", () => {
  const app = () => {
    const get = vi.fn(async () => ({ total: 0, data: [] }));
    return createApp({ config, log: quiet, platform: { get, post: vi.fn() } as never, sessions: createSessionStore() });
  };

  const signIn = async (a: ReturnType<typeof createApp>, tenant = "tnt_a") => {
    const res = await request(a).post("/api/_dev/session").send({ tenant, actor: "vishvas" });
    const c = res.headers["set-cookie"];
    return Array.isArray(c) ? c[0] : c;
  };

  it("refuses a request that claims a different tenant in the query", async () => {
    const a = app();
    const cookie = await signIn(a, "tnt_a");
    const res = await request(a).get("/api/payments/list?tenant=tnt_b").set("Cookie", cookie);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("tenant_mismatch");
  });

  it("refuses the same claim in a body", async () => {
    const a = app();
    const cookie = await signIn(a, "tnt_a");
    const res = await request(a).post("/api/refunds/create").send({ tenant: "tnt_b" }).set("Cookie", cookie);
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("tenant_mismatch");
  });

  it("accepts the request when the tenant matches", async () => {
    const a = app();
    const cookie = await signIn(a, "tnt_a");
    const res = await request(a).get("/api/payments/list?tenant=tnt_a").set("Cookie", cookie);
    expect(res.status).toBe(200);
  });
});

/* ── Decision 2, test 3: admin paths refused at the BFF ───────────────────── */

describe("test 3 · admin surface refusal", () => {
  it("refuses an admin path even for an admin session", () => {
    // The operator build is a different process; a merchant session must never
    // reach this surface, whatever role it carries.
    expect(decide({ method: "GET", path: "/api/admin/routing", session: session(["admin"]), isProduction: false }))
      .toMatchObject({ allowed: false, status: 403, code: "forbidden" });
  });
});

/* ── Decision 2, test 4: nothing is reachable without a session ───────────── */

describe("test 4 · unauthenticated refusal", () => {
  it("refuses every /api route without a session", () => {
    for (const rule of ROUTES.filter((r) => !r.devOnly)) {
      const d = decide({ method: rule.method, path: rule.path.replace("*", "x"), session: null, isProduction: false });
      expect(d, `${rule.method} ${rule.path}`).toMatchObject({ allowed: false, status: 401 });
    }
  });

  it("the development bootstrap disappears in production", () => {
    expect(decide({ method: "POST", path: "/api/_dev/session", session: session(["operator"]), isProduction: true }))
      .toMatchObject({ allowed: false, status: 404 });
  });
});

/* ── sign-in ──────────────────────────────────────────────────────────────── */

describe("POST /api/session/login", () => {
  const appWith = (post: ReturnType<typeof vi.fn>) =>
    createApp({ config, log: quiet, platform: { get: vi.fn(), post } as never, sessions: createSessionStore() });

  it("creates a session from a verified identity", async () => {
    const post = vi.fn(async () => ({ tenantId: "tnt_a", userId: "usr_1", email: "op@nelabs.test", roles: ["operator"] }));
    const a = appWith(post);
    const res = await request(a).post("/api/session/login")
      .send({ tenantId: "tnt_a", email: "op@nelabs.test", code: "123456" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, tenant: "tnt_a" });
    expect(res.headers["set-cookie"]).toBeTruthy();
  });

  it("the session it issues then opens the payments list", async () => {
    const post = vi.fn(async () => ({ tenantId: "tnt_a", userId: "usr_1", email: "op@nelabs.test", roles: ["operator"] }));
    const get = vi.fn(async () => ({ total: 0, data: [] }));
    const a = createApp({ config, log: quiet, platform: { get, post } as never, sessions: createSessionStore() });
    const login = await request(a).post("/api/session/login").send({ tenantId: "tnt_a", email: "op@nelabs.test", code: "123456" });
    const cookie = login.headers["set-cookie"];
    const res = await request(a).get("/api/payments/list").set("Cookie", Array.isArray(cookie) ? cookie[0] : cookie);
    expect(res.status).toBe(200);
  });

  it("a refused code is a 401, not a 500 and not a session", async () => {
    const post = vi.fn(async () => { throw new UpstreamRefused(401, "unauthenticated", "invalid credentials"); });
    const a = appWith(post);
    const res = await request(a).post("/api/session/login").send({ tenantId: "tnt_a", email: "x@y.z", code: "000000" });
    expect(res.status).toBe(401);
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("an unreachable platform does not pretend the code was wrong", async () => {
    const post = vi.fn(async () => { throw new UpstreamUnknown("timeout", "no answer"); });
    const a = appWith(post);
    const res = await request(a).post("/api/session/login").send({ tenantId: "tnt_a", email: "x@y.z", code: "123456" });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe("signin_unavailable");
  });

  it("refuses a request missing fields before calling the platform", async () => {
    const post = vi.fn();
    const a = appWith(post);
    const res = await request(a).post("/api/session/login").send({ email: "x@y.z" });
    expect(res.status).toBe(400);
    expect(post).not.toHaveBeenCalled();
  });
});

/* ── audit ────────────────────────────────────────────────────────────────── */

describe("audit trail", () => {
  it("records refusals so an attempt is visible, not silent", async () => {
    const trail = createAuditLog();
    const a = createApp({ config, log: quiet, sessions: createSessionStore(), audit: trail });
    await request(a).get("/api/payments/list");   // anonymous
    const entries = trail.all();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ action: "authz.refused", outcome: "refused" });
    expect(entries[0]!.detail).toMatchObject({ code: "unauthenticated" });
  });

  it("records a successful read with the session's tenant", async () => {
    const trail = createAuditLog();
    const get = vi.fn(async () => ({ total: 0, data: [] }));
    const a = createApp({ config, log: quiet, audit: trail, platform: { get, post: vi.fn() } as never });
    const s = await request(a).post("/api/_dev/session").send({ tenant: "tnt_a", actor: "vishvas" });
    const cookie = s.headers["set-cookie"];
    await request(a).get("/api/payments/list").set("Cookie", Array.isArray(cookie) ? cookie[0] : cookie);
    const read = trail.all().find((e) => e.action === "payment.read");
    expect(read).toMatchObject({ tenant: "tnt_a", outcome: "allowed" });
  });

  it("entries are frozen and cannot be rewritten", () => {
    const trail = createAuditLog();
    const entry = trail.record({
      action: "payment.read", tenant: "tnt_a", actor: "v", role: "operator",
      subject: "pay_1", outcome: "allowed", detail: { scope: "detail" },
    });
    expect(Object.isFrozen(entry)).toBe(true);
    expect(() => { (entry as unknown as { tenant: string }).tenant = "tnt_b"; }).toThrow();
    expect(entry.tenant).toBe("tnt_a");
  });

  it("the returned log is a copy, so callers cannot splice it", () => {
    const trail = createAuditLog();
    trail.record({ action: "payment.read", tenant: "tnt_a", actor: "v", role: "viewer", subject: null, outcome: "allowed", detail: {} });
    const view = trail.all() as unknown as unknown[];
    expect(() => (view as unknown[]).push({})).toThrow();
    expect(trail.all()).toHaveLength(1);
  });

  it("never carries a credential field", () => {
    const trail = createAuditLog();
    const entry = trail.record({
      action: "payment.read", tenant: "tnt_a", actor: "v", role: "operator",
      subject: null, outcome: "allowed", detail: { scope: "list" },
    });
    const serialised = JSON.stringify(entry);
    expect(serialised).not.toMatch(/nlbs_|key_tenant|bearer/i);
  });
});
