import { query } from "./db.js";
import type { TenantId } from "./tenancy.js";
import {
  normalizeUpiRoutingPolicy,
  type NormalizedUpiRoutingPolicy,
  type UpiRoutingMode,
  type UpiRoutingPolicy,
} from "./upi_routing.js";

/**
 * UPI routing policy persistence — provider selection.
 *
 * One workspace-level policy per merchant. Saving a policy applies to live UPI Collect
 * provider selection when live provider route candidates exist; without provider candidates
 * existing routing stays unchanged. Own-UPI collection stays separate. Validation is
 * intentionally strict: unsupported modes, invalid sample thresholds/route keys and incomplete
 * manual/priority policies are rejected before storage. Every API write is audited by the caller.
 */

export interface UpiRoutingPolicyRecord extends NormalizedUpiRoutingPolicy {
  merchantId: TenantId;
  version: number;
  updatedBy: string;
  updatedAt: string;
}

export interface UpiRoutingPolicyStore {
  get(tenantId: TenantId): Promise<UpiRoutingPolicyRecord | null>;
  save(
    tenantId: TenantId,
    policy: NormalizedUpiRoutingPolicy,
    actor: string,
    now?: Date,
  ): Promise<UpiRoutingPolicyRecord>;
}

export class UpiRoutingPolicyError extends Error {
  constructor(public field: string, public code: string, message: string) {
    super(message);
    this.name = "UpiRoutingPolicyError";
  }
}

const ROUTE_KEY = /^(upi_vpa|provider):[A-Za-z0-9_.:-]{1,80}$/;

export function isUpiRouteKey(value: unknown): value is string {
  return typeof value === "string" && ROUTE_KEY.test(value);
}

export const DEFAULT_UPI_ROUTING_POLICY: Readonly<NormalizedUpiRoutingPolicy> = Object.freeze({
  mode: "auto_balanced",
  priority: [],
  minimumSample: 30,
  allowDegraded: false,
});

export function defaultUpiRoutingPolicy(): NormalizedUpiRoutingPolicy {
  return {
    mode: DEFAULT_UPI_ROUTING_POLICY.mode,
    priority: [...DEFAULT_UPI_ROUTING_POLICY.priority],
    minimumSample: DEFAULT_UPI_ROUTING_POLICY.minimumSample,
    allowDegraded: DEFAULT_UPI_ROUTING_POLICY.allowDegraded,
  };
}

/**
 * Validate an API input payload and return the normalized policy. Throws
 * UpiRoutingPolicyError (422 fields) instead of accepting an ambiguous policy.
 */
export function validateUpiRoutingPolicyInput(raw: unknown): NormalizedUpiRoutingPolicy {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new UpiRoutingPolicyError("policy", "invalid_policy", "A routing policy object is required.");
  }
  const b = raw as Record<string, unknown>;
  const mode = b.mode;
  if (mode !== "auto_balanced" && mode !== "priority" && mode !== "manual") {
    throw new UpiRoutingPolicyError("mode", "invalid_mode", "mode must be auto_balanced, priority or manual.");
  }
  let priority: string[] | undefined;
  if (b.priority !== undefined) {
    if (!Array.isArray(b.priority) || b.priority.some((k) => typeof k !== "string" || !isUpiRouteKey(k))) {
      throw new UpiRoutingPolicyError("priority", "invalid_priority", "priority must be an array of route keys such as provider:razorpay or upi_vpa:<id>.");
    }
    priority = b.priority as string[];
  }
  let manualRouteKey: string | undefined;
  if (b.manualRouteKey !== undefined) {
    if (!isUpiRouteKey(b.manualRouteKey)) {
      throw new UpiRoutingPolicyError("manualRouteKey", "invalid_manual_route", "manualRouteKey must be a route key such as provider:razorpay or upi_vpa:<id>.");
    }
    manualRouteKey = b.manualRouteKey;
  }
  let minimumSample: number | undefined;
  if (b.minimumSample !== undefined) {
    if (typeof b.minimumSample !== "number" || !Number.isInteger(b.minimumSample) || b.minimumSample < 1) {
      throw new UpiRoutingPolicyError("minimumSample", "invalid_minimum_sample", "minimumSample must be a positive integer.");
    }
    minimumSample = b.minimumSample;
  }
  if (b.allowDegraded !== undefined && typeof b.allowDegraded !== "boolean") {
    throw new UpiRoutingPolicyError("allowDegraded", "invalid_allow_degraded", "allowDegraded must be true or false.");
  }
  const input: UpiRoutingPolicy = {
    mode: mode as UpiRoutingMode,
    ...(priority !== undefined ? { priority } : {}),
    ...(manualRouteKey !== undefined ? { manualRouteKey } : {}),
    ...(minimumSample !== undefined ? { minimumSample } : {}),
    ...(typeof b.allowDegraded === "boolean" ? { allowDegraded: b.allowDegraded } : {}),
  };
  let normalized: NormalizedUpiRoutingPolicy;
  try {
    normalized = normalizeUpiRoutingPolicy(input);
  } catch (e) {
    throw new UpiRoutingPolicyError("policy", "invalid_policy", e instanceof Error ? e.message : "Invalid routing policy.");
  }
  if (normalized.mode === "priority" && normalized.priority.length === 0) {
    throw new UpiRoutingPolicyError("priority", "priority_required", "Merchant priority mode requires at least one route key.");
  }
  if (normalized.mode === "manual" && !normalized.manualRouteKey) {
    throw new UpiRoutingPolicyError("manualRouteKey", "manual_route_required", "Manual mode requires a manualRouteKey.");
  }
  return normalized;
}

/** In-memory twin for tests and database-less runs. */
export class MemoryUpiRoutingPolicyStore implements UpiRoutingPolicyStore {
  private rows = new Map<string, UpiRoutingPolicyRecord>();

  async get(tenantId: TenantId): Promise<UpiRoutingPolicyRecord | null> {
    const row = this.rows.get(tenantId);
    if (!row) return null;
    return { ...row, priority: [...row.priority] };
  }

  async save(
    tenantId: TenantId,
    policy: NormalizedUpiRoutingPolicy,
    actor: string,
    now: Date = new Date(),
  ): Promise<UpiRoutingPolicyRecord> {
    const previous = this.rows.get(tenantId);
    const row: UpiRoutingPolicyRecord = {
      merchantId: tenantId,
      version: previous ? previous.version + 1 : 1,
      mode: policy.mode,
      priority: [...policy.priority],
      minimumSample: policy.minimumSample,
      allowDegraded: policy.allowDegraded,
      ...(policy.manualRouteKey ? { manualRouteKey: policy.manualRouteKey } : {}),
      updatedBy: actor,
      updatedAt: now.toISOString(),
    };
    this.rows.set(tenantId, row);
    return { ...row, priority: [...row.priority] };
  }
}

interface Row {
  merchant_id: string;
  version: number;
  mode: UpiRoutingMode;
  priority: unknown;
  manual_route_key: string | null;
  minimum_sample: number;
  allow_degraded: boolean;
  updated_by: string;
  updated_at: Date | string;
}

function mapRow(row: Row): UpiRoutingPolicyRecord {
  const priority = Array.isArray(row.priority)
    ? row.priority.filter((k): k is string => typeof k === "string")
    : [];
  const record: UpiRoutingPolicyRecord = {
    merchantId: row.merchant_id as TenantId,
    version: Number(row.version),
    mode: row.mode,
    priority,
    minimumSample: Number(row.minimum_sample),
    allowDegraded: row.allow_degraded === true,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
  if (row.manual_route_key) record.manualRouteKey = row.manual_route_key;
  return record;
}

export class PgUpiRoutingPolicyStore implements UpiRoutingPolicyStore {
  async get(tenantId: TenantId): Promise<UpiRoutingPolicyRecord | null> {
    const rows = await query<Row>(tenantId,
      `SELECT merchant_id, version, mode, priority, manual_route_key, minimum_sample,
              allow_degraded, updated_by, updated_at
         FROM upi_routing_policy WHERE merchant_id = $1`, []);
    return rows[0] ? mapRow(rows[0]) : null;
  }

  async save(
    tenantId: TenantId,
    policy: NormalizedUpiRoutingPolicy,
    actor: string,
    now: Date = new Date(),
  ): Promise<UpiRoutingPolicyRecord> {
    const rows = await query<Row>(tenantId,
      `INSERT INTO upi_routing_policy
         (merchant_id, version, mode, priority, manual_route_key, minimum_sample,
          allow_degraded, updated_by, updated_at)
       VALUES ($1, 1, $2, $3::jsonb, $4, $5, $6, $7, $8)
       ON CONFLICT (merchant_id) DO UPDATE SET
         version = upi_routing_policy.version + 1,
         mode = EXCLUDED.mode,
         priority = EXCLUDED.priority,
         manual_route_key = EXCLUDED.manual_route_key,
         minimum_sample = EXCLUDED.minimum_sample,
         allow_degraded = EXCLUDED.allow_degraded,
         updated_by = EXCLUDED.updated_by,
         updated_at = EXCLUDED.updated_at
       RETURNING merchant_id, version, mode, priority, manual_route_key, minimum_sample,
                 allow_degraded, updated_by, updated_at`,
      [
        policy.mode, JSON.stringify(policy.priority), policy.manualRouteKey ?? null,
        policy.minimumSample, policy.allowDegraded, actor, now.toISOString(),
      ]);
    return mapRow(rows[0]!);
  }
}

export const memoryUpiRoutingPolicy = new MemoryUpiRoutingPolicyStore();
