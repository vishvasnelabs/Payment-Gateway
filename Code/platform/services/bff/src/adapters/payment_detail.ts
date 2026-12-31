/**
 * Payment detail adapter.
 *
 * The list answer is a row; the detail screen expects a payment with an attempt
 * history and a lifecycle. We do not invent attempts — Nelabs records state
 * versions, not per-attempt rows, so the timeline is built from what we actually
 * hold and says so.
 */

import { toEnginePayment, type EnginePayment, type NelabsPayment } from "./payments.js";

export interface NelabsPaymentDetail extends NelabsPayment {
  stateVersion?: number;
  engineStatus?: string;
  routingDecision?: unknown;
}

export interface EnginePaymentDetail extends EnginePayment {
  /** Empty today: Nelabs stores state versions, not attempt rows. */
  attempts: unknown[];
  attempt_count: number;
  /** The lifecycle as we can evidence it, oldest state first. */
  lifecycle: Array<{ at: string; state: string; source: "nelabs" | "engine" }>;
  /** Present so the interface can show why a provider was chosen. */
  routing_decision: unknown | null;
  nelabs_state_version: number | null;
  /** What the engine reported last, before Nelabs classified it. */
  engine_status: string | null;
}

export function toEnginePaymentDetail(p: NelabsPaymentDetail): EnginePaymentDetail {
  const base = toEnginePayment(p);
  const lifecycle: EnginePaymentDetail["lifecycle"] = [
    { at: p.createdAt, state: p.status, source: "nelabs" as const },
  ];
  if (p.updatedAt && p.updatedAt !== p.createdAt) {
    lifecycle.push({ at: p.updatedAt, state: p.status, source: "nelabs" as const });
  }

  return {
    ...base,
    attempts: [],
    attempt_count: 0,
    lifecycle,
    routing_decision: p.routingDecision ?? null,
    nelabs_state_version: typeof p.stateVersion === "number" ? p.stateVersion : null,
    engine_status: p.engineStatus ?? null,
  };
}
