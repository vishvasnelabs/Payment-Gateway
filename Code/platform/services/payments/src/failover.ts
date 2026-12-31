/**
 * Failover.
 *
 * One rule, and it is the one that matters: failover happens only on a CONFIRMED
 * failure. A timeout, a 5xx or an unmapped status is an unknown outcome, and
 * rerouting an unknown payment is how a customer gets charged twice at two
 * different providers.
 */
import type { Decision } from "./routing.js";

export type FailureClass = "success" | "confirmed" | "unknown";

export interface AttemptOutcome {
  provider: string;
  /** What the platform concluded, in payment terms. */
  status: "SUCCEEDED" | "REQUIRES_ACTION" | "PROCESSING" | "PENDING_VERIFICATION" | "FAILED" | "REVERSED";
  engineStatus?: string | undefined;
}

export function classify(outcome: AttemptOutcome): FailureClass {
  if (outcome.status === "FAILED") {
    // A rejection is a refusal: no money moved, and another provider may succeed.
    return "confirmed";
  }
  if (outcome.status === "PENDING_VERIFICATION") {
    // We do not know. This is the one case that must never reroute.
    return "unknown";
  }
  return "success";
}

export class FailoverNotPermitted extends Error {
  constructor(public reason: string) {
    super(reason);
  }
}

/** Next eligible provider, excluding everything already tried. */
export function nextCandidate(decision: Decision, tried: string[]): string | null {
  return decision.eligible.find((p) => !tried.includes(p)) ?? null;
}

export interface FailoverPlan {
  action: "retry_elsewhere" | "stop" | "resolve_unknown";
  provider?: string | undefined;
  reason: string;
}

export function planFailover(decision: Decision, tried: string[], outcome: AttemptOutcome): FailoverPlan {
  const verdict = classify(outcome);

  if (verdict === "success") {
    return { action: "stop", reason: `payment is ${outcome.status}` };
  }
  if (verdict === "unknown") {
    return { action: "resolve_unknown", reason: `${outcome.status} is an unknown outcome; verify before any retry` };
  }

  const next = nextCandidate(decision, tried);
  if (!next) {
    return { action: "stop", reason: "no untried provider remains; the failure is final" };
  }
  return { action: "retry_elsewhere", provider: next, reason: `confirmed failure at ${outcome.provider}` };
}
