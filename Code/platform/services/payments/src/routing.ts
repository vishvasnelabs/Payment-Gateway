import { PermissionGate, type PermissionAction, type PermissionFlow, type PermissionMethod, NoPermission } from "./permissions.js";

/**
 * Provider selection.
 *
 * The gate decides who is allowed; this decides who is chosen among the allowed.
 * Every exclusion is recorded with a reason, because "why did this go to the
 * expensive provider" is a question a merchant will ask on the invoice.
 */

export interface Candidate {
  provider: string;
  priority: number;
  capabilities: string[]; // e.g. ["upi_collect", "card"]
}

export interface Decision {
  chosen: string | null;
  eligible: string[];
  excluded: Array<{ provider: string; reason: string }>;
  evaluatedAt: string;
}

export class NoEligibleProvider extends Error {
  constructor(public decision: Decision) {
    super("no eligible provider");
  }
}

export function route(
  candidates: Candidate[],
  request: { method: PermissionMethod; flow: PermissionFlow; action: PermissionAction; tenantId?: string },
  gate: PermissionGate,
  now: Date = new Date(),
): Decision {
  const eligible: string[] = [];
  const excluded: Array<{ provider: string; reason: string }> = [];

  const ordered = [...candidates].sort((a, b) => a.priority - b.priority);
  for (const c of ordered) {
    if (!c.capabilities.includes(request.method) && request.method !== "any") {
      excluded.push({ provider: c.provider, reason: "capability_absent" });
      continue;
    }
    // Throws if the registry is unreadable — routing never guesses.
    if (gate.isPermitted(c.provider, request.method, request.flow, request.action, now, undefined, request.tenantId)) {
      eligible.push(c.provider);
    } else {
      excluded.push({ provider: c.provider, reason: "no_active_permission" });
    }
  }

  return {
    chosen: eligible[0] ?? null,
    eligible,
    excluded,
    evaluatedAt: now.toISOString(),
  };
}

/** Route or fail loudly. A null provider must never reach the engine call. */
export function routeOrThrow(
  candidates: Candidate[],
  request: { method: PermissionMethod; flow: PermissionFlow; action: PermissionAction; tenantId?: string },
  gate: PermissionGate,
  now: Date = new Date(),
): Decision {
  const decision = route(candidates, request, gate, now);
  if (!decision.chosen) throw new NoEligibleProvider(decision);
  return decision;
}

export { NoPermission };
