import { UnknownOutcome, type StatusReader, type StatusReading } from "../../src/engine.js";
import { EngineError, type EnginePayment } from "../../src/engine_client.js";
import { mapStatus, stateVersionOf } from "../../src/engine_map.js";

/**
 * TEST-ONLY WireMock payment provider adapter.
 *
 * This file lives under test-support/ and must never be imported by production app/server code.
 * It executes a simulated provider ("wiremock") over HTTP; it does not talk to Hyperswitch and
 * must never run with NODE_ENV=production.
 */

export interface WireMockProviderOptions {
  baseUrl: string;
  timeoutMs?: number;
}

export interface WireMockPaymentBody {
  provider_payment_id?: unknown;
  payment_id?: unknown;
  status?: unknown;
  amount_minor?: unknown;
  currency?: unknown;
  reference?: unknown;
}

export class WireMockProviderClient implements StatusReader {
  private baseUrl: string;
  private timeoutMs: number;

  constructor(opts: WireMockProviderOptions) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("WireMockProviderClient is a test-only provider and cannot run in production");
    }
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.timeoutMs = opts.timeoutMs ?? 5_000;
  }

  async probe(timeoutMs = 2_000): Promise<{ reachable: boolean; status: number | null }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(new URL("/health", this.baseUrl), { signal: controller.signal });
      return { reachable: res.ok, status: res.status };
    } catch {
      return { reachable: false, status: null };
    } finally {
      clearTimeout(timer);
    }
  }

  async createPayment(input: {
    amount: number; currency: "INR"; merchantId: string; connector: string;
    reference?: string | undefined; returnUrl?: string | undefined; idempotencyKey: string;
  }): Promise<EnginePayment> {
    const body = await this.request("/v1/payments", {
      method: "POST",
      idempotencyKey: input.idempotencyKey,
      body: {
        merchant_id: input.merchantId,
        amount_minor: input.amount,
        currency: input.currency,
        method: "upi_collect",
        reference: input.reference ?? null,
        return_url: input.returnUrl ?? null,
      },
    });
    const parsed = body as WireMockPaymentBody;
    const providerPaymentId = typeof parsed.provider_payment_id === "string"
      ? parsed.provider_payment_id
      : typeof parsed.payment_id === "string" ? parsed.payment_id : null;
    if (!providerPaymentId || typeof parsed.status !== "string") {
      throw new UnknownOutcome("wiremock malformed provider response");
    }
    return {
      payment_id: providerPaymentId,
      status: parsed.status,
      amount: input.amount,
      currency: input.currency,
      merchant_id: input.merchantId,
      connector: input.connector,
    };
  }

  async read(paymentId: string): Promise<StatusReading> {
    const body = await this.request(`/v1/payments/${encodeURIComponent(paymentId)}`, { method: "GET" });
    const parsed = body as WireMockPaymentBody;
    if (typeof parsed.status !== "string") throw new UnknownOutcome("wiremock malformed status response");
    let mapped;
    try {
      mapped = mapStatus(parsed.status);
    } catch {
      throw new UnknownOutcome(`wiremock unmapped status ${parsed.status}`);
    }
    return { status: mapped, stateVersion: stateVersionOf(parsed as never) };
  }

  private async request(path: string, init: { method: "GET" | "POST"; body?: unknown; idempotencyKey?: string }): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await fetch(new URL(path, this.baseUrl), {
        method: init.method,
        headers: {
          accept: "application/json",
          ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
          ...(init.idempotencyKey ? { "idempotency-key": init.idempotencyKey } : {}),
        },
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
        signal: controller.signal,
      });
    } catch (e) {
      throw new UnknownOutcome(`wiremock request failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      clearTimeout(timer);
    }
    const text = await res.text();
    if (res.status >= 400 && res.status < 500) throw new EngineError(res.status, text);
    if (!res.ok) throw new UnknownOutcome(`wiremock http ${res.status}`);
    try {
      return text ? JSON.parse(text) : {};
    } catch {
      throw new UnknownOutcome("wiremock returned non-JSON");
    }
  }
}
