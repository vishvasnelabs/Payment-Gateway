import { query } from "./db.js";
import type { TenantId } from "./tenancy.js";

/**
 * Per-merchant UPI collection policy.
 *
 * `auto_switch` lets a new own-UPI payment request fall back to another accepting,
 * evidenced UPI ID when the explicitly chosen/default account is paused, revoked,
 * missing evidence, or at its daily limit. It never moves an already-created payment.
 */
export interface UpiSettings {
  autoSwitch: boolean;
}

export interface UpiSettingsStore {
  get(tenantId: TenantId): Promise<UpiSettings>;
  set(tenantId: TenantId, settings: UpiSettings, actor: string, now?: Date): Promise<UpiSettings>;
}

export class MemoryUpiSettingsStore implements UpiSettingsStore {
  private rows = new Map<string, { autoSwitch: boolean; updatedBy?: string; updatedAt?: string }>();

  async get(tenantId: TenantId): Promise<UpiSettings> {
    return { autoSwitch: this.rows.get(tenantId)?.autoSwitch ?? false };
  }

  async set(tenantId: TenantId, settings: UpiSettings, actor: string, now: Date = new Date()): Promise<UpiSettings> {
    this.rows.set(tenantId, { autoSwitch: settings.autoSwitch, updatedBy: actor, updatedAt: now.toISOString() });
    return { autoSwitch: settings.autoSwitch };
  }
}

type Row = { auto_switch: boolean };

export class PgUpiSettingsStore implements UpiSettingsStore {
  async get(tenantId: TenantId): Promise<UpiSettings> {
    const rows = await query<Row>(tenantId,
      `SELECT auto_switch FROM upi_collection_settings WHERE merchant_id = $1`, []);
    return { autoSwitch: rows[0]?.auto_switch === true };
  }

  async set(tenantId: TenantId, settings: UpiSettings, actor: string, now: Date = new Date()): Promise<UpiSettings> {
    const rows = await query<Row>(tenantId,
      `INSERT INTO upi_collection_settings (merchant_id, auto_switch, updated_by, updated_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (merchant_id) DO UPDATE
         SET auto_switch = EXCLUDED.auto_switch, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
       RETURNING auto_switch`,
      [settings.autoSwitch, actor, now.toISOString()]);
    return { autoSwitch: rows[0]?.auto_switch === true };
  }
}

/** Shared in tests / database-less runs, like the other memory twins. */
export const memoryUpiSettings = new MemoryUpiSettingsStore();
