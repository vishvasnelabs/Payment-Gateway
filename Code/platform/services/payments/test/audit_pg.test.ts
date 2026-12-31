import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { merchantRepo } from "../src/repo.js";
import { PgAuditStore } from "../src/audit_pg.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import request from "supertest";

/**
 * The audit trail must outlive the process that wrote it.
 *
 * "Survives a restart" is not a claim anyone can check by reading code, so these tests
 * build a second store instance over the same database — which is exactly what a restart
 * does — and read the trail back.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;

describeDb("durable audit trail", () => {
  beforeAll(async () => {
    poolFor(url!);
    await migrate();
  });
  afterAll(async () => { await closePool(); });

  beforeEach(async () => {
    await truncateAll();
    await merchantRepo.upsert("tnt_a", "Tenant A");
    await merchantRepo.upsert("tnt_b", "Tenant B");
  });

  it("survives a new store instance, which is what a restart builds", async () => {
    const first = new PgAuditStore();
    await first.append("tnt_a", "payment.created", "key_abc", "pay_1", undefined, { status: "CREATED" });
    await first.append("tnt_a", "payment.verified", "key_abc", "pay_1", { status: "CREATED" }, { status: "FAILED" });

    const afterRestart = new PgAuditStore();
    const rows = await afterRestart.list("tnt_a");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.action).toBe("payment.created");
    expect(rows[1]!.action).toBe("payment.verified");
    expect(await afterRestart.count()).toBe(2);
  });

  it("keeps one tenant's trail out of another's", async () => {
    const store = new PgAuditStore();
    await store.append("tnt_a", "payment.created", "key_a", "pay_a");
    await store.append("tnt_b", "payment.created", "key_b", "pay_b");

    expect((await store.list("tnt_a")).map((e) => e.target)).toEqual(["pay_a"]);
    expect((await store.list("tnt_b")).map((e) => e.target)).toEqual(["pay_b"]);
    // The chain itself is global, so both entries are in it.
    expect(await store.verifyChain()).toBe(-1);
  });

  it("links each entry to the one before it, across tenants", async () => {
    const store = new PgAuditStore();
    const a = await store.append("tnt_a", "payment.created", "key_a", "pay_a");
    const b = await store.append("tnt_b", "payment.created", "key_b", "pay_b");
    const c = await store.append("tnt_a", "utr.submitted", "key_a", "pay_a");
    expect(a.prevHash).toBe("0".repeat(64));
    expect(b.prevHash).toBe(a.hash);
    expect(c.prevHash).toBe(b.hash);
  });

  it("verifies a chain it wrote itself", async () => {
    const store = new PgAuditStore();
    for (let i = 0; i < 5; i++) {
      await store.append("tnt_a", "payment.created", "key_abc", `pay_${i}`);
    }
    expect(await store.verifyChain()).toBe(-1);
  });

  it("notices a forged row, even one inserted behind the store's back", async () => {
    const store = new PgAuditStore();
    const a = await store.append("tnt_a", "payment.created", "key_abc", "pay_1");

    // An attacker with a psql prompt can INSERT (the trigger only blocks UPDATE/DELETE).
    await systemQuery(
      `INSERT INTO audit_event (id, merchant_id, seq, action, actor, target, prev_hash, hash)
       VALUES ('aud_forged', 'tnt_a', 999, 'payment.created', 'x', 'pay_forged', $1, $2)`,
      [a.hash, "f".repeat(64)],
    );

    expect(await store.verifyChain()).toBe(1);
  });

  it("refuses UPDATE and DELETE at the database, not just in code", async () => {
    const store = new PgAuditStore();
    await store.append("tnt_a", "payment.created", "key_abc", "pay_1");

    await expect(systemQuery("UPDATE audit_event SET actor = 'someone else'")).rejects.toThrow(/append-only/i);
    await expect(systemQuery("DELETE FROM audit_event")).rejects.toThrow(/append-only/i);
  });

  it("does not fork the chain when two writers append at once", async () => {
    const store = new PgAuditStore();
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        store.append("tnt_a", "payment.created", `key_${i}`, `pay_${i}`)),
    );

    const rows = await store.list("tnt_a");
    expect(rows).toHaveLength(12);
    // Every prevHash points at a hash that exists exactly once, and the sequence is unique.
    const hashes = new Set(rows.map((r) => r.hash));
    expect(hashes.size).toBe(12);
    expect(new Set(rows.map((r) => r.seq)).size).toBe(12);
    expect(await store.verifyChain()).toBe(-1);
  });
});

describeDb("the API writes to the durable trail", () => {
  const OWNER = "key_audit_pg_owner";
  seedKey(OWNER, "tnt_a", "owner", "audit pg owner");

  beforeAll(async () => {
    poolFor(url!);
    await migrate();
  });
  afterAll(async () => { await closePool(); });

  beforeEach(async () => {
    await truncateAll();
    await merchantRepo.upsert("tnt_a", "Tenant A");
  });

  it("records an action, and a second app instance can read it back", async () => {
    const first = createApp({ audit: new PgAuditStore() });
    const created = await request(first)
      .post("/v1/webhooks/endpoints")
      .set("X-Api-Key", OWNER)
      .send({ url: "https://merchant.example/hook" });
    expect(created.status).toBe(201);

    // A new app is what a restart builds: nothing shared but the database.
    const afterRestart = createApp({ audit: new PgAuditStore() });
    const audit = await request(afterRestart).get("/v1/audit").set("X-Api-Key", OWNER);
    expect(audit.status).toBe(200);
    expect(audit.body.chain_ok).toBe(true);
    expect(audit.body.data).toHaveLength(1);
    expect(audit.body.data[0].action).toBe("webhook.endpoint_registered");
    expect(audit.body.data[0].actor).toMatch(/^key_/);
    expect(audit.body.data[0].after).toEqual({ url: "https://merchant.example/hook" });
  });

  it("keeps one tenant's trail invisible to another", async () => {
    const app = createApp({ audit: new PgAuditStore() });
    await request(app).post("/v1/webhooks/endpoints").set("X-Api-Key", OWNER)
      .send({ url: "https://merchant.example/hook" });

    const OTHER = "key_audit_pg_other";
    seedKey(OTHER, "tnt_b", "owner", "audit pg other");
    const seen = await request(app).get("/v1/audit").set("X-Api-Key", OTHER);
    expect(seen.status).toBe(200);
    expect(seen.body.data).toHaveLength(0);
  });

  it("verifies a trail whose objects were written in unsorted key order", async () => {
    const store = new PgAuditStore();
    // Keys deliberately not in sorted order: jsonb reorders them on read, which is why a
    // digest over insertion order could not be recomputed and cried tampering.
    await store.append("tnt_a", "permission.activated", "api", "pp_1", undefined,
      { provider: "razorpay", method: "any", flow: "any", action: "create", evidence: "MA-1", until: "2027-01-01" });
    await store.append("tnt_a", "payment.created", "api", "pay_1", undefined, { status: "CREATED", amount: 1000 });

    expect(await store.verifyChain()).toBe(-1);
    const rows = await systemQuery<{ digest_version: number }>("SELECT digest_version FROM audit_event ORDER BY seq");
    expect(rows.map((r) => Number(r.digest_version))).toEqual([2, 2]);
  });
});
