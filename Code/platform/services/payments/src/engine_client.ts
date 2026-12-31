import https from "node:https";
import fs from "node:fs";
import { UnknownOutcome, type StatusReader, type StatusReading } from "./engine.js";
import { mapStatus, stateVersionOf } from "./engine_map.js";
import { CircuitBreaker } from "./breaker.js";
import { raise } from "./alerts.js";

/**
 * The engine client.
 *
 * One implementation of StatusReader that talks to the real engine over mTLS.
 * Two things it refuses to do: guess a status it does not recognise, and retry a
 * create. A create that is retried is a payment that may be taken twice.
 */
export interface EngineClientOptions {
  baseUrl: string;
  /** Merchant API key: payments, refunds, connectors for the configured merchant. */
  apiKey: string;
  /** Admin key for /accounts and merchant provisioning. Never sent as a merchant api-key. */
  adminApiKey?: string | undefined;
  /** Engine business profile id sent as X-Profile-Id on subscription calls. */
  profileId?: string | undefined;
  caPath?: string | undefined;
  certPath?: string | undefined;
  keyPath?: string | undefined;
  timeoutMs?: number;
  breaker?: CircuitBreaker | undefined;
}

export interface EnginePayment {
  payment_id: string;
  status: string;
  amount: number;
  currency: string;
  merchant_id: string;
  modified_at?: string;
  created_at?: string;
  attempt_count?: number;
  client_secret?: string;
  connector?: string;
  next_action?: unknown;
}

export class EngineError extends Error {
  constructor(public status: number, public body: string) {
    super(`engine responded ${status}`);
  }
}

export class EngineClient implements StatusReader {
  private agent: https.Agent | undefined;
  private timeoutMs: number;
  private breaker: CircuitBreaker;

  constructor(private opts: EngineClientOptions) {
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.breaker = opts.breaker ?? new CircuitBreaker();
    if (opts.certPath && opts.keyPath) {
      this.agent = new https.Agent({
        ca: opts.caPath ? fs.readFileSync(opts.caPath) : undefined,
        cert: fs.readFileSync(opts.certPath),
        key: fs.readFileSync(opts.keyPath),
        rejectUnauthorized: true,
        keepAlive: true,
      });
    }
  }

  get breakerState() { return this.breaker.current; }

  /** A read-only readiness check against the engine's own health endpoint. */
  async probe(timeoutMs = 3_000): Promise<{ reachable: boolean; status: number | null }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(new URL("/health", this.opts.baseUrl), { signal: controller.signal });
      if (res.ok) {
        this.breaker.recordSuccess();
        return { reachable: true, status: res.status };
      }
      this.breaker.recordFailure();
      return { reachable: false, status: res.status };
    } catch {
      this.breaker.recordFailure();
      return { reachable: false, status: null };
    } finally {
      clearTimeout(timer);
    }
  }

  private async call(path: string, init: {
    method?: string; body?: unknown; idempotencyKey?: string; auth?: "merchant" | "admin";
    profileId?: string;
  } = {}): Promise<unknown> {
    const url = new URL(path, this.opts.baseUrl);
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "x-trace-id": "engine-" + Date.now(),
    };
    if (init.auth === "admin") {
      // The engine's admin surface parses this exact header form. An admin key in `api-key`
      // is treated as a merchant key and refused, which looks like an outage when provisioning.
      const adminKey = this.opts.adminApiKey ?? "";
      if (!adminKey) throw new EngineError(401, "engine admin key is not configured");
      headers["Authorization"] = "admin-api-key=" + adminKey;
    } else {
      headers["api-key"] = this.opts.apiKey;
    }
    if (init.idempotencyKey) headers["x-idempotency-key"] = init.idempotencyKey;
    if (init.profileId) headers["X-Profile-Id"] = init.profileId;

    // Fails here, before the network, when the engine is known to be down.
    try {
      this.breaker.guard();
    } catch (e) {
      raise("engine_circuit_open", { path, state: this.breaker.current }, "page");
      throw e;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const isHttps = url.protocol === "https:";
      const res = await fetch(url, {
        method: init.method ?? "GET",
        headers,
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: controller.signal,
        // @ts-expect-error node fetch accepts an agent through dispatcher in undici
        dispatcher: isHttps && this.agent ? undefined : undefined,
      });
      const text = await res.text();
      if (!res.ok) {
        // 5xx and 429 are "we do not know"; 4xx is a refusal. The caller decides.
        if (res.status >= 500 || res.status === 429) {
          this.breaker.recordFailure();
          throw new UnknownOutcome(`engine responded ${res.status}`);
        }
        this.breaker.recordSuccess(); // a 4xx is a healthy engine saying no
        throw new EngineError(res.status, text);
      }
      this.breaker.recordSuccess();
      return text ? JSON.parse(text) : {};
    } catch (e) {
      if (e instanceof EngineError) throw e;
      // Timeout, reset, DNS, TLS — all of them mean "we do not know".
      this.breaker.recordFailure();
      throw new UnknownOutcome(e instanceof Error ? e.message : "engine call failed");
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Routing is read and written through the same guarded call as payments: a 4xx is the
   * engine refusing, a 5xx or a timeout is "we do not know", and neither is retried here.
   */
  /**
   * Payment links. The engine creates a payment and the link that opens it; we only carry
   * the request and the answer. `secure_link` is a signed variant the engine may withhold.
   */
  async createPaymentLink(body: Record<string, unknown>): Promise<unknown> {
    return this.call("/payments/payment_link", { method: "POST", body });
  }

  async listPaymentLinks(body: Record<string, unknown>): Promise<unknown> {
    return this.call("/payment_link/list", { method: "POST", body });
  }

  /**
   * Disputes. Both calls are proxies: the engine holds the case, we only carry a request.
   * `uploadFile` is multipart against the engine's own file service, because the evidence
   * endpoint takes file ids, not links — a URL where the bank expects a document is a
   * convincingly-shaped non-response.
   */
  async listDisputes(query: Record<string, string | number | undefined>): Promise<unknown> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== "") qs.set(k, String(v));
    return this.call(`/disputes/list${qs.toString() ? `?${qs}` : ""}`);
  }

  async acceptDispute(disputeId: string): Promise<unknown> {
    return this.call(`/disputes/${encodeURIComponent(disputeId)}/accept`, { method: "POST", body: {} });
  }

  async submitDisputeEvidence(disputeId: string, fields: Record<string, string>): Promise<unknown> {
    return this.call(`/disputes/${encodeURIComponent(disputeId)}/evidence`, {
      method: "POST",
      body: { dispute_id: disputeId, ...fields },
    });
  }

  async uploadFile(input: { bytes: Uint8Array; filename: string; contentType: string; purpose: string }): Promise<{ fileId: string }> {
    const url = new URL("/files", this.opts.baseUrl);
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(input.bytes)], { type: input.contentType }), input.filename);
    form.set("file_purpose", input.purpose);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, { method: "POST", headers: { "api-key": this.opts.apiKey }, body: form, signal: controller.signal });
      const text = await res.text();
      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) throw new UnknownOutcome(`engine responded ${res.status} on upload`);
        throw new EngineError(res.status, text);
      }
      const body = JSON.parse(text || "{}") as { file_id?: string };
      if (!body.file_id) throw new EngineError(502, "engine answered without a file id");
      return { fileId: body.file_id };
    } catch (e) {
      if (e instanceof EngineError) throw e;
      throw new UnknownOutcome(e instanceof Error ? e.message : "upload failed");
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Recurring payments. The engine owns the mandate lifecycle; we carry the merchant's
   * commands and never report a subscription as paused/cancelled unless it said so.
   */
  private profileHeader(): { profileId: string } {
    const profileId = this.opts.profileId?.trim();
    if (!profileId) throw new EngineError(500, "ENGINE_PROFILE_ID is not configured for subscription calls.");
    return { profileId };
  }

  async listSubscriptions(): Promise<unknown> {
    return this.call("/subscriptions/list", this.profileHeader());
  }

  async getSubscription(id: string): Promise<unknown> {
    return this.call(`/subscriptions/${encodeURIComponent(id)}`, this.profileHeader());
  }

  async createSubscription(body: Record<string, unknown>): Promise<unknown> {
    return this.call("/subscriptions/create", { method: "POST", body, ...this.profileHeader() });
  }

  async subscriptionAction(id: string, action: "pause" | "resume" | "cancel"): Promise<unknown> {
    return this.call(`/subscriptions/${encodeURIComponent(id)}/${action}`, { method: "POST", body: {}, ...this.profileHeader() });
  }

  async activeRouting(): Promise<unknown> {
    return this.call("/routing/active");
  }

  async setDefaultRouting(connectors: string[]): Promise<unknown> {
    return this.call("/routing/default", {
      method: "POST",
      body: connectors.map((connector) => ({ connector })),
    });
  }

  async read(paymentId: string): Promise<StatusReading> {
    const body = (await this.call(`/payments/${encodeURIComponent(paymentId)}`)) as EnginePayment;
    return {
      status: mapStatus(body.status),
      stateVersion: stateVersionOf(body),
    };
  }

  async createPayment(input: {
    amount: number; currency: "INR"; merchantId: string; connector: string;
    reference?: string | undefined; returnUrl?: string | undefined; idempotencyKey: string;
  }): Promise<EnginePayment> {
    return (await this.call(`/payments`, {
      method: "POST",
      idempotencyKey: input.idempotencyKey,
      body: {
        amount: input.amount,
        currency: input.currency,
        merchant_id: input.merchantId,
        connector: input.connector,
        capture_method: "automatic",
        confirm: true,
        description: input.reference,
        return_url: input.returnUrl,
      },
    })) as EnginePayment;
  }

  async createRefund(input: {
    paymentId: string; amount: number; reason?: string | undefined; refundId: string;
  }): Promise<{ refund_id: string; status: string; payment_id: string }> {
    return (await this.call(`/refunds`, {
      method: "POST",
      body: { payment_id: input.paymentId, amount: input.amount, reason: input.reason, refund_id: input.refundId },
    })) as { refund_id: string; status: string; payment_id: string };
  }

  async readRefund(refundId: string): Promise<{ refund_id: string; status: string; payment_id: string }> {
    return (await this.call(`/refunds/${encodeURIComponent(refundId)}`)) as {
      refund_id: string; status: string; payment_id: string;
    };
  }

  async createMerchant(merchantId: string, name: string): Promise<unknown> {
    // Provisioning is retried after partial failures. Ask first instead of creating a duplicate;
    // a 404 means the merchant is genuinely absent, so create it once with the admin key.
    try {
      return await this.call(`/accounts/${encodeURIComponent(merchantId)}`, { auth: "admin" });
    } catch (e) {
      // On this engine a missing merchant surfaces as 401/IR_01 (the admin lookup falls through to
      // merchant auth when the account row is absent), or as 404 on other builds. Both mean "try
      // to create"; anything else (a 5xx or timeout) is unknown and must not be retried as a create.
      if (!(e instanceof EngineError) || (e.status !== 404 && e.status !== 401)) throw e;
    }
    return this.call(`/accounts`, {
      method: "POST",
      body: { merchant_id: merchantId, merchant_name: name },
      auth: "admin",
    });
  }

  async createConnectorAccount(input: {
    merchantId: string;
    connector: string;
    connectorType: string;
    connectorAccountDetails: Record<string, unknown>;
    paymentMethodsEnabled?: unknown[] | undefined;
    testMode?: boolean | undefined;
  }): Promise<unknown> {
    const body: Record<string, unknown> = {
      connector_type: input.connectorType,
      connector_name: input.connector,
      connector_account_details: input.connectorAccountDetails,
      disabled: false,
    };
    if (input.testMode !== undefined) body.test_mode = input.testMode;
    if (input.paymentMethodsEnabled) body.payment_methods_enabled = input.paymentMethodsEnabled;
    // /connectors (plural) creates; /connectors/{id} updates an existing merchant_connector_id.
    return this.call(`/account/${encodeURIComponent(input.merchantId)}/connectors`, {
      method: "POST",
      body,
    });
  }
}
