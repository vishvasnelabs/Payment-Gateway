import { query, withTransaction, systemQuery } from "./db.js";
import type { TenantId } from "./tenancy.js";
import type { Payment, Method } from "./payments.js";
import type { Status } from "./machine.js";

/**
 * Postgres repositories. Same contract as the in-memory stores, so the existing
 * behaviour tests keep meaning something: if these pass and the swap breaks a
 * test, the interface was wrong.
 */
interface PaymentRow {
  id: string;
  merchant_id: string;
  status: Status;
  amount: string | number;
  currency: "INR";
  method: Method;
  reference: string | null;
  utr?: string | null;
  provider: string | null;
  engine_payment_id: string | null;
  engine_status: string | null;
  routing_decision: unknown;
  checkout_setup_id?: string | null;
  business_profile_id?: string | null;
  state_version: number;
  last_verified_at: Date | null;
  created_at: Date;
  expires_at?: Date | null;
}

const toPayment = (r: PaymentRow): Payment => ({
  tenantId: r.merchant_id,
  id: r.id,
  status: r.status,
  amount: Number(r.amount),
  currency: r.currency,
  method: r.method,
  reference: r.reference ?? undefined,
  utr: r.utr ?? undefined,
  provider: r.provider ?? undefined,
  enginePaymentId: r.engine_payment_id ?? undefined,
  engineStatus: r.engine_status ?? undefined,
  checkoutSetupId: r.checkout_setup_id ?? undefined,
  businessProfileId: r.business_profile_id ?? "default",
  routingDecision: (r.routing_decision as Payment["routingDecision"]) ?? undefined,
  stateVersion: r.state_version,
  lastVerifiedAt: r.last_verified_at ? r.last_verified_at.toISOString() : undefined,
  createdAt: r.created_at.toISOString(),
  expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : undefined,
});

export const paymentRepo = {
  async insert(p: Payment): Promise<void> {
    await query(p.tenantId,
      `INSERT INTO payment (id, merchant_id, status, amount, currency, method, reference, utr,
                            state_version, last_verified_at, created_at, provider, engine_payment_id,
                            engine_status, routing_decision, checkout_setup_id, expires_at, business_profile_id)
       VALUES ($2,$1,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [p.id, p.status, p.amount, p.currency, p.method, p.reference ?? null, p.utr ?? null, p.stateVersion,
       p.lastVerifiedAt ?? null, p.createdAt, p.provider ?? null, p.enginePaymentId ?? null,
       p.engineStatus ?? null, JSON.stringify(p.routingDecision ?? null), p.checkoutSetupId ?? null, p.expiresAt ?? null,
       p.businessProfileId ?? "default"]);
  },

  async findById(tenantId: TenantId, id: string): Promise<Payment | null> {
    const rows = await query<PaymentRow>(tenantId,
      `SELECT * FROM payment WHERE merchant_id = $1 AND id = $2`, [id]);
    return rows[0] ? toPayment(rows[0]) : null;
  },

  async list(tenantId: TenantId): Promise<Payment[]> {
    const rows = await query<PaymentRow>(tenantId,
      `SELECT * FROM payment WHERE merchant_id = $1 ORDER BY created_at DESC`, []);
    return rows.map(toPayment);
  },

  async updateState(tenantId: TenantId, p: Payment): Promise<void> {
    await query(tenantId,
      `UPDATE payment SET status = $2, state_version = $3, last_verified_at = $4, updated_at = now()
       WHERE merchant_id = $1 AND id = $5`,
      [p.status, p.stateVersion, p.lastVerifiedAt ?? null, p.id]);
  },

  /**
   * A routed/local create claims the idempotency key with a bare row first, then knows its provider
   * and routing decision. This writes those fields; without it a Postgres routed payment reported
   * `unrouted` on every later read even though the engine had already been chosen.
   */
  async updateRouted(tenantId: TenantId, p: Payment): Promise<void> {
    await query(tenantId,
      `UPDATE payment
          SET status = $2, state_version = $3, last_verified_at = $4, provider = $5,
              engine_payment_id = $6, engine_status = $7, routing_decision = $8,
              checkout_setup_id = $9, expires_at = $10, business_profile_id = $11, updated_at = now()
        WHERE merchant_id = $1 AND id = $12`,
      [p.status, p.stateVersion, p.lastVerifiedAt ?? null, p.provider ?? null,
       p.enginePaymentId ?? null, p.engineStatus ?? null, JSON.stringify(p.routingDecision ?? null),
       p.checkoutSetupId ?? null, p.expiresAt ?? null, p.businessProfileId ?? "default", p.id]);
  },

  /** Attach the active live checkout setup to a payment created by a routed path. */
  async setCheckoutSetup(tenantId: TenantId, id: string, setupId: string | null): Promise<void> {
    await query(tenantId,
      `UPDATE payment
          SET checkout_setup_id = $2,
              checkout_setup_attribution_source = CASE WHEN $2 IS NULL THEN NULL ELSE 'runtime' END,
              checkout_setup_attribution_note = NULL,
              checkout_setup_attributed_by = NULL,
              checkout_setup_attributed_at = CASE WHEN $2 IS NULL THEN NULL ELSE now() END,
              updated_at = now()
        WHERE merchant_id = $1 AND id = $3`, [setupId, id]);
  },

  /**
   * One-time manual attribution of a historical payment. Never overwrites an existing
   * attribution: the WHERE clause requires checkout_setup_id IS NULL. Returns true only
   * when this call actually assigned the payment.
   */
  async attributeCheckoutSetupManually(
    tenantId: TenantId, id: string, setupId: string, note: string, attributedBy: string,
  ): Promise<boolean> {
    const rows = await query<{ id: string }>(tenantId,
      `UPDATE payment
          SET checkout_setup_id = $2,
              checkout_setup_attribution_source = 'manual_historical',
              checkout_setup_attribution_note = $3,
              checkout_setup_attributed_by = $4,
              checkout_setup_attributed_at = now(),
              updated_at = now()
        WHERE merchant_id = $1 AND id = $5 AND checkout_setup_id IS NULL
        RETURNING id`, [setupId, note, attributedBy, id]);
    return rows.length > 0;
  },

  /**
   * A state change and its webhook exist together, or not at all.
   *
   * The delivery rows are inserted in the same transaction as the event, so a committed
   * payment can never be missing its outbox row (the failure mode a "send after commit"
   * design has), and a rolled-back payment leaves no delivery behind.
   */
  async appendEvent(tenantId: TenantId, paymentId: string, from: Status | null, to: Status,
                    stateVersion: number, source: "api" | "engine" | "verification" | "correction"): Promise<void> {
    const eventId = `${paymentId}:${stateVersion}`;
    const payload = { payment_id: paymentId, from_status: from, status: to, state_version: stateVersion, source };
    await withTransaction(async (c) => {
      await c.query(
        `INSERT INTO payment_event (merchant_id, payment_id, from_status, to_status, state_version, source)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [tenantId, paymentId, from, to, stateVersion, source]);
      await c.query(
        `INSERT INTO webhook_delivery (id, merchant_id, endpoint_id, event_id, event_type, payload, state, next_attempt_at, event_sequence)
         SELECT 'whd_' || substr(md5(random()::text), 1, 12), $1, e.id, $2, $3, $4::jsonb, 'pending', now(),
                (SELECT COALESCE(MAX(event_sequence), 0) + 1 FROM webhook_delivery WHERE merchant_id = $1)
           FROM webhook_endpoint e
          WHERE e.merchant_id = $1 AND e.active
         ON CONFLICT (endpoint_id, event_id) DO NOTHING`,
        [tenantId, eventId, "payment." + String(to).toLowerCase(), JSON.stringify(payload)]);
    });
  },

  async events(tenantId: TenantId, paymentId: string) {
    return query<{ from_status: Status | null; to_status: Status; state_version: number; occurred_at: Date; source: string }>(
      tenantId,
      `SELECT from_status, to_status, state_version, occurred_at, source
       FROM payment_event WHERE merchant_id = $1 AND payment_id = $2 ORDER BY occurred_at`,
      [paymentId]);
  },
};

export const idempotencyRepo = {
  /** Returns the existing record for (tenant, key), or null. */
  async get(tenantId: TenantId, key: string): Promise<{ fingerprint: string; paymentId: string } | null> {
    const rows = await query<{ fingerprint: string; payment_id: string }>(tenantId,
      `SELECT fingerprint, payment_id FROM idempotency_key
       WHERE merchant_id = $1 AND key = $2 AND expires_at > now()`, [key]);
    const r = rows[0];
    return r ? { fingerprint: r.fingerprint, paymentId: r.payment_id } : null;
  },

  /** Insert-or-return-existing, atomically: the primary key does the arbitration. */
  async putIfAbsent(tenantId: TenantId, key: string, fingerprint: string, paymentId: string, hours = 24): Promise<boolean> {
    return withTransaction(async (c) => {
      const res = await c.query(
        `INSERT INTO idempotency_key (merchant_id, key, fingerprint, payment_id, expires_at)
         VALUES ($1,$2,$3,$4, now() + ($5 || ' hours')::interval)
         ON CONFLICT (merchant_id, key) DO NOTHING`,
        [tenantId, key, fingerprint, paymentId, String(hours)]);
      return (res.rowCount ?? 0) === 1;
    });
  },
};

export const merchantRepo = {
  /** The merchant's own profile. The row is the tenant, so this is scoped by definition. */
  async get(tenantId: TenantId): Promise<{ id: string; name: string; status: string; createdAt: string } | null> {
    const rows = await query<{ id: string; name: string; status: string; created_at: Date | string }>(
      tenantId,
      // query() injects the tenant as $1, so the row lookup needs no parameter of its own.
      `SELECT id, name, status, created_at FROM merchant WHERE id = $1`);
    const r = rows[0];
    return r ? { id: r.id, name: r.name, status: r.status,
                 createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at) } : null;
  },

  /** Renames the merchant. The id is the tenant, so only the display name changes. */
  async create(id: string, name: string): Promise<{ id: string; name: string; status: string; createdAt: string }> {
    const rows = await systemQuery<{ id: string; name: string; status: string; created_at: Date | string }>(
      `INSERT INTO merchant (id, name) VALUES ($1,$2) RETURNING id, name, status, created_at`, [id, name]);
    const r = rows[0]!;
    return { id: r.id, name: r.name, status: r.status,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at) };
  },

  async rename(tenantId: TenantId, name: string): Promise<{ id: string; name: string } | null> {
    const rows = await query<{ id: string; name: string }>(tenantId,
      `UPDATE merchant SET name = $2 WHERE id = $1 RETURNING id, name`, [name.trim()]);
    return rows[0] ?? null;
  },

  async upsert(tenantId: TenantId, name: string): Promise<void> {
    await query(tenantId, `INSERT INTO merchant (id, name) VALUES ($1,$2) ON CONFLICT (id) DO NOTHING`, [name]);
  },
};

export const apiKeyRepo = {
  async upsert(tenantId: TenantId, id: string, keyHash: string, label: string): Promise<void> {
    await query(tenantId,
      `INSERT INTO api_key (id, merchant_id, key_hash, label) VALUES ($2,$1,$3,$4)
       ON CONFLICT (id) DO NOTHING`, [id, keyHash, label]);
  },

  /** Persist a newly minted browser/console key with its role and display prefix. */
  async insert(input: {
    tenantId: TenantId; id: string; keyHash: string; label: string; role: string; prefix: string;
  }): Promise<void> {
    await query(input.tenantId,
      `INSERT INTO api_key (id, merchant_id, key_hash, label, role, status, prefix)
       VALUES ($2, $1, $3, $4, $5, 'active', $6)`,
      [input.id, input.keyHash, input.label, input.role, input.prefix]);
  },

  async listByMerchant(tenantId: TenantId): Promise<Array<{
    id: string; label: string; role: string; prefix: string; status: string;
    createdAt: string; revokedAt?: string | undefined; lastUsedAt?: string | null;
  }>> {
    const rows = await query<{
      id: string; label: string; role: string; prefix: string | null; status: string;
      created_at: Date | string; revoked_at: Date | string | null; last_used_at: Date | string | null;
    }>(tenantId,
      `SELECT id, label, role, prefix, status, created_at, revoked_at, last_used_at
         FROM api_key WHERE merchant_id = $1 ORDER BY created_at DESC`);
    return rows.map((r) => ({
      id: r.id,
      label: r.label,
      role: r.role,
      prefix: r.prefix ?? "nlbs_…",
      status: r.status,
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      ...(r.revoked_at
        ? { revokedAt: r.revoked_at instanceof Date ? r.revoked_at.toISOString() : String(r.revoked_at) }
        : {}),
      lastUsedAt: r.last_used_at
        ? (r.last_used_at instanceof Date ? r.last_used_at.toISOString() : String(r.last_used_at))
        : null,
    }));
  },

  async revoke(tenantId: TenantId, id: string): Promise<boolean> {
    const rows = await query<{ id: string }>(tenantId,
      `UPDATE api_key SET status = 'revoked', revoked_at = COALESCE(revoked_at, now())
        WHERE merchant_id = $1 AND id = $2 AND status <> 'revoked' RETURNING id`, [id]);
    if (rows.length > 0) return true;
    const existing = await query<{ id: string }>(tenantId,
      `SELECT id FROM api_key WHERE merchant_id = $1 AND id = $2`, [id]);
    return existing.length > 0;
  },

  /** Suspend or restore every key a merchant holds. Suspension is what makes "suspended" real. */
  async setStatusForMerchant(tenantId: TenantId, from: string, to: string): Promise<number> {
    const rows = await query<{ id: string }>(tenantId,
      `UPDATE api_key SET status = $2 WHERE merchant_id = $1 AND status = $3 RETURNING id`, [to, from]);
    return rows.length;
  },

  async resolveByHash(keyHash: string): Promise<{ tenantId: string; status: string; role: string } | null> {
    // Resolving a key happens before a tenant is known, so this is the one read
    // that cannot be tenant-scoped. It returns only the tenant and status.
    const { poolFor } = await import("./db.js");
    const { databaseUrl } = await import("./config.js");
    const url = databaseUrl();
    if (!url) return null;
    const res = await poolFor(url).query(
      `SELECT merchant_id, status, role FROM api_key WHERE key_hash = $1 LIMIT 1`, [keyHash]);
    const r = res.rows[0];
    return r ? { tenantId: r.merchant_id, status: r.status, role: r.role } : null;
  },
};

/**
 * UPI VPAs.
 *
 * A VPA is an account, not a setting. The row carries the evidence that proves the merchant
 * owns it, and the adapter reads that evidence before it will build a payment request.
 */
export interface UpiVpa {
  id: string;
  vpa: string;
  label: string;
  holderName: string;
  evidenceKind: "provider_letter" | "merchant_authorisation" | "bank_statement" | "provider_verification";
  evidenceRef: string;
  status: "active" | "revoked";
  verifiedBy: string | null;
  createdAt: string;
  revokedAt: string | null;
}

const rowToVpa = (r: Record<string, unknown>): UpiVpa => ({
  id: String(r.id),
  vpa: String(r.vpa),
  label: String(r.label ?? ""),
  holderName: String(r.holder_name ?? ""),
  evidenceKind: String(r.evidence_kind) as UpiVpa["evidenceKind"],
  evidenceRef: String(r.evidence_ref),
  status: String(r.status) as UpiVpa["status"],
  verifiedBy: (r.verified_by as string | null) ?? null,
  createdAt: new Date(String(r.created_at)).toISOString(),
  revokedAt: r.revoked_at ? new Date(String(r.revoked_at)).toISOString() : null,
});

export const upiVpaRepo = {
  async list(tenantId: TenantId): Promise<UpiVpa[]> {
    const rows = await query(tenantId,
      `SELECT id, vpa, label, holder_name, evidence_kind, evidence_ref, status, verified_by, created_at, revoked_at
         FROM upi_vpa WHERE merchant_id = $1 ORDER BY created_at ASC`);
    return rows.map(rowToVpa);
  },

  async find(tenantId: TenantId, id: string): Promise<UpiVpa | null> {
    const rows = await query(tenantId,
      `SELECT id, vpa, label, holder_name, evidence_kind, evidence_ref, status, verified_by, created_at, revoked_at
         FROM upi_vpa WHERE merchant_id = $1 AND id = $2`, [id]);
    return rows[0] ? rowToVpa(rows[0]) : null;
  },

  /** Null when this merchant already registered that VPA: two rows for one account is ambiguous. */
  async create(tenantId: TenantId, input: {
    vpa: string; label: string; holderName: string;
    evidenceKind: UpiVpa["evidenceKind"]; evidenceRef: string; verifiedBy: string;
  }): Promise<UpiVpa | null> {
    const rows = await query(tenantId,
      `INSERT INTO upi_vpa (id, merchant_id, vpa, label, holder_name, evidence_kind, evidence_ref, verified_by)
       VALUES ($2, $1, lower($3), $4, $5, $6, $7, $8)
       ON CONFLICT (merchant_id, vpa) DO NOTHING
       RETURNING id, vpa, label, holder_name, evidence_kind, evidence_ref, status, verified_by, created_at, revoked_at`,
      ["vpa_" + Math.random().toString(36).slice(2, 10), input.vpa.trim().toLowerCase(),
       input.label.trim(), input.holderName.trim(), input.evidenceKind, input.evidenceRef.trim(), input.verifiedBy]);
    return rows[0] ? rowToVpa(rows[0]) : null;
  },

  /** Revoke, never delete: a VPA that received money must keep its history. */
  async revoke(tenantId: TenantId, id: string): Promise<UpiVpa | null> {
    const rows = await query(tenantId,
      `UPDATE upi_vpa SET status = 'revoked', revoked_at = now()
        WHERE merchant_id = $1 AND id = $2 AND status = 'active'
       RETURNING id, vpa, label, holder_name, evidence_kind, evidence_ref, status, verified_by, created_at, revoked_at`,
      [id]);
    return rows[0] ? rowToVpa(rows[0]) : null;
  },
};

export const redirectDomainRepo = {
  async list(tenantId: TenantId): Promise<string[]> {
    const rows = await query<{ host: string }>(tenantId,
      `SELECT host FROM merchant_redirect_domain WHERE merchant_id = $1 ORDER BY host`, []);
    return rows.map((r) => r.host);
  },

  /** Replace the whole list. A merge would leave a host nobody remembers adding. */
  async replace(tenantId: TenantId, hosts: string[], addedBy: string): Promise<string[]> {
    await withTransaction(async (c) => {
      await c.query(`DELETE FROM merchant_redirect_domain WHERE merchant_id = $1`, [tenantId]);
      for (const host of hosts) {
        await c.query(
          `INSERT INTO merchant_redirect_domain (merchant_id, host, added_by) VALUES ($1,$2,$3)
           ON CONFLICT (merchant_id, host) DO NOTHING`, [tenantId, host, addedBy]);
      }
    });
    return this.list(tenantId);
  },
};
