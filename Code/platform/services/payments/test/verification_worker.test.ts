import { describe, it, expect } from "vitest";
import { drainVerificationOnce, startVerificationWorker, type WorkerVerdict } from "../src/verification_worker.js";
import type { PendingStore } from "../src/pending_pg.js";
import type { PendingItem } from "../src/queue.js";

/**
 * The retry loop, over a fake durable store.
 *
 * What matters is not that it runs, but what it refuses to do: never count a payment against its
 * attempts because the merchant has no provider connection or because our own rate limit fired, and
 * never turn a thrown verification into a failed payment.
 */

const item = (over: Partial<PendingItem> = {}): PendingItem => ({
  tenantId: "tnt_a", paymentId: "pay_1", since: "2026-12-12T00:00:00.000Z",
  attempts: 0, nextAttemptAt: "2026-12-12T00:00:00.000Z", escalated: false, lease: null,
  ...over,
});

function fakeStore(queue: PendingItem[]) {
  const completed: Array<{ id: string; verdict: string; attempts: number }> = [];
  const released: string[] = [];
  const store = {
    async claim(_owner: string, _now: number, _lease: number) { return queue.shift() ?? null; },
    async release(_t: string, id: string, _o: string) { released.push(id); },
    async complete(_i: PendingItem, verdict: string, _now: number, max: number) {
      completed.push({ id: _i.paymentId, verdict, attempts: _i.attempts });
      if (verdict === "resolved") return "resolved" as const;
      return (_i.attempts + 1 >= max ? "escalated" : "rescheduled") as "escalated" | "rescheduled";
    },
  } as unknown as PendingStore;
  return { store, completed, released };
}

describe("verification worker", () => {
  it("drains what is due and resolves a payment the provider confirmed", async () => {
    const { store, completed } = fakeStore([item()]);
    const r = await drainVerificationOnce({ store, verify: async () => "resolved" });
    expect(r).toMatchObject({ claimed: 1, resolved: 1, rescheduled: 0, escalated: 0 });
    expect(completed).toEqual([{ id: "pay_1", verdict: "resolved", attempts: 0 }]);
  });

  it("increments attempts on an unknown answer instead of closing the payment", async () => {
    const { store, completed } = fakeStore([item({ attempts: 2 })]);
    const r = await drainVerificationOnce({ store, verify: async () => "unknown", maxAttempts: 8 });
    expect(r.rescheduled).toBe(1);
    expect(completed[0]).toMatchObject({ verdict: "unknown", attempts: 2 });
  });

  it("escalates once the attempts are spent", async () => {
    const { store } = fakeStore([item({ attempts: 7 })]);
    const r = await drainVerificationOnce({ store, verify: async () => "unknown", maxAttempts: 8 });
    expect(r.escalated).toBe(1);
  });

  it("does not spend an attempt when the merchant has no provider connection", async () => {
    const { store, completed, released } = fakeStore([item({ attempts: 3 })]);
    const r = await drainVerificationOnce({ store, verify: async () => "no_provider" });
    expect(completed).toEqual([]);
    expect(released).toEqual(["pay_1"]);
    expect(r.skipped_no_provider).toBe(1);
  });

  it("does not spend an attempt on our own rate limit", async () => {
    const { store, completed, released } = fakeStore([item()]);
    const r = await drainVerificationOnce({ store, verify: async () => "deferred" });
    expect(completed).toEqual([]);
    expect(released).toEqual([["pay_1"]].flat());
    expect(r.skipped_deferred).toBe(1);
  });

  it("treats a thrown verification as unknown, never as a failure", async () => {
    const { store, completed } = fakeStore([item()]);
    const r = await drainVerificationOnce({
      store,
      verify: async () => { throw new Error("engine unreachable"); },
    });
    expect(completed[0]?.verdict).toBe("unknown");
    expect(r.rescheduled).toBe(1);
  });

  it("does not claim the same payment twice in one pass", async () => {
    // A skipped row is released, which makes it claimable again. Without the guard the pass would
    // spend its whole batch on one payment.
    const row = item();
    let claims = 0;
    const completed: string[] = [];
    const store = {
      async claim() { claims += 1; return claims <= 60 ? row : null; },
      async release() { /* immediately claimable again */ },
      async complete() { completed.push("x"); return "rescheduled" as const; },
    } as unknown as PendingStore;

    const r = await drainVerificationOnce({ store, verify: async () => "no_provider" });
    expect(r.claimed).toBe(1);
    expect(r.skipped_no_provider).toBe(1);
    expect(completed).toEqual([]);
  });

  it("stops when nothing is due", async () => {
    const { store } = fakeStore([]);
    const r = await drainVerificationOnce({ store, verify: async () => "resolved" });
    expect(r.claimed).toBe(0);
  });

  it("can be stopped", async () => {
    let calls = 0;
    const { store } = fakeStore([]);
    const stop = startVerificationWorker({
      store,
      intervalMs: 60_000,
      verify: async (): Promise<WorkerVerdict> => { calls += 1; return "resolved"; },
    });
    await new Promise((r) => setTimeout(r, 20));
    stop();
    expect(calls).toBe(0);
  });
});
