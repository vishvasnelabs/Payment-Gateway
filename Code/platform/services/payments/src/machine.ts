/**
 * The payment state machine.
 *
 * Two rules outrank everything else here:
 *   1. A status that implies an external effect is never set by the component
 *      that asked for it — it arrives with evidence and a state version.
 *   2. An unknown outcome is not a failure. It is PENDING_VERIFICATION, which
 *      is a place to go and look, not a conclusion.
 */

export const STATUSES = [
  "CREATED",
  "REQUIRES_ACTION",
  "PROCESSING",
  "PENDING_VERIFICATION",
  "SUCCEEDED",
  "FAILED",
  "REVERSED",
] as const;

export type Status = (typeof STATUSES)[number];

/** Exactly what may follow what. Everything absent is refused. */
export const ALLOWED: Record<Status, Status[]> = {
  CREATED: ["REQUIRES_ACTION", "PROCESSING", "PENDING_VERIFICATION", "FAILED"],
  REQUIRES_ACTION: ["PROCESSING", "PENDING_VERIFICATION", "FAILED"],
  PROCESSING: ["SUCCEEDED", "FAILED", "PENDING_VERIFICATION"],
  PENDING_VERIFICATION: ["SUCCEEDED", "FAILED"],
  SUCCEEDED: ["REVERSED"],
  FAILED: [], // reachable only as a correction, never as a transition
  REVERSED: [],
};

export interface Stateful {
  status: Status;
  stateVersion: number;
}

export interface Evidence {
  status: Status;
  stateVersion: number;
}

export type Outcome =
  | { kind: "applied"; from: Status; to: Status }
  | { kind: "duplicate"; status: Status }
  | { kind: "stale"; currentVersion: number; seenVersion: number }
  | { kind: "correction"; from: Status; to: Status; incident: true };

export class IllegalTransition extends Error {
  constructor(public from: Status, public to: Status) {
    super(`illegal transition ${from} → ${to}`);
  }
}

export function isLegal(from: Status, to: Status): boolean {
  return ALLOWED[from].includes(to);
}

/**
 * Terminal means the outcome will not change on its own. SUCCEEDED counts: the
 * only thing that can follow is a reversal, which is a new fact about captured
 * money rather than a different outcome for the payment.
 */
export function isTerminal(s: Status): boolean {
  return s === "SUCCEEDED" || s === "FAILED" || s === "REVERSED";
}

/**
 * Apply provider evidence. Returns what happened rather than a bare payment, so
 * a correction can never be mistaken for a normal update by a caller that did
 * not read the docs.
 */
export function applyEvidence(p: Stateful, evidence: Evidence): Outcome {
  const { status, stateVersion } = evidence;

  if (stateVersion < p.stateVersion) {
    return { kind: "stale", currentVersion: p.stateVersion, seenVersion: stateVersion };
  }
  if (status === p.status) {
    // Same status at a newer version is a version bump, not a transition.
    return stateVersion === p.stateVersion
      ? { kind: "duplicate", status }
      : { kind: "applied", from: status, to: status };
  }

  // A genuine later success after a failure is the one backward edge we accept,
  // and it is never silent: the caller must log an incident as well as correct
  // the state.
  if (p.status === "FAILED" && status === "SUCCEEDED" && stateVersion > p.stateVersion) {
    return { kind: "correction", from: p.status, to: status, incident: true };
  }

  if (!isLegal(p.status, status)) {
    throw new IllegalTransition(p.status, status);
  }
  return { kind: "applied", from: p.status, to: status };
}

/** Fold an outcome into the record. Corrections and stales leave history alone. */
export function commit(p: Stateful, evidence: Evidence): Outcome {
  const outcome = applyEvidence(p, evidence);
  if (outcome.kind === "applied" || outcome.kind === "correction") {
    p.status = evidence.status;
    p.stateVersion = evidence.stateVersion;
  }
  return outcome;
}
