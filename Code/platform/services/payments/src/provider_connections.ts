import { query } from "./db.js";
import type { TenantId } from "./tenancy.js";

/**
 * Provider connections.
 *
 * A connection records that a merchant showed a provider account is theirs and the provider agreed.
 * It deliberately stores no secret: the fingerprint and the provider's own reference are the evidence,
 * and the working key lives in the engine's connector config where payments are actually made.
 *
 * Read-only UTR lookup is a separate capability — `verifier_id` — because a connection that can create
 * payments has no automatic right to answer "did this UTR get paid", and pretending otherwise is how a
 * claims queue ends up with nobody behind it.
 */

export type ConnectionEnv = "test" | "live";
export type ConnectionState = "connected" | "expired" | "revoked";

export interface ProviderConnection {
  id: string;
  merchantId: string;
  provider: string;
  /** What the provider calls the account: MID, key id, VPA operator ref. Never a secret. */
  accountRef: string;
  env: ConnectionEnv;
  keyFingerprint: string;
  evidenceRef: string;
  verifierId: string | null;
  methods: string[];
  flows: string[];
  verifiedAt: string;
  expiresOn: string;
  state: ConnectionState;
  revokedAt: string | null;
  createdAt: string;
}

export interface ConnectInput {
  merchantId: string;
  provider: string;
  accountRef: string;
  env: ConnectionEnv;
  keyFingerprint: string;
  evidenceRef: string;
  methods: string[];
  flows: string[];
  verifierId?: string | null;
  verifiedAt: string;
  expiresOn: string;
  id?: () => string;
}

export interface ProviderConnectionStore {
  list(tenantId: TenantId): Promise<ProviderConnection[]>;
  get(tenantId: TenantId, id: string): Promise<ProviderConnection | null>;
  /** Inserts, or replaces the live row for this (merchant, provider, env). */
  save(input: ConnectInput): Promise<ProviderConnection>;
  revoke(tenantId: TenantId, id: string, at: string): Promise<ProviderConnection | null>;
  /**
   * Retire the permissions this merchant holds for a provider, so a revoked connection stops
   * authorising anything on the next request rather than at the permission's own expiry date.
   */
  retirePermissions(tenantId: TenantId, provider: string, at: string): Promise<number>;
  /** Refresh the evidence after a re-verify or a key rotation. */
  reattest(tenantId: TenantId, id: string, patch: {
    keyFingerprint: string; evidenceRef: string; verifiedAt: string; expiresOn: string;
  }): Promise<ProviderConnection | null>;
}

const nextId = () => "pc_" + Math.random().toString(36).slice(2, 12);

/** Process memory: tests, and the sandbox console that must behave like the real thing. */
export class MemoryProviderConnectionStore implements ProviderConnectionStore {
  private rows: ProviderConnection[] = [];
  async list(tenantId: TenantId): Promise<ProviderConnection[]> {
    return this.rows.filter((r) => r.merchantId === tenantId)
      .sort((a, b) => (a.provider + a.env).localeCompare(b.provider + b.env));
  }
  async get(tenantId: TenantId, id: string): Promise<ProviderConnection | null> {
    return this.rows.find((r) => r.merchantId === tenantId && r.id === id) ?? null;
  }
  async save(input: ConnectInput): Promise<ProviderConnection> {
    const at = input.verifiedAt;
    // A reconnect in the same environment supersedes the live row rather than stacking a second one.
    const existing = this.rows.find((r) => r.merchantId === input.merchantId && r.provider === input.provider
      && r.env === input.env && r.state !== "revoked");
    const row: ProviderConnection = {
      id: existing?.id ?? (input.id ?? nextId)(),
      merchantId: input.merchantId, provider: input.provider, accountRef: input.accountRef, env: input.env,
      keyFingerprint: input.keyFingerprint, evidenceRef: input.evidenceRef,
      verifierId: input.verifierId ?? null, methods: input.methods, flows: input.flows,
      verifiedAt: at, expiresOn: input.expiresOn, state: "connected", revokedAt: null,
      createdAt: existing?.createdAt ?? at,
    };
    this.rows = this.rows.filter((r) => r.id !== row.id).concat(row);
    return row;
  }
  async revoke(tenantId: TenantId, id: string, at: string): Promise<ProviderConnection | null> {
    const row = await this.get(tenantId, id);
    if (!row) return null;
    const next = { ...row, state: "revoked" as const, revokedAt: at };
    this.rows = this.rows.map((r) => (r.id === id ? next : r));
    return next;
  }
  async retirePermissions(): Promise<number> { return 0; }

  async reattest(tenantId: TenantId, id: string, patch: {
    keyFingerprint: string; evidenceRef: string; verifiedAt: string; expiresOn: string;
  }): Promise<ProviderConnection | null> {
    const row = await this.get(tenantId, id);
    if (!row) return null;
    const next = { ...row, ...patch, state: "connected" as const };
    this.rows = this.rows.map((r) => (r.id === id ? next : r));
    return next;
  }
}

type Row = {
  id: string; merchant_id: string; provider: string; account_ref: string; env: ConnectionEnv;
  key_fingerprint: string; evidence_ref: string; verifier_id: string | null;
  methods: string[]; flows: string[]; verified_at: Date | string; expires_on: Date | string;
  state: ConnectionState; revoked_at: Date | string | null; created_at: Date | string;
};

const iso = (v: Date | string): string => (v instanceof Date ? v.toISOString() : String(v));
/**
 * A DATE column, not a timestamp.
 *
 * pg hands DATE back as a Date at local midnight, so toISOString() moves it a day backwards anywhere
 * east of UTC — an expiry that silently shortens by a day, and a connection that goes unusable early.
 * Read the local calendar fields instead.
 */
const day = (v: Date | string): string => {
  if (!(v instanceof Date)) return String(v).slice(0, 10);
  const m = String(v.getMonth() + 1).padStart(2, "0");
  const d = String(v.getDate()).padStart(2, "0");
  return `${v.getFullYear()}-${m}-${d}`;
};

const map = (r: Row): ProviderConnection => ({
  id: r.id, merchantId: r.merchant_id, provider: r.provider, accountRef: r.account_ref, env: r.env,
  keyFingerprint: r.key_fingerprint, evidenceRef: r.evidence_ref, verifierId: r.verifier_id,
  methods: r.methods ?? [], flows: r.flows ?? [],
  verifiedAt: iso(r.verified_at), expiresOn: day(r.expires_on), state: r.state,
  revokedAt: r.revoked_at ? iso(r.revoked_at) : null, createdAt: iso(r.created_at),
});

export class PgProviderConnectionStore implements ProviderConnectionStore {
  async list(tenantId: TenantId): Promise<ProviderConnection[]> {
    const rows = await query<Row>(tenantId,
      `SELECT * FROM provider_connection WHERE merchant_id = $1 ORDER BY provider, env, created_at`);
    return rows.map(map);
  }
  async get(tenantId: TenantId, id: string): Promise<ProviderConnection | null> {
    const rows = await query<Row>(tenantId,
      `SELECT * FROM provider_connection WHERE merchant_id = $1 AND id = $2`, [id]);
    return rows[0] ? map(rows[0]) : null;
  }
  async save(input: ConnectInput): Promise<ProviderConnection> {
    // Supersede rather than stack: the partial unique index allows one non-revoked row per (provider, env).
    await query(input.merchantId,
      `UPDATE provider_connection SET state = 'revoked', revoked_at = now()
        WHERE merchant_id = $1 AND provider = $2 AND env = $3 AND state <> 'revoked'`,
      [input.provider, input.env]);
    const rows = await query<Row>(input.merchantId,
      `INSERT INTO provider_connection
         (id, merchant_id, provider, account_ref, env, key_fingerprint, evidence_ref, verifier_id,
          methods, flows, verified_at, expires_on, state)
       VALUES ($2,$1,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'connected')
       RETURNING *`,
      [(input.id ?? nextId)(), input.provider, input.accountRef, input.env,
        input.keyFingerprint, input.evidenceRef, input.verifierId ?? null, input.methods, input.flows,
        input.verifiedAt, input.expiresOn]);
    return map(rows[0]!);
  }
  async revoke(tenantId: TenantId, id: string, at: string): Promise<ProviderConnection | null> {
    const rows = await query<Row>(tenantId,
      `UPDATE provider_connection SET state = 'revoked', revoked_at = $2
        WHERE merchant_id = $1 AND id = $3 RETURNING *`, [at, id]);
    return rows[0] ? map(rows[0]) : null;
  }
  async retirePermissions(tenantId: TenantId, provider: string, at: string): Promise<number> {
    const rows = await query<{ id: string }>(tenantId,
      `UPDATE provider_permission SET status = 'revoked', revoked_at = $3
        WHERE merchant_id = $1 AND provider = $2 AND status = 'active' RETURNING id`,
      [provider, at]);
    return rows.length;
  }

  async reattest(tenantId: TenantId, id: string, patch: {
    keyFingerprint: string; evidenceRef: string; verifiedAt: string; expiresOn: string;
  }): Promise<ProviderConnection | null> {
    const rows = await query<Row>(tenantId,
      `UPDATE provider_connection
          SET key_fingerprint = $2, evidence_ref = $3, verified_at = $4, expires_on = $5, state = 'connected'
        WHERE merchant_id = $1 AND id = $6 RETURNING *`,
      [patch.keyFingerprint, patch.evidenceRef, patch.verifiedAt, patch.expiresOn, id]);
    return rows[0] ? map(rows[0]) : null;
  }
}

/** A connection is usable while it is connected and its evidence has not lapsed. */
export function isUsable(c: ProviderConnection, now: Date = new Date()): boolean {
  if (c.state !== "connected") return false;
  return c.expiresOn >= now.toISOString().slice(0, 10);
}
