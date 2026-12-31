import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signing and verification of the signed public payment-page token.
 *
 * The platform creates hosted-checkout links and verifies them again for public actions; the
 * console BFF renders the page. Both use the shared `PAY_PAGE_SECRET`. The token carries the
 * payment snapshot the payer sees; it never carries an API key, session or customer details.
 */
export type PayPageTokenCheck =
  | { ok: true; payload: { v: 1; env: "live"; paymentId: string; expiresAt: number; kind?: string;
      theme?: Record<string, unknown>; order?: Record<string, unknown> } }
  | { ok: false; reason: "invalid" | "expired" | "unconfigured" };

export interface HostedPayPagePayload {
  v: 1;
  env: "live";
  paymentId: string;
  vpa: string;
  payee: string;
  amountMinor: number;
  currency: "INR";
  reference: string;
  uri: string;
  expiresAt: number;
  kind?: "upi" | "hosted";
  merchantName?: string;
  /** Active live Checkout Studio setup name when the payment was created. */
  checkoutSetupName?: string;
  brandName?: string;
  accentColor?: string;
  headerNote?: string;
  footerNote?: string;
  returnUrl?: string;
  /** Published Checkout Theme snapshot pinned at link creation. */
  theme?: Record<string, unknown>;
  /** Optional validated order snapshot for the hosted order summary. */
  order?: Record<string, unknown>;
}

function sig(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

export function signPayPageToken(payload: HostedPayPagePayload, secret: string): string {
  if (!secret) throw new Error("pay page signing secret is required");
  if (!payload || payload.v !== 1 || payload.env !== "live") throw new Error("invalid pay page payload");
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${sig(body, secret)}`;
}

export function verifyPayPageToken(token: string, secret: string, nowMs: number = Date.now()): PayPageTokenCheck {
  if (!secret) return { ok: false, reason: "unconfigured" };
  if (typeof token !== "string" || !token || token.length > 16_000) return { ok: false, reason: "invalid" };
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return { ok: false, reason: "invalid" };
  const body = token.slice(0, dot);
  const given = token.slice(dot + 1);
  const expected = sig(body, secret);
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "invalid" };
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Record<string, unknown>;
    if (p.v !== 1 || p.env !== "live") return { ok: false, reason: "invalid" };
    if (typeof p.paymentId !== "string" || !p.paymentId.trim() || p.paymentId.length > 96) return { ok: false, reason: "invalid" };
    if (p.kind !== undefined && p.kind !== "upi" && p.kind !== "hosted") return { ok: false, reason: "invalid" };
    if (typeof p.expiresAt !== "number" || !Number.isFinite(p.expiresAt) || p.expiresAt <= 0) return { ok: false, reason: "invalid" };
    if (p.expiresAt * 1000 <= nowMs) return { ok: false, reason: "expired" };
    if (p.theme !== undefined && (!p.theme || typeof p.theme !== "object" || Array.isArray(p.theme))) return { ok: false, reason: "invalid" };
    if (p.order !== undefined && (!p.order || typeof p.order !== "object" || Array.isArray(p.order))) return { ok: false, reason: "invalid" };
    return { ok: true, payload: { v: 1, env: "live", paymentId: p.paymentId, expiresAt: p.expiresAt,
      ...(typeof p.kind === "string" ? { kind: p.kind } : {}),
      ...(p.theme ? { theme: p.theme as Record<string, unknown> } : {}),
      ...(p.order ? { order: p.order as Record<string, unknown> } : {}) } };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}
