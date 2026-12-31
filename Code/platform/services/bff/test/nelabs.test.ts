import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { createLogger } from "../src/log.js";
import { createSessionStore } from "../src/session.js";
import { createAuditLog } from "../src/audit.js";
import { UpstreamUnknown } from "../src/platform.js";
import { toEngineQueue, toEngineVerify, toEnginePermission } from "../src/adapters/nelabs.js";
import type { Config } from "../src/config.js";

const config: Config = {
  port: 8788, env: "test", platformUrl: "http://p", platformKey: "k",
  sessionSecret: "s".repeat(32), consoleOrigin: "http://localhost:9110",
  upstreamTimeoutMs: 50, webRoot: "", themeFile: "", featureFile: "", defaultTenant: "tnt_a", allowDevSession: true,
};
const quiet = createLogger("error", () => {});

const report = {
  date: "2026-12-09", generatedAt: "2026-12-09T06:42:14.374Z", total: 3,
  byBucket: { "0-15m": 1, "15m-1h": 0, "1-6h": 2, "6-24h": 0, ">24h": 0 },
  oldestAgeSeconds: 7200, verdict: "unexplained" as const,
  headline: "2 payments unexplained for over an hour.",
  escalated: [], unexplained: [{}, {}],
};

describe("queue translation", () => {
  it("keeps the verdict, because empty and unexplained need different reactions", () => {
    expect(toEngineQueue(report).nelabs_report.verdict).toBe("unexplained");
    expect(toEngineQueue({ ...report, total: 0, verdict: "empty", byBucket: {} }).nelabs_report.verdict).toBe("empty");
  });

  it("reports buckets that hold something and skips empty ones", () => {
    const rows = toEngineQueue(report).data;
    expect(rows.map((r) => r.bucket)).toEqual(["0-15m", "1-6h"]);
  });

  it("counts escalation and unexplained rows without hiding them", () => {
    const q = toEngineQueue(report).nelabs_report;
    expect(q.unexplained_count).toBe(2);
    expect(q.escalated_count).toBe(0);
  });
});

describe("verify translation", () => {
  it("only claims it read the provider when the platform says it did", () => {
    expect(toEngineVerify("pay_1", { status: "SUCCEEDED", verified: true }).verified_by_reading).toBe(true);
    expect(toEngineVerify("pay_1", { status: "SUCCEEDED" }).verified_by_reading).toBe(false);
  });

  it("passes through an unknown observed status rather than inventing one", () => {
    expect(toEngineVerify("pay_1", {}).observed_status).toBe("unknown");
  });
});

describe("permission translation", () => {
  it("explains refusal in the merchant's words, not the schema's", () => {
    const p = toEnginePermission({ provider: "razorpay", status: "revoked" });
    expect(p.summary).toContain("may not be used");
    expect(p.summary).not.toMatch(/no_active_permission|E_[0-9]/);
  });

  it("names the evidence when a provider is usable", () => {
    const p = toEnginePermission({ provider: "razorpay", status: "active", tosVersion: "2026-11" });
    expect(p.summary).toContain("authorisation on file");
    expect(p.summary).toContain("2026-11");
  });
});

describe("routes", () => {
  const signIn = async (a: ReturnType<typeof createApp>, roles: string[]) => {
    const res = await request(a).post("/api/_dev/session").send({ tenant: "tnt_a", actor: "v", roles });
    const c = res.headers["set-cookie"];
    return Array.isArray(c) ? c[0] : c;
  };

  it("serves the queue report", async () => {
    const get = vi.fn(async () => ({ report }));
    const a = createApp({ config, log: quiet, platform: { get, post: vi.fn() } as never, sessions: createSessionStore() });
    const cookie = await signIn(a, ["operator"]);
    const res = await request(a).get("/api/payments/pending").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body.nelabs_report.total).toBe(3);
  });

  it("verifies only for writers, and records who asked", async () => {
    const trail = createAuditLog();
    const post = vi.fn(async () => ({ status: "SUCCEEDED", verified: true, at: "2026-12-09T07:00:00Z" }));
    const a = createApp({ config, log: quiet, platform: { get: vi.fn(), post } as never, sessions: createSessionStore(), audit: trail });

    const viewer = await signIn(a, ["viewer"]);
    expect((await request(a).post("/api/payments/pay_1/verify").set("Cookie", viewer)).status).toBe(403);

    const operator = await signIn(a, ["operator"]);
    const ok = await request(a).post("/api/payments/pay_1/verify").set("Cookie", operator);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ observed_status: "SUCCEEDED", verified_by_reading: true });

    const entry = trail.all().find((e) => e.action === "payment.verify.requested");
    expect(entry).toMatchObject({ subject: "pay_1", outcome: "allowed" });
  });

  it("does not report an unreadable provider as a verified payment", async () => {
    const post = vi.fn(async () => { throw new UpstreamUnknown("timeout", "no answer"); });
    const a = createApp({ config, log: quiet, platform: { get: vi.fn(), post } as never, sessions: createSessionStore() });
    const cookie = await signIn(a, ["operator"]);
    const res = await request(a).post("/api/payments/pay_1/verify").set("Cookie", cookie);
    expect(res.status).toBe(503);
    expect(res.body.error).toBe("outcome_unknown");
  });

  it("serves permissions with the epoch that says how stale they are", async () => {
    const get = vi.fn(async () => ({ data: [{ provider: "razorpay", status: "revoked" }], epoch: 7 }));
    const a = createApp({ config, log: quiet, platform: { get, post: vi.fn() } as never, sessions: createSessionStore() });
    const cookie = await signIn(a, ["admin"]);
    const res = await request(a).get("/api/permissions/list").set("Cookie", cookie);
    expect(res.status).toBe(200);
    expect(res.body.nelabs_epoch).toBe(7);
    expect(res.body.data[0].summary).toContain("may not be used");
  });
});
