import { describe, it, expect, beforeEach } from "vitest";
import { PendingQueue, bucketOf } from "../src/queue.js";
import { VerificationScheduler, BACKOFF_MS, MAX_ATTEMPTS, backoffFor, isExplained } from "../src/scheduler.js";
import { recentAlerts, resetAlerts, setAlertSink } from "../src/alerts.js";

const T0 = new Date("2026-12-08T10:00:00Z").getTime();
const iso = (ms: number) => new Date(ms).toISOString();

describe("the queue — visible once, with age", () => {
  let q: PendingQueue;
  beforeEach(() => { q = new PendingQueue(); });

  it("a payment appears exactly once no matter how often it is seen", () => {
    for (let i = 0; i < 5; i++) q.add({ paymentId: "pay_1", tenantId: "tnt_a", since: iso(T0), nextAttemptAt: iso(T0) });
    expect(q.size()).toBe(1);
    expect(q.view(T0)).toHaveLength(1);
  });

  it("age is measured from when it became pending, not the last check", () => {
    q.add({ paymentId: "pay_1", tenantId: "tnt_a", since: iso(T0 - 3 * 3600_000), nextAttemptAt: iso(T0) });
    const [v] = q.view(T0);
    expect(v!.ageSeconds).toBe(3 * 3600);
    expect(v!.bucket).toBe("1-6h");
  });

  it("buckets the whole range", () => {
    expect(bucketOf(60)).toBe("0-15m");
    expect(bucketOf(30 * 60)).toBe("15m-1h");
    expect(bucketOf(3 * 3600)).toBe("1-6h");
    expect(bucketOf(10 * 3600)).toBe("6-24h");
    expect(bucketOf(25 * 3600)).toBe(">24h");
  });

  it("orders oldest first, so an ageing payment cannot starve", () => {
    q.add({ paymentId: "new", tenantId: "t", since: iso(T0 - 60_000), nextAttemptAt: iso(T0) });
    q.add({ paymentId: "old", tenantId: "t", since: iso(T0 - 7200_000), nextAttemptAt: iso(T0) });
    expect(q.view(T0).map((v) => v.paymentId)).toEqual(["old", "new"]);
  });
});

describe("the lease — two workers never verify the same payment", () => {
  it("a second claim gets nothing while the first lease is live", () => {
    const q = new PendingQueue();
    q.add({ paymentId: "pay_1", tenantId: "t", since: iso(T0), nextAttemptAt: iso(T0) });
    expect(q.claim("worker-a", T0, 30_000)?.paymentId).toBe("pay_1");
    expect(q.claim("worker-b", T0, 30_000)).toBeNull();
  });

  it("an expired lease can be reclaimed — a dead worker must not strand a payment", () => {
    const q = new PendingQueue();
    q.add({ paymentId: "pay_1", tenantId: "t", since: iso(T0), nextAttemptAt: iso(T0) });
    q.claim("worker-a", T0, 30_000);
    expect(q.claim("worker-b", T0 + 30_001, 30_000)?.paymentId).toBe("pay_1");
  });

  it("only the lease owner can release it", () => {
    const q = new PendingQueue();
    q.add({ paymentId: "pay_1", tenantId: "t", since: iso(T0), nextAttemptAt: iso(T0) });
    q.claim("worker-a", T0, 30_000);
    expect(q.release("pay_1", "worker-b")).toBe(false);
    expect(q.release("pay_1", "worker-a")).toBe(true);
  });
});

describe("the scheduler — a pending payment resolves without human action", () => {
  let q: PendingQueue;
  beforeEach(() => { q = new PendingQueue(); resetAlerts(); setAlertSink(null); });

  it("resolves on its own and leaves the queue", async () => {
    q.add({ paymentId: "pay_1", tenantId: "tnt_a", since: iso(T0), nextAttemptAt: iso(T0) });
    let clock = T0;
    const s = new VerificationScheduler({
      queue: q, now: () => clock,
      verify: async () => (clock >= T0 + 60_000 ? "resolved" : "still_pending"),
    });

    expect((await s.tick()).rescheduled).toBe(1);      // first check: still pending
    expect(q.size()).toBe(1);
    clock = T0 + 60_000;
    const second = await s.tick();
    expect(second.resolved).toBe(1);
    expect(q.size()).toBe(0);
  });

  it("respects the backoff — no check before its time", async () => {
    q.add({ paymentId: "pay_1", tenantId: "t", since: iso(T0), nextAttemptAt: iso(T0) });
    let clock = T0;
    let calls = 0;
    const s = new VerificationScheduler({ queue: q, now: () => clock, verify: async () => { calls += 1; return "still_pending"; } });

    await s.tick();
    expect(calls).toBe(1);
    clock = T0 + 1000;                 // well before the 30s backoff
    await s.tick();
    expect(calls).toBe(1);
    clock = T0 + BACKOFF_MS[0]! + 1;
    await s.tick();
    expect(calls).toBe(2);
  });

  it("escalates when attempts are exhausted, and stops checking", async () => {
    q.add({ paymentId: "pay_1", tenantId: "t", since: iso(T0), nextAttemptAt: iso(T0) });
    let clock = T0;
    let calls = 0;
    const s = new VerificationScheduler({
      queue: q, now: () => clock, maxAttempts: 3,
      verify: async () => { calls += 1; return "still_pending"; },
    });

    for (let i = 0; i < 6; i++) {
      await s.tick();
      clock += BACKOFF_MS[BACKOFF_MS.length - 1]! + 1;
    }
    expect(calls).toBe(3);                       // the cap held
    expect(q.get("pay_1")!.escalated).toBe(true);
    expect(recentAlerts().some((a) => a.kind === "payment_unknown_outcome")).toBe(true);
  });

  it("a verification that throws is unknown, never a failure", async () => {
    q.add({ paymentId: "pay_1", tenantId: "t", since: iso(T0), nextAttemptAt: iso(T0) });
    const s = new VerificationScheduler({ queue: q, now: () => T0, verify: async () => { throw new Error("engine down"); } });
    const r = await s.tick();
    expect(r.rescheduled).toBe(1);
    expect(q.size()).toBe(1);                    // still pending, not failed
  });

  it("drains everything due in one pass", async () => {
    for (let i = 0; i < 5; i++) q.add({ paymentId: `pay_${i}`, tenantId: "t", since: iso(T0), nextAttemptAt: iso(T0) });
    const s = new VerificationScheduler({ queue: q, now: () => T0, verify: async () => "resolved" });
    const r = await s.tick();
    expect(r.resolved).toBe(5);
    expect(q.size()).toBe(0);
  });

  it("two schedulers running at once still produce one check per payment", async () => {
    q.add({ paymentId: "pay_1", tenantId: "t", since: iso(T0), nextAttemptAt: iso(T0) });
    let calls = 0;
    const deps = { queue: q, now: () => T0, verify: async () => { calls += 1; return "still_pending" as const; } };
    const a = new VerificationScheduler(deps);
    const b = new VerificationScheduler(deps);
    await Promise.all([a.tick("worker-a"), b.tick("worker-b")]);
    expect(calls).toBe(1);
  });
});

describe("the queue is empty or explained", () => {
  it("an unescalated pending payment is unexplained", () => {
    const q = new PendingQueue();
    q.add({ paymentId: "pay_1", tenantId: "t", since: iso(T0), nextAttemptAt: iso(T0) });
    expect(isExplained(q, T0)).toEqual({ ok: false, unexplained: ["pay_1"] });
  });

  it("escalation explains it — a human now owes the answer", () => {
    const q = new PendingQueue();
    q.add({ paymentId: "pay_1", tenantId: "t", since: iso(T0), nextAttemptAt: iso(T0) });
    q.escalate("pay_1");
    expect(isExplained(q, T0).ok).toBe(true);
  });

  it("an empty queue is explained", () => {
    expect(isExplained(new PendingQueue(), T0).ok).toBe(true);
  });
});

describe("backoff ladder", () => {
  it("grows and then holds at the last rung", () => {
    expect(backoffFor(1)).toBe(30_000);
    expect(backoffFor(7)).toBe(86_400_000);
    expect(backoffFor(99)).toBe(86_400_000);
  });

  it("never returns undefined for any attempt count", () => {
    for (let i = 0; i <= MAX_ATTEMPTS + 5; i++) expect(typeof backoffFor(i)).toBe("number");
  });
});
