import { createHmac, timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";
import { normalizeTheme, themeCss } from "./checkout_theme.js";

/**
 * Public payment request page for a merchant-owned UPI collection.
 *
 * The token is a signed, read-only snapshot of the request: it carries only what a payer
 * needs (payee, amount, reference, expiry) and the `upi://` URI. It never carries a
 * session, API key, customer phone number or bank details, and the page cannot mark a
 * payment paid. Confirmation comes from the merchant's bank statement or provider; no customer UTR is requested.
 */
export interface PayPagePayload {
  v: 1;
  env: "live" | "demo";
  paymentId: string;
  vpa: string;
  payee: string;
  amountMinor: number;
  currency: "INR";
  reference: string;
  uri: string;
  /** Unix seconds. A signed token past this instant is refused. */
  expiresAt: number;
  /** "upi" (default) is a pay-to-UPI-ID request; "hosted" is our Checkout Studio page. */
  kind?: "upi" | "hosted";
  /** Store name shown on the hosted checkout page. */
  merchantName?: string;
  /** Active live Checkout Studio setup name when the payment was created. */
  checkoutSetupName?: string;
  brandName?: string;
  accentColor?: string;
  headerNote?: string;
  footerNote?: string;
  /** Allow-listed merchant order page; only used as a signed return link. */
  returnUrl?: string;
  /** Published Checkout Theme snapshot pinned when this link was created. */
  theme?: Record<string, unknown>;
  /** Optional validated order snapshot for the hosted order summary. */
  order?: Record<string, unknown>;
}

const MAX_TOKEN_LENGTH = 16_000;
const MAX_FIELD = { paymentId: 96, vpa: 160, payee: 120, reference: 80, uri: 1_200, merchantName: 120, checkoutSetupName: 120, brandName: 60, headerNote: 140, footerNote: 140, returnUrl: 1_200 } as const;

function base64urlJson(payload: PayPagePayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function signature(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

function isPayload(value: unknown): value is PayPagePayload {
  if (!value || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  if (p.v !== 1 || (p.env !== "live" && p.env !== "demo")) return false;
  const kind = p.kind === undefined ? "upi" : p.kind;
  if (kind !== "upi" && kind !== "hosted") return false;
  const demoHosted = kind === "hosted" && p.env === "demo";
  if (typeof p.paymentId !== "string" || !p.paymentId.trim() || p.paymentId.length > MAX_FIELD.paymentId) return false;
  if (typeof p.vpa !== "string" || p.vpa.length > MAX_FIELD.vpa || (!demoHosted && !p.vpa.trim())) return false;
  if (typeof p.payee !== "string" || !p.payee.trim() || p.payee.length > MAX_FIELD.payee) return false;
  if (typeof p.amountMinor !== "number" || !Number.isInteger(p.amountMinor) || p.amountMinor <= 0 || p.amountMinor > 10_000_000) return false;
  if (p.currency !== "INR") return false;
  if (typeof p.reference !== "string" || p.reference.length > MAX_FIELD.reference) return false;
  if (typeof p.uri !== "string" || p.uri.length > MAX_FIELD.uri || (!demoHosted && !p.uri.startsWith("upi://pay?"))) return false;
  if (p.merchantName !== undefined && (typeof p.merchantName !== "string" || p.merchantName.length > MAX_FIELD.merchantName)) return false;
  if (p.checkoutSetupName !== undefined && (typeof p.checkoutSetupName !== "string" || p.checkoutSetupName.length > MAX_FIELD.checkoutSetupName)) return false;
  if (p.brandName !== undefined && (typeof p.brandName !== "string" || p.brandName.length > MAX_FIELD.brandName)) return false;
  if (p.accentColor !== undefined && (typeof p.accentColor !== "string" || !/^#[0-9a-fA-F]{6}$/.test(p.accentColor))) return false;
  if (p.headerNote !== undefined && (typeof p.headerNote !== "string" || p.headerNote.length > MAX_FIELD.headerNote)) return false;
  if (p.footerNote !== undefined && (typeof p.footerNote !== "string" || p.footerNote.length > MAX_FIELD.footerNote)) return false;
  if (p.returnUrl !== undefined) {
    if (typeof p.returnUrl !== "string" || p.returnUrl.length > MAX_FIELD.returnUrl) return false;
    if (!/^https?:\/\//i.test(p.returnUrl)) return false;
  }
  if (p.theme !== undefined && (!p.theme || typeof p.theme !== "object" || Array.isArray(p.theme))) return false;
  if (p.order !== undefined && (!p.order || typeof p.order !== "object" || Array.isArray(p.order))) return false;
  if (typeof p.expiresAt !== "number" || !Number.isFinite(p.expiresAt) || p.expiresAt <= 0) return false;
  return true;
}

export function signPayPage(payload: PayPagePayload, secret: string): string {
  if (!secret) throw new Error("pay page signing secret is required");
  if (!isPayload(payload)) throw new Error("invalid pay page payload");
  const body = base64urlJson(payload);
  return `${body}.${signature(body, secret)}`;
}

export type PayPageVerification =
  | { ok: true; payload: PayPagePayload }
  | { ok: false; reason: "invalid" | "expired" };

export function verifyPayPage(token: string, secret: string, nowMs: number = Date.now()): PayPageVerification {
  if (!secret || typeof token !== "string" || token.length > MAX_TOKEN_LENGTH) return { ok: false, reason: "invalid" };
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return { ok: false, reason: "invalid" };
  const body = token.slice(0, dot);
  const given = token.slice(dot + 1);
  if (!body || !given) return { ok: false, reason: "invalid" };
  const expected = signature(body, secret);
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "invalid" };
  try {
    const parsed: unknown = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!isPayload(parsed)) return { ok: false, reason: "invalid" };
    if (parsed.expiresAt * 1000 <= nowMs) return { ok: false, reason: "expired" };
    return { ok: true, payload: parsed };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}

export function payPageUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/pay/${token}`;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c] ?? c
  ));
}

function inr(amountMinor: number): string {
  return `₹${(amountMinor / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function when(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit",
  });
}

export interface PayPageStatus {
  status: string;
  claim_count?: number;
  awaiting_verification?: boolean;
}

export interface PayPageExtras {
  token?: string;
  status?: PayPageStatus | null;
  message?: string | null;
}

/** A self-contained, CSP-friendly public page. No scripts, no external assets, no session. */
export async function renderPayPage(payload: PayPagePayload, extras: PayPageExtras = {}): Promise<string> {
  const qrSvg = payload.env === "live"
    ? await QRCode.toString(payload.uri, { type: "svg", margin: 1, width: 280, errorCorrectionLevel: "M" })
    : "";
  const payee = escapeHtml(payload.payee);
  const vpa = escapeHtml(payload.vpa);
  const reference = escapeHtml(payload.reference || "—");
  const paymentId = escapeHtml(payload.paymentId);
  const uri = escapeHtml(payload.uri);
  const amount = escapeHtml(inr(payload.amountMinor));
  const validUntil = escapeHtml(when(payload.expiresAt));
  const demo = payload.env === "demo";
  const hosted = payload.kind === "hosted";
  const liveHosted = hosted && !demo;
  const storeName = payload.merchantName?.trim() || payload.payee;
  const store = escapeHtml(storeName);
  const returnUrl = payload.returnUrl && /^https?:\/\//i.test(payload.returnUrl) ? escapeHtml(payload.returnUrl) : null;
  const theme = payload.theme ? normalizeTheme(payload.theme) : null;
  const order = payload.order && typeof payload.order === "object" && !Array.isArray(payload.order)
    ? payload.order as Record<string, unknown> : null;
  const st = extras.status;
  const closed = Boolean(st && ["SUCCEEDED", "FAILED", "REVERSED"].includes(st.status));
  const statusLine = st
    ? st.status === "SUCCEEDED" ? "Payment confirmed"
      : st.status === "FAILED" || st.status === "REVERSED" ? "Payment not completed"
      : (st.claim_count ?? 0) > 0 ? "UTR received — awaiting verification" : "Awaiting verification"
    : "Status unavailable — reload to check again.";
  const notice = extras.message ? `<div class="${extras.message.toLowerCase().includes("invalid") || extras.message.toLowerCase().includes("could not") || extras.message.toLowerCase().includes("expired") || extras.message.toLowerCase().includes("too many") ? "err" : "notice"}">${escapeHtml(extras.message)}</div>` : "";
  const utrForm = payload.env === "live" && extras.token && !closed
    ? `<form method="post" action="/pay/${encodeURIComponent(extras.token)}/utr" autocomplete="off">
        <label for="utr">Bank UTR (12 digits) — optional</label>
        <input id="utr" name="utr" inputmode="numeric" pattern="[0-9]{12}" minlength="12" maxlength="12" required placeholder="e.g. 401234567890" />
        <button type="submit">Submit UTR</button>
        <p class="small">Submitting a UTR only records your claim; it does not confirm the payment. The merchant verifies it against the bank statement. You do not need to resubmit the same UTR.</p>
      </form>`
    : "";
  const verifyBlock = payload.env === "live" && extras.token
    ? `<section class="verify" aria-label="Payment verification">
        <h2>Payment status</h2>
        <p class="statusline">${escapeHtml(statusLine)}</p>
        ${notice}
        ${utrForm}
        ${closed ? `<p class="small">${st?.status === "SUCCEEDED" ? "This payment is already confirmed." : "This payment is closed; no new UTR claim can be added."}</p>` : ""}
      </section>`
    : "";

  if (hosted && theme) {
    const t = theme;
    const brand = t.branding.brandName ? escapeHtml(t.branding.brandName) : (payload.brandName ? escapeHtml(payload.brandName) : "Nelabs");
    const logo = t.branding.logoAssetId ? `<img src="/pay-assets/${encodeURIComponent(t.branding.logoAssetId)}" alt="${brand} logo" />` : `<span class="theme-brand-mark" aria-hidden="true">${brand.slice(0, 1).toUpperCase()}</span>`;
    const methodLabels: Record<string, string> = { "method:upi": "UPI", "method:card": "Card", "method:netbanking": "Netbanking" };
    const liveMethods = t.payment.methodKeys.filter((k) => k === "method:upi");
    const shownMethods = demo ? t.payment.methodKeys : liveMethods;
    const methodHtml = shownMethods.length === 0 ? "" : `<div class="methods" aria-label="Payment methods">${shownMethods.map((k, i) => `<div class="method${i === 0 ? " is-selected" : ""}"><span class="method-name">${escapeHtml(methodLabels[k] ?? k)}</span>${t.payment.showDescriptions ? `<span class="method-desc">${k === "method:upi" ? "Pay with any UPI app" : "Available payment method"}</span>` : ""}</div>`).join("")}</div>`;
    const orderItems = order && Array.isArray(order.items) ? order.items.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object" && !Array.isArray(x)) : [];
    const orderNum = (key: string) => typeof order?.[key] === "number" && Number.isFinite(order[key] as number) ? order[key] as number : null;
    const subtotal = orderNum("subtotal_minor"), shipping = orderNum("shipping_minor"), tax = orderNum("tax_minor"), total = orderNum("total_minor");
    const summaryRows: string[] = [];
    if (order && t.orderSummary.showItems) {
      for (const it of orderItems.slice(0, 20)) {
        const name = escapeHtml(String(it.name ?? "Item"));
        const desc = typeof it.description === "string" && it.description && t.orderSummary.showDescriptions ? `<div class="summary-item-desc">${escapeHtml(it.description)}</div>` : "";
        const img = typeof it.image_url === "string" && /^https:\/\//i.test(it.image_url) && t.orderSummary.showImages
          ? `<img src="${escapeHtml(it.image_url)}" alt="" loading="lazy" />`
          : `<span class="summary-thumb" aria-hidden="true">${name.slice(0, 1).toUpperCase()}</span>`;
        const qty = typeof it.quantity === "number" ? it.quantity : 1;
        const unit = typeof it.unit_amount_minor === "number" ? it.unit_amount_minor : 0;
        summaryRows.push(`<div class="summary-item">${img}<div style="flex:1;min-width:0"><div class="summary-item-name">${name} × ${qty}</div>${desc}</div><div>${escapeHtml(inr(unit * qty))}</div></div>`);
      }
    }
    if (order && subtotal !== null && t.orderSummary.showSubtotal) summaryRows.push(`<div class="summary-row"><span>Subtotal</span><span>${escapeHtml(inr(subtotal))}</span></div>`);
    if (order && shipping !== null && t.orderSummary.showShipping) summaryRows.push(`<div class="summary-row"><span>Shipping</span><span>${shipping === 0 ? "Free" : escapeHtml(inr(shipping))}</span></div>`);
    if (order && tax !== null && t.orderSummary.showTax) summaryRows.push(`<div class="summary-row"><span>Tax</span><span>${escapeHtml(inr(tax))}</span></div>`);
    if (t.orderSummary.showTotal) summaryRows.push(`<div class="summary-row total"><span>Total</span><span>${escapeHtml(inr(total ?? payload.amountMinor))}</span></div>`);
    const footerLinks: string[] = [];
    if (t.footer.termsUrl) footerLinks.push(`<a href="${escapeHtml(t.footer.termsUrl)}" rel="noopener noreferrer">Terms</a>`);
    if (t.footer.privacyUrl) footerLinks.push(`<a href="${escapeHtml(t.footer.privacyUrl)}" rel="noopener noreferrer">Privacy</a>`);
    const supportBits = [t.footer.supportEmail, t.footer.supportPhone, t.footer.supportHours].filter(Boolean).map(escapeHtml);
    const summaryHtml = `<aside class="theme-card summary" aria-label="Order summary"><h2>Order summary</h2>${summaryRows.join("")}${t.footer.customMessage ? `<p class="hint">${escapeHtml(t.footer.customMessage)}</p>` : ""}${t.footer.trustNote ? `<p class="hint">${escapeHtml(t.footer.trustNote)}</p>` : ""}${supportBits.length ? `<p class="hint">${supportBits.join(" · ")}</p>` : ""}${footerLinks.length ? `<div class="footer-links">${footerLinks.join("")}</div>` : ""}</aside>`;
    const payHtml = `<section class="theme-card" aria-label="Payment">
      <div class="theme-brand">${logo}<span>${brand}</span><span class="theme-sub">Checkout Studio${payload.checkoutSetupName ? ` · ${escapeHtml(payload.checkoutSetupName)}` : ""}</span></div>
      <p class="eyebrow">${demo ? "Demo only" : "Secure hosted checkout"}</p>
      <h1>${demo ? "Demo checkout preview" : "Checkout"}</h1>
      <p class="payee">${demo ? "Sample storefront preview — no payment is taken." : `for ${store}`}</p>
      ${t.branding.headerMessage ? `<p class="hint">${escapeHtml(t.branding.headerMessage)}</p>` : ""}
      ${demo ? `<div class="demo"><strong>This is a demo preview.</strong> No real payment can be completed here and nothing is owed.</div>` : ""}
      <div class="amount">${amount}</div>
      ${methodHtml}
      ${demo ? "" : `<div class="qr" aria-label="Scan this QR with your UPI app">${qrSvg}</div>
      <a class="btn btn-primary" href="${uri}">Open in UPI app</a>`}
      <dl class="facts">
        ${demo ? "" : `<div class="fact"><dt>UPI ID</dt><dd>${vpa}</dd></div>`}
        <div class="fact"><dt>Reference</dt><dd>${reference}</dd></div>
        <div class="fact"><dt>Request ID</dt><dd>${paymentId}</dd></div>
        <div class="fact"><dt>${demo ? "Requested" : "Valid until"}</dt><dd>${validUntil}</dd></div>
      </dl>
      ${demo ? "" : `<p class="hint">Pay to the UPI ID above from your own UPI app — the merchant confirms the payment from their bank statement. Pay from a different UPI account — not the account receiving the money.</p>`}
      ${verifyBlock}
      ${!demo && returnUrl ? `<a class="btn btn-secondary" href="${returnUrl}">Return to store</a>` : ""}
      ${t.branding.footerMessage ? `<p class="hint">${escapeHtml(t.branding.footerMessage)}</p>` : ""}
    </section>`;
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${demo ? "Demo checkout preview" : "Checkout"} · ${brand}</title>
<style>${themeCss(t)}</style>
</head>
<body>
<main>
  <div class="theme-shell">${payHtml}${summaryHtml}</div>
  <p class="powered">Powered by Nelabs Checkout Studio</p>
</main>
</body>
</html>`;
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${demo ? "Demo payment page" : liveHosted ? "Checkout" : "Pay"} · ${liveHosted ? store : payee}</title>
<style>
  :root { color-scheme: light; --brand: ${payload.accentColor && /^#[0-9a-fA-F]{6}$/.test(payload.accentColor) ? payload.accentColor : "#2563EB"}; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #F4F7FB; color: #0F172A; padding: 24px 14px; }
  main { max-width: 460px; margin: 0 auto; background: #fff; border: 1px solid #E2E8F0; border-radius: 16px;
    padding: 24px; box-shadow: 0 18px 45px -30px rgba(15, 23, 42, .45); }
  .eyebrow { font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--brand); margin: 0 0 8px; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  .amount { font-size: 34px; font-weight: 700; letter-spacing: -.02em; margin: 16px 0 4px; }
  .payee { color: #475569; margin: 0 0 16px; }
  .qr { display: flex; justify-content: center; margin: 16px 0; }
  .qr svg { width: 260px; height: 260px; max-width: 100%; }
  .facts { border-top: 1px solid #E2E8F0; margin-top: 16px; padding-top: 12px; display: grid; gap: 8px; font-size: 13px; }
  .fact { display: flex; justify-content: space-between; gap: 12px; }
  .fact dt { color: #64748B; }
  .fact dd { margin: 0; text-align: right; font-weight: 600; overflow-wrap: anywhere; }
  .btn { display: block; text-align: center; text-decoration: none; font-weight: 600; padding: 12px 16px; border-radius: 10px; margin-top: 16px; }
  .btn-primary { background: var(--brand); color: #fff; }
  .btn-secondary { background: #fff; color: #0F172A; border: 1px solid #CBD5E1; }
  .brand { display: flex; align-items: center; gap: 8px; margin-bottom: 18px; color: #0F172A; font-weight: 700; font-size: 14px; }
  .brand-mark { width: 24px; height: 24px; border-radius: 7px; background: var(--brand); color: #fff; display: inline-flex; align-items: center; justify-content: center; font-size: 13px; }
  .brand-sub { margin-left: auto; font-size: 11px; font-weight: 600; color: #64748B; letter-spacing: .04em; text-transform: uppercase; }
  .powered { text-align: center; color: #94A3B8; font-size: 11px; margin: 18px 0 0; }
  .hint { color: #64748B; font-size: 12px; line-height: 1.5; margin-top: 16px; }
  .demo { background: #FFF7E6; border: 1px solid #F5D08A; color: #7A4A00; border-radius: 10px; padding: 12px; font-size: 13px; line-height: 1.5; }
  .expired { color: #B42318; font-weight: 600; }
  .verify { border-top: 1px solid #E2E8F0; margin-top: 18px; padding-top: 16px; }
  .verify h2 { font-size: 15px; margin: 0 0 6px; }
  .verify .statusline { font-weight: 700; color: #0F172A; margin: 0 0 8px; }
  .verify .notice { background: #F0F7FF; border: 1px solid #BFDBFE; color: #1E3A8A; border-radius: 10px; padding: 10px 12px; font-size: 13px; margin: 8px 0; }
  .verify .err { background: #FEF2F2; border: 1px solid #FECACA; color: #991B1B; border-radius: 10px; padding: 10px 12px; font-size: 13px; margin: 8px 0; }
  .verify label { display: block; font-size: 12px; color: #475569; margin: 10px 0 4px; font-weight: 600; }
  .verify input { width: 100%; box-sizing: border-box; padding: 11px 12px; border: 1px solid #CBD5E1; border-radius: 9px; font-size: 16px; letter-spacing: .08em; }
  .verify button { width: 100%; margin-top: 10px; background: #0F172A; color: #fff; border: 0; border-radius: 10px; padding: 12px 14px; font-size: 14px; font-weight: 700; cursor: pointer; }
  .verify .small { color: #64748B; font-size: 12px; line-height: 1.5; margin: 8px 0 0; }
</style>
</head>
<body>
<main>
  ${liveHosted ? `<div class="brand"><span class="brand-mark" aria-hidden="true">N</span>${payload.brandName ? escapeHtml(payload.brandName) : "Nelabs"} <span class="brand-sub">Checkout Studio${payload.checkoutSetupName ? ` · ${escapeHtml(payload.checkoutSetupName)}` : ""}</span></div>` : ""}
  <p class="eyebrow">${demo ? "Demo only" : liveHosted ? "Secure hosted checkout" : "UPI payment request"}</p>
  <h1>${liveHosted ? "Checkout" : demo ? "Demo payment link" : "Pay with UPI"}</h1>
  <p class="payee">${liveHosted ? `for ${store}` : `to ${payee}`}</p>
  ${liveHosted && payload.headerNote ? `<p class="hint" style="margin-top:-8px">${escapeHtml(payload.headerNote)}</p>` : ""}
  ${demo ? `<div class="demo"><strong>This is a demo page.</strong> No real payment can be completed here and nothing is owed.</div>` : ""}
  <div class="amount">${amount}</div>
  <dl class="facts">
    ${hosted && demo ? "" : `<div class="fact"><dt>UPI ID</dt><dd>${vpa}</dd></div>`}
    ${liveHosted ? `<div class="fact"><dt>Method</dt><dd>UPI</dd></div>` : ""}
    <div class="fact"><dt>Reference</dt><dd>${reference}</dd></div>
    <div class="fact"><dt>Request ID</dt><dd>${paymentId}</dd></div>
    <div class="fact"><dt>${liveHosted ? "Valid until" : "Requested"}</dt><dd>${validUntil}</dd></div>
  </dl>
  ${demo ? "" : `<div class="qr" aria-label="Scan this QR with your UPI app">${qrSvg}</div>
  <a class="btn btn-primary" href="${uri}">Open in UPI app</a>`}
  <p class="hint">${demo ? (hosted ? "This is a demo hosted-link preview. No payment provider is connected in demo mode, so no hosted checkout or money movement exists." : "No money moves from this page.") : "Pay to the UPI ID above from your own UPI app — the merchant confirms the payment from their bank statement. Pay from a different UPI account — not the account receiving the money."}</p>
  ${verifyBlock}
  ${liveHosted && returnUrl ? `<a class="btn btn-secondary" href="${returnUrl}">Return to store</a>` : ""}
  ${liveHosted && payload.footerNote ? `<p class="hint">${escapeHtml(payload.footerNote)}</p>` : ""}
  ${liveHosted ? `<p class="powered">Powered by Nelabs Checkout Studio</p>` : ""}
</main>
</body>
</html>`;
}

/** Tiny public page for invalid, expired or malformed links; never echoes the token. */
export function renderPayPageUnavailable(reason: "invalid" | "expired"): string {
  const title = reason === "expired" ? "This payment request has expired" : "Payment link not found";
  const body = reason === "expired"
    ? "Ask the merchant for a new payment request."
    : "Check the link with the merchant. No payment details were loaded.";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title}</title><style>body{margin:0;background:#F4F7FB;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;color:#0F172A;padding:24px}main{max-width:420px;margin:48px auto;background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:24px}h1{font-size:20px;margin:0 0 8px}p{color:#475569;line-height:1.5;margin:0}</style></head><body><main><h1>${title}</h1><p>${body}</p></main></body></html>`;
}
