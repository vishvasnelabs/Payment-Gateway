import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { PgPaymentStore } from "../src/store.js";
import { createApp } from "../src/app.js";
import { FixedReader } from "../src/engine.js";

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

const valid = { amount: 4200, currency: "INR", method: "upi_intent", reference: "PG-1" };
const now = new Date("2026-12-08T10:00:00Z");

describeDb("the API on Postgres — the same routes, a different store", () => {
  beforeAll(async () => {
    poolFor(url!);
    await migrate();
    await truncateAll();
    await systemQuery("INSERT INTO merchant (id, name) VALUES ('tnt_a','Tenant A'), ('tnt_b','Tenant B')");
  });

  afterAll(async () => { await closePool(); });

  it("creates, reads and replays through the API with the Postgres store", async () => {
    const app = createApp({ store: new PgPaymentStore(), clock: () => now });

    const created = await request(app).post("/v1/payments").set("X-Api-Key", "key_tenant_a")
      .set("Idempotency-Key", "pg-1").send(valid);
    expect(created.status).toBe(201);
    const id = created.body.id as string;

    const replay = await request(app).post("/v1/payments").set("X-Api-Key", "key_tenant_a")
      .set("Idempotency-Key", "pg-1").send(valid);
    expect(replay.status).toBe(200);
    expect(replay.body.id).toBe(id);

    const conflict = await request(app).post("/v1/payments").set("X-Api-Key", "key_tenant_a")
      .set("Idempotency-Key", "pg-1").send({ ...valid, amount: 9999 });
    expect(conflict.status).toBe(409);

    const rows = await systemQuery<{ n: number }>("SELECT count(*)::int AS n FROM payment WHERE merchant_id='tnt_a'");
    expect(rows[0]!.n).toBe(1);
  });

  it("survives a restart: a new app instance on the same database sees the payment", async () => {
    const app = createApp({ store: new PgPaymentStore(), clock: () => now });
    const created = await request(app).post("/v1/payments").set("X-Api-Key", "key_tenant_a")
      .set("Idempotency-Key", "pg-restart").send({ ...valid, reference: "RESTART" });
    const id = created.body.id as string;

    // A fresh application object and a fresh store — nothing shared but the DB.
    const restarted = createApp({ store: new PgPaymentStore(), clock: () => now });
    const read = await request(restarted).get(`/v1/payments/${id}`).set("X-Api-Key", "key_tenant_a");
    expect(read.status).toBe(200);
    expect(read.body.reference).toBe("RESTART");
    expect(read.body.amount).toBe(4200);
  });

  it("writes the state change and the event row together", async () => {
    const app = createApp({ store: new PgPaymentStore(), clock: () => now });
    const created = await request(app).post("/v1/payments").set("X-Api-Key", "key_tenant_a")
      .set("Idempotency-Key", "pg-verify").send({ ...valid, reference: "VERIFY" });
    const id = created.body.id as string;

    const reader = new FixedReader(new Map([[id, { status: "PROCESSING", stateVersion: 1 }]]));
    const verifying = createApp({ store: new PgPaymentStore(), reader: () => reader, clock: () => new Date(now.getTime() + 60_000) });
    const r = await request(verifying).post(`/v1/payments/${id}/verify`).set("X-Api-Key", "key_tenant_a");
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("PROCESSING");

    const events = await systemQuery<{ from_status: string; to_status: string; source: string; state_version: number }>(
      "SELECT from_status, to_status, source, state_version FROM payment_event WHERE payment_id = $1 ORDER BY id", [id]);
    expect(events.map((e) => e.to_status)).toEqual(["CREATED", "PROCESSING"]);
    expect(events[1]!.source).toBe("engine");
    expect(events[1]!.state_version).toBe(1);
  });

  it("an unknown outcome is persisted as PENDING_VERIFICATION, not lost and not failed", async () => {
    const app = createApp({ store: new PgPaymentStore(), clock: () => now });
    const created = await request(app).post("/v1/payments").set("X-Api-Key", "key_tenant_a")
      .set("Idempotency-Key", "pg-unknown").send({ ...valid, reference: "UNKNOWN" });
    const id = created.body.id as string;

    const reader = new FixedReader(new Map([[id, new Error("ETIMEDOUT")]]));
    const verifying = createApp({ store: new PgPaymentStore(), reader: () => reader, clock: () => new Date(now.getTime() + 60_000) });
    const r = await request(verifying).post(`/v1/payments/${id}/verify`).set("X-Api-Key", "key_tenant_a");
    expect(r.body.status).toBe("PENDING_VERIFICATION");

    const restarted = createApp({ store: new PgPaymentStore(), clock: () => now });
    const read = await request(restarted).get(`/v1/payments/${id}`).set("X-Api-Key", "key_tenant_a");
    expect(read.body.status).toBe("PENDING_VERIFICATION");
  });

  it("keeps tenants apart on the real database", async () => {
    const app = createApp({ store: new PgPaymentStore(), clock: () => now });
    const created = await request(app).post("/v1/payments").set("X-Api-Key", "key_tenant_a")
      .set("Idempotency-Key", "pg-tenant").send({ ...valid, reference: "TENANT" });
    const id = created.body.id as string;

    const foreign = await request(app).get(`/v1/payments/${id}`).set("X-Api-Key", "key_tenant_b");
    expect(foreign.status).toBe(404);
    const list = await request(app).get("/v1/payments").set("X-Api-Key", "key_tenant_b");
    expect(list.body.total).toBe(0);
  });

  it("reports which store it is on", async () => {
    const onPg = createApp({ store: new PgPaymentStore() });
    const onMemory = createApp();
    expect((await request(onPg).get("/health")).body.store).toBe("postgres");
    expect((await request(onMemory).get("/health")).body.store).toBe("memory");
  });
});
