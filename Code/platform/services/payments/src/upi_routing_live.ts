import type { NormalizedUpiRoutingPolicy, UpiRoutingDecision } from "./upi_routing.js";
import type { UpiRoutingPolicyStore } from "./upi_routing_policy.js";
import { defaultUpiRoutingPolicy } from "./upi_routing_policy.js";
import {
  buildRealShadowDecision, type UpiShadowReader, type ShadowEnvironment,
} from "./upi_routing_shadow.js";
import type { TenantId } from "./tenancy.js";

/**
 * Live Intelligent UPI routing for normal UPI Collect payment creation.
 *
 * Both route families compete in the same approved routing core:
 *   - merchant-owned UPI ID (direct UPI, declared fee = 0, verified only by bank-statement
 *     reconciliation; never sent to the Hyperswitch connector as if it were a provider), and
 *   - live provider routes (permitted, connected, with declared fees and verified outcomes).
 *
 * Availability and eligibility come from real merchant data at request time. If the merchant's
 * own UPI is inactive, paused, missing evidence, over its daily limit, unpermitted or otherwise
 * ineligible, the core excludes it and picks the next best eligible route (for example a
 * provider). It never reroutes after a payment attempt has an unknown outcome.
 *
 * Activation rule: if this merchant has no live route candidates at all (no VPA rows and no live
 * provider_connection rows), selection returns active=false and the existing explicit-connector
 * routing path continues unchanged. Once at least one live route exists, the saved policy (or the
 * approved Auto Balanced default) is authoritative; if no route is eligible the payment is refused
 * with no silent fallback.
 */

export type LiveUpiRouteKind = "provider" | "upi_vpa";

export type LiveProviderSelection =
  | { active: false }
  | {
      active: true;
      routeKind: LiveUpiRouteKind | null;
      /** Actual provider for a provider route; null for own-UPI or no eligible route. */
      provider: string | null;
      /** Set when routeKind === "upi_vpa". */
      vpaId: string | null;
      vpa: string | null;
      decision: UpiRoutingDecision;
      policyVersion: number;
      notes: string[];
    };

export interface SelectLiveUpiProviderInput {
  tenantId: TenantId;
  amountMinor: number;
  policyStore: UpiRoutingPolicyStore;
  reader: UpiShadowReader;
  now: Date;
  /** Defaults to live. The isolated test harness may select test connections explicitly. */
  environment?: ShadowEnvironment;
}

export async function selectLiveUpiProvider(input: SelectLiveUpiProviderInput): Promise<LiveProviderSelection> {
  const policyRecord = await input.policyStore.get(input.tenantId);
  const policySource = policyRecord ?? defaultUpiRoutingPolicy();
  const policy: NormalizedUpiRoutingPolicy = {
    mode: policySource.mode,
    priority: [...policySource.priority],
    minimumSample: policySource.minimumSample,
    allowDegraded: policySource.allowDegraded,
    ...(policySource.manualRouteKey ? { manualRouteKey: policySource.manualRouteKey } : {}),
  };

  const environment = input.environment ?? "live";
  const source = await input.reader.read(input.tenantId, environment, input.now);
  // No own-UPI account and no live provider connection: keep the historical path unchanged.
  if (source.vpas.length === 0 && source.connections.length === 0) return { active: false };

  const built = buildRealShadowDecision({
    amountMinor: input.amountMinor,
    policy,
    source,
    environment,
  });
  const chosen = built.decision.chosen;
  const routeKind: LiveUpiRouteKind | null = chosen?.kind ?? null;
  const vpaId = chosen?.kind === "upi_vpa"
    ? (chosen.vpaId ?? chosen.routeKey.replace(/^upi_vpa:/, ""))
    : null;
  const vpaRow = vpaId ? source.vpas.find((v) => v.id === vpaId) : undefined;
  const provider = chosen?.kind === "provider"
    ? (chosen.provider ?? chosen.routeKey.replace(/^provider:/, ""))
    : null;
  return {
    active: true,
    routeKind,
    provider,
    vpaId,
    vpa: vpaRow?.vpa ?? null,
    decision: built.decision,
    policyVersion: policyRecord?.version ?? 0,
    notes: built.notes,
  };
}

/** Route-neutral alias for new callers. */
export const selectLiveUpiRoute = selectLiveUpiProvider;
