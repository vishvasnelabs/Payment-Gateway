import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import request from "supertest";
import { app, resetForTests, setReaderForTests, setClockForTests } from "../src/app.js";
import { HostileProvider } from "../src/hostile.js";
import { registerEndpoint, enqueue, resetWebhooks, listDeliveries } from "../src/webhooks.js";
import { resetAudit } from "../src/audit.js";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, systemQuery } from "../src/db.js";

const OWNER = "key_tenant_a";
const t0 = new Date("2026-12-08T10:00:00Z");
const valid = { amount: 3300, currency: "INR", method: "upi_collect", reference: "M5" };

beforeEach(() => {
  resetForTests();
  resetWebhooks();
  resetAudit();
  setClockForTests(() => t0);
});

describe("M5 · sign-off check 1 — fifty concurrent identical creates produce one payment", () => {
  it("one payment, fifty responses, no double charge", async () => {
    const responses = await Promise.all(
      Array.from({ length: 50 }, () =>
        request(app).post("/v1/payments").set("X-Api-Key", OWNER)
          .set("Idempotency-Key", "m5-fifty").send(valid)),
    );
    const ids = new Set(responses.map((r) => r.body.id));
    expect(ids.size).toBe(1);
    expect(responses.every((r) => r.status === 201 || r.status === 200)).toBe(true);
    const one = responses.filter((r) => r.status === 201).length;
    expect(one).toBe(1); // exactly one creation, forty-nine replays

    const list = await request(app).get("/v1/payments").set("X-Api-Key", OWNER);
    expect(list.body.total).toBe(1);
  });

  it("a conflicting key under concurrency still returns 409, not a second payment", async () => {
    await request(app).post("/v1/payments").set("X-Api-Key", OWNER)
      .set("Idempotency-Key", "m5-conflict").send(valid);
    const conflicts = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app).post("/v1/payments").set("X-Api-Key", OWNER)
          .set("Idempotency-Key", "m5-conflict").send({ ...valid, amount: 9999 })),
    );
    expect(conflicts.every((r) => r.status === 409)).toBe(true);
    expect(conflicts.every((r) => r.body.code === "idempotency_conflict")).toBe(true);
    const list = await request(app).get("/v1/payments").set("X-Api-Key", OWNER);
    expect(list.body.total).toBe(1);
  });

  it("omitting the key is refused, so idempotency cannot be bypassed silently", async () => {
    const r = await request(app).post("/v1/payments").set("X-Api-Key", OWNER).send(valid);
    expect(r.status).toBe(422);
    expect(r.body.code).toBe("idempotency_key_required");
  });
});

describe("M5 · sign-off check 2 — a timeout yields pending verification with zero retries", () => {
  it("reads once, retries never, and never says FAILED", async () => {
    const created = await request(app).post("/v1/payments").set("X-Api-Key", OWNER)
      .set("Idempotency-Key", "m5-timeout").send(valid);
    const provider = new HostileProvider("timeout");
    setReaderForTests(provider);

    const r = await request(app).post(`/v1/payments/${created.body.id}/verify`).set("X-Api-Key", OWNER);
    expect(r.body.status).toBe("PENDING_VERIFICATION");
    expect(provider.calls).toBe(1); // zero retries inside the request
  });
});

describe("M5 · sign-off check 3 — duplicate webhooks apply once", () => {
  it("the same event delivered twice creates one delivery", () => {
    registerEndpoint("tnt_a", "https://merchant.example/hook");
    const event = { id: "evt_dup", type: "payment.succeeded", payload: { payment_id: "pay_x" } };
    expect(enqueue("tnt_a", event, t0)).toHaveLength(1);
    expect(enqueue("tnt_a", event, t0)).toHaveLength(0);
    expect(enqueue("tnt_a", { ...event, id: "evt_dup" }, t0)).toHaveLength(0);
    expect(listDeliveries("tnt_a")).toHaveLength(1);
  });
});

describe("M5 · sign-off check 4 — the contract and the implementation agree", () => {
  const specPath = path.resolve(process.cwd(), "../../contracts/openapi.yaml");
  const spec = parse(fs.readFileSync(specPath, "utf8")) as {
    paths: Record<string, Record<string, { responses?: Record<string, unknown> }>>;
    components: { schemas: Record<string, { required?: string[]; properties?: Record<string, unknown> }> };
  };

  /**
   * Routes the frozen spec documents but this phase does not build, each with
   * the phase that owns it. Anything not on this list must exist, and anything
   * on it must still be absent — so the list cannot rot in either direction.
   */
  const DEFERRED: Record<string, string> = {
    "GET /v1/settlements": "P10 — reconciliation",
    "GET /v1/costs": "P10 — cost attribution",
    "GET /v1/notifications": "P8 — merchant console",
    "PATCH /v1/notifications/preferences": "P8 — merchant console",
  };

  async function routeExists(method: string, routePath: string): Promise<boolean> {
    const url = routePath.replace(/\{[a-z_]+\}/g, "pay_missing");
    const res = method === "get"
      ? await request(app).get(url)
      : method === "delete" ? await request(app).delete(url) : await request(app).post(url).send({});
    const body = res.body as { code?: string; message?: string };
    return !(res.status === 404 && (body.message === undefined || body.message === "Not Found"));
  }

  it("implements every documented operation that is not explicitly deferred", async () => {
    const problems: string[] = [];
    for (const [routePath, ops] of Object.entries(spec.paths)) {
      for (const method of Object.keys(ops)) {
        if (!["get", "post", "delete", "patch", "put"].includes(method)) continue;
        const key = `${method.toUpperCase()} ${routePath}`;
        const exists = await routeExists(method, routePath);
        if (DEFERRED[key]) {
          if (exists) problems.push(`${key} is implemented but still listed as deferred (${DEFERRED[key]})`);
        } else if (!exists) {
          problems.push(`${key} is documented, not deferred, and not implemented`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("every deferred route names the phase that owns it", () => {
    for (const [route, phase] of Object.entries(DEFERRED)) {
      expect(route).toMatch(/^(GET|POST|DELETE|PATCH|PUT) \//);
      expect(phase).toMatch(/^P\d{1,2} — /);
    }
  });

  it("the error envelope matches the documented Error schema", async () => {
    const required = spec.components.schemas.Error!.required!;
    expect(required).toEqual(["type", "code", "message", "retriable", "request_id"]);
    const r = await request(app).get("/v1/payments");
    expect(r.status).toBe(401);
    for (const field of required) expect(r.body).toHaveProperty(field);
  });

  it("the documented status enum matches the state machine", async () => {
    const payment = spec.components.schemas.Payment!.properties!.status as { enum: string[] };
    const { STATUSES } = await import("../src/machine.js");
    expect([...payment.enum].sort()).toEqual([...STATUSES].sort());
  });
});

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

describeDb("M5 · sign-off check 5 — the database refuses to edit the audit log", () => {
  beforeAll(async () => {
    poolFor(url!);
    await migrate();
    await systemQuery("INSERT INTO merchant (id,name) VALUES ('tnt_a','A'),('tnt_b','B') ON CONFLICT DO NOTHING");
  });
  afterAll(async () => { await closePool(); });

  it("rejects an UPDATE on audit_event", async () => {
    const id = "aud_" + Date.now();
    await systemQuery(`INSERT INTO audit_event (id, merchant_id, action, actor, target, prev_hash, hash)
      VALUES ($1,'tnt_a','payment.created','key_1','pay_1',$2,$3)`,
      [id, "0".repeat(64), "a".repeat(64)]);
    await expect(systemQuery("UPDATE audit_event SET action = 'tampered' WHERE id = $1", [id]))
      .rejects.toThrow(/append-only/i);
  });

  it("rejects a DELETE on audit_event", async () => {
    const rows = await systemQuery<{ id: string }>("SELECT id FROM audit_event LIMIT 1");
    await expect(systemQuery("DELETE FROM audit_event WHERE id = $1", [rows[0]!.id]))
      .rejects.toThrow(/append-only/i);
  });

  it("still allows an append", async () => {
    await systemQuery(`INSERT INTO audit_event (id, merchant_id, action, actor, target, prev_hash, hash)
      VALUES ($1,'tnt_a','payment.verified','key_1','pay_1',$2,$3)`,
      ["aud_" + (Date.now() + 1), "a".repeat(64), "b".repeat(64)]);
    const rows = await systemQuery<{ n: number }>("SELECT count(*)::int AS n FROM audit_event WHERE merchant_id='tnt_a'");
    expect(rows[0]!.n).toBeGreaterThanOrEqual(2);
  });
});
