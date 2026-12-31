import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll, systemQuery } from "../src/db.js";
import { merchantRepo } from "../src/repo.js";
import { PgPendingStore } from "../src/pending_pg.js";
import { backoffFor } from "../src/scheduler.js";

/**
 * The verification queue must outlive the process that filled it.
 *
 * "Survives a restart" is checked by building a second store over the same database. The
 * duplicate-discipline is checked by claiming twice, and by adding the same payment twice.
 */

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;
/** DB-relative: the database's now() is what claim() compares against. */
const NOW = Date.now();
const PAST = NOW - 60_000;
const T0 = NOW;

beforeAll(async () => {
  if (!url) return;
  poolFor(url);
  await migrate();
});
afterAll(async () => { if (url) await closePool(); });

describeDb("durable verification queue", () => {
  beforeEach(async () => {
    await truncateAll();
    await merchantRepo.upsert("tnt_a", "Tenant A");
    await merchantRepo.upsert("tnt_b", "Tenant B");
  });

  it("survives a new store instance, which is what a restart builds", async () => {
    const first = new PgPendingStore();
    await first.add({ tenantId: "tnt_a", paymentId: "pay_1", since: new Date(PAST).toISOString() });

    const afterRestart = new PgPendingStore();
    const view = await afterRestart.view(T0);
    expect(view).toHaveLength(1);
    expect(view[0]!.paymentId).toBe("pay_1");
    expect(view[0]!.attempts).toBe(0);
  });

  it("queues a payment once, however often it is seen", async () => {
    const store = new PgPendingStore();
    expect(await store.add({ tenantId: "tnt_a", paymentId: "pay_1", since: new Date(PAST).toISOString() })).toBe(true);
    expect(await store.add({ tenantId: "tnt_a", paymentId: "pay_1", since: new Date(PAST).toISOString() })).toBe(false);
    const rows = await systemQuery<{ n: string }>("SELECT count(*)::text AS n FROM verification_pending");
    expect(rows[0]!.n).toBe("1");
  });

  it("leases a row so a second worker cannot verify the same payment", async () => {
    const store = new PgPendingStore();
    await store.add({ tenantId: "tnt_a", paymentId: "pay_1", since: new Date(PAST).toISOString() });

    const a = await store.claim("worker-a", NOW, 30_000);
    expect(a?.paymentId).toBe("pay_1");
    // The lease is live: the same row must not be handed out again.
    const b = await store.claim("worker-b", NOW, 30_000);
    expect(b).toBeNull();
  });

  it("hands the row over once the lease expires", async () => {
    const store = new PgPendingStore();
    await store.add({ tenantId: "tnt_a", paymentId: "pay_1", nextAttemptAt: new Date(PAST).toISOString() });
    expect(await store.claim("worker-a", NOW, 1_000)).toBeTruthy();
    // Let the lease lapse, rather than pretending the clock moved.
    await systemQuery("UPDATE verification_pending SET lease_until = now() - interval '1 second'");
    const later = await store.claim("worker-b", NOW, 1_000);
    expect(later?.paymentId).toBe("pay_1");
    expect(later?.lease?.owner).toBe("worker-b");
  });

  it("deletes the row when the provider resolves it", async () => {
    const store = new PgPendingStore();
    // Due explicitly: a row created with `now` can sit a millisecond ahead of the database
    // clock, which is a real state ("not due yet") and not what this test is about.
    await store.add({ tenantId: "tnt_a", paymentId: "pay_1", nextAttemptAt: new Date(PAST).toISOString() });
    const item = (await store.claim("w", NOW, 30_000))!;
    expect(await store.complete(item, "resolved", NOW, 8)).toBe("resolved");
    expect(await store.view(T0)).toHaveLength(0);
  });

  it("backs off instead of retrying immediately, and keeps the attempt count", async () => {
    const store = new PgPendingStore();
    await store.add({ tenantId: "tnt_a", paymentId: "pay_1", nextAttemptAt: new Date(PAST).toISOString() });
    const item = (await store.claim("w", NOW, 30_000))!;
    expect(await store.complete(item, "unknown", NOW, 8)).toBe("rescheduled");

    const [row] = await store.view(NOW);
    expect(row!.attempts).toBe(1);
    expect(Date.parse(row!.nextAttemptAt)).toBe(NOW + backoffFor(1));
    // Not due yet, so it cannot be claimed in a tight loop.
    expect(await store.claim("w", NOW, 30_000)).toBeNull();
  });

  it("escalates to a human after the attempt cap instead of retrying forever", async () => {
    const store = new PgPendingStore();
    await store.add({ tenantId: "tnt_a", paymentId: "pay_1", nextAttemptAt: new Date(PAST).toISOString() });
    const item = (await store.claim("w", NOW, 30_000))!;
    expect(await store.complete(item, "unknown", NOW, 1)).toBe("escalated");

    const [row] = await store.view(NOW);
    expect(row!.escalated).toBe(true);
    // Escalated rows are no longer claimable by automation.
    expect(await store.claim("w", NOW + 86_400_000, 30_000)).toBeNull();
  });

  it("keeps one merchant's queue out of another's", async () => {
    const store = new PgPendingStore();
    await store.add({ tenantId: "tnt_a", paymentId: "pay_a" });
    await store.add({ tenantId: "tnt_b", paymentId: "pay_b" });

    expect((await store.view(T0, "tnt_a")).map((v) => v.paymentId)).toEqual(["pay_a"]);
    expect((await store.view(T0, "tnt_b")).map((v) => v.paymentId)).toEqual(["pay_b"]);
  });

  it("reconciles against the ledger: adds what is owed, drops what is not", async () => {
    const store = new PgPendingStore();
    await store.add({ tenantId: "tnt_a", paymentId: "pay_stale" });

    const moved = await store.reconcile([
      { tenantId: "tnt_a", paymentId: "pay_owed", since: new Date(PAST).toISOString() },
    ]);
    expect(moved).toEqual({ added: 1, removed: 1 });
    expect((await store.view(T0)).map((v) => v.paymentId)).toEqual(["pay_owed"]);
  });

  it("ages a payment from when it became pending, not from the last check", async () => {
    const store = new PgPendingStore();
    await store.add({ tenantId: "tnt_a", paymentId: "pay_1", since: new Date(NOW - 3 * 3_600_000).toISOString() });
    const [row] = await store.view(NOW);
    expect(row!.ageSeconds).toBe(10_800);
    expect(row!.bucket).toBe("1-6h");
  });
});
