/**
 * P7 7.2 — the verification scheduler.
 *
 * A pending payment must resolve itself: nobody should be watching a screen and
 * pressing verify. That means backoff (do not hammer a provider whose status API
 * lags), a cap (stop eventually), a lease (two workers never check the same
 * payment), and escalation (a payment that never resolves becomes a human's job
 * with a name attached, not a number that quietly grows).
 */
import { PendingQueue, type PendingItem } from "./queue.js";
import { raise } from "./alerts.js";

/** Wait before attempt n+1. Deliberately slow: provider status APIs lag by minutes, not seconds. */
export const BACKOFF_MS = [30_000, 120_000, 300_000, 900_000, 3_600_000, 21_600_000, 86_400_000] as const;

/** After this many failed attempts, a payment stops being automatic. */
export const MAX_ATTEMPTS = 8;

export type VerifyVerdict = "resolved" | "still_pending" | "unknown";

export interface TickReport {
  claimed: number;
  resolved: number;
  rescheduled: number;
  escalated: string[];
  skipped_leased: number;
}

export interface SchedulerDeps {
  queue: PendingQueue;
  /** The verification path — the same one the API uses, so behaviour cannot drift. */
  verify: (tenantId: string, paymentId: string) => Promise<VerifyVerdict>;
  leaseMs?: number;
  maxAttempts?: number;
  now?: () => number;
}

export function backoffFor(attempts: number): number {
  const idx = Math.max(0, Math.min(attempts - 1, BACKOFF_MS.length - 1));
  return BACKOFF_MS[idx] ?? BACKOFF_MS[BACKOFF_MS.length - 1]!;
}

export class VerificationScheduler {
  private queue: PendingQueue;
  private verify: SchedulerDeps["verify"];
  private leaseMs: number;
  private maxAttempts: number;
  private now: () => number;

  constructor(deps: SchedulerDeps) {
    this.queue = deps.queue;
    this.verify = deps.verify;
    this.leaseMs = deps.leaseMs ?? 30_000;
    this.maxAttempts = deps.maxAttempts ?? MAX_ATTEMPTS;
    this.now = deps.now ?? (() => Date.now());
  }

  /**
   * One pass. Claims due items until the queue offers none, so a single tick
   * drains everything that is due rather than one item per tick.
   */
  async tick(owner = "scheduler"): Promise<TickReport> {
    const report: TickReport = { claimed: 0, resolved: 0, rescheduled: 0, escalated: [], skipped_leased: 0 };
    for (;;) {
      const nowMs = this.now();
      const item = this.queue.claim(owner, nowMs, this.leaseMs);
      if (!item) break;
      report.claimed += 1;
      await this.work(item, report);
      this.queue.release(item.paymentId, owner);
    }
    return report;
  }

  private async work(item: PendingItem, report: TickReport): Promise<void> {
    const nowMs = this.now();
    let verdict: VerifyVerdict;
    try {
      verdict = await this.verify(item.tenantId, item.paymentId);
    } catch {
      // A verification that throws is an unknown outcome, not a failure. The
      // payment stays pending; it does not become FAILED because our call broke.
      verdict = "unknown";
    }

    if (verdict === "resolved") {
      this.queue.remove(item.paymentId);
      report.resolved += 1;
      return;
    }

    const attempts = item.attempts + 1;
    item.attempts = attempts;
    item.nextAttemptAt = new Date(nowMs + backoffFor(attempts)).toISOString();

    if (attempts >= this.maxAttempts) {
      this.queue.escalate(item.paymentId);
      report.escalated.push(item.paymentId);
      raise("payment_unknown_outcome", {
        payment: item.paymentId,
        tenant: item.tenantId,
        attempts,
        ageSeconds: Math.floor((nowMs - Date.parse(item.since)) / 1000),
        verdict,
        action: "manual review — automatic verification exhausted",
      }, "page");
      return;
    }
    report.rescheduled += 1;
  }
}

/**
 * The queue may only be empty or explained. This is the question the daily report
 * asks, and it is deliberately strict: anything not escalated is unexplained,
 * because automation still owes an answer.
 */
export function isExplained(queue: PendingQueue, nowMs: number): { ok: boolean; unexplained: string[] } {
  const unexplained = queue.view(nowMs).filter((v) => !v.escalated).map((v) => v.paymentId);
  return { ok: unexplained.length === 0, unexplained };
}
