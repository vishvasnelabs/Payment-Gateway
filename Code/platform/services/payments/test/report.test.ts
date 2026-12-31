import { describe, it, expect } from "vitest";
import { PendingQueue } from "../src/queue.js";
import { buildDailyReport, renderReport, humanAge } from "../src/report.js";

const T0 = new Date("2026-12-08T10:00:00Z").getTime();
const iso = (ms: number) => new Date(ms).toISOString();

function seeded(): PendingQueue {
  const q = new PendingQueue();
  q.add({ paymentId: "fresh", tenantId: "t", since: iso(T0 - 5 * 60_000), nextAttemptAt: iso(T0) });
  q.add({ paymentId: "hour", tenantId: "t", since: iso(T0 - 45 * 60_000), nextAttemptAt: iso(T0) });
  q.add({ paymentId: "old", tenantId: "t", since: iso(T0 - 30 * 3600_000), nextAttemptAt: iso(T0) });
  return q;
}

describe("daily unresolved report", () => {
  it("counts every pending payment exactly once, across the right buckets", () => {
    const r = buildDailyReport(seeded(), T0);
    expect(r.total).toBe(3);
    expect(r.byBucket).toEqual({ "0-15m": 1, "15m-1h": 1, "1-6h": 0, "6-24h": 0, ">24h": 1 });
    expect(r.total).toBe(Object.values(r.byBucket).reduce((a, b) => a + b, 0));
  });

  it("a queue that automation still owes an answer for is unexplained", () => {
    const r = buildDailyReport(seeded(), T0);
    expect(r.verdict).toBe("unexplained");
    expect(r.unexplained.sort()).toEqual(["fresh", "hour", "old"]);
    expect(r.headline).toMatch(/3 pending, 3 unexplained/);
  });

  it("escalation explains a row, with its age and attempts", () => {
    const q = seeded();
    q.escalate("old");
    const r = buildDailyReport(q, T0);
    expect(r.escalated).toHaveLength(1);
    expect(r.escalated[0]).toMatchObject({ paymentId: "old", attempts: 0 });
    expect(r.escalated[0]!.ageSeconds).toBe(30 * 3600);
    expect(r.verdict).toBe("unexplained");            // two still owed by automation
    expect(r.unexplained.sort()).toEqual(["fresh", "hour"]);
  });

  it("fully escalated means explained — the queue accounts for itself", () => {
    const q = seeded();
    for (const id of ["fresh", "hour", "old"]) q.escalate(id);
    const r = buildDailyReport(q, T0);
    expect(r.verdict).toBe("explained");
    expect(r.unexplained).toEqual([]);
    expect(r.headline).toMatch(/Queue explained/);
  });

  it("an empty queue says so, rather than printing zeros", () => {
    const r = buildDailyReport(new PendingQueue(), T0);
    expect(r.verdict).toBe("empty");
    expect(r.total).toBe(0);
    expect(r.headline).toMatch(/Queue empty/);
  });

  it("reports the oldest, so a growing mean hides nothing", () => {
    expect(buildDailyReport(seeded(), T0).oldestAgeSeconds).toBe(30 * 3600);
  });

  it("orders the review list oldest first", () => {
    const q = seeded();
    q.escalate("fresh");
    q.escalate("old");
    const r = buildDailyReport(q, T0);
    expect(r.escalated.map((e) => e.paymentId)).toEqual(["old", "fresh"]);
  });

  it("renders text a person can read on a phone", () => {
    const q = seeded();
    q.escalate("old");
    const text = renderReport(buildDailyReport(q, T0));
    expect(text).toContain("Pending payments — 2026-12-08");
    expect(text).toContain("By age:");
    expect(text).toContain("For review: old (1d, 0 tries)");
    expect(text).toContain("Unexplained: hour, fresh");  // oldest first, escalated excluded
  });

  it("the covered day is a UTC date, not a local one", () => {
    expect(buildDailyReport(new PendingQueue(), T0).date).toBe("2026-12-08");
    // 18:30 UTC is already the next day in IST — the report must still say 08.
    expect(buildDailyReport(new PendingQueue(), T0 + 8.5 * 3600_000).date).toBe("2026-12-08");
  });
});

describe("ages read like a human wrote them", () => {
  it("scales from seconds to days", () => {
    expect(humanAge(30)).toBe("30s");
    expect(humanAge(600)).toBe("10m");
    expect(humanAge(7200)).toBe("2h");
    expect(humanAge(3 * 86_400)).toBe("3d");
  });
});
