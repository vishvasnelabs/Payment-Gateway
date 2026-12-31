import { query } from "./db.js";
import type { TenantId } from "./tenancy.js";

/**
 * Live Checkout Studio configuration persistence.
 *
 * The console builds and validates the customer-facing setup document against live
 * connections and declared fees. The platform stores that document per merchant and
 * exposes the active setup to payment creation so hosted checkout and performance
 * attribution use the same saved version. Missing configuration means "not configured"
 * (legacy behaviour), never a fabricated live setup.
 */
export interface CheckoutConfigurationRecord {
  merchantId: TenantId;
  state: Record<string, unknown>;
  updatedBy: string;
  updatedAt: string;
}

export interface CheckoutConfigurationStore {
  get(tenantId: TenantId): Promise<CheckoutConfigurationRecord | null>;
  save(tenantId: TenantId, state: Record<string, unknown>, actor: string, now?: Date): Promise<CheckoutConfigurationRecord>;
}

export class CheckoutConfigurationError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = "CheckoutConfigurationError";
  }
}

const MAX_STATE_BYTES = 200_000;

export function validateCheckoutConfigurationState(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new CheckoutConfigurationError("invalid_configuration", "state must be a JSON object");
  }
  const state = raw as Record<string, unknown>;
  if (typeof state.activeSetupKey !== "string" || !state.activeSetupKey.trim()) {
    throw new CheckoutConfigurationError("invalid_configuration", "state.activeSetupKey is required");
  }
  if (!Array.isArray(state.setups) || state.setups.length === 0) {
    throw new CheckoutConfigurationError("invalid_configuration", "state.setups must be a non-empty array");
  }
  const ids = new Set<string>();
  for (const item of state.setups) {
    const setup = item as Record<string, unknown>;
    if (!setup || typeof setup !== "object" || typeof setup.id !== "string" || !setup.id.trim()) {
      throw new CheckoutConfigurationError("invalid_configuration", "every setup must have an id");
    }
    if (ids.has(setup.id)) throw new CheckoutConfigurationError("invalid_configuration", "setup ids must be unique");
    ids.add(setup.id);
    if (!Array.isArray(setup.selectedOptionKeys) || setup.selectedOptionKeys.some((k) => typeof k !== "string")) {
      throw new CheckoutConfigurationError("invalid_configuration", "every setup must carry selectedOptionKeys");
    }
    if (!Array.isArray(setup.history)) {
      throw new CheckoutConfigurationError("invalid_configuration", "every setup must carry a history array");
    }
  }
  if (!ids.has(state.activeSetupKey)) {
    throw new CheckoutConfigurationError("invalid_configuration", "activeSetupKey must name a saved setup");
  }
  if (Buffer.byteLength(JSON.stringify(state), "utf8") > MAX_STATE_BYTES) {
    throw new CheckoutConfigurationError("configuration_too_large", "checkout configuration exceeds 200 KB");
  }
  return state;
}

export interface LiveBrandingSummary {
  brandName: string;
  accentColor: string;
  headerNote: string;
  footerNote: string;
}

export interface LiveSetupSummary {
  id: string;
  name: string;
  selectedOptionKeys: string[];
  enabledMethods: string[];
  branding: LiveBrandingSummary;
}

export function activeLiveBranding(state: Record<string, unknown> | null | undefined): LiveBrandingSummary {
  const raw = state && typeof state === "object" ? (state as Record<string, unknown>).branding : null;
  const b = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
  return {
    brandName: text(b.brandName, 60),
    accentColor: typeof b.accentColor === "string" && /^#[0-9a-fA-F]{6}$/.test(b.accentColor.trim())
      ? b.accentColor.trim() : "#0F172A",
    headerNote: text(b.headerNote, 140),
    footerNote: text(b.footerNote, 140),
  };
}

export function activeLiveSetup(state: Record<string, unknown> | null | undefined): LiveSetupSummary | null {
  if (!state || typeof state !== "object") return null;
  const activeKey = typeof state.activeSetupKey === "string" ? state.activeSetupKey : "";
  const setups = Array.isArray(state.setups) ? state.setups : [];
  const found = setups.find((item) => {
    const setup = item as Record<string, unknown>;
    return item && typeof item === "object" && setup.id === activeKey;
  }) as Record<string, unknown> | undefined;
  if (!found) return null;
  const optionKeys = Array.isArray(found.selectedOptionKeys)
    ? found.selectedOptionKeys.filter((k): k is string => typeof k === "string") : [];
  const selectedOptions = Array.isArray(found.selectedOptions) ? found.selectedOptions : [];
  const methods = new Set<string>();
  for (const raw of selectedOptions) {
    const option = raw as Record<string, unknown>;
    const binding = (option.binding ?? {}) as Record<string, unknown>;
    if (binding.adapter === "method_routing" && typeof binding.method === "string") methods.add(binding.method);
    if (typeof option.optionKey === "string" && option.optionKey.startsWith("method:")) {
      const key = option.optionKey.slice("method:".length);
      if (key === "upi") methods.add("upi_collect");
      else if (key === "card") methods.add("card");
      else if (key === "netbanking") methods.add("netbanking");
    }
  }
  return {
    id: found.id as string,
    name: typeof found.name === "string" ? found.name : (found.id as string),
    selectedOptionKeys: optionKeys,
    enabledMethods: [...methods],
    branding: activeLiveBranding(state),
  };
}

export class MemoryCheckoutConfigurationStore implements CheckoutConfigurationStore {
  private rows = new Map<string, CheckoutConfigurationRecord>();

  async get(tenantId: TenantId): Promise<CheckoutConfigurationRecord | null> {
    const row = this.rows.get(tenantId);
    return row ? { ...row, state: JSON.parse(JSON.stringify(row.state)) as Record<string, unknown> } : null;
  }

  async save(tenantId: TenantId, state: Record<string, unknown>, actor: string, now: Date = new Date()): Promise<CheckoutConfigurationRecord> {
    const record: CheckoutConfigurationRecord = {
      merchantId: tenantId,
      state: JSON.parse(JSON.stringify(state)) as Record<string, unknown>,
      updatedBy: actor,
      updatedAt: now.toISOString(),
    };
    this.rows.set(tenantId, record);
    return { ...record, state: JSON.parse(JSON.stringify(record.state)) as Record<string, unknown> };
  }
}

interface Row {
  merchant_id: string;
  state: unknown;
  updated_by: string;
  updated_at: Date | string;
}

function mapRow(row: Row): CheckoutConfigurationRecord {
  return {
    merchantId: row.merchant_id,
    state: (row.state && typeof row.state === "object" && !Array.isArray(row.state))
      ? row.state as Record<string, unknown> : {},
    updatedBy: row.updated_by,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export class PgCheckoutConfigurationStore implements CheckoutConfigurationStore {
  async get(tenantId: TenantId): Promise<CheckoutConfigurationRecord | null> {
    const rows = await query<Row>(tenantId,
      `SELECT merchant_id, state, updated_by, updated_at
         FROM checkout_configuration WHERE merchant_id = $1`, []);
    return rows[0] ? mapRow(rows[0]) : null;
  }

  async save(tenantId: TenantId, state: Record<string, unknown>, actor: string, now: Date = new Date()): Promise<CheckoutConfigurationRecord> {
    const rows = await query<Row>(tenantId,
      `INSERT INTO checkout_configuration (merchant_id, state, updated_by, updated_at)
       VALUES ($1, $2::jsonb, $3, $4)
       ON CONFLICT (merchant_id) DO UPDATE SET
         state = EXCLUDED.state,
         updated_by = EXCLUDED.updated_by,
         updated_at = EXCLUDED.updated_at
       RETURNING merchant_id, state, updated_by, updated_at`,
      [JSON.stringify(state), actor, now.toISOString()]);
    return mapRow(rows[0]!);
  }
}

export const memoryCheckoutConfiguration = new MemoryCheckoutConfigurationStore();
