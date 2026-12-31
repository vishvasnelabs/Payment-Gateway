/**
 * Console-side validation for the shadow UPI routing policy form.
 * Demo state lives in .demo-state/upi-routing-policy.json; live writes are validated again by
 * the platform. This is a policy preference only — it does not wire the evaluator into checkout.
 */

export type DemoUpiRoutingMode = "auto_balanced" | "priority" | "manual";

export interface DemoUpiRoutingPolicy {
  mode: DemoUpiRoutingMode;
  priority: string[];
  minimumSample: number;
  allowDegraded: boolean;
  manualRouteKey?: string;
}

export const DEFAULT_DEMO_ROUTING_POLICY: Readonly<DemoUpiRoutingPolicy> = Object.freeze({
  mode: "auto_balanced",
  priority: [],
  minimumSample: 30,
  allowDegraded: false,
});

export function defaultDemoUpiRoutingPolicy(): DemoUpiRoutingPolicy {
  return {
    mode: DEFAULT_DEMO_ROUTING_POLICY.mode,
    priority: [...DEFAULT_DEMO_ROUTING_POLICY.priority],
    minimumSample: DEFAULT_DEMO_ROUTING_POLICY.minimumSample,
    allowDegraded: DEFAULT_DEMO_ROUTING_POLICY.allowDegraded,
  };
}

export type PolicyValidation =
  | { ok: true; policy: DemoUpiRoutingPolicy }
  | { ok: false; error: string; message: string };

const ROUTE_KEY = /^(upi_vpa|provider):[A-Za-z0-9_.:-]{1,80}$/;

/** Accept the camelCase form used by the console API/form. */
export function parseDemoUpiRoutingPolicy(raw: unknown, allowedKeys?: readonly string[]): PolicyValidation {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "invalid_policy", message: "A routing policy object is required." };
  }
  const b = raw as Record<string, unknown>;
  const mode = b.mode;
  if (mode !== "auto_balanced" && mode !== "priority" && mode !== "manual") {
    return { ok: false, error: "invalid_mode", message: "mode must be auto_balanced, priority or manual." };
  }
  const rawPriority = b.priority ?? [];
  if (!Array.isArray(rawPriority)) {
    return { ok: false, error: "invalid_priority", message: "priority must be an array of route keys." };
  }
  const priority: string[] = [];
  for (const key of rawPriority) {
    if (typeof key !== "string" || !ROUTE_KEY.test(key)) {
      return { ok: false, error: "invalid_priority", message: "priority must contain route keys such as provider:razorpay or upi_vpa:<id>." };
    }
    if (allowedKeys && !allowedKeys.includes(key)) {
      return { ok: false, error: "unknown_route", message: `Route ${key} is not available in this workspace.` };
    }
    if (priority.includes(key)) {
      return { ok: false, error: "duplicate_route", message: `Route ${key} appears more than once in priority.` };
    }
    priority.push(key);
  }
  let manualRouteKey: string | undefined;
  if (b.manualRouteKey !== undefined && b.manualRouteKey !== null && b.manualRouteKey !== "") {
    if (typeof b.manualRouteKey !== "string" || !ROUTE_KEY.test(b.manualRouteKey)) {
      return { ok: false, error: "invalid_manual_route", message: "manualRouteKey must be a route key." };
    }
    if (allowedKeys && !allowedKeys.includes(b.manualRouteKey)) {
      return { ok: false, error: "unknown_route", message: `Route ${b.manualRouteKey} is not available in this workspace.` };
    }
    manualRouteKey = b.manualRouteKey;
  }
  const minimumSample = b.minimumSample ?? 30;
  if (typeof minimumSample !== "number" || !Number.isInteger(minimumSample) || minimumSample < 1) {
    return { ok: false, error: "invalid_minimum_sample", message: "minimumSample must be a positive integer." };
  }
  const allowDegraded = b.allowDegraded ?? false;
  if (typeof allowDegraded !== "boolean") {
    return { ok: false, error: "invalid_allow_degraded", message: "allowDegraded must be true or false." };
  }
  if (mode === "priority" && priority.length === 0) {
    return { ok: false, error: "priority_required", message: "Merchant priority mode requires at least one route." };
  }
  if (mode === "manual" && !manualRouteKey) {
    return { ok: false, error: "manual_route_required", message: "Manual mode requires a manual route." };
  }
  const policy: DemoUpiRoutingPolicy = {
    mode,
    priority,
    minimumSample,
    allowDegraded,
    ...(manualRouteKey ? { manualRouteKey } : {}),
  };
  return { ok: true, policy };
}

/** Label a route key for the policy form/priority list. */
export function routeKeyLabel(key: string, labels: Map<string, string>): string {
  return labels.get(key) ?? key;
}
