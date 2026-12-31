import type { PermissionGate, PermissionAction, PermissionFlow, PermissionMethod } from "./permissions.js";

/**
 * Decision replay.
 *
 * A stored routing decision records who was eligible and who was chosen. Replay
 * asks the gate again, now, and reports whether the answer would differ. That is
 * the difference between "why did this go to the expensive provider" (answerable
 * from the row) and "would it still?" (only answerable by re-running it).
 */
export interface StoredDecision {
  chosen: string | null;
  eligible: string[];
  excluded: Array<{ provider: string; reason: string }>;
}

export interface ReplayResult {
  then: string | null;
  now: string | null;
  drift: boolean;
  because: string;
  eligibleNow: string[];
  excludedNow: Array<{ provider: string; reason: string }>;
}

export function replayDecision(
  stored: StoredDecision,
  gate: PermissionGate,
  request: { method: PermissionMethod; flow: PermissionFlow; action: PermissionAction; tenantId?: string },
  at: Date = new Date(),
): ReplayResult {
  // Ask about exactly the providers that were candidates then, so the comparison
  // is like for like and does not depend on today's provider list.
  const providers = stored.eligible.length > 0 ? stored.eligible : stored.chosen ? [stored.chosen] : [];
  const eligibleNow: string[] = [];
  const excludedNow: Array<{ provider: string; reason: string }> = [];

  for (const provider of providers) {
    if (gate.isPermitted(provider, request.method, request.flow, request.action, at, undefined, request.tenantId)) {
      eligibleNow.push(provider);
    } else {
      excludedNow.push({ provider, reason: "no_active_permission" });
    }
  }

  const now = eligibleNow[0] ?? null;
  const drift = now !== stored.chosen;
  const lost = excludedNow.map((e) => e.provider);

  return {
    then: stored.chosen,
    now,
    drift,
    because: drift
      ? lost.length > 0
        ? `no longer permitted: ${lost.join(", ")}`
        : "candidate order or eligibility changed"
      : "unchanged",
    eligibleNow,
    excludedNow,
  };
}
