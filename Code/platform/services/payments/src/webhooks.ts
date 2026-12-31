import crypto from "node:crypto";
import type { TenantId } from "./tenancy.js";

/**
 * Merchant webhooks.
 *
 * A delivery is a fact we owe the merchant, so it survives a failing endpoint:
 * signed, retried on a fixed ladder, dead-lettered after the last rung, and
 * replayable without ever touching the payment again.
 */

export interface Endpoint {
  tenantId: TenantId;
  id: string;
  url: string;
  secret: string;
  active: boolean;
}

export type DeliveryState = "pending" | "delivered" | "dead";

export interface Delivery {
  tenantId: TenantId;
  id: string;
  endpointId: string;
  eventId: string;
  eventType: string;
  payload: Record<string, unknown>;
  attempts: number;
  state: DeliveryState;
  nextAttemptAt: string;
  lastError?: string | undefined;
  replayedFrom?: string | undefined;
}

/** Rung by rung. Eight attempts, then a human decides, not the retry loop. */
export const BACKOFF_SECONDS = [0, 30, 120, 600, 1800, 7200, 21600, 86400];
export const MAX_ATTEMPTS = BACKOFF_SECONDS.length;
export const SIGNATURE_TOLERANCE_SECONDS = 300;

export type Sender = (url: string, headers: Record<string, string>, body: string) => Promise<number>;

const endpoints = new Map<string, Endpoint>();
const deliveries = new Map<string, Delivery>();
/** Dedupe key is (endpoint, event): the same event never queues twice. */
const queued = new Set<string>();

export function resetWebhooks(): void {
  endpoints.clear();
  deliveries.clear();
  queued.clear();
}

export function registerEndpoint(tenantId: TenantId, url: string): Endpoint {
  const ep: Endpoint = {
    tenantId,
    id: "whe_" + crypto.randomBytes(6).toString("base64url"),
    url,
    secret: "whsec_" + crypto.randomBytes(24).toString("base64url"),
    active: true,
  };
  endpoints.set(ep.id, ep);
  return ep;
}

export function listEndpoints(tenantId: TenantId): Endpoint[] {
  return [...endpoints.values()].filter((e) => e.tenantId === tenantId);
}

export function listDeliveries(tenantId: TenantId): Delivery[] {
  return [...deliveries.values()].filter((d) => d.tenantId === tenantId);
}

export function sign(secret: string, timestamp: number, body: string): string {
  const mac = crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `t=${timestamp},v1=${mac}`;
}

export function verifySignature(secret: string, header: string, body: string, nowSeconds: number): boolean {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=") as [string, string]));
  const ts = Number(parts.t);
  if (!ts || Math.abs(nowSeconds - ts) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = sign(secret, ts, body).split("v1=")[1] ?? "";
  const given = parts.v1 ?? "";
  if (given.length !== expected.length || expected.length === 0) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export function enqueue(
  tenantId: TenantId,
  event: { id: string; type: string; payload: Record<string, unknown> },
  now: Date,
): Delivery[] {
  const created: Delivery[] = [];
  for (const ep of listEndpoints(tenantId)) {
    if (!ep.active) continue;
    const key = `${ep.id}:${event.id}`;
    if (queued.has(key)) continue; // at-least-once upstream, exactly-once here
    queued.add(key);
    const d: Delivery = {
      tenantId,
      id: "whd_" + crypto.randomBytes(6).toString("base64url"),
      endpointId: ep.id,
      eventId: event.id,
      eventType: event.type,
      payload: event.payload,
      attempts: 0,
      state: "pending",
      nextAttemptAt: now.toISOString(),
    };
    deliveries.set(d.id, d);
    created.push(d);
  }
  return created;
}

/** One attempt. Returns the state the delivery is left in. */
export async function attempt(d: Delivery, sender: Sender, now: Date): Promise<DeliveryState> {
  const ep = endpoints.get(d.endpointId);
  if (!ep) {
    d.state = "dead";
    d.lastError = "endpoint removed";
    return d.state;
  }
  const ts = Math.floor(now.getTime() / 1000);
  const body = JSON.stringify(d.payload);
  const headers = {
    "content-type": "application/json",
    "x-nelabs-event": d.eventType,
    "x-nelabs-event-id": d.eventId,
    "x-nelabs-signature": sign(ep.secret, ts, body),
  };
  d.attempts += 1;
  try {
    const status = await sender(ep.url, headers, body);
    if (status >= 200 && status < 300) {
      d.state = "delivered";
      return d.state;
    }
    d.lastError = `status ${status}`;
  } catch (e) {
    d.lastError = e instanceof Error ? e.message : "send failed";
  }
  if (d.attempts >= MAX_ATTEMPTS) {
    d.state = "dead";
    return d.state;
  }
  const wait = BACKOFF_SECONDS[d.attempts] ?? BACKOFF_SECONDS[MAX_ATTEMPTS - 1] ?? 86400;
  d.nextAttemptAt = new Date(now.getTime() + wait * 1000).toISOString();
  return d.state;
}

/**
 * Replay creates a new delivery for the same event. It never re-runs the
 * payment: a webhook is a notification about something that already happened.
 */
export function replay(tenantId: TenantId, deliveryId: string, now: Date): Delivery | null {
  const original = deliveries.get(deliveryId);
  if (!original || original.tenantId !== tenantId) return null;
  const copy: Delivery = {
    ...original,
    id: "whd_" + crypto.randomBytes(6).toString("base64url"),
    attempts: 0,
    state: "pending",
    nextAttemptAt: now.toISOString(),
    lastError: undefined,
    replayedFrom: original.id,
  };
  deliveries.set(copy.id, copy);
  return copy;
}
