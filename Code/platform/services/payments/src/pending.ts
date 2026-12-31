/**
 * P7 7.2 — the pending queue as the service actually uses it.
 *
 * A payment whose outcome is unknown enters here and leaves only two ways:
 * automation resolves it, or enough attempts fail that a human is named. Nothing
 * else removes it, so a payment cannot quietly disappear.
 */
import { PendingQueue } from "./queue.js";
import { VerificationScheduler, type VerifyVerdict } from "./scheduler.js";
import { buildDailyReport, renderReport, type DailyReport } from "./report.js";

let queue = new PendingQueue();

export function pendingQueue(): PendingQueue {
  return queue;
}

/** Called from the verify path when the answer was "we do not know". */
export function enqueuePending(input: {
  tenantId: string;
  paymentId: string;
  since?: string | undefined;
  nextAttemptAt?: string | undefined;
}): void {
  const now = new Date();
  queue.add({
    tenantId: input.tenantId,
    paymentId: input.paymentId,
    since: input.since ?? now.toISOString(),
    nextAttemptAt: input.nextAttemptAt ?? now.toISOString(),
  });
}

/** A resolved payment leaves the queue the moment anything confirms it. */
export function resolvePending(paymentId: string): void {
  queue.remove(paymentId);
}

export function makeScheduler(verify: (tenantId: string, paymentId: string) => Promise<VerifyVerdict>) {
  return new VerificationScheduler({ queue, verify });
}

export function dailyReport(nowMs = Date.now()): { report: DailyReport; text: string } {
  const report = buildDailyReport(queue, nowMs);
  return { report, text: renderReport(report) };
}

export function resetPendingForTests(): void {
  queue = new PendingQueue();
}
