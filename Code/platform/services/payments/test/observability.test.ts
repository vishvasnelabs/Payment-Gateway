import { describe, it, expect, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { app, resetForTests } from "../src/app.js";
import { loadConfig, ConfigError, required } from "../src/config.js";
import { logger, setLevel, useMemorySink, redact, newTraceId } from "../src/logger.js";
import { envelope, AppError, STATUS, RETRIABLE, type ErrorCode } from "../src/errors.js";

const OWNER = "key_tenant_a";
const saved = { ...process.env };

beforeEach(() => {
  resetForTests();
  process.env = { ...saved };
});
afterEach(() => {
  process.env = { ...saved };
});

describe("configuration fails fast and names the key", () => {
  it("lists every missing production key in one message", () => {
    process.env.NODE_ENV = "production";
    // Empty, not deleted: the loader also reads .env, and an empty value must
    // count as missing.
    process.env.PLATFORM_DB_PASS = "";
    process.env.DATABASE_URL = "";
    process.env.ENGINE_BASE_URL = "";
    process.env.ENGINE_CLIENT_CERT = "";
    process.env.ENGINE_CLIENT_KEY = "";
    process.env.ENGINE_CA = "";
    try {
      loadConfig();
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      const msg = (e as Error).message;
      expect(msg).toContain("PLATFORM_DB_PASS");
      expect(msg).toContain("ENGINE_BASE_URL");
      expect(msg).toContain("ENGINE_CLIENT_CERT");
      expect(msg).toContain("ENGINE_CA");
    }
  });

  it("names a single missing key too", () => {
    process.env.NODE_ENV = "production";
    process.env.PLATFORM_DB_PASS = "x";
    process.env.ENGINE_BASE_URL = "https://engine.example";
    process.env.ENGINE_CLIENT_CERT = "/c.pem";
    process.env.ENGINE_CLIENT_KEY = "/k.pem";
    process.env.ENGINE_CA = "";
    expect(() => loadConfig()).toThrow(/ENGINE_CA/);
  });

  it("refuses an invalid port rather than listening somewhere unexpected", () => {
    process.env.NODE_ENV = "development";
    process.env.PORT = "eighty";
    expect(() => loadConfig()).toThrow(/PORT \(not a valid port: eighty\)/);
  });

  it("refuses an unknown log level", () => {
    process.env.LOG_LEVEL = "verbose";
    expect(() => loadConfig()).toThrow(/LOG_LEVEL/);
  });

  it("resolves in development without production keys", () => {
    process.env.NODE_ENV = "development";
    const c = loadConfig();
    expect(c.port).toBeGreaterThan(0);
    expect(["debug", "info", "warn", "error"]).toContain(c.logLevel);
  });

  it("required() throws a ConfigError that carries the key name", () => {
    expect(() => required("DEFINITELY_NOT_SET_ANYWHERE")).toThrow(/DEFINITELY_NOT_SET_ANYWHERE/);
  });
});

describe("logging", () => {
  it("writes JSON lines carrying the trace id", () => {
    const lines = useMemorySink();
    logger({ traceId: "req_abc", component: "test" }).info("hello", { n: 1 });
    expect(lines[0]).toMatchObject({ level: "info", msg: "hello", traceId: "req_abc", n: 1 });
    expect(typeof lines[0]!.ts).toBe("string");
  });

  it("respects the level threshold", () => {
    const lines = useMemorySink();
    setLevel("warn");
    const log = logger();
    log.debug("no");
    log.info("no");
    log.warn("yes");
    log.error("yes");
    expect(lines.map((l) => l.level)).toEqual(["warn", "error"]);
    setLevel("info");
  });

  it("child loggers keep their bindings", () => {
    const lines = useMemorySink();
    logger({ a: 1 }).child({ b: 2 }).info("x");
    expect(lines[0]).toMatchObject({ a: 1, b: 2 });
  });

  it("redacts secrets by field name", () => {
    const out = redact({ password: "hunter2", apiKey: "nlbs_x", nested: { cvv: "123", safe: "ok" } }) as Record<string, unknown>;
    expect(out.password).toBe("[redacted]");
    expect(out.apiKey).toBe("[redacted]");
    expect((out.nested as Record<string, unknown>).cvv).toBe("[redacted]");
    expect((out.nested as Record<string, unknown>).safe).toBe("ok");
  });

  it("redacts a card number hiding in a free-text string", () => {
    const out = redact({ note: "paid with 4111 1111 1111 1111 today" }) as Record<string, string>;
    expect(out.note).not.toContain("4111");
    expect(out.note).toContain("[redacted-number]");
  });

  it("does not mangle a short number that merely looks numeric", () => {
    const out = redact({ note: "order 12345 confirmed" }) as Record<string, string>;
    expect(out.note).toContain("12345");
  });

  it("generates distinct trace ids", () => {
    expect(newTraceId()).not.toBe(newTraceId());
  });
});

describe("trace propagation", () => {
  it("echoes a caller-supplied trace id and mints one when absent", async () => {
    const given = await request(app).get("/v1/payments").set("X-Api-Key", OWNER).set("X-Trace-Id", "req_given");
    expect(given.headers["x-trace-id"]).toBe("req_given");

    const minted = await request(app).get("/v1/payments").set("X-Api-Key", OWNER);
    expect(minted.headers["x-trace-id"]).toMatch(/^req_/);
    expect(minted.headers["x-trace-id"]).not.toBe("req_given");
  });

  it("puts the trace id in the error envelope, not a placeholder", async () => {
    const r = await request(app).get("/v1/payments").set("X-Trace-Id", "req_err_1");
    expect(r.status).toBe(401);
    expect(r.body.request_id).toBe("req_err_1");
  });

  it("logs a request and a response line per call, both with the trace id", async () => {
    const lines = useMemorySink();
    await request(app).get("/v1/payments").set("X-Api-Key", OWNER).set("X-Trace-Id", "req_log_1");
    const mine = lines.filter((l) => l.traceId === "req_log_1");
    expect(mine.some((l) => l.msg === "request")).toBe(true);
    expect(mine.some((l) => l.msg === "response")).toBe(true);
    expect(mine.find((l) => l.msg === "response")).toMatchObject({ status: 200 });
  });
});

describe("error taxonomy", () => {
  const codes = Object.keys(STATUS) as ErrorCode[];

  it("every code has a status and a retriable flag", () => {
    expect(codes).toHaveLength(10);
    for (const c of codes) {
      expect(STATUS[c]).toBeGreaterThanOrEqual(400);
      expect(typeof RETRIABLE[c]).toBe("boolean");
    }
  });

  it("only rate limiting and unavailability are retriable, plus internal errors", () => {
    const retriable = codes.filter((c) => RETRIABLE[c]).sort();
    expect(retriable).toEqual(["engine_unavailable", "internal_error", "rate_limited"]);
  });

  it("AppError carries its own status and retriability", () => {
    const e = new AppError("rate_limited", "slow down");
    expect(e.status).toBe(429);
    expect(e.retriable).toBe(true);
    const f = new AppError("forbidden", "no");
    expect(f.status).toBe(403);
    expect(f.retriable).toBe(false);
  });

  it("an unknown throwable becomes internal_error and never leaks its message", () => {
    // Deliberately sensitive-looking, deliberately not credential-shaped: the
    // secrets gate scans this file too.
    const { status, body } = envelope(new Error("upstream refused the handshake for tenant tnt_a"), "req_x");
    expect(status).toBe(500);
    expect(body.code).toBe("internal_error");
    expect(body.message).toBe("an internal error occurred");
    expect(JSON.stringify(body)).not.toContain("handshake");
    expect(body.request_id).toBe("req_x");
  });

  it("a known AppError keeps its code, status and details", () => {
    const { status, body } = envelope(new AppError("idempotency_conflict", "same key, different body", { key: "k1" }), "req_y");
    expect(status).toBe(409);
    expect(body.code).toBe("idempotency_conflict");
    expect(body.details).toEqual({ key: "k1" });
  });

  it("every status the API returns on the tested routes matches its code", async () => {
    const cases: Array<[Promise<request.Response>, number, string]> = [
      [request(app).get("/v1/payments"), 401, "unauthenticated"],
      [request(app).post("/v1/payments").set("X-Api-Key", "key_viewer_a").send({ amount: 100, currency: "INR", method: "card" }), 403, "forbidden"],
      [request(app).get("/v1/payments/pay_missing").set("X-Api-Key", OWNER), 404, "not_found"],
      [request(app).post("/v1/payments").set("X-Api-Key", OWNER).set("Idempotency-Key", "obs-1").send({ amount: 0, currency: "INR", method: "card" }), 422, "amount_out_of_range"],
    ];
    for (const [p, status, code] of cases) {
      const r = await p;
      expect(r.status, code).toBe(status);
      expect(r.body.code, code).toBe(code);
    }
  });
});
