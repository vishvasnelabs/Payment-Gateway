/**
 * Intelligent UPI routing — pure routing core.
 *
 * Used by explicit shadow previews and by live UPI Collect provider selection when live
 * provider route candidates exist (provider routes only; own-UPI collection keeps its own
 * flow). It evaluates eligible UPI routes (merchant-owned UPI VPA or connected provider UPI
 * Collect) and returns a fully explained decision.
 *
 * Rules encoded here (approved defaults):
 *  - Auto Balanced is the default policy.
 *  - Only verified outcomes count: pending payments are never in the success denominator.
 *  - A route needs at least 30 verified decided payments before it can be ranked on performance.
 *  - Direct VPA fee is zero; provider fees come only from declared schedules. A provider with no
 *    declared/configured fee is never assumed to be free and is excluded.
 *  - Health unavailable excludes a route; degraded requires explicit allowDegraded; unknown health
 *    is never treated as proven healthy.
 *  - When no route has enough verified history, merchant priority is the cold-start fallback
 *    (then the lowest declared fee if no priority-listed route is eligible).
 *  - Unexpected/unknown payment outcomes must never trigger an automatic reroute; this module
 *    only selects before a payment attempt and has no retry side effects.
 *  - Nelabs never holds funds: direct VPA routes represent direct-to-merchant UPI collection;
 *    provider routes represent provider-collected UPI.
 */

export type UpiRouteKind = "upi_vpa" | "provider";
export type UpiHealthState = "healthy" | "degraded" | "unavailable" | "unknown";
export type UpiRoutingMode = "auto_balanced" | "priority" | "manual";

export type UpiExclusionCode =
  | "route_disabled"
  | "permission_inactive"
  | "vpa_inactive"
  | "vpa_evidence_missing"
  | "vpa_not_accepting"
  | "vpa_daily_limit_exceeded"
  | "provider_not_connected"
  | "upi_collect_unsupported"
  | "fee_not_configured"
  | "health_unavailable"
  | "health_degraded";

export type UpiSelectionReason =
  | "auto_balanced"
  | "cold_start_priority"
  | "cold_start_lowest_fee"
  | "merchant_priority"
  | "merchant_priority_fallback"
  | "manual_selection"
  | "manual_route_not_configured"
  | "manual_route_unknown"
  | "manual_route_unavailable"
  | "no_eligible_route";

export interface UpiVerifiedOutcomeStats {
  /** Verified success outcomes only (provider confirmation or reconciled bank-statement match). */
  succeeded: number;
  /** Verified failure outcomes only (provider-confirmed failure/expiry where failure is proven). */
  failed: number;
  /** Pending/unverified attempts. Tracked for visibility but never included in the denominator. */
  pending?: number;
  /** True when the ledger read was partial; a partial read is never sufficient for ranking. */
  truncated?: boolean;
}

export interface UpiFeeSchedule {
  rateBps?: number | null;
  fixedPaise?: number | null;
  configured?: boolean;
}

export interface UpiVpaRoute {
  kind: "upi_vpa";
  routeKey: string;
  vpaId: string;
  vpa?: string;
  enabled?: boolean;
  permissionActive: boolean;
  active: boolean;
  accepting: boolean;
  evidenceRef: string;
  dailyLimitMinor?: number | null;
  usedTodayMinor?: number;
  outcome: UpiVerifiedOutcomeStats;
}

export interface UpiProviderRoute {
  kind: "provider";
  routeKey: string;
  provider: string;
  enabled?: boolean;
  connected: boolean;
  permissionActive: boolean;
  capabilitySupported: boolean;
  health: UpiHealthState;
  fee?: UpiFeeSchedule | null;
  outcome: UpiVerifiedOutcomeStats;
}

export type UpiRouteCandidate = UpiVpaRoute | UpiProviderRoute;

export interface UpiRoutingPolicy {
  mode: UpiRoutingMode;
  /** Merchant-defined priority order as route keys. Used for priority mode and cold-start fallback. */
  priority?: readonly string[];
  manualRouteKey?: string;
  /** Default 30 verified decided payments. */
  minimumSample?: number;
  /** Default false. Unknown/degraded routes never outrank proven healthy routes. */
  allowDegraded?: boolean;
}

export interface NormalizedUpiRoutingPolicy {
  mode: UpiRoutingMode;
  priority: string[];
  minimumSample: number;
  allowDegraded: boolean;
  manualRouteKey?: string;
}

export interface UpiRouteEvaluation {
  routeKey: string;
  kind: UpiRouteKind;
  provider?: string;
  vpaId?: string;
  enabled: boolean;
  health: UpiHealthState;
  eligible: boolean;
  excludedReasons: UpiExclusionCode[];
  verifiedSucceeded: number;
  verifiedFailed: number;
  verifiedDecided: number;
  verifiedPending: number;
  sampleTruncated: boolean;
  verifiedSuccessRate: number | null;
  sampleSufficient: boolean;
  estimatedFeeMinor: number | null;
  expectedNetMinor: number | null;
  expectedValue: number | null;
  selected: boolean;
}

export interface UpiSelectedRoute {
  routeKey: string;
  kind: UpiRouteKind;
  provider?: string;
  vpaId?: string;
  health: UpiHealthState;
  estimatedFeeMinor: number;
  expectedNetMinor: number;
  verifiedSuccessRate: number | null;
  verifiedDecided: number;
  verifiedPending: number;
  expectedValue: number | null;
  sampleSufficient: boolean;
}

export interface UpiRoutingDecision {
  /** Always true in this phase: the core is not wired into live payment execution. */
  shadow: true;
  mode: UpiRoutingMode;
  amountMinor: number;
  policy: NormalizedUpiRoutingPolicy;
  chosen: UpiSelectedRoute | null;
  selectionReason: UpiSelectionReason;
  explanation: string;
  coldStart: boolean;
  eligibleRouteKeys: string[];
  ignoredPriorityKeys: string[];
  evaluations: UpiRouteEvaluation[];
}

const MODES: readonly UpiRoutingMode[] = ["auto_balanced", "priority", "manual"];
const HEALTH: readonly UpiHealthState[] = ["healthy", "degraded", "unavailable", "unknown"];
const DEFAULT_MINIMUM_SAMPLE = 30;

function assertPositiveInteger(value: number, name: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive integer`);
  }
}

function assertNonNegativeInteger(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
}

function validateOutcome(stats: UpiVerifiedOutcomeStats, routeKey: string): {
  succeeded: number; failed: number; pending: number; truncated: boolean;
} {
  if (!stats || typeof stats !== "object") throw new RangeError(`${routeKey}: outcome stats are required`);
  assertNonNegativeInteger(stats.succeeded, `${routeKey}.outcome.succeeded`);
  assertNonNegativeInteger(stats.failed, `${routeKey}.outcome.failed`);
  const pending = stats.pending ?? 0;
  assertNonNegativeInteger(pending, `${routeKey}.outcome.pending`);
  return { succeeded: stats.succeeded, failed: stats.failed, pending, truncated: stats.truncated === true };
}

export function normalizeUpiRoutingPolicy(policy: UpiRoutingPolicy): NormalizedUpiRoutingPolicy {
  if (!policy || typeof policy !== "object") throw new RangeError("policy is required");
  if (!MODES.includes(policy.mode)) throw new RangeError(`unsupported routing mode: ${String(policy.mode)}`);
  const minimumSample = policy.minimumSample ?? DEFAULT_MINIMUM_SAMPLE;
  assertPositiveInteger(minimumSample, "policy.minimumSample");
  const priority = policy.priority ?? [];
  if (!Array.isArray(priority)) throw new RangeError("policy.priority must be an array of route keys");
  const seen = new Set<string>();
  for (const key of priority) {
    if (typeof key !== "string" || !key.trim()) throw new RangeError("policy.priority entries must be non-empty route keys");
    if (seen.has(key)) throw new RangeError(`policy.priority contains duplicate route key: ${key}`);
    seen.add(key);
  }
  if (policy.manualRouteKey !== undefined && (typeof policy.manualRouteKey !== "string" || !policy.manualRouteKey.trim())) {
    throw new RangeError("policy.manualRouteKey must be a non-empty route key when supplied");
  }
  const normalized: NormalizedUpiRoutingPolicy = {
    mode: policy.mode,
    priority: [...priority],
    minimumSample,
    allowDegraded: policy.allowDegraded === true,
  };
  if (policy.manualRouteKey !== undefined) normalized.manualRouteKey = policy.manualRouteKey;
  return normalized;
}

function feeConfigured(fee: UpiFeeSchedule | null | undefined): boolean {
  if (!fee || typeof fee !== "object") return false;
  const hasRate = fee.rateBps !== undefined && fee.rateBps !== null;
  const hasFixed = fee.fixedPaise !== undefined && fee.fixedPaise !== null;
  if (!hasRate && !hasFixed) {
    if (fee.configured === true) throw new RangeError("provider fee marked configured but rateBps/fixedPaise are missing");
    return false;
  }
  const validRate = typeof fee.rateBps === "number" && Number.isFinite(fee.rateBps) && fee.rateBps >= 0;
  const validFixed = typeof fee.fixedPaise === "number" && Number.isFinite(fee.fixedPaise) && fee.fixedPaise >= 0;
  if (!validRate || !validFixed) {
    throw new RangeError("provider fee rateBps/fixedPaise are missing or invalid");
  }
  if (fee.configured === false) return false;
  return true;
}

function calculateProviderFee(amountMinor: number, fee: UpiFeeSchedule): number {
  const rateBps = fee.rateBps as number;
  const fixedPaise = fee.fixedPaise as number;
  if (!Number.isFinite(rateBps) || rateBps < 0) throw new RangeError("provider fee rateBps is invalid");
  if (!Number.isInteger(fixedPaise) || fixedPaise < 0) throw new RangeError("provider fee fixedPaise must be a non-negative integer");
  const estimated = Math.round((amountMinor * rateBps) / 10_000) + fixedPaise;
  if (!Number.isFinite(estimated)) throw new RangeError("provider fee calculation overflowed");
  return estimated;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function evaluateRoute(
  route: UpiRouteCandidate,
  amountMinor: number,
  policy: NormalizedUpiRoutingPolicy,
): UpiRouteEvaluation {
  if (!route || typeof route !== "object") throw new RangeError("route candidate is required");
  if (typeof route.routeKey !== "string" || !route.routeKey.trim()) throw new RangeError("routeKey must be a non-empty string");
  const outcome = validateOutcome(route.outcome, route.routeKey);
  const verifiedDecided = outcome.succeeded + outcome.failed;
  const verifiedSuccessRate = verifiedDecided > 0 ? outcome.succeeded / verifiedDecided : null;
  const sampleSufficient = !outcome.truncated && outcome.pending >= 0
    && verifiedDecided >= policy.minimumSample && verifiedSuccessRate !== null;

  const excluded: UpiExclusionCode[] = [];
  const enabled = route.enabled !== false;
  if (!enabled) excluded.push("route_disabled");

  let health: UpiHealthState;
  let estimatedFeeMinor: number | null = null;

  if (route.kind === "upi_vpa") {
    if (!route.permissionActive) excluded.push("permission_inactive");
    if (!route.active) excluded.push("vpa_inactive");
    if (typeof route.evidenceRef !== "string" || !route.evidenceRef.trim()) excluded.push("vpa_evidence_missing");
    if (!route.accepting) excluded.push("vpa_not_accepting");
    const usedToday = route.usedTodayMinor ?? 0;
    assertNonNegativeInteger(usedToday, `${route.routeKey}.usedTodayMinor`);
    if (route.dailyLimitMinor !== undefined && route.dailyLimitMinor !== null) {
      assertNonNegativeInteger(route.dailyLimitMinor, `${route.routeKey}.dailyLimitMinor`);
      if (usedToday + amountMinor > route.dailyLimitMinor) excluded.push("vpa_daily_limit_exceeded");
    }
    // Direct UPI has zero fee in this model regardless of any external bank charges.
    estimatedFeeMinor = 0;
    health = excluded.length === 0 ? "healthy" : "unavailable";
  } else if (route.kind === "provider") {
    if (!route.connected) excluded.push("provider_not_connected");
    if (!route.permissionActive) excluded.push("permission_inactive");
    if (!route.capabilitySupported) excluded.push("upi_collect_unsupported");
    if (!HEALTH.includes(route.health)) throw new RangeError(`${route.routeKey}: invalid health state ${String(route.health)}`);
    if (route.health === "unavailable") excluded.push("health_unavailable");
    if (route.health === "degraded" && !policy.allowDegraded) excluded.push("health_degraded");
    if (feeConfigured(route.fee)) {
      estimatedFeeMinor = calculateProviderFee(amountMinor, route.fee as UpiFeeSchedule);
    } else {
      excluded.push("fee_not_configured");
    }
    health = route.health;
  } else {
    throw new RangeError(`unsupported UPI route kind: ${String((route as { kind?: unknown }).kind)}`);
  }

  const expectedNetMinor = estimatedFeeMinor === null ? null : amountMinor - estimatedFeeMinor;
  const expectedValue = expectedNetMinor === null || verifiedSuccessRate === null
    ? null
    : expectedNetMinor * verifiedSuccessRate;

  const evaluation: UpiRouteEvaluation = {
    routeKey: route.routeKey,
    kind: route.kind,
    enabled,
    health,
    eligible: excluded.length === 0,
    excludedReasons: excluded,
    verifiedSucceeded: outcome.succeeded,
    verifiedFailed: outcome.failed,
    verifiedDecided,
    verifiedPending: outcome.pending,
    sampleTruncated: outcome.truncated,
    verifiedSuccessRate,
    sampleSufficient,
    estimatedFeeMinor,
    expectedNetMinor,
    expectedValue: expectedValue === null ? null : round2(expectedValue),
    selected: false,
  };
  if (route.kind === "provider") {
    evaluation.provider = route.provider;
  } else {
    evaluation.vpaId = route.vpaId;
  }
  return evaluation;
}

function compareProven(a: UpiRouteEvaluation, b: UpiRouteEvaluation): number {
  // Auto Balanced: highest expected net value × verified success. Ties are deterministic.
  return (b.expectedValue ?? 0) - (a.expectedValue ?? 0)
    || (b.verifiedSuccessRate ?? 0) - (a.verifiedSuccessRate ?? 0)
    || (a.estimatedFeeMinor ?? 0) - (b.estimatedFeeMinor ?? 0)
    || b.verifiedDecided - a.verifiedDecided
    || a.routeKey.localeCompare(b.routeKey);
}

function byLowestFeeThenKey(a: UpiRouteEvaluation, b: UpiRouteEvaluation): number {
  return (a.estimatedFeeMinor ?? Number.MAX_SAFE_INTEGER) - (b.estimatedFeeMinor ?? Number.MAX_SAFE_INTEGER)
    || a.routeKey.localeCompare(b.routeKey);
}

function priorityPick(
  eligible: UpiRouteEvaluation[],
  priority: readonly string[],
): { chosen: UpiRouteEvaluation | null; matchedListedPriority: boolean } {
  const byKey = new Map(eligible.map((e) => [e.routeKey, e]));
  for (const key of priority) {
    const found = byKey.get(key);
    if (found) return { chosen: found, matchedListedPriority: true };
  }
  const unlisted = [...eligible]
    .filter((e) => !priority.includes(e.routeKey))
    .sort((a, b) => a.routeKey.localeCompare(b.routeKey));
  return { chosen: unlisted[0] ?? null, matchedListedPriority: false };
}

function snapshot(e: UpiRouteEvaluation): UpiSelectedRoute {
  if (e.estimatedFeeMinor === null || e.expectedNetMinor === null) {
    throw new Error(`eligible route ${e.routeKey} has no fee estimate`);
  }
  const chosen: UpiSelectedRoute = {
    routeKey: e.routeKey,
    kind: e.kind,
    health: e.health,
    estimatedFeeMinor: e.estimatedFeeMinor,
    expectedNetMinor: e.expectedNetMinor,
    verifiedSuccessRate: e.verifiedSuccessRate,
    verifiedDecided: e.verifiedDecided,
    verifiedPending: e.verifiedPending,
    expectedValue: e.expectedValue,
    sampleSufficient: e.sampleSufficient,
  };
  if (e.provider !== undefined) chosen.provider = e.provider;
  if (e.vpaId !== undefined) chosen.vpaId = e.vpaId;
  return chosen;
}

/**
 * Evaluate all UPI routes and choose one under the policy. Pure: inputs are not mutated and
 * no external/provider call is made.
 */
export function evaluateUpiRouting(input: {
  amountMinor: number;
  routes: readonly UpiRouteCandidate[];
  policy: UpiRoutingPolicy;
}): UpiRoutingDecision {
  if (!input || typeof input !== "object") throw new RangeError("routing input is required");
  assertPositiveInteger(input.amountMinor, "amountMinor");
  const policy = normalizeUpiRoutingPolicy(input.policy);
  const routeList = Array.isArray(input.routes) ? input.routes : [];
  const seenRoutes = new Set<string>();
  const evaluations: UpiRouteEvaluation[] = routeList.map((route) => {
    if (seenRoutes.has(route.routeKey)) throw new RangeError(`duplicate routeKey: ${route.routeKey}`);
    seenRoutes.add(route.routeKey);
    return evaluateRoute(route, input.amountMinor, policy);
  });

  const knownKeys = new Set(evaluations.map((e) => e.routeKey));
  const ignoredPriorityKeys = policy.priority.filter((key) => !knownKeys.has(key));
  const eligible = evaluations.filter((e) => e.eligible);

  const decideNoRoute = (selectionReason: UpiSelectionReason, explanation: string): UpiRoutingDecision => ({
    shadow: true,
    mode: policy.mode,
    amountMinor: input.amountMinor,
    policy,
    chosen: null,
    selectionReason,
    explanation,
    coldStart: false,
    eligibleRouteKeys: [],
    ignoredPriorityKeys,
    evaluations,
  });

  if (policy.mode === "manual") {
    if (!policy.manualRouteKey) return decideNoRoute("manual_route_not_configured", "Manual mode requires a configured manualRouteKey.");
    const target = evaluations.find((e) => e.routeKey === policy.manualRouteKey);
    if (!target) return decideNoRoute("manual_route_unknown", `Manual route ${policy.manualRouteKey} does not exist in the candidate set.`);
    if (!target.eligible) {
      return decideNoRoute("manual_route_unavailable", `Manual route ${target.routeKey} is unavailable: ${target.excludedReasons.join(", ")}.`);
    }
    target.selected = true;
    return {
      shadow: true,
      mode: policy.mode,
      amountMinor: input.amountMinor,
      policy,
      chosen: snapshot(target),
      selectionReason: "manual_selection",
      explanation: `Merchant manually selected ${target.routeKey}; it passed all eligibility gates. No performance ranking was applied.`,
      coldStart: false,
      eligibleRouteKeys: eligible.map((e) => e.routeKey),
      ignoredPriorityKeys,
      evaluations,
    };
  }

  if (eligible.length === 0) {
    return decideNoRoute("no_eligible_route", evaluations.length === 0
      ? "No UPI routes were supplied."
      : "No UPI route passed the eligibility gates.");
  }

  if (policy.mode === "priority") {
    const pick = priorityPick(eligible, policy.priority);
    if (!pick.chosen) return decideNoRoute("no_eligible_route", "No eligible UPI route is available for the priority order.");
    pick.chosen.selected = true;
    const coldStart = !pick.chosen.sampleSufficient || pick.chosen.health !== "healthy";
    const reason: UpiSelectionReason = pick.matchedListedPriority ? "merchant_priority" : "merchant_priority_fallback";
    return {
      shadow: true,
      mode: policy.mode,
      amountMinor: input.amountMinor,
      policy,
      chosen: snapshot(pick.chosen),
      selectionReason: reason,
      explanation: pick.matchedListedPriority
        ? `Merchant priority chose ${pick.chosen.routeKey} as the first eligible route${coldStart ? " (cold start: insufficient verified history or health not yet proven)" : ""}.`
        : `Listed priority routes were unavailable; fallback chose ${pick.chosen.routeKey} by deterministic route-key order${coldStart ? " (cold start)" : ""}.`,
      coldStart,
      eligibleRouteKeys: eligible.map((e) => e.routeKey),
      ignoredPriorityKeys,
      evaluations,
    };
  }

  // Auto Balanced: rank only proven healthy routes with sufficient verified history.
  const proven = eligible.filter((e) => e.health === "healthy" && e.sampleSufficient
    && e.verifiedSuccessRate !== null && e.expectedValue !== null);
  if (proven.length > 0) {
    const winner = [...proven].sort(compareProven)[0]!;
    winner.selected = true;
    const pct = ((winner.verifiedSuccessRate ?? 0) * 100).toFixed(1);
    return {
      shadow: true,
      mode: policy.mode,
      amountMinor: input.amountMinor,
      policy,
      chosen: snapshot(winner),
      selectionReason: "auto_balanced",
      explanation: `Auto Balanced chose ${winner.routeKey}: expected net ${winner.expectedNetMinor} paise after an estimated ${winner.estimatedFeeMinor} paise fee, with ${pct}% verified success over ${winner.verifiedDecided} decided payments.`,
      coldStart: false,
      eligibleRouteKeys: eligible.map((e) => e.routeKey),
      ignoredPriorityKeys,
      evaluations,
    };
  }

  // Cold start: insufficient verified history on every route. Merchant priority is the fallback.
  const priorityListed = eligible.filter((e) => policy.priority.includes(e.routeKey));
  if (priorityListed.length > 0) {
    const order = policy.priority;
    const winner = [...priorityListed].sort((a, b) => order.indexOf(a.routeKey) - order.indexOf(b.routeKey))[0]!;
    winner.selected = true;
    return {
      shadow: true,
      mode: policy.mode,
      amountMinor: input.amountMinor,
      policy,
      chosen: snapshot(winner),
      selectionReason: "cold_start_priority",
      explanation: `No route has ${policy.minimumSample} verified decided payments yet; cold-start fallback chose ${winner.routeKey} from the merchant priority list without claiming performance.`,
      coldStart: true,
      eligibleRouteKeys: eligible.map((e) => e.routeKey),
      ignoredPriorityKeys,
      evaluations,
    };
  }

  const lowestFee = [...eligible].sort(byLowestFeeThenKey)[0]!;
  lowestFee.selected = true;
  return {
    shadow: true,
    mode: policy.mode,
    amountMinor: input.amountMinor,
    policy,
    chosen: snapshot(lowestFee),
    selectionReason: "cold_start_lowest_fee",
    explanation: `No route has ${policy.minimumSample} verified decided payments yet and no priority-listed route is eligible; cold-start fallback chose ${lowestFee.routeKey} with the lowest declared estimated fee (${lowestFee.estimatedFeeMinor ?? 0} paise).`,
    coldStart: true,
    eligibleRouteKeys: eligible.map((e) => e.routeKey),
    ignoredPriorityKeys,
    evaluations,
  };
}
