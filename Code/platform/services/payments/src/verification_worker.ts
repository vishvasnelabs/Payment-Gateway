import type { PendingStore } from "./pending_pg.js";
import { MAX_ATTEMPTS } from "./scheduler.js";

/**
 * The verification retry loop.
 *
 * `scheduler.ts` already encodes the policy — backoff rungs, a cap, escalation to a human — but it
 * drives the in-memory queue. This drives the durable one: the same policy, one row claimed at a
 * time with FOR UPDATE SKIP LOCKED, so a restart does not lose what automation owes and two workers
 * never verify the same payment.
 *
 * Two refusals are deliberately *not* attempts:
 *   - `no_provider` — the merchant has no permission for that provider. Nothing may be read, and
 *     counting it would escalate a payment for a reason that is not the payment's fault.
 *   - `deferred` — our own rate limit (a verification happened seconds ago). Counting it would make
 *     the backoff rungs meaningless.
 * Both release the lease and leave `next_attempt_at` alone; the queue keeps showing the payment,
 * which is the honest state.
 */

export type { WorkerVerdict } from "./verify_one.js";
import type { WorkerVerdict } from "./verify_one.js";

export interface VerificationWorkerDeps {
  store: PendingStore;
  verify: (tenantId: string, paymentId: string) => Promise<WorkerVerdict>;
  owner?: string;
  leaseMs?: number;
  maxAttempts?: number;
  batch?: number;
  now?: () => number;
  log?: (msg: string, fields?: Record<string, unknown>) => void;
}

export interface DrainReport {
  claimed: number;
  resolved: number;
  rescheduled: number;
  escalated: number;
  skipped_no_provider: number;
  skipped_deferred: number;
}

export async function drainVerificationOnce(deps: VerificationWorkerDeps): Promise<DrainReport> {
  const owner = deps.owner ?? "verification-worker";
  const leaseMs = deps.leaseMs ?? 30_000;
  const maxAttempts = deps.maxAttempts ?? MAX_ATTEMPTS;
  const nowMs = deps.now ?? (() => Date.now());
  const report: DrainReport = {
    claimed: 0, resolved: 0, rescheduled: 0, escalated: 0, skipped_no_provider: 0, skipped_deferred: 0,
  };

  // Releasing a row makes it claimable again immediately, so without this a pass that only skips
  // (no provider, rate limit) would claim the same payment until the batch is spent — 50 identical
  // rows in the log and 50 lease writes for one payment.
  const seen = new Set<string>();

  for (let i = 0; i < (deps.batch ?? 50); i += 1) {
    const at = nowMs();
    const item = await deps.store.claim(owner, at, leaseMs);
    if (!item) break;
    const key = `${item.tenantId}:${item.paymentId}`;
    if (seen.has(key)) { await deps.store.release(item.tenantId, item.paymentId, owner); break; }
    seen.add(key);
    report.claimed += 1;

    let verdict: WorkerVerdict;
    try {
      verdict = await deps.verify(item.tenantId, item.paymentId);
    } catch (e) {
      // A verification that throws is an unknown outcome, not a failure. The payment stays
      // pending; it never becomes FAILED because our call broke.
      deps.log?.("verification threw — treated as unknown", {
        payment: item.paymentId, err: e instanceof Error ? e.message : String(e),
      });
      verdict = "unknown";
    }

    if (verdict === "no_provider" || verdict === "deferred") {
      await deps.store.release(item.tenantId, item.paymentId, owner);
      if (verdict === "no_provider") report.skipped_no_provider += 1;
      else report.skipped_deferred += 1;
      continue;
    }

    const outcome = await deps.store.complete(item, verdict, at, maxAttempts);
    if (outcome === "resolved") report.resolved += 1;
    else if (outcome === "escalated") report.escalated += 1;
    else report.rescheduled += 1;
  }

  return report;
}

/**
 * Starts the loop. Returns a stop function so a shutdown — or a test — can end it.
 * A slow pass never overlaps the next one: a second tick while the first is still working would
 * double the claim rate for no benefit.
 */
export function startVerificationWorker(
  deps: VerificationWorkerDeps & { intervalMs?: number },
): () => void {
  let running = false;
  let stopped = false;

  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      const r = await drainVerificationOnce(deps);
      // Only speak when something happened: a silent loop is the healthy signal.
      if (r.claimed > 0) deps.log?.("verification pass", { ...r });
    } catch (e) {
      deps.log?.("verification pass failed", { err: e instanceof Error ? e.message : String(e) });
    } finally {
      running = false;
    }
  };

  const timer = setInterval(tick, deps.intervalMs ?? 30_000);
  timer.unref?.();
  void tick();

  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
