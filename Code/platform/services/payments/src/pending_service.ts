import type { TenantId } from "./tenancy.js";
import { buildDailyReportFrom, renderReport, type DailyReport } from "./report.js";
import type { QueuedView } from "./queue.js";
import { dailyReport as memoryReport, enqueuePending, pendingQueue, resolvePending } from "./pending.js";
import { PgPendingStore, type PendingStore } from "./pending_pg.js";

/**
 * What the routes need from the queue, whichever backing it has.
 *
 * The in-memory implementation keeps the P7 behaviour exactly as it was (tests exercise it
 * synchronously). The Postgres implementation makes the same five answers survive a restart.
 */
export interface PendingService {
  enqueue(input: { tenantId: TenantId; paymentId: string; since?: string | undefined }): Promise<void>;
  resolve(tenantId: TenantId, paymentId: string): Promise<void>;
  view(nowMs: number, tenantId: TenantId): Promise<QueuedView[]>;
  report(nowMs: number, tenantId: TenantId): Promise<{ report: DailyReport; text: string }>;
  /** Rebuild against the ledger. Postgres implementation only. */
  reconcile?(owed: Array<{ tenantId: TenantId; paymentId: string; since: string }>): Promise<{ added: number; removed: number }>;
}

export const memoryPending: PendingService = {
  async enqueue(input) {
    enqueuePending({ tenantId: input.tenantId, paymentId: input.paymentId, since: input.since });
  },
  async resolve(_tenantId, paymentId) {
    resolvePending(paymentId);
  },
  async view(nowMs) {
    return pendingQueue().view(nowMs);
  },
  async report(nowMs) {
    return memoryReport(nowMs);
  },
};

export function pgPending(store: PendingStore = new PgPendingStore()): PendingService {
  return {
    async enqueue(input) {
      await store.add(input);
    },
    async resolve(tenantId, paymentId) {
      await store.remove(tenantId, paymentId);
    },
    async view(nowMs, tenantId) {
      return store.view(nowMs, tenantId);
    },
    async report(nowMs, tenantId) {
      const report = buildDailyReportFrom(await store.view(nowMs, tenantId), nowMs);
      return { report, text: renderReport(report) };
    },
    reconcile(owed) {
      return store.reconcile(owed);
    },
  };
}
