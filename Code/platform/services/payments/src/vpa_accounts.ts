import { query } from "./db.js";
import type { TenantId } from "./tenancy.js";

/**
 * Which account collects, and whether it still may.
 *
 * A daily limit only means something when payments are attributed to the account that took them, so the
 * attribution lives in the same place as the decision: one function picks the account, the caller records
 * it on the payment. When the default is full, the next accepting account takes over — refusing a payer
 * because one UPI ID hit its cap, while another is idle, is an outage we would have caused ourselves.
 */

export interface CollectionAccount {
  id: string;
  vpa: string;
  label: string;
  dailyLimitMinor: number | null;
  usedTodayMinor: number;
  isDefault: boolean;
  /** Operational switch. A paused account is shown on the page but is not picked for new payments. */
  accepting: boolean;
}

export interface PickResult {
  account: CollectionAccount | null;
  /** Present when every accepting account would exceed its limit: the payer must not be charged. */
  refused: "account_daily_limit_reached" | null;
  considered: number;
}

type Row = {
  id: string; vpa: string; label: string; daily_limit_minor: string | number | null;
  used_today: string | number; is_default: boolean; accepting: boolean;
};

/** Today's takings per account, in the merchant's own day. Never stored: a stored counter drifts. */
export async function accountsFor(tenantId: TenantId): Promise<CollectionAccount[]> {
  const rows = await query<Row>(tenantId, `
    SELECT v.id, v.vpa, v.label, v.daily_limit_minor, v.is_default, v.accepting,
           COALESCE((
             SELECT sum(p.amount) FROM payment p
              WHERE p.merchant_id = v.merchant_id AND p.vpa_id = v.id
                AND p.created_at >= date_trunc('day', now())
                AND p.status IN ('CREATED','AUTHORIZED','SUCCEEDED','PENDING_VERIFICATION')
           ), 0)::bigint AS used_today
      FROM upi_vpa v
     WHERE v.merchant_id = $1 AND v.status = 'active'
     ORDER BY v.is_default DESC, v.created_at ASC`, []);
  return rows.map((r) => ({
    id: r.id, vpa: r.vpa, label: r.label,
    dailyLimitMinor: r.daily_limit_minor === null ? null : Number(r.daily_limit_minor),
    usedTodayMinor: Number(r.used_today ?? 0),
    isDefault: Boolean(r.is_default),
    accepting: Boolean(r.accepting),
  }));
}

/**
 * The account that should take this payment, or a refusal.
 *
 * `null` account with no refusal means this merchant has no collection accounts at all: that is not an
 * error, it is a merchant who has not set one up, and the payment proceeds unattributed as before.
 */
export async function pickCollectionAccount(tenantId: TenantId, amountMinor: number): Promise<PickResult> {
  let accounts: CollectionAccount[] = [];
  try { accounts = await accountsFor(tenantId); }
  catch (e) {
    // No database, or no table: behave exactly as the platform did before accounts existed.
    if (String(e).includes("database not configured") || String(e).includes("does not exist")) {
      return { account: null, refused: null, considered: 0 };
    }
    throw e;
  }
  const accepting = accounts.filter((a) => a.accepting && (a.dailyLimitMinor === null || a.usedTodayMinor + amountMinor <= a.dailyLimitMinor));
  const full = accounts.filter((a) => a.accepting && !accepting.includes(a));
  return {
    account: accepting[0] ?? null,
    refused: accounts.some((a) => a.accepting) && accepting.length === 0 && full.length > 0 ? "account_daily_limit_reached" : null,
    considered: accounts.filter((a) => a.accepting).length,
  };
}

/** Record which account took the payment. Best-effort: an unattributed payment is worse, not fatal. */
export async function attachAccount(tenantId: TenantId, paymentId: string, vpaId: string): Promise<void> {
  await query(tenantId, `UPDATE payment SET vpa_id = $2 WHERE merchant_id = $1 AND id = $3`, [vpaId, paymentId]);
}

/** The UPI ID that took a payment, for the payment detail's collection card. */
export async function collectionForPayment(tenantId: TenantId, paymentId: string): Promise<{
  vpa: string; holderName: string; label: string;
} | null> {
  try {
    const rows = await query<{ vpa: string; holder_name: string; label: string }>(tenantId, `
      SELECT v.vpa, v.holder_name, v.label
        FROM payment p
        JOIN upi_vpa v ON v.id = p.vpa_id AND v.merchant_id = p.merchant_id
       WHERE p.merchant_id = $1 AND p.id = $2`, [paymentId]);
    const r = rows[0];
    return r ? { vpa: r.vpa, holderName: r.holder_name ?? "", label: r.label ?? "" } : null;
  } catch (e) {
    if (String(e).includes("database not configured")) return null;
    throw e;
  }
}
