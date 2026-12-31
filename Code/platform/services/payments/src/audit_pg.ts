import type { TenantId } from "./tenancy.js";
import type { Action, AuditEntry } from "./audit.js";
import { AUDIT_GENESIS, digest, digestV2 } from "./audit.js";
import { systemQuery, withTransaction } from "./db.js";
import type { AuditStore } from "./audit_store.js";

/**
 * The durable audit trail.
 *
 * Same digest as the in-memory log, so an entry written here verifies with the same code.
 * Two properties matter and both are enforced rather than promised:
 *
 *   - the chain cannot fork: appends take a transaction-scoped advisory lock, so the
 *     "previous hash" a writer sees is the last row that actually committed;
 *   - rows cannot change: migration 002's trigger rejects UPDATE and DELETE, so the only
 *     write that can succeed is an INSERT.
 */

/** One lock for the whole chain. The chain is global (seq order), not per tenant. */
const CHAIN_LOCK = 815_001;

interface Row {
  id: string;
  merchant_id: string;
  seq: string | number;
  action: Action;
  actor: string;
  target: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  prev_hash: string;
  hash: string;
  occurred_at: Date | string;
}

const toEntry = (r: Row): AuditEntry => ({
  tenantId: r.merchant_id as TenantId,
  seq: Number(r.seq),
  id: r.id,
  at: new Date(r.occurred_at).toISOString(),
  action: r.action,
  actor: r.actor,
  target: r.target,
  ...(r.before === null ? {} : { before: r.before }),
  ...(r.after === null ? {} : { after: r.after }),
  prevHash: r.prev_hash,
  hash: r.hash,
});

export class PgAuditStore implements AuditStore {
  async append(
    tenantId: TenantId,
    action: Action,
    actor: string,
    target: string,
    before?: Record<string, unknown>,
    after?: Record<string, unknown>,
    now: Date = new Date(),
  ): Promise<AuditEntry> {
    return withTransaction(async (c) => {
      // Serialise appends. Without this two writers read the same tip and the chain forks.
      await c.query("SELECT pg_advisory_xact_lock($1)", [CHAIN_LOCK]);

      const tip = (await c.query<{ hash: string }>(
        "SELECT hash FROM audit_event ORDER BY seq DESC LIMIT 1",
      )).rows[0];

      // The sequence is the ordering; the hash covers it, so it must be known first.
      const seqRow = (await c.query<{ seq: string }>("SELECT nextval('audit_event_seq_seq') AS seq")).rows[0]!;
      const seq = Number(seqRow.seq);

      const base = {
        tenantId,
        seq,
        id: "aud_" + Buffer.from(`${seq}:${tenantId}:${now.getTime()}`).toString("base64url").slice(0, 12),
        at: now.toISOString(),
        action,
        actor,
        target,
        before,
        after,
        prevHash: tip?.hash ?? AUDIT_GENESIS,
      };
      // New rows are hashed over a canonical form, so a read-back cannot change the answer.
      const hash = digestV2(base);

      await c.query(
        `INSERT INTO audit_event (id, merchant_id, seq, action, actor, target, before, after, prev_hash, hash, occurred_at, digest_version)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 2)`,
        [
          base.id, tenantId, seq, action, actor, target,
          before === undefined ? null : JSON.stringify(before),
          after === undefined ? null : JSON.stringify(after),
          base.prevHash, hash, base.at,
        ],
      );

      return { ...base, hash };
    });
  }

  async list(tenantId: TenantId): Promise<AuditEntry[]> {
    const rows = await systemQuery<Row>(
      `SELECT id, merchant_id, seq, action, actor, target, before, after, prev_hash, hash, occurred_at
         FROM audit_event WHERE merchant_id = $1 ORDER BY seq ASC`,
      [tenantId],
    );
    return rows.map(toEntry);
  }

  async verifyChain(): Promise<number> {
    const rows = await systemQuery<Row>(
      `SELECT id, merchant_id, seq, action, actor, target, before, after, prev_hash, hash, occurred_at, digest_version
         FROM audit_event ORDER BY seq ASC`,
    );
    let prevHash = AUDIT_GENESIS;
    for (let i = 0; i < rows.length; i++) {
      const e = toEntry(rows[i]!);
      if (e.prevHash !== prevHash) return i;
      const { hash, ...rest } = e;
      // Judge each row by the algorithm it was written with.
      const version = Number((rows[i] as Row & { digest_version?: number }).digest_version ?? 1);
      if ((version === 2 ? digestV2(rest) : digest(rest)) !== hash) return i;
      prevHash = hash;
    }
    return -1;
  }

  /** How many rows the trail holds — used by startup and by tests. */
  async count(): Promise<number> {
    const r = await systemQuery<{ n: string }>("SELECT count(*)::text AS n FROM audit_event");
    return Number(r[0]?.n ?? 0);
  }
}
