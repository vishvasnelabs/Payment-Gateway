import http from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { PRODUCTS, priceCart } from "./catalog.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(here, "public");
/** Load local live credentials from app/.env.live (gitignored) without overriding env. */
(function loadLiveEnv() {
  const file = path.join(here, ".env.live");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    const [, key, raw] = m;
    const value = raw.replace(/^['"]|['"]$/g, "");
    if (process.env[key] === undefined) process.env[key] = value;
  }
})();
const PORT = Number(process.env.PORT ?? 4310);
const HOST = process.env.HOST ?? "127.0.0.1";
const NELABS_MODE = (process.env.NELABS_MODE ?? "demo").toLowerCase() === "live" ? "live" : "demo";
const LIVE = NELABS_MODE === "live";
const NELABS_BASE = (process.env.NELABS_CONSOLE_URL ?? "http://127.0.0.1:8787").replace(/\/+$/, "");
const NELABS_API_URL = (process.env.NELABS_API_URL ?? "http://127.0.0.1:8091").replace(/\/+$/, "");
const NELABS_API_KEY = (process.env.NELABS_API_KEY ?? "").trim();
const PUBLIC_STOREFRONT_URL = (process.env.NELABS_PUBLIC_URL ?? `http://${HOST}:${PORT}`).replace(/\/+$/, "");
const NELABS_DEMO_EMAIL = process.env.NELABS_DEMO_EMAIL ?? "owner@nelabs.example";
/** Latest live payment per store order, so /order-confirmed can read verified status from Nelabs. */
const liveOrders = new Map();
/** Endpoint signing secret from the Nelabs Webhook page (add to app/.env.live, then restart). */
const NELABS_WEBHOOK_SECRET = (process.env.NELABS_WEBHOOK_SECRET ?? "").trim();
const WEBHOOK_TOLERANCE_SECONDS = 300;
const WEBHOOK_BODY_LIMIT = 256 * 1024;
const WEBHOOK_EVENT_LIMIT = 100;
/** Received webhook metadata for local verification. Never used to mark an order paid. */
const webhookEvents = [];
const webhookSeenEventIds = new Set();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

/* ── Nelabs DEMO client (server-side only) ───────────────────────────────────
   The browser never receives a Nelabs credential. This demo storefront signs in to the
   Nelabs sandbox as its sandbox owner, reads the active Checkout Studio setup and asks
   Nelabs' DEMO checkout simulator to simulate a UPI approval. No live money moves. */

let nelabsSession = null;

async function readJson(res) {
  const text = await res.text();
  try { return text ? JSON.parse(text) : {}; } catch { return { error: "non_json", message: text.slice(0, 200) }; }
}

async function loginNelabs() {
  const demoRes = await fetch(`${NELABS_BASE}/api/auth/demo-accounts`);
  if (!demoRes.ok) throw new Error(`Nelabs demo accounts unavailable (${demoRes.status})`);
  const demo = await readJson(demoRes);
  const accounts = Array.isArray(demo.accounts) ? demo.accounts : [];
  const account = accounts.find((a) => a.email === NELABS_DEMO_EMAIL) ?? accounts.find((a) => a.role === "owner");
  if (!account || !demo.password) throw new Error("Nelabs sandbox owner account is not available");

  const res = await fetch(`${NELABS_BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: account.email, password: demo.password }),
  });
  if (!res.ok) throw new Error(`Nelabs sandbox login failed (${res.status})`);
  const setCookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  const cookie = setCookies.map((c) => c.split(";")[0]).filter(Boolean).join("; ");
  if (!cookie) throw new Error("Nelabs sandbox login returned no session cookie");
  nelabsSession = { cookie, email: account.email, name: account.name, role: account.role, at: Date.now() };
  return nelabsSession;
}

async function nelabsSessionOrLogin(force = false) {
  if (!force && nelabsSession && Date.now() - nelabsSession.at < 10 * 60_000) return nelabsSession;
  return loginNelabs();
}

async function nelabsFetch(pathname, init = {}, retry = true) {
  const session = await nelabsSessionOrLogin();
  const res = await fetch(`${NELABS_BASE}${pathname}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      cookie: session.cookie,
    },
  });
  if (res.status === 401 && retry) {
    await nelabsSessionOrLogin(true);
    return nelabsFetch(pathname, init, false);
  }
  const body = await readJson(res);
  if (!res.ok) {
    const err = new Error(typeof body.message === "string" ? body.message : `Nelabs refused the request (${res.status})`);
    err.status = res.status;
    err.code = body.error;
    throw err;
  }
  return body;
}

async function liveApi(pathname, init = {}) {
  const res = await fetch(`${NELABS_API_URL}${pathname}`, {
    ...init,
    headers: { ...(init.headers ?? {}), "X-Api-Key": NELABS_API_KEY },
  });
  const body = await readJson(res);
  if (!res.ok) {
    const err = new Error(typeof body.message === "string" ? body.message : `Nelabs refused the request (${res.status})`);
    err.status = res.status;
    err.code = body.code ?? body.error;
    throw err;
  }
  return body;
}

const LIVE_STATUS_LABEL = {
  CREATED: "Awaiting payment",
  REQUIRES_ACTION: "Waiting for customer",
  PROCESSING: "Processing",
  PENDING_VERIFICATION: "Awaiting verification",
  SUCCEEDED: "Payment verified",
  FAILED: "Payment failed",
  REVERSED: "Payment reversed",
};

async function payWithLiveCheckout(body) {
  const customerIssues = validateCustomer(body?.customer);
  if (customerIssues.length) return { status: 422, body: { error: "invalid_customer", message: customerIssues[0] } };
  const cart = priceCart(body?.items);
  if (!cart.lines.length) return { status: 422, body: { error: "empty_cart", message: "Your bag is empty." } };
  if (!NELABS_API_KEY) {
    return { status: 503, body: { error: "nelabs_unavailable", message: "Live storefront API key is not configured." } };
  }
  const requestedKey = typeof body?.optionKey === "string" && body.optionKey.trim() ? body.optionKey.trim() : "method:upi";
  if (requestedKey !== "method:upi") {
    return { status: 422, body: { error: "option_not_active", message: "This live storefront currently supports UPI checkout." } };
  }
  const idempotencyKey = typeof body?.idempotencyKey === "string" && body.idempotencyKey.length >= 8
    ? body.idempotencyKey.slice(0, 80) : `kc_${randomUUID()}`;
  const orderId = typeof body?.orderId === "string" && /^[A-Za-z0-9_-]{3,40}$/.test(body.orderId) ? body.orderId : "KC-1042";
  const returnUrl = `${PUBLIC_STOREFRONT_URL}/order-confirmed?order=${encodeURIComponent(orderId)}`;

  let out;
  try {
    out = await liveApi("/v1/payments", {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({
        amount: cart.subtotalMinor,
        currency: "INR",
        method: "upi_collect",
        reference: orderId,
        return_url: returnUrl,
      }),
    });
  } catch (e) {
    const status = e.status && e.status >= 400 && e.status < 500 ? e.status : 502;
    return { status, body: { error: e.code ?? "nelabs_unavailable", message: e instanceof Error ? e.message : "Nelabs payment could not be created." } };
  }
  if (!out?.id) {
    return { status: 502, body: { error: "payment_not_created", message: "Nelabs did not return a payment id." } };
  }
  if (!out?.checkout_url) {
    return {
      status: 502,
      body: { error: "hosted_checkout_unavailable", message: "Nelabs did not return a hosted checkout URL for this payment route." },
    };
  }
  liveOrders.set(orderId, {
    orderId,
    paymentId: out.id,
    amountMinor: out.amount ?? cart.subtotalMinor,
    currency: "INR",
    customer: { name: body.customer.name.trim(), email: body.customer.email.trim() },
    createdAt: new Date().toISOString(),
  });
  return {
    status: 201,
    body: {
      order: { id: orderId, totalMinor: cart.subtotalMinor, currency: "INR", lines: cart.lines },
      customer: { name: body.customer.name.trim(), email: body.customer.email.trim() },
      payment: {
        id: out.id, status: out.status, statusLabel: LIVE_STATUS_LABEL[out.status] ?? out.status,
        amountMinor: out.amount ?? cart.subtotalMinor, currency: "INR", provider: out.provider ?? null,
      },
      checkoutUrl: out.checkout_url,
      redirectUrl: out.checkout_url,
      integration: {
        environment: "live", simulated: false, provider: "Nelabs Checkout Studio",
        optionKey: "method:upi", optionLabel: "UPI", optionKind: "method",
      },
      note: "Payment created. Continue to Nelabs Checkout Studio to scan the original UPI QR and complete payment.",
    },
  };
}

async function orderStatus(orderId) {
  const order = liveOrders.get(orderId);
  if (!order) return null;
  if (!LIVE) return { orderId, paymentId: order.paymentId, status: "SUCCEEDED", statusLabel: "Succeeded (DEMO)", amountMinor: order.amountMinor, currency: "INR", simulated: true };
  const p = await liveApi(`/v1/payments/${encodeURIComponent(order.paymentId)}`);
  return {
    source: "live",
    orderId,
    paymentId: p.id ?? order.paymentId,
    status: p.status,
    statusLabel: LIVE_STATUS_LABEL[p.status] ?? p.status,
    amountMinor: p.amount ?? order.amountMinor,
    currency: p.currency ?? "INR",
    reference: p.reference ?? orderId,
    provider: p.provider ?? null,
  };
}

async function integrationStatus() {
  if (LIVE) {
    if (!NELABS_API_KEY) {
      return {
        connected: false, mode: "live", environment: "live", simulated: false,
        error: "nelabs_unavailable",
        message: "Live storefront is missing NELABS_API_KEY in app/.env.live.",
      };
    }
    return {
      connected: true,
      mode: "live",
      environment: "live",
      simulated: false,
      demoLabel: null,
      nelabsUrl: NELABS_API_URL,
      merchantAccount: "vishvasnelabs@gmail.com",
      checkoutSetup: "Nelabs Checkout Studio hosted checkout",
      activeSetupKey: "hosted-checkout",
      upiEnabled: true,
      activeOption: "UPI",
      options: [{
        optionKey: "method:upi",
        label: "UPI",
        kind: "method",
        logo: null,
        description: "Pay with any UPI app. The QR is generated by Nelabs from the merchant’s active UPI ID.",
        flowKey: "upi_collect",
        binding: { adapter: "method_routing", method: "upi_collect" },
      }],
      paymentExecution: "Nelabs Checkout Studio hosted checkout",
      note: "Kapi & Co. is connected to the Nelabs live account vishvasnelabs@gmail.com. Pay opens the Nelabs hosted checkout page; the QR is an original UPI QR for the merchant’s active UPI ID.",
    };
  }
  const config = await nelabsFetch("/api/configuration");
  const active = config?.configuration ?? null;
  const options = Array.isArray(active?.selectedOptions) ? active.selectedOptions : [];
  const mappedOptions = options.map((o) => ({
    optionKey: o.optionKey,
    label: o.label,
    description: o.description,
    kind: o.kind,
    logo: o.logo ?? null,
    flowKey: o.flowKey,
    binding: o.binding ?? null,
  }));
  const upi = options.find((o) => o.optionKey === "method:upi");
  return {
    connected: true,
    mode: "demo",
    environment: "demo",
    simulated: true,
    demoLabel: "DEMO",
    nelabsUrl: NELABS_BASE,
    sandboxAccount: nelabsSession?.email ?? NELABS_DEMO_EMAIL,
    checkoutSetup: active?.name ?? "Checkout setup",
    activeSetupKey: config?.activeSetupKey ?? null,
    upiEnabled: Boolean(upi),
    activeOption: upi ? "UPI" : null,
    options: mappedOptions,
    paymentExecution: "Nelabs demo checkout simulator",
    note: "Demo storefront connected to the Nelabs DEMO environment. All payment options configured in Checkout Studio are available; every approval is simulated and no real money moves.",
  };
}

async function createDemoUpiQr(amountMinor, reference) {
  const vpas = await nelabsFetch("/api/upi/vpas");
  const rows = Array.isArray(vpas?.vpas) ? vpas.vpas : [];
  const active = rows.find((v) => v.status === "active" && v.accepting !== false && v.vpa)
    ?? rows.find((v) => v.status === "active" && v.vpa);
  if (!active?.id) {
    const err = new Error("No active UPI ID is configured in the Nelabs demo workspace.");
    err.status = 409;
    err.code = "no_active_upi_id";
    throw err;
  }
  const created = await nelabsFetch(`/api/upi/vpas/${encodeURIComponent(active.id)}/payment-uri`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      amount: amountMinor,
      reference: reference || "KC-1042",
      idempotency_key: `kc_qr_${randomUUID()}`,
    }),
  });
  if (!created?.qrSvg || !created?.uri) {
    const err = new Error("Nelabs demo UPI collections did not return a QR code.");
    err.status = 502;
    err.code = "qr_unavailable";
    throw err;
  }
  return {
    source: "demo",
    simulated: true,
    demoLabel: "DEMO",
    vpaId: active.id,
    vpa: created.vpa ?? active.vpa,
    payee: created.holder_name ?? active.holderName ?? created.vpa ?? active.vpa,
    amountMinor: created.amount ?? amountMinor,
    currency: "INR",
    uri: created.uri,
    qrSvg: created.qrSvg,
    shareUrl: created.shareUrl ?? null,
    paymentId: created.paymentId ?? created.id ?? null,
    expiresAt: created.expiresAt ?? null,
    caption: "DEMO UPI QR — generated by Nelabs demo UPI collections; no real money moves",
  };
}

function sendJson(res, status, body) {
  const raw = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(raw),
  });
  res.end(raw);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) throw Object.assign(new Error("Request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error("Invalid JSON body"), { status: 422 }); }
}

async function readRawBody(req, limitBytes = WEBHOOK_BODY_LIMIT) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limitBytes) throw Object.assign(new Error("Request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Verify Nelabs signature header: t=<unix seconds>,v1=<hex HMAC-SHA256 of `${t}.${rawBody}`>. */
function verifyNelabsSignature(rawBody, headerValue, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!secret) return { ok: false, reason: "Webhook signing secret is not configured." };
  if (typeof headerValue !== "string" || !headerValue.trim()) return { ok: false, reason: "Missing x-nelabs-signature header." };
  const parts = {};
  for (const piece of headerValue.split(",")) {
    const eq = piece.indexOf("=");
    if (eq > 0) parts[piece.slice(0, eq).trim()] = piece.slice(eq + 1).trim();
  }
  const ts = Number(parts.t);
  if (!Number.isInteger(ts) || ts <= 0) return { ok: false, reason: "Signature header must include t=<unix seconds>." };
  if (Math.abs(nowSeconds - ts) > WEBHOOK_TOLERANCE_SECONDS) return { ok: false, reason: "Signature timestamp is outside the 300 second tolerance." };
  const given = String(parts.v1 ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(given)) return { ok: false, reason: "Signature header must include a 64-character hex v1." };
  const expected = createHmac("sha256", secret)
    .update(Buffer.concat([Buffer.from(`${ts}.`, "utf8"), rawBody]))
    .digest("hex");
  const a = Buffer.from(given, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "Signature does not match." };
  return { ok: true };
}

function validateCustomer(c) {
  const issues = [];
  const text = (v) => (typeof v === "string" ? v.trim() : "");
  if (text(c?.name).length < 2) issues.push("Enter your full name.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text(c?.email))) issues.push("Enter a valid email address.");
  if (!/^[0-9]{10}$/.test(text(c?.phone))) issues.push("Enter a 10-digit phone number.");
  if (text(c?.address).length < 5) issues.push("Enter your street address.");
  if (text(c?.city).length < 2) issues.push("Enter your city.");
  if (!/^[0-9]{6}$/.test(text(c?.pin))) issues.push("Enter a 6-digit PIN code.");
  return issues;
}

async function payWithOption(body) {
  if (LIVE) return payWithLiveCheckout(body);
  const customerIssues = validateCustomer(body?.customer);
  if (customerIssues.length) return { status: 422, body: { error: "invalid_customer", message: customerIssues[0] } };
  const cart = priceCart(body?.items);
  if (!cart.lines.length) return { status: 422, body: { error: "empty_cart", message: "Your bag is empty." } };

  // The selected option must currently be enabled in the active Checkout Studio setup.
  let currentStatus;
  try {
    currentStatus = await integrationStatus();
  } catch (e) {
    nelabsSession = null;
    return {
      status: 502,
      body: { error: "nelabs_unavailable", message: e instanceof Error ? e.message : "Nelabs demo checkout could not be reached." },
    };
  }
  const requestedKey = typeof body?.optionKey === "string" && body.optionKey.trim() ? body.optionKey.trim() : "method:upi";
  const selected = currentStatus.options.find((o) => o.optionKey === requestedKey);
  if (!selected) {
    return {
      status: 422,
      body: {
        error: "option_not_active",
        message: "That payment option is not enabled in the current Nelabs Checkout Studio setup.",
      },
    };
  }

  const idempotencyKey = typeof body?.idempotencyKey === "string" && body.idempotencyKey.length >= 8
    ? body.idempotencyKey.slice(0, 80) : `kc_${randomUUID()}`;
  const orderId = "KC-1042";

  let simulated;
  try {
    simulated = await nelabsFetch("/api/checkout-studio/demo/payments/simulate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        option_key: selected.optionKey,
        outcome: "success",
        idempotency_key: idempotencyKey,
        amount_minor: cart.subtotalMinor,
      }),
    });
  } catch (e) {
    const status = e.status && e.status >= 400 && e.status < 500 ? e.status : 502;
    return { status, body: { error: e.code ?? "nelabs_unavailable", message: e.message ?? "Nelabs demo checkout could not be reached." } };
  }
  const payment = simulated?.payment;
  if (!payment || payment.status !== "SUCCEEDED") {
    return { status: 502, body: { error: "payment_not_confirmed", message: "Nelabs did not return a simulated successful payment." } };
  }
  return {
    status: 201,
    body: {
      order: { id: orderId, totalMinor: cart.subtotalMinor, currency: "INR", lines: cart.lines },
      customer: { name: body.customer.name.trim(), email: body.customer.email.trim() },
      payment,
      integration: {
        environment: "demo",
        simulated: true,
        demoLabel: "DEMO",
        provider: "Nelabs demo checkout",
        optionKey: payment.optionKey,
        optionLabel: payment.optionLabel,
        optionKind: payment.optionKind,
      },
      note: `DEMO payment — simulated ${payment.optionLabel ?? selected.label} approval in Nelabs; no real money moved and no real provider was contacted.`,
    },
  };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const pathname = decodeURIComponent(url.pathname);

    if (pathname === "/api/health") return sendJson(res, 200, { status: "ok", service: "kapi-co-storefront", demo: !LIVE, mode: NELABS_MODE });

    if (pathname === "/api/catalog" && req.method === "GET") {
      return sendJson(res, 200, { source: LIVE ? "live" : "demo", products: PRODUCTS });
    }

    if (pathname.startsWith("/api/orders/") && pathname.endsWith("/status") && req.method === "GET") {
      const orderId = decodeURIComponent(pathname.slice("/api/orders/".length, -"/status".length));
      try {
        const status = await orderStatus(orderId);
        if (!status) return sendJson(res, 404, { error: "order_not_found", message: "No storefront order found for that id in this server run." });
        return sendJson(res, 200, status);
      } catch (e) {
        return sendJson(res, Number(e?.status) || 502, { error: e?.code ?? "order_status_unavailable", message: e instanceof Error ? e.message : "Nelabs payment status could not be read." });
      }
    }

    if (pathname === "/api/integration/status" && req.method === "GET") {
      try {
        return sendJson(res, 200, await integrationStatus());
      } catch (e) {
        nelabsSession = null;
        return sendJson(res, 503, {
          connected: false, mode: LIVE ? "live" : "demo", simulated: !LIVE,
          error: "nelabs_unavailable",
          message: e instanceof Error ? e.message : "Nelabs checkout is not reachable.",
        });
      }
    }

    if (pathname === "/api/checkout/upi-qr" && req.method === "POST") {
      if (LIVE) {
        return sendJson(res, 409, {
          error: "hosted_checkout_required",
          message: "Live checkout opens the Nelabs Checkout Studio hosted page. Use the Pay button; the QR is shown there.",
        });
      }
      try {
        const body = await readBody(req);
        const cart = priceCart(body?.items);
        if (!cart.lines.length) return sendJson(res, 422, { error: "empty_cart", message: "Your bag is empty." });
        const reference = typeof body?.reference === "string" && body.reference.trim()
          ? body.reference.trim().slice(0, 64) : "KC-1042";
        return sendJson(res, 200, await createDemoUpiQr(cart.subtotalMinor, reference));
      } catch (e) {
        nelabsSession = null;
        return sendJson(res, Number(e?.status) || 502, {
          error: e?.code ?? "qr_unavailable",
          message: e instanceof Error ? e.message : "Nelabs demo UPI QR could not be created.",
        });
      }
    }

    if ((pathname === "/api/payments" || pathname === "/api/payments/upi") && req.method === "POST") {
      const body = await readBody(req);
      const out = await payWithOption(body);
      return sendJson(res, out.status, out.body);
    }

    if (pathname === "/api/webhooks/received" && req.method === "GET") {
      return sendJson(res, 200, {
        configured: Boolean(NELABS_WEBHOOK_SECRET),
        count: webhookEvents.length,
        events: webhookEvents,
        note: "Received webhook metadata only. Orders are fulfilled from a verified Nelabs payment status, never from a webhook alone.",
      });
    }

    if (pathname === "/webhooks/nelabs") {
      if (req.method !== "POST") return sendJson(res, 405, { error: "method_not_allowed", message: "POST a Nelabs webhook event here." });
      if (!NELABS_WEBHOOK_SECRET) {
        return sendJson(res, 503, {
          error: "webhook_secret_not_configured",
          message: "Register this endpoint in Nelabs, add NELABS_WEBHOOK_SECRET to app/.env.live, then restart the storefront.",
        });
      }
      let rawBody;
      try {
        rawBody = await readRawBody(req);
      } catch (e) {
        return sendJson(res, Number(e?.status) || 400, { error: "invalid_body", message: e instanceof Error ? e.message : "Webhook body could not be read." });
      }
      const signature = verifyNelabsSignature(rawBody, req.headers["x-nelabs-signature"], NELABS_WEBHOOK_SECRET);
      if (!signature.ok) {
        return sendJson(res, 401, { error: "invalid_signature", message: signature.reason });
      }
      let event;
      try {
        event = JSON.parse(rawBody.toString("utf8"));
      } catch {
        return sendJson(res, 400, { error: "invalid_json", message: "Webhook body must be valid JSON." });
      }
      const header = (name) => (typeof req.headers[name] === "string" ? req.headers[name].trim() : "");
      const eventId = header("x-nelabs-event-id") || (typeof event?.id === "string" ? event.id : "");
      const eventType = header("x-nelabs-event") || (typeof event?.type === "string" ? event.type : "unknown");
      const deliveryId = header("x-nelabs-delivery");
      const sequenceRaw = Number(header("x-nelabs-sequence"));
      const duplicate = Boolean(eventId && webhookSeenEventIds.has(eventId));
      if (!duplicate) {
        if (eventId) {
          webhookSeenEventIds.add(eventId);
          if (webhookSeenEventIds.size > 1000) {
            const first = webhookSeenEventIds.values().next().value;
            if (first) webhookSeenEventIds.delete(first);
          }
        }
        webhookEvents.unshift({
          eventId: eventId || null,
          eventType,
          deliveryId: deliveryId || null,
          sequence: Number.isFinite(sequenceRaw) && sequenceRaw > 0 ? sequenceRaw : null,
          receivedAt: new Date().toISOString(),
        });
        if (webhookEvents.length > WEBHOOK_EVENT_LIMIT) webhookEvents.length = WEBHOOK_EVENT_LIMIT;
        console.log(`[webhook] received ${eventType} event=${eventId || "none"} delivery=${deliveryId || "none"}`);
      }
      return sendJson(res, 200, {
        received: true,
        duplicate,
        event_id: eventId || null,
        event_type: eventType,
        delivery_id: deliveryId || null,
      });
    }

    if (pathname.startsWith("/api/")) return sendJson(res, 404, { error: "not_found" });

    // Customer storefront routes all serve the same SPA shell.
    let filePath;
    if (pathname === "/" || pathname === "/checkout" || pathname === "/order-confirmed") {
      filePath = path.join(publicDir, "index.html");
    } else {
      const candidate = path.normalize(path.join(publicDir, pathname));
      if (!candidate.startsWith(publicDir)) return sendJson(res, 403, { error: "forbidden" });
      filePath = candidate;
    }
    if (!existsSync(filePath)) {
      filePath = path.join(publicDir, "index.html");
    }
    const data = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "content-type": MIME[ext] ?? "application/octet-stream",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    res.end(data);
  } catch (e) {
    const status = Number(e?.status) || 500;
    sendJson(res, status, { error: status === 500 ? "server_error" : "request_error", message: e instanceof Error ? e.message : "Unexpected error" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Kapi & Co. storefront: http://${HOST}:${PORT}`);
  console.log(LIVE
    ? `Connected to Nelabs LIVE account (vishvasnelabs@gmail.com) at ${NELABS_API_URL} — hosted Checkout Studio checkout`
    : `Connected to Nelabs demo environment: ${NELABS_BASE}`);
});
