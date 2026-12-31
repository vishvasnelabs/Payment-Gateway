import { randomUUID } from "node:crypto";
import { query } from "./db.js";
import type { TenantId } from "./tenancy.js";
import { accountsFor } from "./vpa_accounts.js";
import type { PermissionGate } from "./permissions.js";
import { isUsable } from "./upi_capability.js";
import {
  evaluateUpiRouting,
  type NormalizedUpiRoutingPolicy,
  type UpiHealthState,
  type UpiProviderRoute,
  type UpiRouteCandidate,
  type UpiRoutingDecision,
  type UpiVpaRoute,
} from "./upi_routing.js";

/**
 * Real-data shadow reader + decision log.
 *
 * READ-ONLY with respect to payment execution: this module never calls checkout/payment
 * creation, the engine, or any routing writer. It builds routing candidates from the
 * merchant's actual VPA accounts, provider connections, permissions, declared fee schedules
 * and verified ledger outcomes, evaluates the saved policy, and records the result with
 * `applied_live: false`.
 *
 * Honesty rules:
 *  - Provider outcomes count only SUCCEEDED/FAILED ledger rows, excluding payments whose
 *    status was set by a manual human resolution; pending rows never enter the denominator.
 *  - Direct VPA outcomes are zero until reconciled bank-statement evidence exists (Phase 3.2).
 *  - Provider health is derived only from verified outcomes (see deriveProviderHealth):
 *    healthy after the minimum decided sample with a strong verified success rate; otherwise
 *    unknown. Unknown is never treated as proven healthy by the routing core; no synthetic probe
 *    or mocked availability is used.
 *  - Environment mismatch never mixes test connections with live ones.
 */

export type ShadowEnvironment = "live" | "test";

export interface UpiShadowOutcomeCounts {
  succeeded: number;
  failed: number;
  pending: number;
}

export interface UpiShadowVpaSource {
  id: string;
  vpa: string;
  label: string;
  active: boolean;
  accepting: boolean;
  evidenceRef: string;
  dailyLimitMinor: number | null;
  usedTodayMinor: number;
}

export interface UpiShadowConnectionSource {
  provider: string;
  env: ShadowEnvironment;
  state: "connected" | "expired" | "revoked";
  connected: boolean;
}

export interface UpiShadowSourceData {
  environment: ShadowEnvironment;
  vpas: UpiShadowVpaSource[];
  connections: UpiShadowConnectionSource[];
  fees: Array<{ provider: string; rateBps: number; fixedPaise: number }>;
  providerOutcomes: Record<string, UpiShadowOutcomeCounts>;
  vpaOutcomes: Record<string, UpiShadowOutcomeCounts>;
  permissions: { vpa: boolean; providers: Record<string, boolean> };
  capabilities: Record<string, boolean>;
  health: Record<string, UpiHealthState>;
  notes: string[];
}

/** Outcome-derived provider health rule. No synthetic availability signal is invented. */
export const UPI_HEALTH_MIN_DECIDED = 30;
/** Matches the console's "strong" success signal (≥90% of verified decided payments). */
export const UPI_HEALTH_MIN_SUCCESS_RATE = 0.9;

export function deriveProviderHealth(input: {
  connected: boolean;
  permissionActive: boolean;
  capabilitySupported: boolean;
  outcome?: UpiShadowOutcomeCounts | undefined;
}): UpiHealthState {
  if (!input.connected || !input.permissionActive || !input.capabilitySupported) return "unknown";
  const succeeded = input.outcome?.succeeded ?? 0;
  const failed = input.outcome?.failed ?? 0;
  const decided = succeeded + failed;
  if (decided < UPI_HEALTH_MIN_DECIDED) return "unknown";
  return succeeded / decided >= UPI_HEALTH_MIN_SUCCESS_RATE ? "healthy" : "unknown";
}

export interface UpiShadowReader {
  read(tenantId: TenantId, environment: ShadowEnvironment, now: Date): Promise<UpiShadowSourceData>;
}

export interface BuiltShadowDecision {
  decision: UpiRoutingDecision;
  routeLabels: Record<string, string>;
  notes: string[];
}

function counts(v: UpiShadowOutcomeCounts | undefined): UpiShadowOutcomeCounts {
  return {
    succeeded: v?.succeeded ?? 0,
    failed: v?.failed ?? 0,
    pending: v?.pending ?? 0,
  };
}

/** Pure candidate builder — no database/provider call. Used by the reader and tests. */
export function buildRealShadowDecision(input: {
  amountMinor: number;
  policy: NormalizedUpiRoutingPolicy;
  source: UpiShadowSourceData;
  environment: ShadowEnvironment;
}): BuiltShadowDecision {
  const { source, environment } = input;
  const routeLabels: Record<string, string> = {};
  const routes: UpiRouteCandidate[] = [];

  for (const v of source.vpas) {
    const routeKey = `upi_vpa:${v.id}`;
    routeLabels[routeKey] = `Own UPI ID · ${v.label || v.vpa} (${v.vpa})`;
    const stats = counts(source.vpaOutcomes[v.id]);
    const route: UpiVpaRoute = {
      kind: "upi_vpa",
      routeKey,
      vpaId: v.id,
      vpa: v.vpa,
      permissionActive: source.permissions.vpa === true,
      active: v.active,
      accepting: v.accepting,
      evidenceRef: v.evidenceRef,
      dailyLimitMinor: v.dailyLimitMinor,
      usedTodayMinor: v.usedTodayMinor,
      outcome: { succeeded: stats.succeeded, failed: stats.failed, pending: stats.pending },
    };
    routes.push(route);
  }

  const seenProviders = new Set<string>();
  for (const c of source.connections) {
    if (c.env !== environment || c.state === "revoked" || seenProviders.has(c.provider)) continue;
    seenProviders.add(c.provider);
    const routeKey = `provider:${c.provider}`;
    routeLabels[routeKey] = `${c.provider} · UPI Collect`;
    const fee = source.fees.find((f) => f.provider === c.provider);
    const stats = counts(source.providerOutcomes[c.provider]);
    const route: UpiProviderRoute = {
      kind: "provider",
      routeKey,
      provider: c.provider,
      connected: c.connected && c.state === "connected",
      permissionActive: source.permissions.providers[c.provider] === true,
      capabilitySupported: source.capabilities[c.provider] === true,
      health: source.health[c.provider] ?? "unknown",
      fee: fee ? { rateBps: fee.rateBps, fixedPaise: fee.fixedPaise } : null,
      outcome: { succeeded: stats.succeeded, failed: stats.failed, pending: stats.pending },
    };
    routes.push(route);
  }

  const policy: NormalizedUpiRoutingPolicy = {
    mode: input.policy.mode,
    priority: [...input.policy.priority],
    minimumSample: input.policy.minimumSample,
    allowDegraded: input.policy.allowDegraded,
    ...(input.policy.manualRouteKey ? { manualRouteKey: input.policy.manualRouteKey } : {}),
  };
  const decision = evaluateUpiRouting({ amountMinor: input.amountMinor, routes, policy });
  return { decision, routeLabels, notes: [...source.notes] };
}

type VpaRow = {
  id: string; vpa: string; label: string; status: string; accepting: boolean;
  evidence_ref: string; daily_limit_minor: string | number | null;
};
type ConnectionRow = {
  provider: string; env: ShadowEnvironment; state: "connected" | "expired" | "revoked"; unexpired: boolean;
};
type FeeRow = { provider: string; rate_bps: number; fixed_paise: string | number };
type ProviderOutcomeRow = { provider: string; succeeded: number; failed: number; pending: number };
type VpaOutcomeRow = { vpa_id: string; pending: number };

/** Database-backed reader of actual merchant data. Never writes. */
export class PgUpiShadowReader implements UpiShadowReader {
  constructor(private gate: PermissionGate) {}

  async read(tenantId: TenantId, environment: ShadowEnvironment, now: Date): Promise<UpiShadowSourceData> {
    const vpaRows = await query<VpaRow>(tenantId, `
      SELECT id, vpa, label, status, accepting, evidence_ref, daily_limit_minor
        FROM upi_vpa WHERE merchant_id = $1
       ORDER BY is_default DESC, created_at ASC`, []);
    let usedToday = new Map<string, number>();
    try {
      const accounts = await accountsFor(tenantId);
      usedToday = new Map(accounts.map((a) => [a.id, a.usedTodayMinor]));
    } catch (e) {
      // Active VPA usage rides on the collection-account query; never invent usage.
      if (!String(e).includes("database not configured")) throw e;
    }

    const connectionRows = await query<ConnectionRow>(tenantId, `
      SELECT provider, env, state, (expires_on >= CURRENT_DATE) AS unexpired
        FROM provider_connection
       WHERE merchant_id = $1 AND env = $2 AND state <> 'revoked'
       ORDER BY provider, created_at`, [environment]);
    const feeRows = await query<FeeRow>(tenantId, `
      SELECT provider, rate_bps, fixed_paise FROM provider_fee WHERE merchant_id = $1`, []);
    const providerRows = await query<ProviderOutcomeRow>(tenantId, `
      SELECT p.provider,
             count(*) FILTER (
               WHERE p.status = 'SUCCEEDED' AND NOT EXISTS (
                 SELECT 1 FROM payment_manual_resolution r
                  WHERE r.merchant_id = p.merchant_id AND r.payment_id = p.id AND r.outcome = 'paid'
               )
             )::int AS succeeded,
             count(*) FILTER (
               WHERE p.status = 'FAILED' AND NOT EXISTS (
                 SELECT 1 FROM payment_manual_resolution r
                  WHERE r.merchant_id = p.merchant_id AND r.payment_id = p.id AND r.outcome = 'paid'
               )
             )::int AS failed,
             count(*) FILTER (WHERE p.status NOT IN ('SUCCEEDED','FAILED','REVERSED'))::int AS pending
        FROM payment p
       WHERE p.merchant_id = $1 AND p.method = 'upi_collect'
         AND p.provider IS NOT NULL AND p.provider <> 'upi_vpa'
       GROUP BY p.provider`, []);
    const directVerifiedRows = await query<{
      vpa_id: string; succeeded: number; pending: number;
    }>(tenantId, `
      SELECT p.vpa_id,
             count(*) FILTER (WHERE m.verified = true)::int AS succeeded,
             count(*) FILTER (
               WHERE m.verified IS NULL AND p.status NOT IN ('SUCCEEDED','FAILED','REVERSED')
             )::int AS pending
        FROM payment p
        LEFT JOIN bank_statement_match m
          ON m.merchant_id = p.merchant_id AND m.payment_id = p.id AND m.verified = true
       WHERE p.merchant_id = $1 AND p.provider = 'upi_vpa' AND p.method = 'upi_collect'
         AND p.vpa_id IS NOT NULL
       GROUP BY p.vpa_id`, []);
    const directVerified = new Map(directVerifiedRows.map((r) => [r.vpa_id, r]));

    const providerPermissions: Record<string, boolean> = {};
    const capabilities: Record<string, boolean> = {};
    const health: Record<string, UpiHealthState> = {};
    for (const row of connectionRows) {
      // The platform registry is the permission authority. Pass no mode because the registry
      // snapshot does not carry a mode today; this mirrors the live routing gate.
      providerPermissions[row.provider] = this.gate.isPermitted(
        row.provider, "upi_collect", "one_time", "create", now, undefined, tenantId);
      capabilities[row.provider] = isUsable(row.provider, "collect");
    }

    const vpaPermitted = this.gate.isPermitted(
      "upi_vpa", "upi_collect", "one_time", "create", now, undefined, tenantId);

    const providerOutcomes: Record<string, UpiShadowOutcomeCounts> = {};
    for (const row of providerRows) {
      providerOutcomes[row.provider] = {
        succeeded: Number(row.succeeded), failed: Number(row.failed), pending: Number(row.pending),
      };
    }
    for (const row of connectionRows) {
      health[row.provider] = deriveProviderHealth({
        connected: row.state === "connected" && row.unexpired === true,
        permissionActive: providerPermissions[row.provider] === true,
        capabilitySupported: capabilities[row.provider] === true,
        outcome: providerOutcomes[row.provider],
      });
    }
    const vpaOutcomes: Record<string, UpiShadowOutcomeCounts> = {};
    for (const v of vpaRows) {
      // Direct UPI success counts only verified reconciled bank-statement credits. A payment
      // marked paid by a human is not a verified outcome; pending attempts never enter the
      // success denominator.
      const verified = directVerified.get(v.id);
      vpaOutcomes[v.id] = {
        succeeded: Number(verified?.succeeded ?? 0),
        failed: 0,
        pending: Number(verified?.pending ?? 0),
      };
    }

    return {
      environment,
      vpas: vpaRows.map((v) => ({
        id: v.id, vpa: v.vpa, label: v.label ?? "", active: v.status === "active",
        accepting: v.accepting === true, evidenceRef: v.evidence_ref ?? "",
        dailyLimitMinor: v.daily_limit_minor === null ? null : Number(v.daily_limit_minor),
        usedTodayMinor: usedToday.get(v.id) ?? 0,
      })),
      connections: connectionRows.map((c) => ({
        provider: c.provider, env: c.env, state: c.state,
        connected: c.state === "connected" && c.unexpired === true,
      })),
      fees: feeRows.map((f) => ({
        provider: f.provider, rateBps: Number(f.rate_bps), fixedPaise: Number(f.fixed_paise),
      })),
      providerOutcomes,
      vpaOutcomes,
      permissions: { vpa: vpaPermitted, providers: providerPermissions },
      capabilities,
      health,
      notes: [
        "Direct UPI verified outcomes count only reconciled bank-statement evidence (credit matches); pending and manual confirmations are excluded.",
        "Manual human confirmations are not counted as verified outcomes.",
        "Provider health is derived from verified outcomes only: healthy after at least 30 decided payments with ≥90% verified success; otherwise unknown and treated as cold start.",
      ],
    };
  }
}

export interface NewUpiShadowDecision {
  merchantId: TenantId;
  amountMinor: number;
  environment: ShadowEnvironment;
  policyVersion: number;
  policy: NormalizedUpiRoutingPolicy;
  decision: UpiRoutingDecision;
  routeLabels: Record<string, string>;
  notes: string[];
  createdBy: string;
  now?: Date;
}

export interface UpiShadowDecisionRecord {
  id: string;
  merchantId: TenantId;
  amountMinor: number;
  environment: ShadowEnvironment;
  policyVersion: number;
  policy: NormalizedUpiRoutingPolicy;
  decision: UpiRoutingDecision;
  routeLabels: Record<string, string>;
  notes: string[];
  chosenRouteKey: string | null;
  selectionReason: string;
  coldStart: boolean;
  appliedLive: false;
  createdBy: string;
  createdAt: string;
}

export interface UpiShadowDecisionStore {
  save(input: NewUpiShadowDecision): Promise<UpiShadowDecisionRecord>;
  list(tenantId: TenantId, limit?: number): Promise<UpiShadowDecisionRecord[]>;
}

function recordFrom(input: NewUpiShadowDecision, id: string, createdAt: string): UpiShadowDecisionRecord {
  return {
    id,
    merchantId: input.merchantId,
    amountMinor: input.amountMinor,
    environment: input.environment,
    policyVersion: input.policyVersion,
    policy: { ...input.policy, priority: [...input.policy.priority], ...(input.policy.manualRouteKey ? { manualRouteKey: input.policy.manualRouteKey } : {}) },
    decision: input.decision,
    routeLabels: { ...input.routeLabels },
    notes: [...input.notes],
    chosenRouteKey: input.decision.chosen?.routeKey ?? null,
    selectionReason: input.decision.selectionReason,
    coldStart: input.decision.coldStart,
    appliedLive: false,
    createdBy: input.createdBy,
    createdAt,
  };
}

export class MemoryUpiShadowDecisionStore implements UpiShadowDecisionStore {
  private rows: UpiShadowDecisionRecord[] = [];
  async save(input: NewUpiShadowDecision): Promise<UpiShadowDecisionRecord> {
    const record = recordFrom(input, "sdc_" + randomUUID(), (input.now ?? new Date()).toISOString());
    this.rows.unshift(record);
    return record;
  }
  async list(tenantId: TenantId, limit = 20): Promise<UpiShadowDecisionRecord[]> {
    const n = Math.min(100, Math.max(1, Math.trunc(limit)));
    return this.rows.filter((r) => r.merchantId === tenantId).slice(0, n);
  }
}

type DecisionRow = {
  id: string; merchant_id: string; amount_minor: string | number; environment: ShadowEnvironment;
  policy_version: number; policy: unknown; decision: unknown; route_labels: unknown; notes: unknown;
  chosen_route_key: string | null; selection_reason: string; cold_start: boolean;
  applied_live: boolean; created_by: string; created_at: Date | string;
};

function mapDecisionRow(r: DecisionRow): UpiShadowDecisionRecord {
  return {
    id: r.id,
    merchantId: r.merchant_id as TenantId,
    amountMinor: Number(r.amount_minor),
    environment: r.environment,
    policyVersion: Number(r.policy_version),
    policy: r.policy as NormalizedUpiRoutingPolicy,
    decision: r.decision as UpiRoutingDecision,
    routeLabels: (r.route_labels ?? {}) as Record<string, string>,
    notes: Array.isArray(r.notes) ? r.notes.filter((n): n is string => typeof n === "string") : [],
    chosenRouteKey: r.chosen_route_key,
    selectionReason: r.selection_reason,
    coldStart: r.cold_start === true,
    appliedLive: false,
    createdBy: r.created_by,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  };
}

export class PgUpiShadowDecisionStore implements UpiShadowDecisionStore {
  async save(input: NewUpiShadowDecision): Promise<UpiShadowDecisionRecord> {
    const id = "sdc_" + randomUUID();
    const at = (input.now ?? new Date()).toISOString();
    const rows = await query<DecisionRow>(input.merchantId, `
      INSERT INTO upi_routing_shadow_decision
        (id, merchant_id, amount_minor, environment, policy_version, policy, decision,
         route_labels, notes, chosen_route_key, selection_reason, cold_start, applied_live,
         created_by, created_at)
      VALUES ($2,$1,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9::jsonb,$10,$11,$12,false,$13,$14)
      RETURNING id, merchant_id, amount_minor, environment, policy_version, policy, decision,
                route_labels, notes, chosen_route_key, selection_reason, cold_start,
                applied_live, created_by, created_at`,
      [id, input.amountMinor, input.environment, input.policyVersion, JSON.stringify(input.policy),
        JSON.stringify(input.decision), JSON.stringify(input.routeLabels), JSON.stringify(input.notes),
        input.decision.chosen?.routeKey ?? null, input.decision.selectionReason,
        input.decision.coldStart, input.createdBy, at]);
    return mapDecisionRow(rows[0]!);
  }

  async list(tenantId: TenantId, limit = 20): Promise<UpiShadowDecisionRecord[]> {
    const n = Math.min(100, Math.max(1, Math.trunc(limit)));
    const rows = await query<DecisionRow>(tenantId, `
      SELECT id, merchant_id, amount_minor, environment, policy_version, policy, decision,
             route_labels, notes, chosen_route_key, selection_reason, cold_start,
             applied_live, created_by, created_at
        FROM upi_routing_shadow_decision
       WHERE merchant_id = $1
       ORDER BY created_at DESC
       LIMIT $2`, [n]);
    return rows.map(mapDecisionRow);
  }
}

export const memoryUpiShadowDecisions = new MemoryUpiShadowDecisionStore();
