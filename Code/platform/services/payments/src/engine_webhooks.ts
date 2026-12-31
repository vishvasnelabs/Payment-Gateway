import crypto from "node:crypto";
import { mapStatus, stateVersionOf } from "./engine_map.js";
import { applyEvidence, isTerminal, IllegalTransition } from "./machine.js";
import type { Payment } from "./payments.js";
import type { PaymentStore } from "./store.js";

/**
 * Engine webhook ingestion.
 *
 * The engine is the only authority on what happened, so its events are applied
 * directly — but only after the signature checks out, only once per event id,
 * and only through the state machine. Three things this refuses to do:
 *
 *   - apply an unsigned or stale payload;
 *   - apply the same event twice, even across a restart;
 *   - turn an unrecognised status into a failure.
 */
export const SIGNATURE_TOLERANCE_SECONDS = 300;

export interface EngineEvent {
  event_id: string;
  event_type: string;
  payment_id?: string;
  status?: string;
  modified_at?: string;
  created_at?: string;
  attempt_count?: number;
}

export type IngestOutcome =
  | { result: "applied"; paymentId: string; from: string; to: string }
  | { result: "duplicate_event" }
  | { result: "stale"; paymentId: string }
  | { result: "correction"; paymentId: string; from: string; to: string; incident: true }
  | { result: "unknown_status"; paymentId: string }
  | { result: "unknown_payment"; paymentId: string }
  | { result: "terminal"; paymentId: string };

export class BadSignature extends Error {}

export interface DedupeStore {
  seen(eventId: string): Promise<boolean>;
  record(eventId: string, eventType: string, paymentId: string | undefined, outcome: string): Promise<void>;
}

import { systemQuery } from "./db.js";
import { raise } from "./alerts.js";

/** Dedupe in Postgres: the engine retries, and a restart must not re-apply. */
export const postgresDedupe: DedupeStore = {
  async seen(eventId) {
    const rows = await systemQuery<{ id: string }>("SELECT id FROM engine_event WHERE id = $1", [eventId]);
    return rows.length > 0;
  },
  async record(eventId, eventType, paymentId, outcome) {
    await systemQuery(
      `INSERT INTO engine_event (id, event_type, payment_id, outcome) VALUES ($1,$2,$3,$4)
       ON CONFLICT (id) DO NOTHING`,
      [eventId, eventType, paymentId ?? null, outcome]);
  },
};

const seenEvents = new Set<string>();
export const memoryDedupe: DedupeStore = {
  async seen(id) { return seenEvents.has(id); },
  async record(id) { seenEvents.add(id); },
};
export function resetMemoryDedupe(): void { seenEvents.clear(); }

export function signEngineBody(secret: string, timestamp: number, body: string): string {
  return crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export function verifyEngineSignature(secret: string, header: string | undefined, body: string, nowSeconds: number): boolean {
  if (!header) return false;
  const [tsPart, sigPart] = header.split(",").map((p) => p.trim());
  const ts = Number(tsPart?.replace("t=", ""));
  const sig = sigPart?.replace("v1=", "") ?? "";
  if (!ts || Math.abs(nowSeconds - ts) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = signEngineBody(secret, ts, body);
  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

export interface IngestDeps {
  /** Optional: when present, an out-of-order delivery is recorded rather than only deduped. */
  audit?: import("./audit_store.js").AuditStore | undefined;
  store: PaymentStore;
  dedupe: DedupeStore;
  secret: string;
  now: () => Date;
}

export async function ingestEngineEvent(
  rawBody: string,
  signature: string | undefined,
  deps: IngestDeps,
): Promise<IngestOutcome> {
  if (!verifyEngineSignature(deps.secret, signature, rawBody, Math.floor(deps.now().getTime() / 1000))) {
    throw new BadSignature("engine webhook signature rejected");
  }

  const event = JSON.parse(rawBody) as EngineEvent;
  if (!event.event_id) throw new BadSignature("event_id missing");

  if (await deps.dedupe.seen(event.event_id)) return { result: "duplicate_event" };

  const paymentId = event.payment_id;
  if (!paymentId) {
    await deps.dedupe.record(event.event_id, event.event_type, undefined, "no_payment");
    return { result: "unknown_payment", paymentId: "" };
  }

  // The event names a public id, not a tenant; the row carries the tenant back.
  const found = await deps.store.findByPublicId(paymentId);
  if (!found) {
    await deps.dedupe.record(event.event_id, event.event_type, paymentId, "unknown_payment");
    return { result: "unknown_payment", paymentId };
  }
  let mapped;
  try {
    mapped = mapStatus(event.status ?? "");
  } catch {
    // Unknown status: record it, alert on it, and leave the payment alone.
    await deps.dedupe.record(event.event_id, event.event_type, paymentId, "unknown_status");
    raise("engine_status_unmapped", { payment: paymentId, status: event.status }, "page");
    return { result: "unknown_status", paymentId };
  }

  const evidence = { status: mapped, stateVersion: stateVersionOf(event) };

  // Staleness is checked before anything else: an older event is not news.
  if (evidence.stateVersion < found.stateVersion) {
    await deps.dedupe.record(event.event_id, event.event_type, paymentId, "stale");
    // A signature proves who sent it; it says nothing about order. This one arrived after a newer
    // state was already applied, so it is dropped — and recorded, because "the receiver saw events
    // out of order" is a fact about the integration, not noise.
    await deps.audit?.append(found.tenantId, "webhook.out_of_order", "engine", paymentId,
      { stateVersion: found.stateVersion },
      { incomingStateVersion: evidence.stateVersion, eventId: event.event_id, eventType: event.event_type },
      deps.now());
    return { result: "stale", paymentId };
  }

  // A terminal payment is left alone — except for the one backward edge the plan
  // allows: a genuine later success after a failure, which is a correction and an
  // incident, never a silent update.
  const lateSuccess = found.status === "FAILED" && mapped === "SUCCEEDED";
  if (isTerminal(found.status) && !lateSuccess) {
    await deps.dedupe.record(event.event_id, event.event_type, paymentId, "terminal");
    return { result: "terminal", paymentId };
  }

  let outcome;
  try {
    outcome = applyEvidence(found, evidence);
  } catch (e) {
    if (e instanceof IllegalTransition) {
      const pending: Payment = { ...found, status: "PENDING_VERIFICATION", stateVersion: found.stateVersion + 1 };
      await deps.store.insert(found.tenantId, pending);
      await deps.dedupe.record(event.event_id, event.event_type, paymentId, "illegal_to_pending");
      return { result: "unknown_status", paymentId };
    }
    throw e;
  }

  if (outcome.kind === "stale") {
    await deps.dedupe.record(event.event_id, event.event_type, paymentId, "stale");
    return { result: "stale", paymentId };
  }
  if (outcome.kind === "duplicate") {
    await deps.dedupe.record(event.event_id, event.event_type, paymentId, "duplicate_status");
    return { result: "stale", paymentId };
  }

  const updated: Payment = { ...found, status: evidence.status, stateVersion: evidence.stateVersion };
  await deps.store.insert(found.tenantId, updated);
  await deps.dedupe.record(event.event_id, event.event_type, paymentId, outcome.kind);

  if (outcome.kind === "correction") {
    raise("payment_correction", { payment: paymentId, from: outcome.from, to: outcome.to }, "page");
    return { result: "correction", paymentId, from: outcome.from, to: outcome.to, incident: true };
  }
  return { result: "applied", paymentId, from: outcome.from, to: outcome.to };
}
