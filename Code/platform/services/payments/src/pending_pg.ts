import type { TenantId } from "./tenancy.js";
import { systemQuery, withTransaction } from "./db.js";
import { bucketOf, type Bucket, type PendingItem, type QueuedView } from "./queue.js";
import { backoffFor } from "./scheduler.js";

/**
 * The verification queue, as a store rather than a field.
 *
 * Two properties the in-memory queue could not offer across a restart:
 *   - a payment queued once is queued once (the primary key, not a Map lookup);
 *   - a worker claims a row before reading a provider (FOR UPDATE SKIP LOCKED), so two
 *     workers cannot verify the same payment at the same time.
 *
 * Resolution is a DELETE: a row exists only while something is owed. Escalation keeps the
 * row, because a human now owns it and the age still matters.
 */

export interface PendingStore {
  /** Idempotent. Returns false when the payment was already queued. */
  add(input: { tenantId: TenantId; paymentId: string; since?: string | undefined; nextAttemptAt?: string | undefined }): Promise<boolean>;
  remove(tenantId: TenantId, paymentId: string): Promise<boolean>;
  claim(owner: string, nowMs: number, leaseMs: number): Promise<PendingItem | null>;
  release(tenantId: TenantId, paymentId: string, owner: string): Promise<void>;
  /** Applies a verdict: delete on resolve, back off or escalate otherwise. */
  complete(item: PendingItem, verdict: "resolved" | "still_pending" | "unknown", nowMs: number, maxAttempts: number): Promise<"resolved" | "rescheduled" | "escalated">;
  /** Scoped to one merchant: a queue that shows every tenant is a leak, not a feature. */
  view(nowMs: number, tenantId?: TenantId): Promise<QueuedView[]>;
  byBucket(nowMs: number, tenantId?: TenantId): Promise<Record<Bucket, number>>;
  /** Drop rows the ledger no longer agrees with, and add rows it says are owed. */
  reconcile(owed: Array<{ tenantId: TenantId; paymentId: string; since: string }>): Promise<{ added: number; removed: number }>;
  clear(): Promise<void>;
}

interface Row {
  merchant_id: string;
  payment_id: string;
  since: Date | string;
  next_attempt_at: Date | string;
  attempts: number;
  escalated: boolean;
  lease_owner: string | null;
  lease_until: Date | string | null;
}

const iso = (v: Date | string): string => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());

const toItem = (r: Row): PendingItem => ({
  tenantId: r.merchant_id,
  paymentId: r.payment_id,
  since: iso(r.since),
  attempts: Number(r.attempts),
  nextAttemptAt: iso(r.next_attempt_at),
  escalated: Boolean(r.escalated),
  lease: r.lease_owner && r.lease_until ? { owner: r.lease_owner, untilMs: new Date(r.lease_until).getTime() } : null,
});

const toView = (i: PendingItem, nowMs: number): QueuedView => {
  const ageSeconds = Math.max(0, Math.floor((nowMs - Date.parse(i.since)) / 1000));
  return {
    ...i,
    ageSeconds,
    bucket: bucketOf(ageSeconds),
    due: !i.escalated && Date.parse(i.nextAttemptAt) <= nowMs && !(i.lease && i.lease.untilMs > nowMs),
    leased: Boolean(i.lease && i.lease.untilMs > nowMs),
  } as QueuedView;
};

export class PgPendingStore implements PendingStore {
  async add(input: { tenantId: TenantId; paymentId: string; since?: string | undefined; nextAttemptAt?: string | undefined }): Promise<boolean> {
    const now = new Date();
    const since = input.since ?? now.toISOString();
    const next = input.nextAttemptAt ?? since;
    const rows = await systemQuery<{ payment_id: string }>(
      `INSERT INTO verification_pending (merchant_id, payment_id, since, next_attempt_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (merchant_id, payment_id) DO NOTHING
       RETURNING payment_id`,
      [input.tenantId, input.paymentId, since, next],
    );
    return rows.length > 0;
  }

  async remove(tenantId: TenantId, paymentId: string): Promise<boolean> {
    const rows = await systemQuery<{ payment_id: string }>(
      `DELETE FROM verification_pending WHERE merchant_id = $1 AND payment_id = $2 RETURNING payment_id`,
      [tenantId, paymentId],
    );
    return rows.length > 0;
  }

  /**
   * One due row, locked for this transaction. SKIP LOCKED is the whole point: a second
   * worker takes the next row instead of waiting for, or duplicating, this one.
   */
  async claim(owner: string, nowMs: number, leaseMs: number): Promise<PendingItem | null> {
    return withTransaction(async (c) => {
      const picked = await c.query<Row>(
        `SELECT * FROM verification_pending
          WHERE escalated = false
            AND next_attempt_at <= now()
            AND (lease_until IS NULL OR lease_until < now())
          ORDER BY since ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED`,
      );
      const row = picked.rows[0];
      if (!row) return null;
      const updated = await c.query<Row>(
        `UPDATE verification_pending
            SET lease_owner = $3, lease_until = to_timestamp($4 / 1000.0), updated_at = now()
          WHERE merchant_id = $1 AND payment_id = $2
          RETURNING *`,
        [row.merchant_id, row.payment_id, owner, nowMs + leaseMs],
      );
      return toItem(updated.rows[0]!);
    });
  }

  async release(tenantId: TenantId, paymentId: string, owner: string): Promise<void> {
    await systemQuery(
      `UPDATE verification_pending SET lease_owner = NULL, lease_until = NULL, updated_at = now()
        WHERE merchant_id = $1 AND payment_id = $2 AND lease_owner = $3`,
      [tenantId, paymentId, owner],
    );
  }

  async complete(
    item: PendingItem,
    verdict: "resolved" | "still_pending" | "unknown",
    nowMs: number,
    maxAttempts: number,
  ): Promise<"resolved" | "rescheduled" | "escalated"> {
    if (verdict === "resolved") {
      await this.remove(item.tenantId as TenantId, item.paymentId);
      return "resolved";
    }
    const attempts = item.attempts + 1;
    if (attempts >= maxAttempts) {
      await systemQuery(
        `UPDATE verification_pending
            SET attempts = $3, escalated = true, lease_owner = NULL, lease_until = NULL,
                last_error = $4, updated_at = now()
          WHERE merchant_id = $1 AND payment_id = $2`,
        [item.tenantId, item.paymentId, attempts, verdict],
      );
      return "escalated";
    }
    const next = new Date(nowMs + backoffFor(attempts)).toISOString();
    await systemQuery(
      `UPDATE verification_pending
          SET attempts = $3, next_attempt_at = $4, lease_owner = NULL, lease_until = NULL,
              last_error = $5, updated_at = now()
        WHERE merchant_id = $1 AND payment_id = $2`,
      [item.tenantId, item.paymentId, attempts, next, verdict],
    );
    return "rescheduled";
  }

  async view(nowMs: number, tenantId?: TenantId): Promise<QueuedView[]> {
    const rows = tenantId
      ? await systemQuery<Row>(`SELECT * FROM verification_pending WHERE merchant_id = $1 ORDER BY since ASC`, [tenantId])
      : await systemQuery<Row>(`SELECT * FROM verification_pending ORDER BY since ASC`);
    return rows.map((r) => toView(toItem(r), nowMs));
  }

  async byBucket(nowMs: number, tenantId?: TenantId): Promise<Record<Bucket, number>> {
    const out: Record<Bucket, number> = { "0-15m": 0, "15m-1h": 0, "1-6h": 0, "6-24h": 0, ">24h": 0 };
    for (const v of await this.view(nowMs, tenantId)) out[v.bucket] += 1;
    return out;
  }

  /**
   * The queue must equal what the ledger says is owed. Called at startup: add anything the
   * ledger says is pending, delete anything it no longer says is pending.
   */
  async reconcile(owed: Array<{ tenantId: TenantId; paymentId: string; since: string }>): Promise<{ added: number; removed: number }> {
    const wanted = new Set(owed.map((o) => `${o.tenantId}:${o.paymentId}`));
    const rows = await systemQuery<{ merchant_id: string; payment_id: string }>(
      `SELECT merchant_id, payment_id FROM verification_pending`,
    );
    const have = new Set(rows.map((r) => `${r.merchant_id}:${r.payment_id}`));

    let added = 0;
    for (const o of owed) {
      if (have.has(`${o.tenantId}:${o.paymentId}`)) continue;
      if (await this.add({ tenantId: o.tenantId, paymentId: o.paymentId, since: o.since })) added += 1;
    }

    let removed = 0;
    for (const r of rows) {
      if (wanted.has(`${r.merchant_id}:${r.payment_id}`)) continue;
      if (await this.remove(r.merchant_id as TenantId, r.payment_id)) removed += 1;
    }
    return { added, removed };
  }

  async clear(): Promise<void> {
    await systemQuery(`DELETE FROM verification_pending`);
  }
}
