import crypto from "node:crypto";
import type { TenantId } from "./tenancy.js";
import { query, systemQuery } from "./db.js";

/**
 * The webhook outbox.
 *
 * The rule this implements: a delivery row is written in the *same database transaction* as
 * the state change that caused it. If the payment commits, its webhook exists; if the payment
 * rolls back, so does the delivery. A worker then drains due rows — at least once, with the
 * unique (endpoint, event) key turning a repeated emit into a no-op.
 *
 * Endpoints keep their secret because a hash cannot sign a request.
 */

export interface Endpoint {
  id: string;
  tenantId: TenantId;
  url: string;
  secret: string;
  active: boolean;
  createdAt: string;
}

export type DeliveryState = "pending" | "delivered" | "dead";

export interface Delivery {
  tenantId: TenantId;
  id: string;
  endpointId: string;
  eventId: string;
  eventType: string;
  /** Per-merchant monotonic order, sent as x-nelabs-sequence. Absent on pre-027 rows. */
  eventSequence?: number | undefined;
  payload: Record<string, unknown>;
  attempts: number;
  state: DeliveryState;
  nextAttemptAt: string;
  lastError?: string | undefined;
  lastAttemptAt?: string | undefined;
  lastResponseCode?: number | undefined;
  replayedFrom?: string | undefined;
}

export interface WebhookEvent {
  id: string;
  type: string;
  payload: Record<string, unknown>;
}

export interface WebhookStore {
  addEndpoint(tenantId: TenantId, url: string): Promise<Endpoint>;
  endpoints(tenantId: TenantId): Promise<Endpoint[]>;
  deliveries(tenantId: TenantId): Promise<Delivery[]>;
  /** Insert one delivery per active endpoint (or just endpointId when given). */
  emit(tenantId: TenantId, event: WebhookEvent, now: Date, endpointId?: string): Promise<Delivery[]>;
  /** Claim due rows for one worker pass: pending, due, not already leased. */
  claimDue(limit: number, now: Date): Promise<Delivery[]>;
  save(d: Delivery): Promise<void>;
  replay(tenantId: TenantId, deliveryId: string, now: Date): Promise<Delivery | null>;
  reset(): Promise<void>;
}

export const BACKOFF_SECONDS = [0, 30, 120, 600, 1800, 7200, 21600, 86400];
export const MAX_ATTEMPTS = BACKOFF_SECONDS.length;

const newId = (prefix: string) => prefix + crypto.randomBytes(6).toString("base64url");

/* ── memory (tests, and a build with no database) ─────────────────────────── */

export class MemoryWebhookStore implements WebhookStore {
  private eps: Endpoint[] = [];
  private rows: Delivery[] = [];
  private seen = new Set<string>();

  async addEndpoint(tenantId: TenantId, url: string) {
    const ep: Endpoint = { id: newId("whe_"), tenantId, url, secret: "whsec_" + crypto.randomBytes(16).toString("base64url"),
      active: true, createdAt: new Date().toISOString() };
    this.eps.push(ep);
    return ep;
  }
  async endpoints(tenantId: TenantId) { return this.eps.filter((e) => e.tenantId === tenantId); }
  async deliveries(tenantId: TenantId) { return this.rows.filter((r) => r.tenantId === tenantId); }

  async emit(tenantId: TenantId, event: WebhookEvent, now: Date, endpointId?: string) {
    const created: Delivery[] = [];
    for (const ep of this.eps.filter((e) => e.tenantId === tenantId && e.active && (!endpointId || e.id === endpointId))) {
      const key = `${ep.id}:${event.id}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      const d: Delivery = { tenantId, id: newId("whd_"), endpointId: ep.id, eventId: event.id,
        eventType: event.type, payload: event.payload, attempts: 0, state: "pending",
        nextAttemptAt: now.toISOString() };
      this.rows.push(d);
      created.push(d);
    }
    return created;
  }

  async claimDue(limit: number, now: Date) {
    return this.rows
      .filter((d) => d.state === "pending" && Date.parse(d.nextAttemptAt) <= now.getTime())
      .slice(0, limit)
      .map((d) => ({ ...d }));
  }
  async save(d: Delivery) {
    const i = this.rows.findIndex((r) => r.id === d.id);
    if (i >= 0) this.rows[i] = d;
  }
  async replay(tenantId: TenantId, deliveryId: string, now: Date) {
    const d = this.rows.find((r) => r.tenantId === tenantId && r.id === deliveryId);
    if (!d) return null;
    // A replay is a new delivery that points at the original: the old row keeps its outcome,
    // so the history of a merchant's endpoints is not rewritten by a retry.
    const copy: Delivery = { ...d, id: newId("whd_"), attempts: 0, state: "pending",
      nextAttemptAt: now.toISOString(), replayedFrom: d.replayedFrom ?? d.id };
    delete copy.lastError;
    delete copy.lastAttemptAt;
    delete copy.lastResponseCode;
    this.rows.push(copy);
    return copy;
  }
  async reset() { this.eps = []; this.rows = []; this.seen.clear(); }
}

/* ── Postgres ─────────────────────────────────────────────────────────────── */

const toDelivery = (r: Record<string, unknown>): Delivery => ({
  tenantId: String(r.merchant_id) as TenantId,
  id: String(r.id),
  endpointId: String(r.endpoint_id),
  eventId: String(r.event_id),
  eventType: String(r.event_type),
  ...(r.event_sequence === null || r.event_sequence === undefined
    ? {} : { eventSequence: Number(r.event_sequence) }),
  payload: (r.payload ?? {}) as Record<string, unknown>,
  attempts: Number(r.attempts ?? 0),
  state: String(r.state) as DeliveryState,
  nextAttemptAt: new Date(String(r.next_attempt_at)).toISOString(),
  ...(r.last_error ? { lastError: String(r.last_error) } : {}),
  ...(r.last_attempt_at ? { lastAttemptAt: new Date(String(r.last_attempt_at)).toISOString() } : {}),
  ...(r.last_response_code === null || r.last_response_code === undefined
    ? {} : { lastResponseCode: Number(r.last_response_code) }),
  ...(r.replayed_from ? { replayedFrom: String(r.replayed_from) } : {}),
});

export class PgWebhookStore implements WebhookStore {
  async addEndpoint(tenantId: TenantId, url: string): Promise<Endpoint> {
    const secret = "whsec_" + crypto.randomBytes(16).toString("base64url");
    const hash = crypto.createHash("sha256").update(secret).digest("hex");
    const rows = await query(tenantId,
      `INSERT INTO webhook_endpoint (id, merchant_id, url, secret_hash, secret, active)
       VALUES ($2, $1, $3, $4, $5, true)
       RETURNING id, url, secret, active, created_at`,
      [newId("whe_"), url, hash, secret]);
    const r = rows[0]!;
    return { id: String(r.id), tenantId, url: String(r.url), secret: String(r.secret),
      active: Boolean(r.active), createdAt: new Date(String(r.created_at)).toISOString() };
  }

  async endpoints(tenantId: TenantId): Promise<Endpoint[]> {
    const rows = await query(tenantId,
      `SELECT id, url, secret, active, created_at FROM webhook_endpoint WHERE merchant_id = $1 ORDER BY created_at ASC`);
    return rows.map((r) => ({ id: String(r.id), tenantId, url: String(r.url),
      secret: String(r.secret ?? ""), active: Boolean(r.active),
      createdAt: new Date(String(r.created_at)).toISOString() }));
  }

  async deliveries(tenantId: TenantId): Promise<Delivery[]> {
    const rows = await query(tenantId,
      `SELECT id, merchant_id, endpoint_id, event_id, event_type, event_sequence, payload, attempts, state,
              next_attempt_at, last_error, last_attempt_at, last_response_code, replayed_from
         FROM webhook_delivery WHERE merchant_id = $1 ORDER BY created_at DESC LIMIT 200`);
    return rows.map(toDelivery);
  }

  async emit(tenantId: TenantId, event: WebhookEvent, now: Date, endpointId?: string): Promise<Delivery[]> {
    const rows = await query(tenantId,
      `INSERT INTO webhook_delivery (id, merchant_id, endpoint_id, event_id, event_type, payload, state, next_attempt_at)
       SELECT 'whd_' || substr(md5(random()::text), 1, 12), $1, e.id, $2, $3, $4::jsonb, 'pending', $5
         FROM webhook_endpoint e
        WHERE e.merchant_id = $1 AND e.active
          AND ($6::text IS NULL OR e.id = $6)
       ON CONFLICT (endpoint_id, event_id) DO NOTHING
       RETURNING id, merchant_id, endpoint_id, event_id, event_type, event_sequence, payload, attempts, state,
                 next_attempt_at, last_error, last_attempt_at, last_response_code, replayed_from`,
      [event.id, event.type, JSON.stringify(event.payload), now.toISOString(), endpointId ?? null]);
    return rows.map(toDelivery);
  }

  async claimDue(limit: number, now: Date): Promise<Delivery[]> {
    // SKIP LOCKED: two workers never deliver the same row, and neither blocks the other.
    const rows = await systemQuery(
      `UPDATE webhook_delivery d SET next_attempt_at = $2
         FROM (
           SELECT id FROM webhook_delivery
            WHERE state = 'pending' AND next_attempt_at <= $1
            ORDER BY next_attempt_at ASC
            LIMIT $3
            FOR UPDATE SKIP LOCKED
         ) due
        WHERE d.id = due.id
        RETURNING d.id, d.merchant_id, d.endpoint_id, d.event_id, d.event_type, d.event_sequence, d.payload,
                  d.attempts, d.state, d.next_attempt_at, d.last_error, d.last_attempt_at, d.last_response_code,
                  d.replayed_from`,
      [now.toISOString(), new Date(now.getTime() + 30_000).toISOString(), limit]);
    return rows.map(toDelivery);
  }

  async save(d: Delivery): Promise<void> {
    await systemQuery(
      `UPDATE webhook_delivery
          SET attempts = $2, state = $3, next_attempt_at = $4, last_error = $5, replayed_from = $6,
              last_attempt_at = $7, last_response_code = $8
        WHERE id = $1`,
      [d.id, d.attempts, d.state, d.nextAttemptAt, d.lastError ?? null, d.replayedFrom ?? null,
        d.lastAttemptAt ?? null, d.lastResponseCode ?? null]);
  }

  async replay(tenantId: TenantId, deliveryId: string, now: Date): Promise<Delivery | null> {
    // A new row, not an edit: the original keeps the outcome it actually had.
    const rows = await query(tenantId,
      `INSERT INTO webhook_delivery (id, merchant_id, endpoint_id, event_id, event_type, payload, state, next_attempt_at, replayed_from)
       SELECT 'whd_' || substr(md5(random()::text), 1, 12), merchant_id, endpoint_id, event_id, event_type, payload,
              'pending', $3, coalesce(replayed_from, id)
         FROM webhook_delivery
        WHERE merchant_id = $1 AND id = $2
        ON CONFLICT (endpoint_id, event_id) DO NOTHING
       RETURNING id, merchant_id, endpoint_id, event_id, event_type, event_sequence, payload, attempts, state,
                 next_attempt_at, last_error, last_attempt_at, last_response_code, replayed_from`,
      [deliveryId, now.toISOString()]);
    return rows[0] ? toDelivery(rows[0]) : null;
  }

  async reset(): Promise<void> {
    await systemQuery("DELETE FROM webhook_delivery");
    await systemQuery("DELETE FROM webhook_endpoint");
  }
}

/* ── signing and one attempt ──────────────────────────────────────────────── */

export function sign(secret: string, timestamp: number, body: string): string {
  return "t=" + timestamp + ",v1=" + crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export type Sender = (url: string, headers: Record<string, string>, body: string) => Promise<number>;

/** One attempt. Retries are the worker's job; this only reports where the row stands. */
export async function attempt(
  d: Delivery,
  endpoint: Endpoint | undefined,
  sender: Sender,
  now: Date,
): Promise<DeliveryState> {
  if (!endpoint) {
    d.state = "dead";
    d.lastError = "endpoint no longer exists";
    return d.state;
  }
  const body = JSON.stringify(d.payload);
  const ts = Math.floor(now.getTime() / 1000);
  d.lastAttemptAt = now.toISOString();
  d.lastResponseCode = undefined;
  try {
    const status = await sender(endpoint.url, {
      "content-type": "application/json",
      "x-nelabs-signature": sign(endpoint.secret, ts, body),
      "x-nelabs-event": d.eventType,
      "x-nelabs-event-id": d.eventId,
      "x-nelabs-delivery": d.id,
      // Signature says who sent it; the sequence says where it belongs in the order.
      ...(d.eventSequence ? { "x-nelabs-sequence": String(d.eventSequence) } : {}),
    }, body);
    d.lastResponseCode = status;
    if (status >= 200 && status < 300) {
      d.state = "delivered";
      d.attempts += 1;
      d.lastError = undefined;
      return d.state;
    }
    d.lastError = `endpoint answered ${status}`;
  } catch (e) {
    d.lastError = e instanceof Error ? e.message : "delivery failed";
  }
  d.attempts += 1;
  if (d.attempts >= MAX_ATTEMPTS) {
    d.state = "dead";
  } else {
    const wait = BACKOFF_SECONDS[Math.min(d.attempts, BACKOFF_SECONDS.length - 1)] ?? 60;
    d.nextAttemptAt = new Date(now.getTime() + wait * 1000).toISOString();
  }
  return d.state;
}
