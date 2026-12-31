/**
 * P7 7.2 — the pending queue.
 *
 * A payment whose outcome is unknown must be visible exactly once, with its age,
 * and must never be worked on by two workers at the same time. Both of those are
 * properties of this file, not of the worker.
 */

export type Bucket = "0-15m" | "15m-1h" | "1-6h" | "6-24h" | ">24h";

export interface PendingItem {
  paymentId: string;
  tenantId: string;
  /** When the payment became pending — the age is measured from here, not from the last check. */
  since: string;
  attempts: number;
  nextAttemptAt: string;
  escalated: boolean;
  lease: { owner: string; untilMs: number } | null;
}

export interface QueuedView extends Omit<PendingItem, "lease"> {
  ageSeconds: number;
  bucket: Bucket;
  due: boolean;
  leased: boolean;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export function bucketOf(ageSeconds: number): Bucket {
  const ms = ageSeconds * 1000;
  if (ms < 15 * MIN) return "0-15m";
  if (ms < HOUR) return "15m-1h";
  if (ms < 6 * HOUR) return "1-6h";
  if (ms < DAY) return "6-24h";
  return ">24h";
}

export class PendingQueue {
  private items = new Map<string, PendingItem>();

  /** Idempotent: a payment is in the queue once, no matter how often it is seen. */
  add(input: { paymentId: string; tenantId: string; since: string; nextAttemptAt: string }): PendingItem {
    const existing = this.items.get(input.paymentId);
    if (existing) return existing;
    const item: PendingItem = {
      paymentId: input.paymentId,
      tenantId: input.tenantId,
      since: input.since,
      attempts: 0,
      nextAttemptAt: input.nextAttemptAt,
      escalated: false,
      lease: null,
    };
    this.items.set(input.paymentId, item);
    return item;
  }

  get(paymentId: string): PendingItem | undefined {
    return this.items.get(paymentId);
  }

  remove(paymentId: string): boolean {
    return this.items.delete(paymentId);
  }

  size(): number {
    return this.items.size;
  }

  /**
   * Claim one due item. A live lease belongs to someone else and is skipped —
   * this is what stops two workers verifying the same payment at once.
   */
  claim(owner: string, nowMs: number, leaseMs: number): PendingItem | null {
    let chosen: PendingItem | null = null;
    for (const item of this.items.values()) {
      if (item.escalated) continue;
      if (Date.parse(item.nextAttemptAt) > nowMs) continue;
      if (item.lease && item.lease.untilMs > nowMs) continue;
      // Oldest first: an ageing payment must not starve behind fresh ones.
      if (!chosen || Date.parse(item.since) < Date.parse(chosen.since)) chosen = item;
    }
    if (!chosen) return null;
    chosen.lease = { owner, untilMs: nowMs + leaseMs };
    return chosen;
  }

  release(paymentId: string, owner: string): boolean {
    const item = this.items.get(paymentId);
    if (!item || !item.lease || item.lease.owner !== owner) return false;
    item.lease = null;
    return true;
  }

  escalate(paymentId: string): void {
    const item = this.items.get(paymentId);
    if (item) {
      item.escalated = true;
      item.lease = null;
    }
  }

  /** Everything the queue holds, with age and bucket — the "visible once" view. */
  view(nowMs: number): QueuedView[] {
    return [...this.items.values()]
      .map(({ lease, ...rest }) => ({
        ...rest,
        ageSeconds: Math.max(0, Math.floor((nowMs - Date.parse(rest.since)) / 1000)),
        bucket: bucketOf(Math.max(0, Math.floor((nowMs - Date.parse(rest.since)) / 1000))),
        due: !rest.escalated && Date.parse(rest.nextAttemptAt) <= nowMs && !(lease && lease.untilMs > nowMs),
        leased: Boolean(lease && lease.untilMs > nowMs),
      }))
      .sort((a, b) => Date.parse(a.since) - Date.parse(b.since));
  }

  /** The daily report's spine: how many sit in each age band. */
  byBucket(nowMs: number): Record<Bucket, number> {
    const out: Record<Bucket, number> = { "0-15m": 0, "15m-1h": 0, "1-6h": 0, "6-24h": 0, ">24h": 0 };
    for (const v of this.view(nowMs)) out[v.bucket] += 1;
    return out;
  }

  clear(): void {
    this.items.clear();
  }
}
