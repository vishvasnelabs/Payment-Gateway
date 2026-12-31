import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const PORT = Number(process.env.PORT || 9090);
const HOST = process.env.HOST || "127.0.0.1";
const CONSOLE_BASE = (process.env.NELABS_CONSOLE_URL || "http://127.0.0.1:8787").replace(/\/+$/, "");
const SANDBOX_EMAIL = process.env.NELABS_SANDBOX_EMAIL || "owner@nelabs.example";
// Documented sandbox account password (Nelabs demo environment). This storefront is a local demo.
const SANDBOX_PASSWORD = process.env.NELABS_SANDBOX_PASSWORD || "nelabs-sandbox-2026";

let cookieJar = "";

function storeCookies(res) {
  const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  if (list.length === 0) return;
  const jar = new Map(cookieJar ? cookieJar.split("; ").filter(Boolean).map((c) => {
    const i = c.indexOf("="); return [c.slice(0, i), c.slice(i + 1)];
  }) : []);
  for (const raw of list) {
    const first = raw.split(";")[0] || "";
    const i = first.indexOf("=");
    if (i > 0) jar.set(first.slice(0, i), first.slice(i + 1));
  }
  cookieJar = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function consoleFetch(urlPath, init = {}) {
  const res = await fetch(`${CONSOLE_BASE}${urlPath}`, {
    ...init,
    headers: {
      accept: "application/json",
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...(cookieJar ? { cookie: cookieJar } : {}),
      ...(init.headers || {}),
    },
  });
  storeCookies(res);
  const text = await res.text();
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
  return { res, body };
}

async function ensureSession() {
  if (cookieJar.includes("nlbs_auth=")) return;
  const { res } = await consoleFetch("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: SANDBOX_EMAIL, password: SANDBOX_PASSWORD }),
  });
  if (!res.ok || !cookieJar.includes("nlbs_auth=")) {
    throw new Error("Could not sign in to the Nelabs demo console. Is the console running on " + CONSOLE_BASE + "?");
  }
}

async function consoleJson(urlPath, init = {}) {
  await ensureSession();
  let out = await consoleFetch(urlPath, init);
  if (out.res.status === 401) {
    cookieJar = "";
    await ensureSession();
    out = await consoleFetch(urlPath, init);
  }
  return out;
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

async function readBody(req, limit = 64 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  return JSON.parse(raw);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".json": "application/json; charset=utf-8",
};

function serveStatic(res, urlPath) {
  const clean = urlPath === "/" ? "/index.html" : urlPath;
  const resolved = path.resolve(PUBLIC_DIR, "." + clean);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    res.writeHead(403); res.end("Forbidden"); return;
  }
  fs.readFile(resolved, (err, data) => {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(resolved)] || "application/octet-stream",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (req.method === "GET" && url.pathname === "/api/health") {
      return sendJson(res, 200, { status: "ok", console: CONSOLE_BASE, mode: "nelabs-demo-simulated" });
    }
    if (req.method === "POST" && url.pathname === "/api/checkout/create") {
      const b = await readBody(req);
      const amountMinor = Number(b.amount_minor);
      if (!Number.isInteger(amountMinor) || amountMinor < 100 || amountMinor > 5_000_000) {
        return sendJson(res, 422, { error: "invalid_amount", message: "Enter a valid amount." });
      }
      const reference = String(b.reference || "KALAA-ORDER").slice(0, 60);
      const { res: upstream, body } = await consoleJson("/api/upi/vpas/vpa_demo_1/payment-uri", {
        method: "POST",
        body: JSON.stringify({
          amount: amountMinor,
          reference,
          idempotency_key: String(b.idempotency_key || randomUUID()).slice(0, 64),
          expires_in: 900,
        }),
      });
      if (!upstream.ok) {
        return sendJson(res, upstream.status, { error: body.error || "payment_create_failed", message: body.message || "Could not create the UPI payment." });
      }
      return sendJson(res, 201, {
        simulated: true,
        environment: "demo",
        paymentId: body.paymentId || body.id,
        status: body.status || "CREATED",
        amountMinor: body.amount,
        currency: "INR",
        reference: body.reference || reference,
        vpa: body.vpa,
        payee: body.holder_name,
        uri: body.uri,
        qrSvg: body.qrSvg,
        shareUrl: body.shareUrl,
        expiresAt: body.expiresAt,
        consoleUrl: `${CONSOLE_BASE}/payments/${body.paymentId || body.id}`,
        note: "Demo environment — simulated UPI request. No real money moves; confirmation uses the labelled demo console manual-confirmation path.",
      });
    }
    if (req.method === "POST" && url.pathname === "/api/checkout/simulate-paid") {
      const b = await readBody(req);
      const paymentId = String(b.payment_id || "");
      if (!/^pay_demo_[a-z0-9]+$/i.test(paymentId)) {
        return sendJson(res, 422, { error: "invalid_payment", message: "Missing demo payment id." });
      }
      const { res: upstream, body } = await consoleJson(`/api/payments/${encodeURIComponent(paymentId)}/manual-resolution`, {
        method: "POST",
        headers: { "Idempotency-Key": String(b.idempotency_key || randomUUID()) },
        body: JSON.stringify({
          action: "mark_paid",
          confirmation: "MARK PAID",
          reason: "Demo video: simulated UPI payment from the Kalaa & Co. integration demo",
          evidence_ref: "DEMO-UPI-VIDEO-2026-12-22",
          evidence_kind: "manual_review",
        }),
      });
      if (!upstream.ok) {
        return sendJson(res, upstream.status, { error: body.error || "simulate_failed", message: body.message || "Could not simulate the payment." });
      }
      return sendJson(res, 200, {
        simulated: true,
        environment: "demo",
        paymentId: body.payment_id || paymentId,
        status: body.status,
        label: body.label || "Manually marked paid",
        resolution: body.resolution,
        automatic: false,
        note: "Demo simulation only — manually marked paid in the Nelabs demo console. Not bank-verified; no real money moved.",
      });
    }
    if (req.method === "GET") return serveStatic(res, url.pathname);
    res.writeHead(405, { "content-type": "text/plain" });
    res.end("Method not allowed");
  } catch (e) {
    sendJson(res, 500, { error: "storefront_error", message: e instanceof Error ? e.message : String(e) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Kalaa & Co. demo storefront on http://${HOST}:${PORT} (Nelabs console: ${CONSOLE_BASE})`);
});
