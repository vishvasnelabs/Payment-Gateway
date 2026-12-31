import type { Status } from "./machine.js";

/**
 * Engine status mapping.
 *
 * The engine has more states than a merchant should ever see, and it names them
 * differently. Two rules:
 *   - an unrecognised engine status is an unknown outcome, never a failure;
 *   - the version that comes back is carried through, because "newer wins" is
 *     the only ordering rule that survives out-of-order delivery.
 */
const MAP: Record<string, Status> = {
  succeeded: "SUCCEEDED",
  charged: "SUCCEEDED",
  partially_captured: "SUCCEEDED",
  failed: "FAILED",
  cancelled: "FAILED",
  requires_customer_action: "REQUIRES_ACTION",
  requires_payment_method: "REQUIRES_ACTION",
  requires_payment_method_data: "REQUIRES_ACTION",
  requires_confirmation: "REQUIRES_ACTION",
  requires_capture: "PROCESSING",
  processing: "PROCESSING",
  started: "PROCESSING",
  pending: "PROCESSING",
  reversed: "REVERSED",
  partially_refunded: "REVERSED",
};

export class UnmappedStatus extends Error {
  constructor(public engineStatus: string) {
    super(`engine status not mapped: ${engineStatus}`);
  }
}

export function mapStatus(engineStatus: string): Status {
  const mapped = MAP[engineStatus.toLowerCase().trim()];
  if (!mapped) throw new UnmappedStatus(engineStatus);
  return mapped;
}

/** The engine's modified_at becomes our state version; absent, fall back to attempt count. */
export function stateVersionOf(raw: { modified_at?: string; attempt_count?: number; created_at?: string }): number {
  const stamp = raw.modified_at ?? raw.created_at;
  if (stamp) {
    const ms = Date.parse(stamp);
    if (!Number.isNaN(ms)) return ms;
  }
  return raw.attempt_count ?? 0;
}
