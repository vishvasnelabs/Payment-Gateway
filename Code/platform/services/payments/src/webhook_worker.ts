import { lookup } from "node:dns/promises";
import type { WebhookStore, Sender, Endpoint } from "./webhook_store.js";
import { attempt } from "./webhook_store.js";
import { isPrivateIpv4, isPrivateIpv6 } from "./webhook_url.js";

/**
 * The outbox worker.
 *
 * It does one thing on a timer: claim rows that are due, try each once, and save where the
 * row stands. It never decides a payment; it only reports one. A row left pending is retried
 * on the next pass, and after the last rung of the backoff it is marked dead so a human —
 * not a loop — decides what happens next.
 */

export interface WorkerOptions {
  store: WebhookStore;
  sender: Sender;
  intervalMs?: number;
  batch?: number;
  now?: () => Date;
  log?: (msg: string, fields?: Record<string, unknown>) => void;
}

export async function drainOnce(opts: WorkerOptions): Promise<{ claimed: number; delivered: number; retrying: number; dead: number }> {
  const now = (opts.now ?? (() => new Date()))();
  const due = await opts.store.claimDue(opts.batch ?? 20, now);
  let delivered = 0, retrying = 0, dead = 0;

  for (const d of due) {
    const endpoints = await opts.store.endpoints(d.tenantId);
    const endpoint: Endpoint | undefined = endpoints.find((e) => e.id === d.endpointId);
    const state = await attempt(d, endpoint, opts.sender, now);
    await opts.store.save(d);
    if (state === "delivered") delivered += 1;
    else if (state === "dead") dead += 1;
    else retrying += 1;
  }

  return { claimed: due.length, delivered, retrying, dead };
}

/** Starts the loop. Returns a stop function so a test — or a shutdown — can end it. */
export function startWebhookWorker(opts: WorkerOptions): () => void {
  const interval = opts.intervalMs ?? 5_000;
  let stopped = false;
  let running = false;

  const tick = async () => {
    if (stopped || running) return;   // one pass at a time: a slow endpoint must not pile up passes
    running = true;
    try {
      const out = await drainOnce(opts);
      if (out.claimed > 0) {
        opts.log?.("webhook pass", { ...out });
      }
    } catch (e) {
      opts.log?.("webhook pass failed", { err: e instanceof Error ? e.message : String(e) });
    } finally {
      running = false;
    }
  };

  const timer = setInterval(tick, interval);
  timer.unref?.();
  void tick();

  return () => { stopped = true; clearInterval(timer); };
}

/** A sender over fetch, with a hard timeout: a hung endpoint must not hold a lease. */
export const fetchSender: Sender = async (url, headers, body) => {
  // Re-check the destination at delivery time too: DNS can point a public hostname at a
  // private address after registration. Refuse to connect if any resolved address is non-public.
  const parsed = new URL(url);
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  const addresses = await lookup(host, { all: true, verbatim: true });
  if (addresses.length === 0) throw new Error("Endpoint hostname did not resolve.");
  for (const entry of addresses) {
    if (isPrivateIpv4(entry.address) || isPrivateIpv6(entry.address)) {
      throw new Error("Endpoint resolves to a loopback, private or link-local address.");
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(url, { method: "POST", headers, body, signal: controller.signal });
    return res.status;
  } finally {
    clearTimeout(timer);
  }
};
