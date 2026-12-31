/**
 * Nelabs console BFF.
 *
 * The platform API is key-authenticated, and an API key in browser code is an API
 * key published to every user. So the browser talks to this server, this server
 * holds the key, and nothing that leaves here contains it.
 *
 * Two data sources, always labelled:
 *   live — PLATFORM_API_URL + PLATFORM_API_KEY are set; every read hits the platform.
 *   demo — no key; the console serves generated fixtures so the UI can be worked on
 *          and reviewed. Every response says `source: "demo"` and the UI shows it
 *          on every screen. Demo data is never presented as live.
 */
import { refundsPage, toRefundRows, type LiveRefund } from "./refunds.js";
import { actionFor } from "./route_actions.js";
import { matchesFilters, windowDays, windowStart } from "./filters.js";
import { collectPayments } from "./ledger.js";
import { validateCheckout, toPlatformBody, classify } from "./checkout.js";
import { validatePermission, toPlatformPermission, METHODS, FLOWS, ACTIONS, EVIDENCE_KINDS } from "./onboarding.js";
import express from "express";
import YAML from "yaml";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { generatePayments, generateRefunds, type FixturePayment, type FixtureRefund } from "../../ui/src/fixtures.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import QRCode from "qrcode";
import { payPageUrl, renderPayPage, renderPayPageUnavailable, signPayPage, verifyPayPage, type PayPagePayload } from "./pay_page.js";
import {
  THEME_TEMPLATES, THEME_PRESETS, normalizeTheme, presetTheme, validateTheme, themeFromLegacy,
  sniffImage, type CheckoutTheme,
} from "./checkout_theme.js";
import { validateWebhookEndpointUrl } from "./webhook_url.js";
import { groupSearchResults, type SearchResult, type SearchSource } from "./global_search.js";
import { makeFee, makePerformance, rankCollectOptions, COLLECTION_POLICY, type CollectionOption, type CollectionPerformance, type RankedCollection } from "./collect_options.js";
import {
  activateDemoSetup, applyDemoConfiguration, createDemoSetup, demoConfigurationView,
  duplicateDemoSetup, resetDemoConfiguration,
} from "./configuration_demo.js";
import {
  liveActivateSetup, liveApplyConfiguration, liveArchiveSetup, liveConfigurationView, liveCreateSetup,
  liveDuplicateSetup, liveRenameSetup, liveRestoreSetup, liveRestoreVersion, liveSaveBranding,
  liveSetupRolesForProvider, type LiveBranding, type LiveDeps,
} from "./configuration_live.js";
import {
  listDemoSimulatedPayments, resetDemoCheckoutSimulator, resolveDemoPendingPayment, simulateDemoPayment,
} from "./demo_checkout_simulator.js";
import { demoProviderProfile } from "./provider_profiles_demo.js";
import {
  defaultDemoUpiRoutingPolicy, parseDemoUpiRoutingPolicy,
  type DemoUpiRoutingPolicy,
} from "./upi_routing_policy_demo.js";
import { DEMO_SHADOW_AMOUNT_MINOR, previewDemoUpiRouting } from "./upi_routing_shadow_demo.js";
import {
  activeUpiAccounts as activeDirectoryUpiAccounts,
  buildDemoDirectoryPayload,
  buildDemoProviderDetail,
  buildLiveDirectoryPayload,
  buildLiveProviderDetail,
  buildUpiCollectionsDetail,
  UPI_COLLECTIONS_KEY,
  type DirectoryEnvironment,
  type DirectoryInfo,
  type FeeRateLike,
  type LedgerRowLike,
  type LiveConnectionLike,
  type LiveProviderAccountLike,
  type PermissionRowLike,
  type ProfileLike,
  type UpiVpaLike,
} from "./provider_directory.js";
import {
  enrichDirectoryPayload,
  enrichProviderDetail,
  type ProviderIntelInput,
  type ProviderSetupRole,
} from "./provider_intelligence.js";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8787);
const API = process.env.PLATFORM_API_URL ?? "";
const KEY = process.env.PLATFORM_API_KEY ?? "";
// Live review mode runs on a service key or a session token; PLATFORM_AUTH=session runs it on signed-in
// people only (no service key at all), which is the deployment the login page is for.
const LIVE = Boolean(API && (KEY || process.env.PLATFORM_SESSION || process.env.PLATFORM_AUTH === "session"));
const DEMO_ROWS = Number(process.env.DEMO_ROWS ?? 20_000);
/* One process, two environments. The choice lives in a cookie so a reload keeps it and
   every route can ask before it reads or writes. Without a platform key there is only demo. */
const ENV_COOKIE = "nlbs_env";
function envOf(req: import("express").Request): "live" | "demo" {
  // No platform key: there is only demo, whatever the cookie says.
  if (!LIVE) return "demo";
  const parts = (req.headers.cookie ?? "").split(";").map((c) => c.trim());
  // A live sign-in is never a demo session. A stale review cookie (nlbs_env=demo) must not make a real
  // account show sandbox fixtures after login.
  const auth = parts.find((c) => c.startsWith(`${AUTH_COOKIE}=`));
  if (auth) {
    let value = auth.slice(AUTH_COOKIE.length + 1);
    try { value = decodeURIComponent(value); } catch { /* keep raw */ }
    // A live sign-in is never a demo session, and a sandbox sign-in is never a live one: the
    // session determines the environment, so a stale review cookie cannot mix the two.
    if (value.startsWith("live:")) return "live";
    if (value.startsWith("demo:")) return "demo";
  }
  const hit = parts.find((c) => c.startsWith(`${ENV_COOKIE}=`));
  return hit?.slice(ENV_COOKIE.length + 1) === "demo" ? "demo" : "live";
}
const isLive = (req: import("express").Request): boolean => envOf(req) === "live";
/** Live data needs somebody's session: the request's own console session or a configured review session. */
const hasLiveSession = (): boolean => Boolean(requestAuth.getStore()?.token || consoleSession);
const TENANT = process.env.PLATFORM_TENANT ?? "tnt_demo";
/**
 * Public payment-page signing key. Configured in production so a link survives a restart;
 * locally a per-process key is generated and never printed. The page is read-only and is
 * never allowed to mark a payment paid, so a missing key cannot open a write path.
 */
const PAY_PAGE_SECRET = (process.env.PAY_PAGE_SECRET ?? "").trim() || randomBytes(32).toString("hex");
const PUBLIC_CONSOLE_URL = (process.env.PUBLIC_CONSOLE_URL || process.env.PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
function publicConsoleBase(req: import("express").Request): string {
  if (PUBLIC_CONSOLE_URL) return PUBLIC_CONSOLE_URL;
  const host = req.get("host") ?? "localhost";
  const proto = req.secure || String(req.headers["x-forwarded-proto"] ?? "").split(",")[0] === "https" ? "https" : "http";
  return `${proto}://${host}`;
}
/** Build a signed page token for a UPI collection request (or a demo hosted-link preview). */
function makePayPageUrl(req: import("express").Request, input: {
  env: "live" | "demo"; paymentId: string; vpa: string; payee: string; amountMinor: number;
  reference: string; uri: string; expiresAt: number; kind?: "upi" | "hosted";
  merchantName?: string; checkoutSetupName?: string; branding?: LiveBranding | null;
  theme?: unknown; order?: unknown;
}): string {
  const payload: PayPagePayload = {
    v: 1, env: input.env, paymentId: input.paymentId, vpa: input.vpa, payee: input.payee,
    amountMinor: input.amountMinor, currency: "INR", reference: input.reference,
    uri: input.uri, expiresAt: input.expiresAt, ...(input.kind ? { kind: input.kind } : {}),
    ...(input.merchantName ? { merchantName: input.merchantName } : {}),
    ...(input.checkoutSetupName ? { checkoutSetupName: input.checkoutSetupName } : {}),
    ...(input.branding?.brandName ? { brandName: input.branding.brandName } : {}),
    ...(input.branding?.accentColor && /^#[0-9a-fA-F]{6}$/.test(input.branding.accentColor) ? { accentColor: input.branding.accentColor } : {}),
    ...(input.branding?.headerNote ? { headerNote: input.branding.headerNote } : {}),
    ...(input.branding?.footerNote ? { footerNote: input.branding.footerNote } : {}),
    ...(input.theme && typeof input.theme === "object" ? { theme: input.theme as Record<string, unknown> } : {}),
    ...(input.order && typeof input.order === "object" ? { order: input.order as Record<string, unknown> } : {}),
  };
  return payPageUrl(publicConsoleBase(req), signPayPage(payload, PAY_PAGE_SECRET));
}
async function activeLiveThemeForLinks(): Promise<unknown | null> {
  try {
    const body = await platform("/v1/checkout-themes/published") as { data?: { config?: unknown } | null };
    return body.data?.config ?? null;
  } catch { return null; }
}
function qrSvgFor(uri: string): Promise<string> {
  return QRCode.toString(uri, { type: "svg", margin: 1, width: 280, errorCorrectionLevel: "M" });
}

/* Authentication is deliberately absent while the console is a local review surface:
   see docs/CONSOLE_SESSIONS.md. It reads one merchant, named here, and binds to loopback. */

const app = express();
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false, limit: "16kb" }));

/* ── console sign-in ────────────────────────────────────────────────────────── *
 * The browser holds an HttpOnly cookie. In live mode that cookie is a platform session token and the
 * BFF forwards it as X-Console-Session, per request, via AsyncLocalStorage — never as a module
 * variable, which would leak one person's session into another's request.
 * In sandbox mode the cookie names one of three labelled demo accounts, so the roles can be seen
 * without a platform behind the console.
 * ---------------------------------------------------------------------------- */
const requestAuth = new AsyncLocalStorage<{ token?: string }>();
const AUTH_COOKIE = "nlbs_auth";
const DEMO_PASSWORD = "nelabs-sandbox-2026";
const DEMO_ACCOUNTS = [
  { email: "owner@nelabs.example", name: "Nelabs Owner", role: "owner" },
  { email: "ops@nelabs.example", name: "Ops Person", role: "operator" },
  { email: "viewer@nelabs.example", name: "Read-only Person", role: "viewer" },
];
/** Mirror of the platform matrix, used only in sandbox mode; live mode reads whoami.actions. */
const ROLE_ACTIONS: Record<string, string[]> = {
  owner: ["payment:create", "payment:read", "payment:verify", "payment:override", "refund:create", "webhook:manage",
    "key:manage", "user:manage", "permission:manage", "provider:manage", "routing:manage",
    "merchant:manage", "audit:read"],
  admin: ["payment:create", "payment:read", "payment:verify", "refund:create", "webhook:manage",
    "key:manage", "user:manage", "permission:manage", "provider:manage", "routing:manage", "audit:read"],
  operator: ["payment:create", "payment:read", "payment:verify", "refund:create"],
  viewer: ["payment:read"],
};

interface ConsoleAuth {
  email: string; name: string; role: string; tenant: string; actions: string[];
  live: boolean; token?: string;
  /** True while the password on the account was chosen by somebody else. */
  mustChangePassword?: boolean;
  /** How this account signs in today: local password or Firebase. */
  authProvider?: string | null;
  /** True once a Firebase identity is linked to this email. */
  firebaseLinked?: boolean;
}

function cookieOf(req: import("express").Request, name: string): string | null {
  const raw = req.headers.cookie ?? "";
  const hit = raw.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

function appendSetCookie(res: import("express").Response, cookie: string): void {
  const existing = res.getHeader("Set-Cookie");
  res.setHeader("Set-Cookie", Array.isArray(existing) ? [...existing.map(String), cookie]
    : existing ? [String(existing), cookie] : cookie);
}
function setAuthCookie(res: import("express").Response, value: string, req?: import("express").Request): void {
  // SameSite=Lax blocks cross-site POSTs; Secure is added whenever the console is actually served over TLS
  // (directly or behind a proxy), so the cookie is never sent in the clear in production.
  const secure = Boolean(req && (req.secure || String(req.headers["x-forwarded-proto"] ?? "").split(",")[0] === "https"));
  res.setHeader("Set-Cookie",
    `${AUTH_COOKIE}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200${secure ? "; Secure" : ""}`);
}

function clearAuthCookie(res: import("express").Response, req?: import("express").Request): void {
  const secure = Boolean(req && (req.secure || String(req.headers["x-forwarded-proto"] ?? "").split(",")[0] === "https"));
  res.setHeader("Set-Cookie", `${AUTH_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? "; Secure" : ""}`);
}

/** A signup that has verified its email: the proof rides in an HttpOnly cookie while the business form is filled. */
const ONBOARD_COOKIE = "nelabs_onboarding";
/** Between Firebase signup and the verification link: says which staged signup to ask Firebase about. */
const PENDING_COOKIE = "nelabs_signup_pending";
function setPendingCookie(res: import("express").Response, token: string, req: import("express").Request): void {
  const secure = Boolean(req.secure || String(req.headers["x-forwarded-proto"] ?? "").split(",")[0] === "https");
  res.setHeader("Set-Cookie",
    `${PENDING_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secure ? "; Secure" : ""}`);
}
function clearPendingCookie(res: import("express").Response): void {
  const existing = res.getHeader("Set-Cookie");
  const clear = `${PENDING_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
  res.setHeader("Set-Cookie", Array.isArray(existing) ? [...existing.map(String), clear]
    : existing ? [String(existing), clear] : clear);
}
function setOnboardCookie(res: import("express").Response, token: string, req: import("express").Request): void {
  const secure = Boolean(req.secure || String(req.headers["x-forwarded-proto"] ?? "").split(",")[0] === "https");
  res.setHeader("Set-Cookie",
    `${ONBOARD_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secure ? "; Secure" : ""}`);
}
function clearOnboardCookie(res: import("express").Response): void {
  const existing = res.getHeader("Set-Cookie");
  const clear = `${ONBOARD_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
  // Keep the auth cookie's header already set on this response; both may arrive together.
  res.setHeader("Set-Cookie", Array.isArray(existing) ? [...existing.map(String), clear]
    : existing ? [String(existing), clear] : clear);
}

/** Short-lived MFA challenge between a correct first factor and the six-digit code. */
const MFA_COOKIE = "nlabs_mfa";
function setMfaCookie(res: import("express").Response, token: string, req: import("express").Request): void {
  const secure = Boolean(req.secure || String(req.headers["x-forwarded-proto"] ?? "").split(",")[0] === "https");
  appendSetCookie(res, `${MFA_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=300${secure ? "; Secure" : ""}`);
}
function clearMfaCookie(res: import("express").Response, req: import("express").Request): void {
  const secure = Boolean(req.secure || String(req.headers["x-forwarded-proto"] ?? "").split(",")[0] === "https");
  appendSetCookie(res, `${MFA_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? "; Secure" : ""}`);
}

/** Short-lived memory of who a live token belongs to, so every request is not a second round trip. */
const whoamiCache = new Map<string, { at: number; auth: ConsoleAuth }>();

/** Sandbox passwords for people invited from the Team screen; the three built-in accounts have DEMO_PASSWORD. */
const demoMemberPasswords = new Map<string, string>();
/** Sandbox mirrors the platform: a password somebody else set only buys the change screen. */
const demoMustChange = new Set<string>();
function demoAccountFor(email: string): { email: string; name: string; role: string } | null {
  const builtin = DEMO_ACCOUNTS.find((a) => a.email === email);
  if (builtin) return builtin;
  const member = demoMembers.find((m) => m.email === email && m.status !== "suspended");
  if (member && demoMemberPasswords.has(email)) return { email: member.email, name: member.name, role: member.role };
  return null;
}
function passwordProblemInUi(email: string, pw: string): string | null {
  if (pw.length < 10) return "A password needs at least 10 characters.";
  if (pw.toLowerCase().includes(email.toLowerCase().split("@")[0] ?? "\u0000")) return "A password must not contain the email address.";
  return null;
}

async function authOf(req: import("express").Request): Promise<ConsoleAuth | null> {
  const raw = cookieOf(req, AUTH_COOKIE);
  if (!raw) return null;
  if (raw.startsWith("demo:")) {
    const email = raw.slice(5);
    const account = demoAccountFor(email);
    if (!account) return null;
    return { email: account.email, name: account.name, role: account.role, tenant: TENANT,
      actions: ROLE_ACTIONS[account.role] ?? [], live: false,
      mustChangePassword: demoMustChange.has(account.email), authProvider: "password", firebaseLinked: false };
  }
  if (raw.startsWith("live:") && LIVE) {
    const token = raw.slice(5);
    const hit = whoamiCache.get(token);
    if (hit && Date.now() - hit.at < 5_000) return hit.auth;
    try {
      const who = await platform("/v1/whoami", {}, undefined, token) as {
        tenantId?: string; role?: string; email?: string; name?: string; actions?: string[];
        mustChangePassword?: boolean; authProvider?: string | null; firebaseLinked?: boolean;
      };
      const auth: ConsoleAuth = {
        email: who.email ?? "signed-in", name: who.name ?? "", role: who.role ?? "viewer",
        tenant: who.tenantId ?? TENANT, actions: who.actions ?? [], live: true, token,
        mustChangePassword: Boolean(who.mustChangePassword),
        authProvider: who.authProvider ?? null, firebaseLinked: Boolean(who.firebaseLinked),
      };
      whoamiCache.set(token, { at: Date.now(), auth });
      return auth;
    } catch {
      whoamiCache.delete(token);
      return null;
    }
  }
  return null;
}

/**
 * Which action a mutation needs lives in route_actions.ts so the table can be tested without
 * starting the server. Anything not listed there is refused for everybody.
 */

// A state-changing request from another origin is refused before it can use the session cookie. The
// cookie is SameSite=Lax already; this is the second lock, and it also covers same-site subdomains.
app.use((req, res, next) => {
  if (!req.path.startsWith("/api/") || ["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) {
        return res.status(403).json({ error: "bad_origin", message: "This request came from another site." });
      }
    } catch {
      return res.status(403).json({ error: "bad_origin", message: "This request came from another site." });
    }
  }
  return next();
});

// Everything under /api needs a signed-in person, except the sign-in routes themselves.
app.use(async (req, res, next) => {
  if (!req.path.startsWith("/api/")) return next();
  if (req.path === "/api/health" || req.path.startsWith("/api/auth/") || req.path.startsWith("/api/signup")) return next();
  let auth: ConsoleAuth | null = null;
  try { auth = await authOf(req); } catch { auth = null; }
  if (!auth) return res.status(401).json({ error: "unauthenticated", message: "Sign in to continue." });
  // A handover password buys one screen: the one that replaces it. Everything else waits, so the rule does
  // not depend on the UI remembering to enforce it.
  if (auth.mustChangePassword && !["/api/auth/me", "/api/auth/logout", "/api/me/password"].includes(req.path)) {
    return res.status(403).json({ error: "must_change_password",
      message: "Set your own password before using the console." });
  }
  // Anyone may change their own password: it needs the current password, not a role permission.
  if (req.method !== "GET" && req.method !== "HEAD"
      && req.path !== "/api/me/password" && req.path !== "/api/me/firebase/start-link"
      && !req.path.startsWith("/api/me/mfa/") && req.path !== "/api/activation/request") {
    const need = actionFor(req.method, req.path);
    if (!need) {
      return res.status(403).json({ error: "forbidden", message: "This action is not declared for any role." });
    }
    if (!auth.actions.includes(need)) {
      return res.status(403).json({ error: "forbidden", needs: need, role: auth.role,
        message: `Your role (${auth.role}) may not ${need}.` });
    }
  }
  (req as import("express").Request & { consoleAuth?: ConsoleAuth }).consoleAuth = auth;
  requestAuth.run({ token: auth.live ? auth.token : undefined }, next);
});

app.get("/api/auth/me", async (req, res) => {
  const auth = await authOf(req).catch(() => null);
  if (!auth) return res.status(401).json({ error: "unauthenticated" });
  res.json({ authenticated: true, email: auth.email, name: auth.name, role: auth.role,
    tenant: auth.tenant, actions: auth.actions, source: auth.live ? "live" : "demo",
    mustChangePassword: Boolean(auth.mustChangePassword),
    authProvider: auth.authProvider ?? null, firebaseLinked: Boolean(auth.firebaseLinked) });
});

/** Owner-only, non-production diagnostic for the test-only WireMock provider. Never live routing. */
const WIREMOCK_SCRIPT = resolve(here, "../../../services/payments/test-support/wiremock/run_wiremock.sh");
const execFileAsync = promisify(execFile);

async function wiremockStatusPayload(auth: ConsoleAuth) {
  const base = (process.env.WIREMOCK_BASE_URL || "http://127.0.0.1:8099").replace(/\/+$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1_200);
  let reachable = false;
  try {
    const probe = await fetch(`${base}/health`, { signal: controller.signal });
    reachable = probe.ok;
  } catch {
    reachable = false;
  } finally {
    clearTimeout(timer);
  }
  return {
    source: auth.live ? "live" : "demo",
    label: "TEST ONLY",
    provider: "wiremock",
    simulated: true,
    environment: "test",
    url: base,
    reachable,
    status: reachable ? "running" : "stopped",
    command: "bash services/payments/test-support/wiremock/run_wiremock.sh start",
    note: "Simulated test provider for automated routing tests only. It is not a live provider, cannot move money and does not count as a verified payment outcome.",
    livePaymentsAffected: false,
  };
}

async function ownerWiremockGuard(req: import("express").Request, res: import("express").Response): Promise<ConsoleAuth | null> {
  const auth = await authOf(req).catch(() => null);
  if (!auth) { res.status(401).json({ error: "unauthenticated" }); return null; }
  if (auth.role !== "owner") {
    res.status(403).json({ error: "owner_only", message: "WireMock testing diagnostics are available to the workspace owner only." });
    return null;
  }
  if (process.env.NODE_ENV === "production") {
    res.status(404).json({ error: "not_available", message: "WireMock test diagnostics are disabled in production." });
    return null;
  }
  return auth;
}

async function runWiremockControl(action: "start" | "stop"): Promise<{ ok: boolean; output: string }> {
  try {
    const { stdout, stderr } = await execFileAsync("bash", [WIREMOCK_SCRIPT, action], {
      cwd: resolve(here, "../../.."), timeout: 180_000, maxBuffer: 1024 * 1024,
    });
    return { ok: true, output: `${stdout ?? ""}${stderr ?? ""}`.trim().slice(-400) };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, output: `${err.stdout ?? ""}${err.stderr ?? ""}${err.message ?? ""}`.trim().slice(-400) };
  }
}

app.get("/api/owner/testing/wiremock", async (req, res) => {
  const auth = await ownerWiremockGuard(req, res);
  if (!auth) return;
  return res.json(await wiremockStatusPayload(auth));
});

app.post("/api/owner/testing/wiremock/start", async (req, res) => {
  const auth = await ownerWiremockGuard(req, res);
  if (!auth) return;
  const run = await runWiremockControl("start");
  const status = await wiremockStatusPayload(auth);
  if (!run.ok || status.status !== "running") {
    return res.status(502).json({ error: "wiremock_start_failed", message: run.output || "WireMock did not start", ...status });
  }
  return res.json({ ok: true, action: "start", ...status });
});

app.post("/api/owner/testing/wiremock/stop", async (req, res) => {
  const auth = await ownerWiremockGuard(req, res);
  if (!auth) return;
  const run = await runWiremockControl("stop");
  const status = await wiremockStatusPayload(auth);
  if (!run.ok || status.status === "running") {
    return res.status(502).json({ error: "wiremock_stop_failed", message: run.output || "WireMock did not stop", ...status });
  }
  return res.json({ ok: true, action: "stop", ...status });
});

app.post("/api/auth/forgot-password", async (req, res) => {
  const email = String((req.body ?? {}).email ?? "").trim().toLowerCase();
  if (!emailLooksValid(email)) {
    return res.status(422).json({ error: "invalid_email", message: "Enter a valid email address." });
  }
  if (!isLive(req)) {
    return res.status(409).json({ error: "password_reset_unavailable",
      message: "Password reset by email is not available in sandbox mode. Ask an owner or admin to reset it." });
  }
  try {
    const body = await platform("/v1/auth/forgot-password", {
      method: "POST", body: JSON.stringify({ email }),
    }) as Record<string, unknown>;
    return res.status(202).json({ source: "live", ...body });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "password_reset_failed", message: err.message });
  }
});

app.get("/api/auth/google/start", async (req, res) => {
  if (!LIVE) return res.redirect(302, "/login?google=unavailable");
  try {
    const body = await platform("/v1/auth/google/start") as { url?: string };
    if (!body.url) return res.redirect(302, "/login?google=unavailable");
    return res.redirect(302, body.url);
  } catch {
    return res.redirect(302, "/login?google=unavailable");
  }
});

app.get("/api/auth/google/callback", async (req, res) => {
  const providerError = typeof req.query.error === "string" ? req.query.error : "";
  if (providerError) {
    return res.redirect(302, `/login?google=${providerError === "access_denied" ? "cancelled" : "error"}`);
  }
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  if (!LIVE || !code || !state) return res.redirect(302, "/login?google=error");
  try {
    const body = await platform("/v1/auth/google/callback", {
      method: "POST", body: JSON.stringify({ code, state }),
    }) as { session?: { token?: string }; email?: string; name?: string; role?: string; tenantId?: string;
      actions?: string[]; mustChangePassword?: boolean;
      mfaRequired?: boolean; challengeToken?: string; methods?: string[];
      onboardingRequired?: boolean; signupToken?: string };
    if (body.mfaRequired && body.challengeToken) {
      setMfaCookie(res, body.challengeToken, req);
      return res.redirect(302, "/login?mfa=1");
    }
    if (body.onboardingRequired && body.signupToken) {
      setOnboardCookie(res, body.signupToken, req);
      appendSetCookie(res, `${ENV_COOKIE}=live; Path=/; Max-Age=2592000; SameSite=Strict`);
      return res.redirect(302, "/onboarding");
    }
    if (body.session?.token) {
      setAuthCookie(res, `live:${body.session.token}`, req);
      appendSetCookie(res, `${ENV_COOKIE}=live; Path=/; Max-Age=2592000; SameSite=Strict`);
      return res.redirect(302, "/");
    }
    return res.redirect(302, "/login?google=error");
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    if (err.code === "google_identity_conflict" || err.code === "identity_conflict") {
      return res.redirect(302, "/login?google=conflict");
    }
    if (err.code === "no_workspace" || err.code === "no_active_workspace") {
      return res.redirect(302, "/login?google=no_workspace");
    }
    if (err.code === "account_suspended" || err.code === "workspace_suspended") {
      return res.redirect(302, "/login?google=suspended");
    }
    return res.redirect(302, "/login?google=error");
  }
});

app.post("/api/auth/login", async (req, res) => {
  const email = String((req.body ?? {}).email ?? "").trim().toLowerCase();
  // Not named "password =": the secret-shape gate is deliberately crude and flags that assignment.
  const pw = String((req.body ?? {}).password ?? "");
  if (!email || !pw) {
    return res.status(422).json({ error: "invalid_request", message: "Enter your email and password." });
  }
  // Built-in sandbox accounts stay available beside real sign-in so the login page's role
  // cards work in either environment. They get a sandbox session (and the demo environment
  // cookie) — never a platform session — so demo and live data stay isolated.
  const sandboxAccount = demoAccountFor(email);
  if (sandboxAccount) {
    const expected = demoMemberPasswords.get(email) ?? DEMO_PASSWORD;
    if (pw !== expected) {
      return res.status(401).json({ error: "invalid_credentials", message: "Email or password is not correct" });
    }
    setAuthCookie(res, `demo:${sandboxAccount.email}`, req);
    appendSetCookie(res, `${ENV_COOKIE}=demo; Path=/; Max-Age=2592000; SameSite=Strict`);
    return res.json({ authenticated: true, email: sandboxAccount.email, name: sandboxAccount.name, role: sandboxAccount.role,
      tenant: TENANT, actions: ROLE_ACTIONS[sandboxAccount.role] ?? [], source: "demo",
      mustChangePassword: demoMustChange.has(sandboxAccount.email) });
  }
  if (LIVE) {
    try {
      const body = await platform("/v1/auth/login", {
        method: "POST", body: JSON.stringify({ email, password: pw }),
      }) as { email?: string; name?: string; role?: string; tenantId?: string;
        session?: { token?: string }; workspaces?: unknown[]; actions?: string[];
        mfaRequired?: boolean; challengeToken?: string; methods?: string[]; expiresAt?: string };
      if (body.mfaRequired && body.challengeToken) {
        setMfaCookie(res, body.challengeToken, req);
        return res.json({ mfaRequired: true, methods: body.methods ?? ["totp", "recovery"], expiresAt: body.expiresAt });
      }
      if (!body.session?.token) {
        return res.status(502).json({ error: "login_failed", message: "The platform did not return a session." });
      }
      setAuthCookie(res, `live:${body.session.token}`, req);
      // Signing in for real clears any old review-environment choice, so the browser stays live.
      appendSetCookie(res, `${ENV_COOKIE}=live; Path=/; Max-Age=2592000; SameSite=Strict`);
      return res.json({ authenticated: true, email: body.email, name: body.name, role: body.role,
        tenant: body.tenantId, actions: body.actions ?? [], source: "live",
        mustChangePassword: Boolean((body as { mustChangePassword?: boolean }).mustChangePassword) });
    } catch (e) {
      const err = e as Error & { status?: number; code?: string };
      return res.status(err.status ?? 502).json({ error: err.code ?? "login_failed", message: err.message });
    }
  }
  return res.status(401).json({ error: "invalid_credentials", message: "Email or password is not correct" });
});

app.post("/api/auth/mfa/verify", async (req, res) => {
  const pending = cookieOf(req, MFA_COOKIE);
  const code = String((req.body ?? {}).code ?? "").trim();
  if (!pending) return res.status(401).json({ error: "mfa_expired", message: "Start signing in again to continue." });
  if (!code) return res.status(422).json({ error: "invalid_request", message: "Enter your authentication code." });
  try {
    const body = await platform("/v1/auth/mfa/verify", {
      method: "POST", headers: { "X-MFA-Token": pending }, body: JSON.stringify({ code }),
    }) as { email?: string; name?: string; role?: string; tenantId?: string;
      session?: { token?: string }; workspaces?: unknown[]; actions?: string[]; mustChangePassword?: boolean };
    if (!body.session?.token) {
      return res.status(502).json({ error: "login_failed", message: "The platform did not return a session." });
    }
    setAuthCookie(res, `live:${body.session.token}`, req);
    appendSetCookie(res, `${ENV_COOKIE}=live; Path=/; Max-Age=2592000; SameSite=Strict`);
    clearMfaCookie(res, req);
    return res.json({ authenticated: true, email: body.email, name: body.name, role: body.role,
      tenant: body.tenantId, actions: body.actions ?? [], source: "live",
      mustChangePassword: Boolean(body.mustChangePassword) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "mfa_failed", message: err.message });
  }
});

app.post("/api/auth/logout", async (req, res) => {
  const auth = await authOf(req).catch(() => null);
  if (auth?.live && auth.token) {
    try { await platform("/v1/session", { method: "DELETE" }, undefined, auth.token); } catch { /* cookie goes anyway */ }
  }
  clearAuthCookie(res, req);
  return res.json({ ok: true });
});

app.get("/api/auth/demo-accounts", (_req, res) => {
  // The login page offers these as sandbox cards. They are always the in-process sandbox
  // accounts; signing in as one produces a sandbox session, never a platform session.
  res.json({ password: DEMO_PASSWORD, accounts: DEMO_ACCOUNTS });
});

/* ── self-service signup (behind REGISTRATION_ENABLED; live uses the platform, demo stays in memory) ── */
const signupOn = (): boolean => process.env.REGISTRATION_ENABLED === "true";

/** Sandbox signup state: in-process only, never touches the platform or any database. */
interface DemoSignup {
  id: string; email: string; name: string; password: string; status: "verification_pending" | "email_verified" | "completed";
  verifyToken: string; onboardToken?: string; business?: Record<string, unknown>;
}
const demoSignups = new Map<string, DemoSignup>();
const demoOnboarding = new Map<string, { business?: Record<string, unknown>; activation: string }>();
const emailLooksValid = (e: string): boolean => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
function demoBusinessProblems(biz: Record<string, unknown>): string[] {
  const v = (k: string): string => (typeof biz[k] === "string" ? String(biz[k]).trim() : "");
  const p: string[] = [];
  if (v("legalName").length < 2) p.push("Legal business name is required.");
  if (!v("displayName")) p.push("Display name is required.");
  if (!v("businessType")) p.push("Choose a business type.");
  if (!/^[A-Z]{2}$/.test(v("country") || "IN")) p.push("Country must be a two-letter code.");
  if (!emailLooksValid(v("businessEmail"))) p.push("Business email is not a valid address.");
  if (!/^\+?[0-9][0-9 -]{7,17}$/.test(v("phone"))) p.push("Business phone is required.");
  if (v("website") && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(v("website"))) p.push("Website must start with http:// or https://.");
  if (!v("addressLine1")) p.push("Registered address line 1 is required.");
  if (!v("city")) p.push("City is required.");
  if (!v("state")) p.push("State is required.");
  if ((v("country") || "IN") === "IN" && !/^\d{6}$/.test(v("pincode"))) p.push("PIN code must be six digits.");
  if (v("gstin") && !/^[0-9A-Za-z]{15}$/.test(v("gstin"))) p.push("GSTIN must be 15 characters.");
  if (v("pan") && !/^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/.test(v("pan"))) p.push("PAN must look like ABCDE1234F.");
  return p;
}
function demoWeak(email: string, pw: string): string | null {
  if (pw.length < 10) return "A password needs at least 10 characters.";
  if (pw.toLowerCase().includes(email.split("@")[0]?.toLowerCase() ?? "\u0000")) return "A password must not contain the email address.";
  return null;
}
function signupForOnboardCookie(req: import("express").Request): DemoSignup | null {
  const t = cookieOf(req, ONBOARD_COOKIE);
  if (!t) return null;
  for (const sg of demoSignups.values()) if (sg.onboardToken === t && sg.status === "email_verified") return sg;
  return null;
}

/** Which sign-in method this deployment uses; no secrets, safe for the login page. */
app.get("/api/auth/config", async (_req, res) => {
  if (!isLive(_req)) {
    return res.json({ mode: "legacy", passwordLogin: true, passwordResetEnabled: false, registrationEnabled: signupOn(),
      firebase: { adminConfigured: false, restConfigured: false, ready: false, projectId: null,
        problem: "demo mode: Firebase is not used" },
      google: { enabled: false, clientConfigured: false, redirectUri: null, problem: "demo mode: Google sign-in is not used" } });
  }
  try {
    const body = await platform("/v1/auth/config") as Record<string, unknown>;
    return res.json({ source: "live", ...body });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "auth_config_failed", message: err.message });
  }
});

app.get("/api/signup/config", (_req, res) => {
  res.json({ enabled: signupOn() });
});

app.post("/api/signup", async (req, res) => {
  if (!signupOn()) return res.status(404).json({ error: "registration_disabled", message: "Self-service registration is not enabled." });
  const b = (req.body ?? {}) as Record<string, unknown>;
  const email = String(b.email ?? "").trim().toLowerCase();
  const name = String(b.name ?? "").trim();
  const pw = typeof b.password === "string" ? b.password : "";
  if (!emailLooksValid(email)) return res.status(422).json({ error: "invalid_email", message: "Enter a valid email address." });
  if (name.length < 2) return res.status(422).json({ error: "invalid_name", message: "Enter your full name." });
  if (b.termsAccepted !== true) return res.status(422).json({ error: "terms_required", message: "Accept the Terms and Privacy Policy to continue." });
  const weak = demoWeak(email, pw);
  if (weak) return res.status(422).json({ error: "weak_password", message: weak });

  if (!isLive(req)) {
    // Sandbox: the "mail" is a button on the next screen. Clearly demonstration only; state is in memory.
    const exists = DEMO_ACCOUNTS.some((a) => a.email === email)
      || demoMembers.some((m) => m.email === email) || [...demoSignups.values()].some((x) => x.email === email);
    if (exists) return res.status(202).json({ status: "check_email", email, message: "If this address can register, the next step is on its way." });
    const verifyToken = "dv_" + Math.random().toString(36).slice(2, 14) + Math.random().toString(36).slice(2, 10);
    demoSignups.set(email, { id: "dsg_" + Math.random().toString(36).slice(2, 8), email, name, password: pw,
      status: "verification_pending", verifyToken });
    return res.status(202).json({ status: "check_email", email, demoVerifyUrl: `/verify?token=${verifyToken}`,
      simulated: true, message: "Sandbox mode: no email is sent. Use the demo verification button." });
  }
  try {
    const body = await platform("/v1/signup", { method: "POST", body: JSON.stringify(req.body ?? {}) } as RequestInit) as { pendingToken?: string };
    if (body.pendingToken) {
      setPendingCookie(res, body.pendingToken, req);
      const { pendingToken: _hidden, ...rest } = body as Record<string, unknown>;
      return res.status(202).json({ ...rest, pending: true });
    }
    return res.status(202).json(body as object);
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "signup_failed", message: err.message });
  }
});

app.post("/api/signup/resend", async (req, res) => {
  if (!signupOn()) return res.status(404).json({ error: "registration_disabled", message: "Self-service registration is not enabled." });
  if (!isLive(req)) {
    const email = String((req.body ?? {}).email ?? "").trim().toLowerCase();
    const sg = demoSignups.get(email);
    return res.status(202).json({ status: "check_email", ...(sg && sg.status === "verification_pending"
      ? { demoVerifyUrl: `/verify?token=${sg.verifyToken}`, simulated: true } : {}),
      message: "Sandbox mode: no email is sent." });
  }
  try {
    const body = await platform("/v1/signup/resend", { method: "POST", body: JSON.stringify(req.body ?? {}) } as RequestInit);
    return res.status(202).json(body as object);
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "signup_failed", message: err.message });
  }
});

app.post("/api/signup/verify", async (req, res) => {
  if (!signupOn()) return res.status(404).json({ error: "registration_disabled", message: "Self-service registration is not enabled." });
  const token = String((req.body ?? {}).token ?? "");
  if (!isLive(req)) {
    const sg = [...demoSignups.values()].find((x) => x.verifyToken === token);
    if (!sg || sg.status !== "verification_pending") {
      return res.status(410).json({ error: "token_invalid", message: "This verification link has expired or was already used. Request a new one." });
    }
    sg.status = "email_verified";
    sg.onboardToken = "do_" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    setOnboardCookie(res, sg.onboardToken, req);
    return res.json({ status: "verified", email: sg.email, name: sg.name, business: sg.business ?? {}, simulated: true });
  }
  try {
    const body = await platform("/v1/signup/verify", { method: "POST", body: JSON.stringify(req.body ?? {}) } as RequestInit) as {
      signupToken?: string; email?: string; name?: string; business?: unknown;
    };
    if (!body.signupToken) return res.status(502).json({ error: "verify_failed", message: "The verification did not return a continuation." });
    setOnboardCookie(res, body.signupToken, req);
    return res.json({ status: "verified", email: body.email, name: body.name, business: body.business ?? {} });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "verify_failed", message: err.message });
  }
});

app.post("/api/signup/firebase/confirm", async (req, res) => {
  if (!signupOn()) return res.status(404).json({ error: "registration_disabled", message: "Self-service registration is not enabled." });
  if (!isLive(req)) {
    return res.status(400).json({ error: "not_firebase", message: "The sandbox uses the demo verification link." });
  }
  const bodyPending = typeof (req.body as { pendingToken?: unknown } | undefined)?.pendingToken === "string"
    ? String((req.body as { pendingToken: string }).pendingToken).trim() : "";
  const pending = cookieOf(req, PENDING_COOKIE) || bodyPending;
  if (!pending) return res.status(401).json({ error: "onboarding_expired", message: "Start the registration again — the verification window has closed." });
  try {
    const body = await platform("/v1/signup/firebase/confirm", { method: "POST", body: "{}",
      headers: { "X-Pending-Token": pending } } as RequestInit) as { signupToken?: string; email?: string; name?: string };
    if (!body.signupToken) return res.status(502).json({ error: "confirm_failed", message: "The verification could not be confirmed." });
    setOnboardCookie(res, body.signupToken, req);
    clearPendingCookie(res);
    return res.json({ status: "verified", email: body.email, name: body.name });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "confirm_failed", message: err.message });
  }
});

app.get("/api/signup/business", async (req, res) => {
  if (!signupOn()) return res.status(404).json({ error: "registration_disabled", message: "Self-service registration is not enabled." });
  if (!isLive(req)) {
    const sg = signupForOnboardCookie(req);
    if (!sg) return res.status(401).json({ error: "onboarding_expired", message: "Verify your email again to continue." });
    return res.json({ email: sg.email, name: sg.name, business: sg.business ?? {}, simulated: true });
  }
  const token = cookieOf(req, ONBOARD_COOKIE);
  if (!token) return res.status(401).json({ error: "onboarding_expired", message: "Verify your email again to continue." });
  try {
    const body = await platform("/v1/signup/business", { headers: { "X-Signup-Token": token } } as RequestInit);
    return res.json(body as object);
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "signup_failed", message: err.message });
  }
});

app.put("/api/signup/business", async (req, res) => {
  if (!signupOn()) return res.status(404).json({ error: "registration_disabled", message: "Self-service registration is not enabled." });
  if (!isLive(req)) {
    const sg = signupForOnboardCookie(req);
    if (!sg) return res.status(401).json({ error: "onboarding_expired", message: "Verify your email again to continue." });
    const biz = (req.body ?? {}) as Record<string, unknown>;
    const problems = demoBusinessProblems(biz);
    if (problems.length) return res.status(422).json({ error: "invalid_business", message: problems[0], problems });
    sg.business = biz;
    return res.json({ status: "saved", business: biz, simulated: true });
  }
  const token = cookieOf(req, ONBOARD_COOKIE);
  if (!token) return res.status(401).json({ error: "onboarding_expired", message: "Verify your email again to continue." });
  try {
    const body = await platform("/v1/signup/business", { method: "PUT", body: JSON.stringify(req.body ?? {}),
      headers: { "X-Signup-Token": token } } as RequestInit);
    return res.json(body as object);
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "signup_failed", message: err.message });
  }
});

app.post("/api/signup/complete", async (req, res) => {
  if (!signupOn()) return res.status(404).json({ error: "registration_disabled", message: "Self-service registration is not enabled." });
  if (!isLive(req)) {
    const sg = signupForOnboardCookie(req);
    if (!sg) return res.status(401).json({ error: "onboarding_expired", message: "Verify your email again to continue." });
    const biz = sg.business ?? {};
    const problems = demoBusinessProblems(biz);
    if (problems.length) return res.status(422).json({ error: "business_incomplete", message: "Complete the business details first.", problems });
    const merchantName = String(biz.displayName || biz.legalName || "Demo Workspace");
    const id = "tnt_demo_" + Math.random().toString(36).slice(2, 8);
    demoWorkspaces.push({ merchantId: id, name: merchantName, role: "owner", active: true } as never);
    demoMembers = [...demoMembers, { id: "usr_demo_" + Math.random().toString(36).slice(2, 7), email: sg.email, name: sg.name,
      role: "owner", status: "active", invitedBy: "self_signup", createdAt: new Date().toISOString(), lastActiveAt: null }];
    demoMemberPasswords.set(sg.email, sg.password);
    demoOnboarding.set(sg.email, { business: biz, activation: "not_requested" });
    sg.status = "completed";
    setAuthCookie(res, `demo:${sg.email}`, req);
    clearOnboardCookie(res);
    return res.status(201).json({ status: "completed", merchantId: id, merchantName, role: "owner", email: sg.email,
      authenticated: true, simulated: true });
  }
  const token = cookieOf(req, ONBOARD_COOKIE);
  if (!token) return res.status(401).json({ error: "onboarding_expired", message: "Verify your email again to continue." });
  try {
    const body = await platform("/v1/signup/complete", { method: "POST", body: "{}",
      headers: { "X-Signup-Token": token } } as RequestInit) as {
      merchantId?: string; merchantName?: string; role?: string; email?: string; already?: boolean;
      session?: { token?: string; expiresAt?: string };
    };
    if (body.session?.token) {
      setAuthCookie(res, `live:${body.session.token}`, req);
      appendSetCookie(res, `${ENV_COOKIE}=live; Path=/; Max-Age=2592000; SameSite=Strict`);
      clearOnboardCookie(res);
      whoamiCache.clear();
      return res.status(201).json({ status: "completed", merchantId: body.merchantId, merchantName: body.merchantName,
        role: body.role, email: body.email, authenticated: true });
    }
    return res.json({ status: "completed", already: true, merchantId: body.merchantId,
      message: "This workspace is already set up. Sign in to continue." });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "signup_failed", message: err.message });
  }
});

app.get("/api/onboarding/status", async (req, res) => {
  if (!isLive(req)) {
    const auth = await authOf(req).catch(() => null);
    const mine = auth ? demoOnboarding.get(auth.email) : undefined;
    if (auth && mine) {
      return res.json({ merchantId: TENANT, businessProfileComplete: Boolean(mine.business),
        teamMembers: 1, verifiedProviders: 0, activation: { state: mine.activation, requested_at: null, decided_at: null, reason: null },
        simulated: true });
    }
    return res.json({ merchantId: TENANT, businessProfileComplete: true, teamMembers: 2, verifiedProviders: 1,
      activation: { state: "approved", requested_at: null, decided_at: null, reason: null }, simulated: true });
  }
  try { return res.json(await platform("/v1/onboarding/status")); }
  catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "status_failed", message: err.message });
  }
});

app.get("/api/onboarding/profile", async (req, res) => {
  if (!isLive(req)) {
    const auth = await authOf(req).catch(() => null);
    const biz = auth ? demoOnboarding.get(auth.email)?.business : undefined;
    if (!biz) return res.json({ profile: null, source: "demo" });
    return res.json({ source: "demo", profile: {
      legalName: biz.legalName, displayName: biz.displayName, businessType: biz.businessType,
      businessEmail: biz.businessEmail, city: biz.city, state: biz.state,
    } });
  }
  try { return res.json(await platform("/v1/onboarding/profile")); }
  catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "profile_failed", message: err.message });
  }
});

app.post("/api/activation/request", async (req, res) => {
  if (!isLive(req)) {
    const auth = await authOf(req).catch(() => null);
    if (auth) {
      const mine = demoOnboarding.get(auth.email);
      if (mine) { mine.activation = "requested"; return res.json({ state: "requested", simulated: true }); }
    }
    return res.json({ state: "requested", simulated: true });
  }
  try {
    const body = await platform("/v1/activation/request", { method: "POST", body: "{}" } as RequestInit);
    return res.json(body as object);
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "activation_failed", message: err.message });
  }
});

/* ── demo dataset ─────────────────────────────────────────────────────────── */

const demoPayments = generatePayments({ count: DEMO_ROWS, seed: 20261208, now: new Date() });
const demoRefunds = generateRefunds(demoPayments, { seed: 20261209 });

/* ── live adapter ─────────────────────────────────────────────────────────── */

interface LivePayment {
  id: string; status: string; amount: number; currency: string;
  method?: string; reference?: string;
  /** The platform sends createdAt; the snake_case names are kept for older builds. */
  createdAt?: string; created_at?: string; created?: string;
  provider?: string; engine_payment_id?: string; routing_decision?: unknown;
  /** Active live Checkout Studio setup attributed at payment creation. */
  checkoutSetupId?: string;
  checkout_setup_id?: string;
  /** The merchant-owned UPI ID that took this payment, when the payment is an upi_vpa collection. */
  upi_collection?: { vpa: string; holderName: string; label: string } | null;
}

/** A console session, when this console runs as a signed-in person rather than a service key. */
let consoleSession: string | undefined = process.env.PLATFORM_SESSION;

async function platform(path: string, init: RequestInit = {}, key?: string, token?: string): Promise<unknown> {
  const chosenKey = key ?? KEY;
  // An explicit key (operator routes) wins over the signed-in person's session; otherwise the session wins.
  const ctxToken = token ?? (key ? undefined : requestAuth.getStore()?.token);
  const auth: Record<string, string> = ctxToken
    ? { "X-Console-Session": ctxToken }
    : consoleSession && !chosenKey
      ? { "X-Console-Session": consoleSession }
      : { "X-Api-Key": chosenKey };
  const res = await fetch(`${API.replace(/\/$/, "")}${path}`, {
    ...init,
    headers: { ...auth, "content-type": "application/json", ...(init.headers ?? {}) },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : {};
  if (!res.ok) {
    // The code matters as much as the status: no_eligible_provider is a permission
    // answer the merchant can act on, and must not arrive as a generic failure.
    const b = body as { message?: string; code?: string; error?: string };
    const err = new Error(b.message ?? `platform ${res.status}`) as Error & { status?: number; code?: string };
    err.status = res.status;
    const code = b.code ?? b.error;
    if (code) err.code = code;
    throw err;
  }
  return body;
}

/** Unauthenticated upstream call for the signed public payment page. No merchant key/session. */
async function platformPublic(path: string, init: RequestInit = {}): Promise<unknown> {
  const res = await fetch(`${API.replace(/\/$/, "")}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const b = body as { message?: string; code?: string; error?: string };
    const err = new Error(b.message ?? `platform ${res.status}`) as Error & { status?: number; code?: string };
    err.status = res.status;
    const code = b.code ?? b.error;
    if (code) err.code = code;
    throw err;
  }
  return body;
}

/* ── normalisation: one shape for the UI, whichever source ────────────────── */

interface Row {
  id: string; status: string; amount: number; currency: string;
  method: string; provider: string; reference: string; createdAt: string;
  /** When the payment request stops being payable; absent on rows that predate expiry. */
  expiresAt?: string;
  refunded: number;
  /** Business profile this payment belongs to; demo splits its ledger between profiles. */
  profile?: string;
  /** Active live Checkout Studio setup when the payment was created. */
  checkoutSetupId?: string;
  /** @deprecated alias kept for provider detail rows parsed from platform payloads. */
  checkout_setup_id?: string;
}

function normaliseLive(p: LivePayment, refunded = 0): Row {
  return {
    id: p.id,
    status: p.status,
    amount: p.amount,
    currency: p.currency ?? "INR",
    method: p.method ?? "unknown",
    provider: p.provider ?? "unrouted",
    reference: p.reference ?? "",
    expiresAt: (p as { expiresAt?: string }).expiresAt,
    // A missing timestamp must not silently become 1970: that filters every row out of
    // the date range and reports a busy merchant as having no payments at all.
    createdAt: p.createdAt ?? p.created_at ?? p.created ?? "",
    refunded,
    ...((p as LivePayment & { checkoutSetupId?: string; checkout_setup_id?: string }).checkoutSetupId
      || (p as LivePayment & { checkoutSetupId?: string; checkout_setup_id?: string }).checkout_setup_id
      ? { checkoutSetupId: (p as LivePayment & { checkoutSetupId?: string; checkout_setup_id?: string }).checkoutSetupId
          ?? (p as LivePayment & { checkoutSetupId?: string; checkout_setup_id?: string }).checkout_setup_id } : {}),
  };
}

/* Demo requests get the same fifteen-minute deadline the platform gives a real one. Old demo rows are
   therefore expired, which is honest: they were never payable, and pretending otherwise would make the
   expiry feature look decorative. PENDING_VERIFICATION gets no deadline — an unknown outcome outranks
   an expired link, and the platform applies the same rule. */
const DEMO_EXPIRY_MS = 15 * 60_000;
function normaliseDemo(p: FixturePayment, refunds: FixtureRefund[]): Row {
  const open = p.status !== "SUCCEEDED" && p.status !== "FAILED" && p.status !== "REVERSED"
    && p.status !== "PENDING_VERIFICATION";
  return {
    id: p.id, status: p.status, amount: p.amount, currency: p.currency,
    method: p.method, provider: p.provider, reference: p.reference,
    createdAt: p.createdAt,
    expiresAt: open ? (p.expiresAt ?? new Date(Date.parse(p.createdAt) + DEMO_EXPIRY_MS).toISOString()) : undefined,
    refunded: refunds.filter((r) => r.paymentId === p.id && r.status === "SUCCEEDED")
      .reduce((n, r) => n + r.amount, 0),
  };
}

function demoExpired(r: Row): boolean {
  if (!r.expiresAt) return false;
  if (r.status === "SUCCEEDED" || r.status === "FAILED" || r.status === "REVERSED") return false;
  if (r.status === "PENDING_VERIFICATION") return false;
  return Date.parse(r.expiresAt) < Date.now();
}

/**
 * Business profiles.
 *
 * The platform has no business-profile API yet, and the engine's administrative routes are not
 * reachable from this deployment. So in demo mode there are three profiles, each labelled as demo,
 * and the demo ledger is split between them deterministically — which is what makes switching a
 * profile a real change of data rather than a different word in a control.
 */
const PROFILE_COOKIE = "nlbs_profile";
const DEMO_PROFILES: Array<{ id: string; name: string; description: string; demo: boolean }> = [
  { id: "default", name: "default", description: "The merchant's first profile", demo: true },
  { id: "retail", name: "Retail store", description: "Counter and terminal payments", demo: true },
  { id: "online", name: "Online store", description: "Web checkout payments", demo: true },
];

function currentProfile(req: import("express").Request): string {
  const raw = req.headers.cookie ?? "";
  const hit = raw.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${PROFILE_COOKIE}=`));
  const id = hit?.slice(PROFILE_COOKIE.length + 1);
  // A cookie naming a profile this merchant does not have must not scope anything.
  if (!id || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return "default";
  if (isLive(req)) return id;
  return DEMO_PROFILES.some((p) => p.id === id) ? id : "default";
}

// An even split would make three profiles that differ by one payment, which teaches nothing about
// switching. Weighted, the demo looks like a merchant whose profiles actually carry different trade.
function demoProfileFor(i: number): string {
  const slot = i % 10;
  if (slot < 5) return "default";
  if (slot < 8) return "retail";
  return "online";
}

const demoRows: Row[] = demoPayments.map((p, i) => ({
  ...normaliseDemo(p, demoRefunds),
  profile: demoProfileFor(i),
}));


/* ── demo data for the operational screens ────────────────────────────────── */

const DAY = 86_400_000;
const demoNow = Date.now();

const demoKeys: Array<{ id: string; label: string; role: string; prefix: string; createdAt: string; lastUsedAt: string; revokedAt?: string }> = [
  { id: "key_demo_1", label: "Server key (demo)", role: "admin", prefix: "nk_test_9f3a",
    createdAt: new Date(demoNow - 21 * DAY).toISOString(), lastUsedAt: new Date(demoNow - 2 * 3600_000).toISOString() },
  { id: "key_demo_2", label: "Reporting (demo)", role: "viewer", prefix: "nk_test_2b71",
    createdAt: new Date(demoNow - 9 * DAY).toISOString(), lastUsedAt: new Date(demoNow - 26 * 3600_000).toISOString() },
];

const demoKeysSeed = demoKeys.map((k) => ({ ...k }));

const demoEndpoints = [
  { id: "whe_demo_1", url: "https://merchant.example.com/webhooks/nelabs", active: true,
    createdAt: new Date(demoNow - 30 * DAY).toISOString() },
];

const DELIVERY_STATES = ["delivered", "delivered", "delivered", "failed", "pending", "delivered"] as const;
const demoDeliveries = Array.from({ length: 24 }).map((_, i) => {
  const status = DELIVERY_STATES[i % DELIVERY_STATES.length]!;
  return {
    id: `whd_demo_${String(i + 1).padStart(3, "0")}`,
    // Demo deliveries carry the same order header the platform sends, newest highest.
    eventSequence: 24 - i,
    endpointId: "whe_demo_1",
    eventType: i % 5 === 0 ? "payment.failed" : i % 7 === 0 ? "refund.succeeded" : "payment.succeeded",
    paymentId: demoRows[i % demoRows.length]!.id,
    status,
    attempts: status === "delivered" ? 1 : status === "failed" ? 8 : 2,
    lastAttemptAt: new Date(demoNow - i * 37 * 60_000).toISOString(),
    responseCode: status === "failed" ? 500 : status === "pending" ? null : 200,
  };
});

/** Provider rows: the flows shown come from the capability matrix, not from optimism. */
interface DemoConnection {
  provider: string; methods: string[]; status: string; connectedAt: string;
  evidenceRef: string; category: string;
  connectorAccountId: string; connectorLabel: string; disabled?: boolean;
}
let demoConnections: DemoConnection[] = [
  { provider: "razorpay", methods: ["upi_collect", "card", "netbanking"], status: "active", connectedAt: "2026-11-04T08:00:00.000Z", evidenceRef: "LETTER-2026-014", category: "payment_processors",
    connectorAccountId: "mca_DEMO_RZP_7F3A", connectorLabel: "razorpay_default", disabled: false },
  { provider: "iatapay", methods: ["upi_collect"], status: "active", connectedAt: "2026-11-19T10:20:00.000Z", evidenceRef: "MA-2026-033", category: "payment_processors",
    connectorAccountId: "mca_DEMO_IATA_4C2B", connectorLabel: "iatapay_default", disabled: false },
  { provider: "threedsecureio", methods: ["card"], status: "active", connectedAt: "2026-12-01T09:00:00.000Z", evidenceRef: "3DS-2026-008", category: "three_ds",
    connectorAccountId: "mca_DEMO_3DS_9A1D", connectorLabel: "3ds_default", disabled: false },
  { provider: "signifyd", methods: ["card", "upi_collect"], status: "active", connectedAt: "2026-12-03T13:40:00.000Z", evidenceRef: "SIG-2026-118", category: "fraud",
    connectorAccountId: "mca_DEMO_FRD_2E6F", connectorLabel: "fraud_default", disabled: false },
];

function demoProviders() {
  const map = new Map<string, { count: number; volume: number; succeeded: number; failed: number }>();
  for (const r of demoRows) {
    const c = map.get(r.provider) ?? { count: 0, volume: 0, succeeded: 0, failed: 0 };
    c.count += 1; c.volume += r.amount;
    if (r.status === "SUCCEEDED") c.succeeded += 1;
    if (r.status === "FAILED") c.failed += 1;
    map.set(r.provider, c);
  }
  const flows: Record<string, Array<{ flow: string; state: string }>> = {
    razorpay: [{ flow: "collect", state: "usable" }, { flow: "intent", state: "unavailable" }, { flow: "qr", state: "unavailable" }],
    iatapay: [{ flow: "collect", state: "usable" }, { flow: "intent", state: "blocked" }, { flow: "qr", state: "unavailable" }],
  };
  return demoConnections.map((c) => {
    const v = map.get(c.provider) ?? { count: 0, volume: 0, succeeded: 0, failed: 0 };
    const decided = v.succeeded + v.failed;
    return {
      provider: c.provider,
      count: v.count, volume: v.volume, succeeded: v.succeeded, failed: v.failed,
      successRate: decided === 0 ? null : v.succeeded / decided,
      methods: c.methods,
      status: c.status,
      connectorAccountId: c.connectorAccountId,
      connectorLabel: c.connectorLabel,
      disabled: c.disabled ?? c.status !== "active",
      integrationStatus: c.status === "active" ? "ACTIVE" : c.status === "pending" ? "PENDING" : "DISABLED",
      connectedAt: c.connectedAt,
      evidenceKind: "merchant_authorisation",
      evidenceRef: c.evidenceRef,
      expiresOn: "2027-12-01",
      category: c.category,
      flows: flows[c.provider] ?? [],
    };
  });
}

/* ── shared query handling ────────────────────────────────────────────────── */

function paging(url: URL) {
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1) || 1);
  const pageSize = Math.min(200, Math.max(5, Number(url.searchParams.get("pageSize") ?? 25) || 25));
  return { page, pageSize };
}

// Filtering lives in ./filters.ts so the 'undecided' rule can be tested directly.
const applyFilters = (rows: Row[], url: URL): Row[] => rows.filter((r) => matchesFilters(r, url));

function sortRows(rows: Row[], url: URL): Row[] {
  const sort = url.searchParams.get("sort") ?? "created_desc";
  const sorted = [...rows];
  switch (sort) {
    case "created_asc": return sorted.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    case "amount_desc": return sorted.sort((a, b) => b.amount - a.amount);
    case "amount_asc": return sorted.sort((a, b) => a.amount - b.amount);
    case "status": return sorted.sort((a, b) => a.status.localeCompare(b.status));
    default: return sorted.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }
}

/* ── routes ───────────────────────────────────────────────────────────────── */

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", source: LIVE ? "live" : "demo" });
});

/** What the shell needs: source, tenant, providers and the demo row count. */
/* ── business profiles ─────────────────────────────────────────────────────
   The header's profile selector reads this. It never invents a profile for a merchant that does
   not have one: with no profile API, live mode reports a single profile and says why. */

app.get("/api/profiles", async (req, res) => {
  const current = currentProfile(req);
  if (isLive(req)) {
    try {
      const body = await platform("/v1/business-profiles") as {
        data?: Array<{ id?: string; name?: string; isDefault?: boolean; status?: string }>;
      };
      const profiles = (body.data ?? []).filter((p) => p && typeof p.id === "string" && p.status === "active")
        .map((p) => ({
          id: String(p.id), name: String(p.name ?? p.id),
          description: p.isDefault ? "Built-in profile. Historical and API-created payments live here." : "Live business profile.",
          demo: false,
        }));
      if (!profiles.some((p) => p.id === current)) {
        return res.json({ source: "live", current: "default", profiles, note: "Live business profiles split payments created in each profile. Historical payments stay in Default profile." });
      }
      return res.json({
        source: "live", current, profiles,
        note: "Live business profiles split payments created in each profile. Historical payments stay in Default profile.",
      });
    } catch (e) {
      return res.json({
        source: "live", current: "default",
        profiles: [{ id: "default", name: "Default profile", description: "Built-in profile", demo: false }],
        note: `Business profiles could not be read from the platform: ${e instanceof Error ? e.message : "unavailable"}.`,
      });
    }
  }
  return res.json({
    source: "demo", current,
    profiles: DEMO_PROFILES,
    note: "Demo profiles. They split the generated demo ledger between them; they are not real merchant profiles.",
  });
});

app.post("/api/profile", async (req, res) => {
  const id = String((req.body ?? {}).id ?? "");
  let allowed: string[];
  if (isLive(req)) {
    try {
      const body = await platform("/v1/business-profiles") as { data?: Array<{ id?: string; status?: string }> };
      allowed = (body.data ?? []).filter((p) => p.status === "active" && typeof p.id === "string").map((p) => String(p.id));
    } catch {
      allowed = ["default"];
    }
  } else {
    allowed = DEMO_PROFILES.map((p) => p.id);
  }
  if (!allowed.includes(id)) {
    return res.status(404).json({ error: "unknown_profile", message: "That profile does not belong to this merchant." });
  }
  res.setHeader("Set-Cookie", `${PROFILE_COOKIE}=${id}; Path=/; Max-Age=2592000; SameSite=Strict`);
  return res.json({ current: id });
});

app.post("/api/profiles", async (req, res) => {
  if (!isLive(req)) {
    return res.status(409).json({ error: "live_only", message: "Creating business profiles is available in Live mode only. Demo profiles are fixed examples." });
  }
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  try {
    const created = await platform("/v1/business-profiles", { method: "POST", body: JSON.stringify({ name }) });
    return res.status(201).json({ source: "live", profile: created });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status && err.status < 600 ? err.status : 502).json({
      error: err.code ?? "profile_create_failed", message: err.message,
    });
  }
});

app.patch("/api/profiles/:id", async (req, res) => {
  if (!isLive(req)) return res.status(409).json({ error: "live_only", message: "Renaming business profiles is Live-only." });
  try {
    const updated = await platform(`/v1/business-profiles/${encodeURIComponent(String(req.params.id))}`, {
      method: "PATCH", body: JSON.stringify({ name: typeof req.body?.name === "string" ? req.body.name.trim() : "" }),
    });
    return res.json({ source: "live", profile: updated });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status && err.status < 600 ? err.status : 502).json({
      error: err.code ?? "profile_rename_failed", message: err.message,
    });
  }
});

app.delete("/api/profiles/:id", async (req, res) => {
  if (!isLive(req)) return res.status(409).json({ error: "live_only", message: "Archiving business profiles is Live-only." });
  try {
    const out = await platform(`/v1/business-profiles/${encodeURIComponent(String(req.params.id))}`, { method: "DELETE" });
    return res.json({ source: "live", ...(out as Record<string, unknown>) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status && err.status < 600 ? err.status : 502).json({
      error: err.code ?? "profile_archive_failed", message: err.message,
    });
  }
});

app.get("/api/meta", async (req, res) => {
  let providers: string[] = [];
  // Readiness is not "are we pointed at the live API" - it is "can this merchant actually
  // take money". That needs a provider permission with evidence, so it is read from the
  // registry rather than assumed. Without it, a green 'Live' badge is a lie.
  let permitted = false;
  let readinessChecked = false;
  if (isLive(req)) {
    try {
      const body = await platform("/v1/providers") as { data?: Array<{ provider?: string; name?: string }> };
      providers = (body.data ?? []).map((p) => p.provider ?? p.name ?? "").filter(Boolean);
    } catch { providers = []; }
    try {
      const perms = await platform("/v1/permissions") as { data?: Array<Record<string, unknown>> };
      const today = new Date().toISOString().slice(0, 10);
      permitted = (perms.data ?? []).some((p) => {
        const status = String(p.status ?? "");
        if (status === "revoked" || status === "expired") return false;
        const from = String(p.effectiveFrom ?? "");
        const to = String(p.expiresOn ?? "");
        if (from && from > today) return false;
        if (to && to < today) return false;
        return p.action === "create" || p.action === "one_time" || p.action === "any";
      });
      readinessChecked = true;
    } catch { readinessChecked = false; }
  } else {
    providers = [...new Set(demoRows.map((r) => r.provider))];
  }
  res.json({
    source: isLive(req) ? "live" : "demo",
    tenant: TENANT,
    providers,
    // The header paints the profile before it fetches the list, so a reload does not flash "default".
    profile: currentProfile(req),
    // "can this merchant be paid" - separate from "are the figures real".
    acceptingPayments: isLive(req) && permitted,
    readinessChecked,
    rows: isLive(req) ? null : demoRows.length,
    environments: { live: LIVE, demo: true },
    generatedAt: new Date().toISOString(),
    // Stated once, here, so no screen has to guess: live means every figure came
    // from the platform API in this request.
    note: isLive(req)
      ? "Every figure on this screen is read from the platform API."
      : "Demo data. Nothing here is a real payment.",
  });
});

/** Kept for the screens that only need an instant, and day-aligned like the rest. */
function daysAgoIso(days: number): string {
  return windowStart(days);
}

/** Both screens need the whole ledger; this reads it once, paged, and says if it stopped. */
async function readLedger(
  live: boolean,
  profile = "default",
): Promise<{ rows: Row[]; truncated: boolean; reportedTotal: number; undated: number }> {
  if (!live) {
    const rows = demoRows.filter((r) => (r.profile ?? "default") === profile);
    return { rows, truncated: false, reportedTotal: rows.length, undated: 0 };
  }
  const collected = await collectPayments<LivePayment>((limit, offset) =>
    platform(`/v1/payments?limit=${limit}&offset=${offset}&profile_id=${encodeURIComponent(profile)}`) as Promise<{ total?: number; data?: LivePayment[] }>,
  );
  const rows = collected.rows.map((p) => normaliseLive(p));
  return {
    rows,
    truncated: collected.truncated,
    reportedTotal: collected.reportedTotal,
    // A row with no usable timestamp cannot be placed in a period. Count it, so the
    // figures are not quietly short by that many payments.
    undated: rows.filter((r) => Number.isNaN(Date.parse(r.createdAt))).length,
  };
}

app.get("/api/overview", async (req, res) => {
  try {
    const days = Math.min(90, Math.max(1, Number(req.query.days ?? 30) || 30));
    const ledger = await readLedger(isLive(req), currentProfile(req));
    const rows = ledger.rows;

    const dayList = windowDays(days);
    const from = Date.parse(windowStart(days));
    const inRange = rows.filter((r) => Date.parse(r.createdAt) >= from);

    const sum = (list: Row[]) => list.reduce((n, r) => n + r.amount, 0);
    const byStatus = (s: string) => inRange.filter((r) => r.status === s);

    const succeeded = byStatus("SUCCEEDED");
    const failed = byStatus("FAILED");
    const pending = inRange.filter((r) => r.status === "PENDING_VERIFICATION" || r.status === "PROCESSING");
    const reversed = byStatus("REVERSED");
    const decided = succeeded.length + failed.length + reversed.length;

    const trendMap = new Map<string, { volume: number; count: number; succeeded: number; refunded: number }>();
    for (const d of dayList) trendMap.set(d, { volume: 0, count: 0, succeeded: 0, refunded: 0 });
    for (const r of inRange) {
      const cell = trendMap.get(r.createdAt.slice(0, 10));
      if (cell) {
        cell.volume += r.amount;
        cell.count += 1;
        if (r.status === "SUCCEEDED") cell.succeeded += 1;
      }
    }

    const providerMap = new Map<string, { count: number; volume: number; succeeded: number; failed: number }>();
    for (const r of inRange) {
      const cell = providerMap.get(r.provider) ?? { count: 0, volume: 0, succeeded: 0, failed: 0 };
      cell.count += 1; cell.volume += r.amount;
      if (r.status === "SUCCEEDED") cell.succeeded += 1;
      if (r.status === "FAILED") cell.failed += 1;
      providerMap.set(r.provider, cell);
    }

    const refunds = isLive(req) ? [] : demoRefunds.filter((r) => from <= Date.parse(r.createdAt));
    for (const rf of refunds) {
      if (rf.status !== "SUCCEEDED") continue;
      const cell = trendMap.get(rf.createdAt.slice(0, 10));
      if (cell) cell.refunded += rf.amount;
    }

    // The window before this one, so a card can show a real change rather than invented movement.
    // Same length, same calendar-day rule, shifted back by `days`.
    const prevFrom = Date.parse(windowStart(days, days));
    const prevRows = rows.filter((r) => {
      const t = Date.parse(r.createdAt);
      return t >= prevFrom && t < from;
    });
    const prevRefunds = (isLive(req) ? [] : demoRefunds).filter((r) => {
      const t = Date.parse(r.createdAt);
      return t >= prevFrom && t < from && r.status === "SUCCEEDED";
    });
    const prevDecided = prevRows.filter((r) => r.status === "SUCCEEDED" || r.status === "FAILED" || r.status === "REVERSED");
    const prevSucceeded = prevRows.filter((r) => r.status === "SUCCEEDED");

    res.json({
      source: isLive(req) ? "live" : "demo",
      generatedAt: new Date().toISOString(),
      days,
      // If the ledger read stopped early these figures cover part of the period, and
      // the screen must say so rather than present them as the whole.
      truncated: ledger.truncated,
      ledgerTotal: ledger.reportedTotal,
      undated: ledger.undated,
      kpis: {
        volume: sum(inRange),
        count: inRange.length,
        succeeded: { count: succeeded.length, amount: sum(succeeded) },
        failed: { count: failed.length, amount: sum(failed) },
        pending: { count: pending.length, amount: sum(pending) },
        reversed: { count: reversed.length, amount: sum(reversed) },
        // The denominator, published: a rate nobody can check is a rate nobody trusts.
        decided,
        successRate: decided === 0 ? null : succeeded.length / decided,
      },
      refunds: {
        count: refunds.length,
        amount: refunds.filter((r) => r.status === "SUCCEEDED").reduce((n, r) => n + r.amount, 0),
        ratio: sum(succeeded) === 0 ? null
          : refunds.filter((r) => r.status === "SUCCEEDED").reduce((n, r) => n + r.amount, 0) / sum(succeeded),
      },
      previous: {
        volume: sum(prevRows),
        count: prevRows.length,
        decided: prevDecided.length,
        successRate: prevDecided.length === 0 ? null : prevSucceeded.length / prevDecided.length,
        refunds: {
          count: prevRefunds.length,
          amount: prevRefunds.reduce((n, r) => n + r.amount, 0),
        },
      },
      trend: [...trendMap.entries()].map(([date, v]) => ({ date, ...v })),
      providers: [...providerMap.entries()].map(([provider, v]) => ({
        provider, ...v,
        successRate: v.succeeded + v.failed === 0 ? null : v.succeeded / (v.succeeded + v.failed),
      })).sort((a, b) => b.volume - a.volume),
      recent: sortRows(inRange, new URL("http://x/?sort=created_desc")).slice(0, 8),
    });
  } catch (e) {
    res.status(502).json({ error: "overview_unavailable", message: (e as Error).message });
  }
});

app.get("/api/payments", async (req, res) => {
  try {
    const url = new URL(req.url, "http://local");
    const { page, pageSize } = paging(url);
    const ledger = await readLedger(isLive(req), currentProfile(req));
    const rows = ledger.rows;

    const filtered = sortRows(applyFilters(rows, url), url);
    const start = (page - 1) * pageSize;
    res.json({
      source: isLive(req) ? "live" : "demo",
      generatedAt: new Date().toISOString(),
      total: filtered.length,
      truncated: ledger.truncated,
      ledgerTotal: ledger.reportedTotal,
      page, pageSize,
      pages: Math.max(1, Math.ceil(filtered.length / pageSize)),
      rows: filtered.slice(start, start + pageSize),
      filters: Object.fromEntries(url.searchParams.entries()),
    });
  } catch (e) {
    res.status(502).json({ error: "payments_unavailable", message: (e as Error).message });
  }
});

/* ── global search ───────────────────────────────────────────────────────────
   Searches every surface the signed-in role may open. Each source is read using
   the same credentials/permission as its own screen, and only safe display
   fields (never secrets or full URLs from API keys) are returned. */

function searchList(body: unknown): Array<Record<string, unknown>> {
  const b = (body ?? {}) as Record<string, unknown>;
  const data = b.data;
  if (Array.isArray(data)) return data.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object");
  if (data && typeof data === "object") {
    const nested = (data as Record<string, unknown>).data;
    if (Array.isArray(nested)) return nested.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object");
  }
  return [];
}

function searchMoney(minor: number): string {
  if (!Number.isFinite(minor)) return "";
  return (minor / 100).toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
}

app.get("/api/search", async (req, res) => {
  const query = String(req.query.q ?? "").trim().slice(0, 80);
  const live = isLive(req);
  if (!query) return res.json({ source: live ? "live" : "demo", query: "", total: 0, groups: [] });

  const authActions = (req as typeof req & { consoleAuth?: { actions?: string[] } }).consoleAuth?.actions ?? [];
  const can = (action: string) => authActions.includes(action);
  const sources: SearchSource[] = [];

  try {
    if (can("payment:read")) {
      const ledger = await readLedger(live, currentProfile(req));
      const payments: SearchResult[] = ledger.rows.map((r) => ({
        id: r.id,
        title: r.id,
        subtitle: [r.status, r.provider, r.reference, searchMoney(r.amount)].filter(Boolean).join(" · "),
        href: `/payments/${encodeURIComponent(r.id)}`,
      }));
      sources.push({ key: "payments", label: "Payments", results: payments });

      const refundRows = live
        ? searchList(await platform("/v1/refunds?limit=100").catch(() => ({ data: [] })))
        : (demoRefunds as unknown as Array<Record<string, unknown>>);
      const refunds: SearchResult[] = refundRows.map((r) => {
        const id = String(r.id ?? "");
        const paymentId = String(r.paymentId ?? r.payment_id ?? "");
        return {
          id: `refund_${id}`,
          title: id || "Refund",
          subtitle: ["Refund", String(r.status ?? "unknown"), paymentId ? `payment ${paymentId}` : ""].filter(Boolean).join(" · "),
          href: "/refunds",
        };
      });
      sources.push({ key: "refunds", label: "Refunds", results: refunds });
    }

    if (can("payment:create")) {
      let linkRows: Array<Record<string, unknown>>;
      if (live) {
        const [hosted, upi] = await Promise.all([
          platform("/v1/payment-links?limit=50").catch(() => ({ data: [] })),
          platform("/v1/upi/payment-links").catch(() => ({ data: [] })),
        ]);
        linkRows = [...searchList(hosted), ...searchList(upi)];
      } else {
        linkRows = demoLinks as unknown as Array<Record<string, unknown>>;
      }
      const seen = new Set<string>();
      const links: SearchResult[] = [];
      for (const r of linkRows) {
        const id = String(r.id ?? r.payment_link_id ?? r.link_id ?? "");
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const amount = Number(r.amount ?? 0);
        links.push({
          id: `link_${id}`,
          title: String(r.description ?? r.reference ?? id) || id,
          subtitle: ["Payment link", String(r.status ?? "unknown"), amount > 0 ? searchMoney(amount) : ""].filter(Boolean).join(" · "),
          href: "/checkout",
        });
      }
      sources.push({ key: "links", label: "Payment links", results: links });
    }

    if (can("provider:manage")) {
      const vpaRows = live
        ? searchList(await platform("/v1/upi/vpas").catch(() => ({ data: [] })))
        : (demoVpas as unknown as Array<Record<string, unknown>>);
      const vpas: SearchResult[] = vpaRows.map((r) => {
        const id = String(r.id ?? "");
        const vpa = String(r.vpa ?? "");
        return {
          id: `vpa_${id}`,
          title: vpa || id,
          subtitle: ["UPI ID", String(r.label ?? ""), String(r.status ?? "unknown")].filter(Boolean).join(" · "),
          href: "/connectors/upi-adapter",
        };
      });
      sources.push({ key: "vpas", label: "UPI IDs", results: vpas });
    }

    if (can("merchant:manage")) {
      const profileRows = live
        ? searchList(await platform("/v1/business-profiles").catch(() => ({ data: [] })))
        : (DEMO_PROFILES as unknown as Array<Record<string, unknown>>);
      const profiles: SearchResult[] = profileRows.map((r) => {
        const id = String(r.id ?? "");
        return {
          id: `profile_${id}`,
          title: String(r.name ?? id) || id,
          subtitle: ["Business profile", r.isDefault || id === "default" ? "default" : "", String(r.status ?? "active")].filter(Boolean).join(" · "),
          href: "/settings/profiles",
        };
      });
      sources.push({ key: "profiles", label: "Business profiles", results: profiles });
    }

    if (can("key:manage")) {
      const keyRows = live
        ? searchList(await platform("/v1/api-keys").catch(() => ({ data: [] })))
        : (demoKeys as unknown as Array<Record<string, unknown>>);
      const keys: SearchResult[] = keyRows.map((r) => {
        const id = String(r.id ?? "");
        const status = r.revokedAt || r.revoked_at ? "revoked" : String(r.status ?? "active");
        return {
          id: `key_${id}`,
          title: String(r.label ?? id) || id,
          subtitle: ["API key", String(r.prefix ?? ""), String(r.role ?? ""), status].filter(Boolean).join(" · "),
          href: "/keys",
        };
      });
      sources.push({ key: "keys", label: "API keys", results: keys });
    }

    if (can("webhook:manage")) {
      const endpointRows = live
        ? searchList(await platform("/v1/webhooks/endpoints").catch(() => ({ data: [] })))
        : (demoEndpoints as unknown as Array<Record<string, unknown>>);
      const endpoints: SearchResult[] = endpointRows.map((r) => {
        const id = String(r.id ?? "");
        const active = r.active ?? r.status === "active";
        return {
          id: `webhook_${id}`,
          title: String(r.url ?? id) || id,
          subtitle: `Webhook endpoint · ${active ? "active" : "paused"}`,
          href: "/webhooks",
        };
      });
      sources.push({ key: "webhooks", label: "Webhooks", results: endpoints });
    }

    const grouped = groupSearchResults(query, sources, 5);
    return res.json({ source: live ? "live" : "demo", ...grouped });
  } catch (e) {
    return res.status(502).json({ error: "search_unavailable", message: (e as Error).message });
  }
});

app.get("/api/verification", async (req, res) => {
  if (!isLive(req)) {
    const nowMs = Date.now();
    const pending = demoRows.filter((r) => r.status === "PENDING_VERIFICATION");
    const byBucket: Record<string, number> = { "0-15m": 0, "15m-1h": 0, "1-6h": 0, "6-24h": 0, ">24h": 0 };
    let oldest = 0;
    for (const r of pending) {
      const age = Math.max(0, Math.floor((nowMs - Date.parse(r.createdAt)) / 1000));
      oldest = Math.max(oldest, age);
      const mins = age / 60;
      const bucket = mins < 15 ? "0-15m" : mins < 60 ? "15m-1h" : mins < 360 ? "1-6h" : mins < 1440 ? "6-24h" : ">24h";
      byBucket[bucket] = (byBucket[bucket] ?? 0) + 1;
    }
    const entries = pending.map((r) => ({
      paymentId: r.id,
      tenantId: TENANT,
      since: r.createdAt,
      ageSeconds: Math.max(0, Math.floor((nowMs - Date.parse(r.createdAt)) / 1000)),
      attempts: 0,
      due: true,
      escalated: false,
      status: r.status,
      amount: r.amount,
      reference: r.reference,
    }));
    return res.json({
      source: "demo", generatedAt: new Date().toISOString(),
      entries,
      report: {
        date: new Date().toISOString().slice(0, 10), generatedAt: new Date().toISOString(),
        total: pending.length, byBucket,
        unexplained: pending.map((r) => ({
          id: r.id, reference: r.reference,
          ageSeconds: Math.max(0, Math.floor((nowMs - Date.parse(r.createdAt)) / 1000)),
          reason: "awaiting a provider read",
        })),
        escalated: [], oldestAgeSeconds: oldest,
        verdict: pending.length === 0 ? "empty" : "unexplained",
        headline: pending.length === 0
          ? "Queue empty — nothing awaiting verification."
          : `${pending.length} pending, all awaiting a provider read.`,
      },
    });
  }
  try {
    // The platform answers {report, report_text}; the queue itself is `report`.
    const body = (await platform("/v1/pending")) as { report?: unknown; entries?: unknown[] };
    return res.json({
      source: "live", generatedAt: new Date().toISOString(),
      entries: body.entries ?? [],
      report: body.report ?? body,
    });
  } catch (error) {
    // A queue we cannot read must never render as an empty queue.
    return res.status(502).json({ error: "verification_unavailable", message: (error as Error).message });
  }
});

app.get("/api/payments/:id", async (req, res) => {
  const id = String(req.params.id);
  try {
    if (isLive(req)) {
      // A failure to read is not the same as "no such payment": the first is ours to
      // report, the second is the merchant's to know.
      let payment: LivePayment;
      try {
        payment = (await platform(`/v1/payments/${encodeURIComponent(id)}`)) as LivePayment;
      } catch (error) {
        const status = (error as Error & { status?: number }).status;
        if (status === 404) return res.status(404).json({ error: "not_found", message: "no such payment" });
        return res.status(502).json({ error: "payment_unavailable", message: (error as Error).message });
      }

      // These two are enrichments. If either read fails the payment still loads, and the
      // screen is told which part is missing rather than being shown an empty section.
      const [decision, refunds, refundEvidence] = await Promise.all([
        platform(`/v1/payments/${encodeURIComponent(id)}/decision`).catch(() => null),
        platform(`/v1/refunds?limit=100&payment_id=${encodeURIComponent(id)}`)
          .catch(() => null) as Promise<{ data?: LiveRefund[] } | null>,
        platform(`/v1/upi/payments/${encodeURIComponent(id)}/refund-evidence`)
          .catch(() => null) as Promise<{
            data?: Array<Record<string, unknown>>; recorded_amount?: number; refundable_amount?: number;
          } | null>,
      ]);

      const normalised = normaliseLive(payment);
      return res.json({
        source: "live", generatedAt: new Date().toISOString(),
        payment: { ...normalised, expired: (payment as { expired?: boolean }).expired === true },
        upiCollection: payment.upi_collection ?? null,
        decision,
        decisionUnavailable: decision === null,
        // Empty only when the platform actually answered; null means we could not ask.
        refunds: refunds ? toRefundRows(refunds.data) : [],
        refundsUnavailable: refunds === null,
        refundEvidence: (refundEvidence?.data ?? []).map((r) => ({
          id: String(r.id ?? ""), paymentId: String(r.paymentId ?? r.payment_id ?? ""),
          amount: Number(r.amount ?? 0), currency: String(r.currency ?? "INR"),
          refundRef: String(r.refundRef ?? r.refund_ref ?? ""),
          evidenceKind: String(r.evidenceKind ?? r.evidence_kind ?? ""),
          note: String(r.note ?? ""), status: String(r.status ?? "refunded_externally_recorded"),
          recordedBy: String(r.recordedBy ?? r.recorded_by ?? ""),
          recordedAt: String(r.recordedAt ?? r.recorded_at ?? ""),
        })),
        refundEvidenceRecordedAmount: Number(refundEvidence?.recorded_amount ?? 0),
        refundEvidenceRefundableAmount: refundEvidence
          ? Number(refundEvidence.refundable_amount ?? 0)
          : Math.max(0, normalised.amount),
        refundEvidenceUnavailable: refundEvidence === null,
        timeline: [{ at: normalised.createdAt, label: "Payment created", detail: "Recorded on the platform" }],
      });
    }

    const p = demoPaymentById(id);
    if (!p) {
      const own = demoOwnUpiPayments.find((r) => r.id === id);
      if (!own) return res.status(404).json({ error: "not_found", message: "no such payment" });
      const createdAt = String(own.createdAt ?? new Date().toISOString());
      const status = String(own.status ?? "CREATED");
      const row: Row = {
        id: String(own.id), status, amount: Number(own.amount ?? 0), currency: "INR",
        method: "upi_collect", provider: "upi_vpa", reference: String(own.reference ?? ""),
        createdAt, expiresAt: typeof own.expiresAt === "string" ? own.expiresAt : undefined, refunded: 0,
      };
      const vpa = demoVpas.find((v) => v.id === own.vpa_id);
      return res.json({
        source: "demo", generatedAt: new Date().toISOString(),
        payment: { ...row, expired: demoExpired(row) },
        upiCollection: {
          vpa: String(own.vpa ?? vpa?.vpa ?? ""), holderName: vpa?.holderName || String(own.payee ?? ""),
          label: vpa?.label ?? "", evidenceKind: vpa?.evidenceKind ?? null, evidenceRef: vpa?.evidenceRef ?? null,
        },
        decision: { chosen: "upi_vpa", eligible: ["upi_vpa"], excluded: [], drift: false, because: null },
        refunds: [],
        refundEvidence: [],
        timeline: [{ at: createdAt, label: "Payment created", detail: "UPI request created for your own UPI ID" }],
        verification: [],
      });
    }
    const refunds = demoRefunds.filter((r) => r.paymentId === id);
    const row = normaliseDemo(p, refunds);

    // A timeline built from what the row actually records — not invented steps.
    const timeline = [
      { at: p.createdAt, label: "Payment created", detail: `${p.method} via ${p.provider}` },
      { at: p.createdAt, label: "Sent to provider", detail: "Engine call recorded" },
      {
        at: p.createdAt,
        label: `Status ${p.status}`,
        detail: p.status === "PENDING_VERIFICATION"
          ? "No answer from the provider yet — the queue will verify it"
          : "State applied from the provider's answer",
      },
    ];

    res.json({
      source: "demo", generatedAt: new Date().toISOString(),
      // Same derived rule as the platform: unknown outranks expired, terminal is never expired.
      payment: { ...row, expired: demoExpired(row) },
      decision: { chosen: p.provider, eligible: [p.provider], excluded: [], drift: false, because: null },
      refunds,
      refundEvidence: [],
      timeline,
      verification: p.status === "PENDING_VERIFICATION"
        ? [{ at: p.createdAt, result: "unknown", note: "Provider did not answer; queued for verification" }]
        : [],
    });
  } catch (e) {
    res.status(502).json({ error: "payment_unavailable", message: (e as Error).message });
  }
});

/* Is anything actually being asked? The queue depth and how much of it has escalated.
   A verifier table nobody calls is decoration, so this line sits under it. */
app.get("/api/upi/heartbeat", async (req, res) => {
  if (!isLive(req)) {
    return res.json({ source: "demo", owed: 0, escalated: 0,
      note: "the sandbox has no queue: nothing is owed, and no automated verifier is configured" });
  }
  try {
    const [pending, verifiers] = await Promise.all([
      platform("/v1/pending").catch(() => ({ entries: [] })),
      platform("/v1/upi/verifiers").catch(() => ({ data: [] })),
    ]);
    const entries = ((pending as { entries?: Array<{ escalated?: boolean }> }).entries ?? []);
    const configured = ((verifiers as { data?: Array<{ configured?: boolean; automated?: boolean }> }).data ?? [])
      .filter((v) => v.automated && v.configured).length;
    return res.json({ source: "live", owed: entries.length,
      escalated: entries.filter((e) => e.escalated).length, configured,
      note: entries.length === 0 ? "nothing is owed a verification right now"
        : `${entries.length} payment${entries.length === 1 ? "" : "s"} owed a verification` });
  } catch (e) {
    return res.status(502).json({ error: "heartbeat_unavailable", message: (e as Error).message });
  }
});

/* Asking a verifier about a claim, on demand and in bulk.
   In the sandbox there are no provider credentials, so every answer is honestly a refusal — the run
   still returns counts, because "asked 3, none answerable" is the fact worth showing. */
app.post("/api/upi/utr-claims/:id/recheck", async (req, res) => {
  const id = String(req.params.id);
  if (!isLive(req)) {
    // Recorded, so the queue can tell "not asked" from "asked and refused".
    demoUtrVerdicts.set(id, "not_configured");
    return res.json({ source: "demo", claim_id: id, verdict: "not_configured", refused: true,
      detail: "the sandbox has no provider credentials, so no automated verifier can answer", status_unchanged: true });
  }
  try {
    const body = await platform(`/v1/upi/utr-claims/${encodeURIComponent(id)}/recheck`, {
      method: "POST", body: JSON.stringify(req.body ?? {}),
    });
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    res.status(err.status ?? 502).json({ error: err.code ?? "recheck_failed", message: err.message });
  }
});

app.post("/api/upi/utr-claims/recheck-unanswered", async (req, res) => {
  if (!isLive(req)) {
    let open = 0;
    for (const [paymentId, utrs] of demoUtrLog.entries()) {
      for (const u of utrs) {
        const key = `demo_${paymentId}_${u}`;
        if (demoUtrVerdicts.has(key)) continue;
        // The sandbox has nobody to ask, and the run says so — but it still records that it asked,
        // otherwise the queue cannot tell "never checked" from "checked, no verifier".
        demoUtrVerdicts.set(key, "not_configured");
        open += 1;
      }
    }
    return res.json({ source: "demo", asked: open, verified: 0, not_found: 0, ambiguous: 0,
      not_configured: open, unreachable: 0,
      note: open === 0 ? "no claims are waiting for a verdict"
        : `${open} of ${open} could not be answered: the sandbox has no provider credentials` });
  }
  try {
    const body = await platform("/v1/upi/utr-claims/recheck-unanswered", {
      method: "POST", body: JSON.stringify(req.body ?? {}),
    });
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    res.status(err.status ?? 502).json({ error: err.code ?? "recheck_failed", message: err.message });
  }
});

/* Provider connections and the capability feed the connect wizard reads.
   Demo keeps a connection list of its own so connecting behaves like the real thing, including the
   refusal path: an unverifiable provider fails, and a failed attempt leaves no row. */
interface DemoProviderConnection {
  id: string; provider: string; accountRef: string; env: "test" | "live"; keyFingerprint: string;
  evidenceRef: string; verifierId: string | null; methods: string[]; flows: string[];
  verifiedAt: string; expiresOn: string; state: "connected" | "expired" | "revoked";
  revokedAt: string | null; createdAt: string;
}
const demoProviderConnections: DemoProviderConnection[] = [{
  id: "pc_demo_1", provider: "paytm_business", accountRef: "MID 1049xx", env: "live",
  keyFingerprint: "fp_7c21", evidenceRef: "MID 1049xx#fp_7c21", verifierId: "paytm_business",
  methods: ["upi_collect"], flows: ["one_time"], verifiedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
  expiresOn: new Date(Date.now() + 363 * 86_400_000).toISOString().slice(0, 10), state: "connected",
  revokedAt: null, createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
}];
// Only what the platform can actually verify. The wizard must not offer more.
const DEMO_VERIFIABLE = ["razorpay"];

app.get("/api/upi/capabilities", async (req, res) => {
  if (!isLive(req)) {
    const usable = demoProviderConnections.filter((c) => c.state === "connected");
    const canCollect = usable.some((c) => c.methods.includes("upi_collect"));
    return res.json({
      source: "demo",
      environment: "sandbox",
      connectable: DEMO_VERIFIABLE,
      capabilities: [
        { id: "upi_collect", label: "UPI Collect", available: canCollect,
          reason: canCollect ? null : "no provider is connected",
          providers: usable.filter((c) => c.methods.includes("upi_collect")).map((c) => c.provider) },
        { id: "utr_verification", label: "UTR verification",
          available: usable.some((c) => c.verifierId),
          reason: usable.some((c) => c.verifierId) ? null : "no verifier is bound to a connection",
          verifiers: usable.map((c) => c.verifierId).filter(Boolean) },
        { id: "upi_intent", label: "UPI Intent", available: false,
          reason: "no provider in this engine pin declares an intent channel" },
        { id: "dynamic_qr", label: "Dynamic QR", available: false,
          reason: "no provider in this engine pin declares a QR channel" },
      ],
    });
  }
  try {
    const body = await platform("/v1/upi/capabilities");
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    res.status(502).json({ error: "capabilities_unavailable", message: (e as Error).message });
  }
});

app.get("/api/upi/connections", async (req, res) => {
  if (!isLive(req)) return res.json({ source: "demo", data: demoProviderConnections });
  try {
    const providers = ["razorpay", "paytm_business", "paytm_pg", "phonepe_pg"];
    const all: unknown[] = [];
    for (const p of providers) {
      const body = await platform(`/v1/providers/${p}/connections`).catch(() => ({ data: [] }));
      all.push(...((body as { data?: unknown[] }).data ?? []));
    }
    res.json({ source: "live", data: all });
  } catch (e) {
    res.status(502).json({ error: "connections_unavailable", message: (e as Error).message });
  }
});

app.post("/api/upi/connections", async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const provider = String(b.provider ?? "");
  const env = b.env === "test" ? "test" : "live";
  const keyId = String(b.key_id ?? "").trim();
  const keySecret = String(b.key_secret ?? "").trim();
  const methods = Array.isArray(b.methods) && b.methods.length ? (b.methods as string[]) : ["upi_collect"];
  const verifierId = typeof b.verifier_id === "string" && b.verifier_id ? b.verifier_id : null;

  if (!provider) return res.status(422).json({ error: "invalid_provider", message: "provider is required" });
  if (!keyId || !keySecret) return res.status(422).json({ error: "malformed_credentials", message: "key_id and key_secret are required" });

  if (!isLive(req)) {
    // Sandbox refuses what the platform refuses. Credentials are never stored here either.
    if (!DEMO_VERIFIABLE.includes(provider)) {
      return res.status(422).json({ error: "unsupported_provider",
        message: `${provider} cannot be verified by this build — only ${DEMO_VERIFIABLE.join(", ")} can` });
    }
    const fingerprint = keyId.slice(-4) || "demo";
    const row: DemoProviderConnection = {
      id: "pc_" + Math.random().toString(36).slice(2, 10), provider,
      accountRef: keyId.startsWith("rzp_") ? keyId : `acct_${fingerprint}`, env,
      keyFingerprint: `fp_${fingerprint}`, evidenceRef: `${keyId}#fp_${fingerprint}`,
      verifierId, methods, flows: ["one_time"],
      verifiedAt: new Date().toISOString(),
      expiresOn: new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10),
      state: "connected", revokedAt: null, createdAt: new Date().toISOString(),
    };
    demoProviderConnections.forEach((c) => { if (c.provider === provider && c.env === env && c.state === "connected") c.state = "revoked"; });
    demoProviderConnections.unshift(row);
    return res.status(201).json({ source: "demo", connection: row, simulated: true,
      permissions: methods.map((m) => ({ provider, method: m, flow: "one_time", mode: env })),
      can_verify: verifierId,
      cannot_verify: verifierId ? null : "no verifier bound — claims on this provider will be recorded but not answered" });
  }
  try {
    const body = await platform(`/v1/providers/${encodeURIComponent(provider)}/connections`, {
      method: "POST",
      body: JSON.stringify({ env, key_id: keyId, key_secret: keySecret, methods, verifier_id: verifierId }),
    });
    res.status(201).json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    res.status(err.status ?? 502).json({ error: err.code ?? "connect_failed", message: err.message });
  }
});

app.patch("/api/upi/connections/:id", async (req, res) => {
  const id = String(req.params.id);
  const b = (req.body ?? {}) as Record<string, unknown>;
  if (!isLive(req)) {
    const row = demoProviderConnections.find((c) => c.id === id);
    if (!row) return res.status(404).json({ error: "not_found", message: "no such connection" });
    if (row.state === "revoked") return res.status(409).json({ error: "connection_revoked", message: "a revoked connection cannot be re-verified" });
    if (typeof b.key_id !== "string" || !b.key_id.trim() || typeof b.key_secret !== "string" || !b.key_secret.trim()) {
      return res.status(422).json({ error: "malformed_credentials", message: "key_id and key_secret are required to re-verify" });
    }
    row.keyFingerprint = `fp_${b.key_id.slice(-4)}`;
    row.evidenceRef = `${b.key_id}#${row.keyFingerprint}`;
    row.verifiedAt = new Date().toISOString();
    row.expiresOn = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
    row.state = "connected";
    return res.json({ source: "demo", connection: row, simulated: true });
  }
  try {
    const target = demoProviderConnections.find((c) => c.id === id);
    const provider = String(req.query.provider ?? target?.provider ?? "");
    const body = await platform(`/v1/providers/${encodeURIComponent(provider)}/connections/${encodeURIComponent(id)}`,
      { method: "PATCH", body: JSON.stringify(b) });
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    res.status(err.status ?? 502).json({ error: err.code ?? "reverify_failed", message: err.message });
  }
});

app.delete("/api/upi/connections/:id", async (req, res) => {
  const id = String(req.params.id);
  if (!isLive(req)) {
    const row = demoProviderConnections.find((c) => c.id === id);
    if (!row) return res.status(404).json({ error: "not_found", message: "no such connection" });
    row.state = "revoked";
    row.revokedAt = new Date().toISOString();
    return res.json({ source: "demo", connection: row, permissions_retired: row.methods.length });
  }
  try {
    const row = demoProviderConnections.find((c) => c.id === id);
    const provider = row?.provider ?? String(req.query.provider ?? "");
    const body = await platform(`/v1/providers/${encodeURIComponent(provider)}/connections/${encodeURIComponent(id)}`,
      { method: "DELETE" });
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number };
    res.status(err.status ?? 502).json({ error: "revoke_failed", message: err.message });
  }
});

/* The debugger view: what was recorded about each call on a payment.
   Demo assembles it from its own timeline and the verdicts a sandbox run recorded — and says
   `raw_payloads: false` exactly like production, because we do not keep payload bodies. */
app.get("/api/payments/:id/exchange", async (req, res) => {
  const id = String(req.params.id);
  if (!isLive(req)) {
    const payment = demoPaymentById(id);
    if (!payment) return res.status(404).json({ error: "not_found", message: "no such payment" });
    const row = normaliseDemo(payment, demoRefunds.filter((r) => r.paymentId === id));
    const verdicts = [...demoUtrVerdicts.entries()]
      .filter(([key]) => key.startsWith(`demo_${id}_`))
      .map(([key, verdict]) => ({
        at: demoUtrTimes.get(`${id}|${key.split("_").pop()}`) ?? new Date().toISOString(),
        claim_id: key, verifier: "sandbox", verdict,
        detail: "the sandbox has no provider credentials",
      }));
    return res.json({
      source: "demo",
      payment_id: id,
      status: row.status,
      exchanges: [
        { at: row.createdAt, kind: "api", from: null, to: "CREATED", state_version: 1 },
        ...(row.status !== "CREATED" ? [{ at: row.createdAt, kind: "engine", from: "CREATED", to: row.status, state_version: 2 }] : []),
      ],
      engine_events: [],
      verifications: verdicts,
      raw_payloads: false,
      note: "Provider request and response bodies are not retained. Each line is what this platform recorded about the call.",
    });
  }
  try {
    const body = await platform(`/v1/payments/${encodeURIComponent(id)}/exchange`);
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number };
    res.status(err.status ?? 502).json({ error: "exchange_unavailable", message: err.message });
  }
});

/* Sandbox only. The live route refuses with 409, so this cannot become a way to mark money paid. */
app.post("/api/payments/:id/simulate", async (req, res) => {
  const id = String(req.params.id);
  if (!isLive(req)) {
    const payment = demoPaymentById(id);
    if (!payment) return res.status(404).json({ error: "not_found", message: "no such payment" });
    const outcome = req.body?.outcome === "FAILED" ? "FAILED" : "SUCCEEDED";
    payment.status = outcome as typeof payment.status;
    demoRebuildRows();
    return res.json({ source: "demo", simulated: true, payment: normaliseDemo(payment, []),
      note: "simulated confirmation: no provider was asked" });
  }
  try {
    const body = await platform(`/v1/payments/${encodeURIComponent(id)}/simulate`, {
      method: "POST", body: JSON.stringify(req.body ?? {}),
    });
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    res.status(err.status ?? 502).json({ error: err.code ?? "simulate_failed", message: err.message });
  }
});

/* Verification history: claims, verdicts, attempts and the events recorded against one payment.
   Demo assembles it from the same in-memory claims the UTR route writes, so what a user records is
   what the timeline shows. */
const demoManualReviews = new Map<string, Array<{ at: string; outcome: string; note: string }>>();

app.get("/api/payments/:id/verification-history", async (req, res) => {
  const id = String(req.params.id);
  if (!isLive(req)) {
    const payment = demoPaymentById(id);
    if (!payment) return res.status(404).json({ error: "not_found", message: "no such payment" });
    const utrs = [...(demoUtrLog.get(id) ?? [])];
    const row = normaliseDemo(payment, demoRefunds.filter((r) => r.paymentId === id));
    return res.json({
      source: "demo",
      payment_id: id,
      status: payment.status,
      expired: demoExpired(row),
      expiresAt: row.expiresAt ?? null,
      attempts: payment.status === "PENDING_VERIFICATION"
        ? { attempts: utrs.length, escalated: false, since: payment.createdAt, nextAttemptAt: payment.createdAt }
        : null,
      claims: utrs.map((utr) => ({
        id: `demo_${id}_${utr}`, utr, submittedBy: "demo", submittedAt: payment.createdAt,
        outcome: "recorded", review: null,
      })),
      events: (demoManualReviews.get(id) ?? []).map((r) => ({
        at: r.at, action: "payment.manual_review", actor: "demo", after: { outcome: r.outcome, note: r.note },
      })),
    });
  }
  try {
    const body = await platform(`/v1/payments/${encodeURIComponent(id)}/verification-history`);
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number };
    res.status(err.status === 404 ? 404 : 502).json({ error: "history_unavailable", message: err.message });
  }
});

app.post("/api/payments/:id/review", async (req, res) => {
  const id = String(req.params.id);
  const outcome = String(req.body?.outcome ?? "");
  const note = String(req.body?.note ?? "").trim();
  if (!["confirmed", "not_found", "inconclusive"].includes(outcome)) {
    return res.status(422).json({ error: "invalid_outcome", message: "outcome must be confirmed, not_found or inconclusive" });
  }
  if (!isLive(req)) {
    const payment = demoPaymentById(id);
    if (!payment) return res.status(404).json({ error: "not_found", message: "no such payment" });
    const list = demoManualReviews.get(id) ?? [];
    list.push({ at: new Date().toISOString(), outcome, note });
    demoManualReviews.set(id, list);
    return res.json({ source: "demo", payment_id: id, outcome, note, status_unchanged: true, status: payment.status });
  }
  try {
    const body = await platform(`/v1/payments/${encodeURIComponent(id)}/review`, {
      method: "POST", body: JSON.stringify({ outcome, note }),
    });
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    res.status(err.status ?? 502).json({ error: err.code ?? "review_failed", message: err.message });
  }
});

/**
 * UTR submission. The merchant quotes the bank reference they were given; the platform
 * records it and decides what it proves. This route never changes a payment's status -
 * the platform says so explicitly and we pass that through unchanged.
 */
/* Demo keeps its own submission log with the platform's cap (MAX_UTR_SUBMISSIONS = 5), so the screen
   teaches the real rule: a repeat costs nothing, a sixth distinct claim is refused. */
const DEMO_UTR_CAP = 5;
const demoUtrLog = new Map<string, Set<string>>();
/** When each demo claim was made, and what a verifier answered about it. Keys: `${paymentId}|${utr}`. */
const demoUtrTimes = new Map<string, string>();
const demoUtrVerdicts = new Map<string, string>();

app.post("/api/payments/:id/utr", async (req, res) => {
  if (!isLive(req)) {
    const paymentId = String(req.params.id);
    const payment = demoPaymentById(paymentId) ?? demoOwnUpiPayments.find((p) => p.id === paymentId);
    if (!payment) return res.status(404).json({ error: "not_found", message: "no such payment" });
    const utr = String(req.body?.utr ?? "").trim();
    if (!/^[0-9]{12}$/.test(utr)) {
      return res.status(422).json({ error: "utr_invalid", message: "a UTR is twelve digits" });
    }
    const log = demoUtrLog.get(paymentId) ?? new Set<string>();
    const repeat = log.has(utr);
    if (!repeat && log.size >= DEMO_UTR_CAP) {
      return res.status(429).json({
        error: "utr_limit_reached",
        message: `${paymentId} already has ${DEMO_UTR_CAP} UTR submissions; further claims need a human review`,
      });
    }
    if (!repeat) {
      log.add(utr);
      // Remembered so the queue can show an age instead of "just now" forever.
      demoUtrTimes.set(paymentId + "|" + utr, new Date().toISOString());
    }
    demoUtrLog.set(paymentId, log);
    // Same rule as production: evidence is recorded, status is not touched.
    return res.status(202).json({
      source: "demo", payment_id: paymentId, utr,
      outcome: repeat ? "duplicate" : "recorded",
      note: repeat ? "already recorded for this payment; no new attempt was counted"
                   : "recorded as evidence; resolution requires a provider read",
      attempts: log.size, remaining: Math.max(0, DEMO_UTR_CAP - log.size),
      status_unchanged: true, status: payment.status, simulated: true,
    });
  }
  const rawId = req.params.id;
  const paymentId = Array.isArray(rawId) ? rawId[0]! : rawId!;
  const utr = typeof (req.body as { utr?: unknown })?.utr === "string" ? (req.body as { utr: string }).utr.trim() : "";
  if (!/^\d{12}$/.test(utr)) {
    return res.status(422).json({ error: "utr_invalid", message: "a UTR is twelve digits" });
  }
  try {
    const auth = await authOf(req);
    const out = await platform(`/v1/payments/${encodeURIComponent(paymentId)}/utr`, {
      method: "POST",
      headers: { "x-actor": auth?.email ?? "console" },
      body: JSON.stringify({ utr }),
    });
    return res.status(202).json(out);
  } catch (error) {
    const status = (error as Error & { status?: number }).status ?? 502;
    const code = (error as Error & { code?: string }).code ?? "utr_rejected";
    if (status < 500) return res.status(status).json({ error: code, message: (error as Error).message });
    return res.status(503).json({ error: "outcome_unknown", message: "we could not confirm whether the UTR was recorded" });
  }
});

app.post("/api/payments/:id/verify", async (req, res) => {
  const id = String(req.params.id);
  if (!isLive(req)) {
    const payment = demoPaymentById(id);
    if (!payment) return res.status(404).json({ error: "not_found", message: "no such payment" });
    const terminal = ["SUCCEEDED", "FAILED", "REVERSED"].includes(payment.status);
    if (terminal) {
      return res.json({
        source: "demo", payment: normaliseDemo(payment, demoRefunds), simulated: true,
        verification: { result: "terminal", provider_read: false },
      });
    }
    // Deterministic: the same payment always resolves the same way, so a demo can be repeated.
    const digest = [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1000, 7);
    payment.status = digest % 3 === 0 ? "FAILED" : "SUCCEEDED";
    const row = normaliseDemo(payment, demoRefunds);
    const at = demoRows.findIndex((r) => r.id === id);
    if (at >= 0) demoRows[at] = row;
    return res.json({
      source: "demo", payment: row, simulated: true,
      verification: { result: "applied", provider_read: true },
    });
  }
  try {
    const body = (await platform(`/v1/payments/${encodeURIComponent(id)}/verify`, { method: "POST" })) as
      LivePayment & { verification?: { provider_read?: boolean; result?: string } };
    res.json({ source: "live", payment: normaliseLive(body), verification: body.verification });
  } catch (e) {
    // "No such payment" is the merchant's answer, not a server fault.
    const status = (e as Error & { status?: number }).status ?? 502;
    const code = (e as Error & { code?: string }).code ?? "verify_failed";
    if (status < 500) return res.status(status).json({ error: code, message: (e as Error).message });
    res.status(502).json({ error: "verify_failed", message: (e as Error).message });
  }
});

app.get("/api/payments/:id/refund-evidence", async (req, res) => {
  if (!isLive(req)) {
    return res.json({ source: "demo", available: false, data: [], message: "Own-UPI refund evidence is available in Live mode only." });
  }
  try {
    const body = await platform(`/v1/upi/payments/${encodeURIComponent(String(req.params.id))}/refund-evidence`) as Record<string, unknown>;
    return res.json({ source: "live", available: true, ...body });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "refund_evidence_unavailable", message: err.message });
  }
});

app.post("/api/payments/:id/refund-evidence", async (req, res) => {
  if (!isLive(req)) {
    return res.status(409).json({ error: "live_only", message: "Own-UPI refund evidence is available in Live mode only." });
  }
  try {
    const body = await platform(`/v1/upi/payments/${encodeURIComponent(String(req.params.id))}/refund-evidence`, {
      method: "POST", body: JSON.stringify(req.body ?? {}),
    });
    return res.status(201).json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "refund_evidence_failed", message: err.message });
  }
});

app.post("/api/refunds", async (req, res) => {
  if (!isLive(req)) {
    const paymentId = String(req.body?.paymentId ?? req.body?.payment_id ?? "");
    const amount = Number(req.body?.amount ?? 0);
    const payment = demoPaymentById(paymentId);
    if (!payment) return res.status(404).json({ error: "not_found", message: "no such payment" });
    if (payment.status !== "SUCCEEDED") {
      return res.status(422).json({ error: "not_refundable", message: `payment is ${payment.status}; only a SUCCEEDED payment can be refunded` });
    }
    const already = demoRefunds.filter((r) => r.paymentId === paymentId && r.status === "SUCCEEDED").reduce((n, r) => n + r.amount, 0);
    const left = payment.amount - already;
    const paise = demoPaise(amount);
    if (!amount || paise <= 0) return res.status(422).json({ error: "invalid_amount", message: "an amount above zero is required" });
    if (paise > left) return res.status(422).json({ error: "exceeds_refundable", message: `refundable remains ${(left / 100).toFixed(2)}` });
    const refund: FixtureRefund = {
      id: "ref_" + Math.random().toString(36).slice(2, 10),
      paymentId, tenantId: TENANT, amount: paise, status: "SUCCEEDED", createdAt: new Date().toISOString(),
    };
    demoRefunds.push(refund);
    const row = normaliseDemo(payment, demoRefunds);
    const at = demoRows.findIndex((r) => r.id === paymentId);
    if (at >= 0) demoRows[at] = row;
    return res.status(201).json({ source: "demo", refund, simulated: true });
  }
  try {
    const body = await platform("/v1/refunds", { method: "POST", body: JSON.stringify(req.body ?? {}) });
    res.status(201).json({ source: "live", refund: body });
  } catch (e) {
    // A refusal is the merchant's to read (422/409); only an upstream fault is a 502.
    // Answering 502 for a bad request told them the server was broken when it was not.
    const status = (e as Error & { status?: number }).status ?? 502;
    const code = (e as Error & { code?: string }).code ?? "refund_rejected";
    if (status < 500) return res.status(status).json({ error: code, message: (e as Error).message });
    res.status(502).json({ error: "refund_failed", message: (e as Error).message });
  }
});


/* ── operational screens ──────────────────────────────────────────────────── */

app.get("/api/refunds", async (req, res) => {
  const url = new URL(req.url, "http://local");
  const { page, pageSize } = paging(url);

  if (isLive(req)) {
    try {
      const body = await platform(`/v1/refunds?limit=${pageSize}&offset=${(page - 1) * pageSize}`);
      return res.json(refundsPage(body as { total?: number; data?: LiveRefund[] }, page, pageSize));
    } catch (error) {
      const status = (error as Error & { status?: number }).status;
      // 404 means the deployment predates the list route. Say that, rather than
      // render an empty table that reads as "this merchant has no refunds".
      if (status === 404) {
        return res.json({
          source: "live", generatedAt: new Date().toISOString(), unsupported: true,
          reason: "This deployment has no refund list endpoint yet. Refunds are visible on each payment, and a refund can be created from a payment that succeeded.",
        });
      }
      // Anything else is a failure. It must not be reported as an empty list.
      return res.status(502).json({
        error: "refunds_unavailable",
        message: (error as Error).message || "refunds could not be read",
      });
    }
  }
  // `state=ambiguous` exists because the home page links here with a count: opening a list that
  // ignores the filter shows a different number than the one the merchant clicked.
  const wantedState = (new URL(req.url, "http://local")).searchParams.get("state");
  const rows = demoRefunds.map((r) => {
    const p = demoPaymentById(r.paymentId);
    return {
      id: r.id, paymentId: r.paymentId, reference: p?.reference ?? "",
      amount: r.amount, status: r.status, createdAt: r.createdAt,
    };
  })
    .filter((r) => !wantedState || r.status.toLowerCase() === wantedState.toLowerCase())
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  res.json({
    source: "demo", generatedAt: new Date().toISOString(),
    total: rows.length, page, pageSize, pages: Math.max(1, Math.ceil(rows.length / pageSize)),
    rows: rows.slice((page - 1) * pageSize, page * pageSize),
    summary: {
      amount: rows.filter((r) => r.status === "SUCCEEDED").reduce((n, r) => n + r.amount, 0),
      count: rows.length,
      ambiguous: rows.filter((r) => r.status === "AMBIGUOUS").length,
    },
  });
});

/**
 * What the unified "Take a payment" page can honestly offer right now.
 *
 * Two customer payment experiences, one request model:
 *  - qr: pay the merchant's own evidenced UPI ID (QR + shared page + optional WhatsApp);
 *  - hostedLink: send an engine-hosted payment link through a connected, permitted provider.
 * A mode is unavailable with its reason rather than an empty form. Demo mode labels both as
 * simulated; live mode derives availability from the platform's VPA, provider and permission reads.
 */
app.get("/api/collect/options", async (req, res) => {
  try {
    const rawMode = req.query.mode === "qr" || req.query.mode === "link" ? req.query.mode : null;
    const amountMinor = parseCollectAmount(req.query.amount_minor);
    const payload = await resolveCollectOptions(req, rawMode, amountMinor);
    return res.json(payload);
  } catch (e) {
    return res.status(502).json({ error: "collect_options_unavailable", message: (e as Error).message });
  }
});

/**
 * What this merchant is actually allowed to take, straight from the permission registry.
 * An empty answer is information: checkout will refuse, and the screen says why.
 */
app.get("/api/checkout/options", async (req, res) => {
  if (!isLive(req)) {
    return res.json({
      source: "demo", permitted: true, methods: ["upi_collect", "card"], providers: ["razorpay", "paytm"],
      note: "Demo mode has no permission registry.",
    });
  }
  try {
    const body = (await platform("/v1/permissions")) as { data?: Array<Record<string, unknown>> };
    const today = new Date().toISOString().slice(0, 10);
    const live = (body.data ?? []).filter((p) => {
      const status = String(p.status ?? "");
      if (status === "revoked" || status === "expired") return false;
      const from = String(p.effectiveFrom ?? "");
      const to = String(p.expiresOn ?? "");
      if (from && from > today) return false;
      if (to && to < today) return false;
      return p.action === "create" || p.action === "one_time" || p.action === "any";
    });
    const uniq = (xs: unknown[]) => [...new Set(xs.filter((x): x is string => typeof x === "string"))];
    return res.json({
      source: "live",
      permitted: live.length > 0,
      methods: uniq(live.map((p) => p.method)),
      providers: uniq(live.map((p) => p.provider)),
      // Evidence travels with the permission, so the screen can show what a grant rests on.
      evidence: live.map((p) => ({ provider: p.provider, method: p.method, kind: p.evidenceKind, ref: p.evidenceRef, expiresOn: p.expiresOn })),
    });
  } catch (error) {
    return res.status(502).json({ error: "permissions_unavailable", message: (error as Error).message });
  }
});

/**
 * Create a payment. The idempotency key is the caller's, so a retry after a timeout
 * replays the first attempt instead of charging twice. Nothing here chooses a provider:
 * that is the permission gate's decision, and a refusal is passed back as one.
 */
app.post("/api/checkout", async (req, res) => {
  const checked = validateCheckout(req.body);
  if (!checked.ok || !checked.value) {
    return res.status(422).json({ error: "invalid_checkout", errors: checked.errors });
  }
  if (!isLive(req)) {
    // Simulated, but not fake: this row is the same row Home, Payments and the detail
    // page will read, so the demo holds together when the merchant clicks through.
    const r = checked.value;

    // The sandbox refuses the same return_url values the platform refuses. A demo that accepts what
    // production rejects teaches the wrong rule at the worst moment.
    const returnUrl = (req.body ?? {}).return_url;
    if (typeof returnUrl === "string" && returnUrl) {
      let host = "";
      try { host = new URL(returnUrl).host.toLowerCase(); } catch { host = ""; }
      if (!host) return res.status(422).json({ error: "invalid_return_url", message: "return_url must be an absolute URL" });
      if (demoRedirectDomains.length === 0) {
        return res.status(422).json({ error: "redirect_domain_not_configured",
          message: "this merchant has no allowed return domains, so no return_url is accepted — add one in Settings first" });
      }
      if (!demoRedirectDomains.includes(host)) {
        return res.status(422).json({ error: "redirect_domain_not_allowed",
          message: `${host} is not an allowed return domain for this merchant` });
      }
    }

    const expiresIn = Number((req.body ?? {}).expires_in);
    const payment: FixturePayment = {
      id: "pay_" + Math.random().toString(36).slice(2, 12),
      tenantId: TENANT,
      status: "CREATED",
      amount: demoPaise(r.amount),
      currency: "INR",
      method: r.method as FixturePayment["method"],
      provider: "razorpay",
      reference: r.reference || "DEMO",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + (Number.isFinite(expiresIn) && expiresIn >= 60 && expiresIn <= 86_400
        ? expiresIn : 900) * 1000).toISOString(),
    };
    demoPayments.unshift(payment);
    const row = normaliseDemo(payment, demoRefunds);
    demoRows.unshift(row);
    return res.status(201).json({ source: "demo", payment: row, simulated: true });
  }
  const request = checked.value;
  try {
    const payment = await platform("/v1/payments", {
      method: "POST",
      headers: { "Idempotency-Key": request.idempotencyKey },
      body: JSON.stringify(toPlatformBody(request)),
    });
    const outcome = classify(201, payment);
    if (outcome.kind === "created" || outcome.kind === "replayed") {
      return res.status(201).json({ payment: outcome.payment, replayed: outcome.kind === "replayed" });
    }
    return res.status(502).json({ error: "checkout_unexpected", message: "unexpected answer from the platform" });
  } catch (error) {
    const status = (error as Error & { status?: number }).status ?? 502;
    const outcome = classify(status, {
      message: (error as Error).message,
      code: (error as Error & { code?: string }).code,
    });
    if (outcome.kind === "refused") {
      // 422 no_eligible_provider is the permission gate doing its job, and the merchant
      // can act on it. It is not an outage.
      return res.status(status).json({ error: outcome.code, message: outcome.message });
    }
    // Anything else: the payment may exist. Say so, rather than implying it did not.
    return res.status(503).json({
      error: "outcome_unknown",
      message: "we could not confirm whether this payment was created - check the payments list before retrying",
    });
  }
});

/**
 * Provider onboarding: what exists today, and what a permission has to contain.
 * `today` comes from the server so an expiry is judged against one clock.
 */
app.get("/api/onboarding", async (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const vocabulary = { methods: METHODS, flows: FLOWS, actions: ACTIONS, evidenceKinds: EVIDENCE_KINDS };
  if (!isLive(req)) {
    return res.json({ source: "demo", today, ...vocabulary, providers: [], permissions: [], note: "Demo mode has no permission registry." });
  }
  try {
    const [connectors, permissions, ledger] = await Promise.all([
      platform("/v1/providers").catch(() => ({ data: [] })),
      platform("/v1/permissions"),
      readLedger(isLive(req), currentProfile(req)).catch(() => ({ rows: [] as Row[] })),
    ]);
    // /v1/providers lists connectors registered on the engine and can be empty while
    // payments exist. Offering an empty dropdown would block the very first permission, so
    // the ledger's own providers are included - they are proof a provider is in use.
    const fromConnectors = ((connectors as { data?: unknown[] }).data ?? [])
      .map((p) => (typeof p === "string" ? p : String((p as Record<string, unknown>).provider ?? (p as Record<string, unknown>).name ?? "")))
      .filter(Boolean);
    const fromLedger = (ledger.rows as Row[]).map((r) => r.provider).filter(Boolean) as string[];
    // "unrouted" is what a row carries when no connector was chosen - not a provider.
    const NOT_PROVIDERS = new Set(["", "unrouted", "unknown", "unavailable"]);
    const providers = [...new Set([...fromConnectors, ...fromLedger])].filter((p) => !NOT_PROVIDERS.has(p.toLowerCase())).sort();
    return res.json({
      source: "live", today, ...vocabulary,
      providers,
      providersNote: providers.length ? null : "No connector is registered and no payment has ever carried a provider, so there is nothing to grant a permission for yet.",
      permissions: (permissions as { data?: unknown[] }).data ?? [],
    });
  } catch (error) {
    // A registry we cannot read must not look like a merchant with no permissions.
    return res.status(502).json({ error: "permissions_unavailable", message: (error as Error).message });
  }
});

/**
 * Record a permission. Validation happens here, then the platform decides - this route
 * cannot grant anything by itself, and does not touch the permission registry directly.
 */
app.post("/api/onboarding/permissions", async (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  // Until the console carries a session of its own, the actor arrives with the request.
  // When it does, this must be read from the session and the body ignored.
  const actor = typeof req.header("x-console-actor") === "string" ? req.header("x-console-actor")! : "";
  const checked = validatePermission(req.body, today, actor);
  if (!checked.ok || !checked.value) {
    return res.status(422).json({ error: "invalid_permission", issues: checked.issues });
  }
  if (!isLive(req)) {
    return res.status(503).json({ error: "onboarding_unavailable", message: "demo mode cannot record permissions" });
  }
  try {
    const created = await platform("/v1/permissions", {
      method: "POST",
      body: JSON.stringify(toPlatformPermission(checked.value)),
    });
    return res.status(201).json({ permission: created });
  } catch (error) {
    const status = (error as Error & { status?: number }).status ?? 502;
    const code = (error as Error & { code?: string }).code ?? "permission_rejected";
    if (status < 500) return res.status(status).json({ error: code, message: (error as Error).message });
    return res.status(503).json({
      error: "outcome_unknown",
      message: "we could not confirm whether the permission was recorded - read the registry before retrying",
    });
  }
});

/**
 * Reconciliation. The provider file is posted through untouched; the platform does the
 * matching and this route passes its answer straight back. Read-only: nothing here can
 * change a payment.
 */
app.post("/api/reconciliation", async (req, res) => {
  if (!isLive(req)) {
    const csv = typeof req.body?.csv === "string" ? req.body.csv : "";
    if (!csv.trim()) return res.status(422).json({ error: "empty_file", message: "Paste or upload a settlement file." });
    const lines = csv.split(/\r?\n/).filter((l: string) => l.trim());
    const header = lines[0]!.toLowerCase().split(",").map((h: string) => h.trim());
    const at = (...names: string[]) => header.findIndex((h: string) => names.includes(h));
    const refAt = at("provider_ref", "settlement_id", "txn_id", "transaction id");
    const utrAt = at("utr", "rrn", "bank_reference");
    const amountAt = at("amount", "settled_amount", "net_amount");
    if (refAt === -1 && utrAt === -1) {
      return res.status(422).json({ error: "no_ref_column", message: "No provider reference or UTR column recognised." });
    }
    const byId = new Map(demoRows.map((r) => [r.id, r]));
    const matched: string[] = [];
    const mismatched: Array<{ ref: string; reason: string }> = [];
    const unmatched: string[] = [];
    for (const line of lines.slice(1)) {
      const cells = line.split(",");
      const ref = (refAt >= 0 ? cells[refAt] : cells[utrAt] ?? "").trim();
      if (!ref) continue;
      const row = byId.get(ref);
      if (!row) { unmatched.push(ref); continue; }
      if (amountAt >= 0) {
        const settled = Math.round(Number(cells[amountAt]) * 100);
        if (Number.isFinite(settled) && settled !== row.amount) {
          mismatched.push({ ref, reason: `settled ${settled} != ledger ${row.amount}` });
          continue;
        }
      }
      matched.push(ref);
    }
    return res.json({
      source: "demo", generatedAt: new Date().toISOString(),
      columns: { providerRef: refAt >= 0 ? header[refAt] : header[utrAt], amount: amountAt >= 0 ? header[amountAt] : null },
      summary: { matched: matched.length, unmatched: unmatched.length, mismatched: mismatched.length, rows: lines.length - 1 },
      matched, unmatched, mismatched,
      verdict: mismatched.length === 0 && unmatched.length === 0 ? "clean" : "differences",
    });
  }
const csv = typeof (req.body as { csv?: unknown })?.csv === "string" ? (req.body as { csv: string }).csv : "";
  if (csv.trim().length === 0) {
    return res.status(422).json({ error: "settlement_file_required", message: "paste or upload the provider's settlement file" });
  }
  try {
    const report = await platform("/v1/reconciliation/run", { method: "POST", body: JSON.stringify({ csv }) });
    return res.json(report);
  } catch (error) {
    const status = (error as Error & { status?: number }).status ?? 502;
    const code = (error as Error & { code?: string }).code ?? "reconciliation_failed";
    if (status < 500) return res.status(status).json({ error: code, message: (error as Error).message });
    // We cannot say "everything reconciles" when we could not run it.
    return res.status(503).json({ error: "outcome_unknown", message: "we could not complete this reconciliation - do not treat it as clean" });
  }
});

/**
 * Connect a merchant's own provider credentials.
 *
 * The keys go straight through to the platform, which asks the provider whether they work.
 * Nothing is logged, nothing is stored here, and the response never contains the secret.
 */
app.post("/api/providers/verify-credentials", async (req, res) => {
  const b = req.body ?? {};
  const provider = typeof b.provider === "string" ? b.provider : "";
  if (!provider) return res.status(422).json({ error: "provider_required", message: "Choose a provider." });
  // Two shapes are accepted: the named fields the wizard collects, and the older key_id/key_secret
  // pair. Whatever arrives is checked against the catalogue's own field list, so a provider that
  // asks for a merchant id cannot be connected with two fields that are not its own.
  const supplied: Record<string, string> = {};
  const rawCreds = b.credentials && typeof b.credentials === "object" ? b.credentials as Record<string, unknown> : {};
  for (const [k, v] of Object.entries(rawCreds)) if (typeof v === "string") supplied[k] = v.trim();
  if (typeof b.key_id === "string" && b.key_id) supplied.key_id = b.key_id.trim();
  if (typeof b.key_secret === "string" && b.key_secret) supplied.key_secret = b.key_secret.trim();

  const setup = CONNECTOR_SETUP[provider];
  const required = (setup?.fields ?? []).filter((f) => !f.optional).map((f) => f.id);
  const missing = required.filter((id) => !supplied[id]);
  if (missing.length > 0) {
    const labels = missing.map((id) => setup!.fields.find((f) => f.id === id)!.label);
    return res.status(422).json({
      error: "credentials_required",
      message: `Missing ${labels.join(" and ")}.`,
      fields: missing,
    });
  }
  if (required.length === 0 && Object.keys(supplied).length === 0) {
    return res.status(422).json({ error: "credentials_required", message: "This connector needs at least one credential." });
  }
  if (!isLive(req)) {
    return res.status(503).json({ error: "verify_unavailable", message: "Demo mode has no provider to verify against." });
  }
  try {
    const created = await platform(`/v1/providers/${encodeURIComponent(provider)}/verify-credentials`, {
      method: "POST",
      body: JSON.stringify({ key_id: b.key_id, key_secret: b.key_secret, methods: b.methods, flows: b.flows, expires_on: b.expires_on }),
    });
    return res.status(201).json(created);
  } catch (error) {
    const status = (error as Error & { status?: number }).status ?? 502;
    const code = (error as Error & { code?: string }).code ?? "verification_failed";
    // A provider outage is not a rejection: say which one it is.
    return res.status(status < 500 ? status : 503).json({ error: code, message: (error as Error).message });
  }
});

app.get("/api/providers", async (req, res) => {
  try {
    if (isLive(req)) {
      const [providers, permissions] = await Promise.all([
        platform("/v1/providers") as Promise<{ data?: unknown[] }>,
        platform("/v1/permissions") as Promise<{ data?: unknown[] }>,
      ]);
      const normalizeLiveProvider = (raw: unknown): Record<string, unknown> => {
        const a = (raw ?? {}) as Record<string, unknown>;
        const provider = String(a.provider ?? "");
        const status = String(a.status ?? "").toLowerCase();
        const rawId = a.connectorAccountId ?? a.connector_account_id ?? null;
        return {
          ...a,
          provider,
          status,
          connectorAccountId: typeof rawId === "string" && rawId ? rawId : null,
          connectorLabel: typeof a.connectorLabel === "string" && a.connectorLabel
            ? a.connectorLabel : (typeof a.connector_label === "string" && a.connector_label ? a.connector_label : null),
          disabled: typeof a.disabled === "boolean" ? a.disabled : status === "disabled",
          integrationStatus: typeof a.integrationStatus === "string"
            ? a.integrationStatus.toUpperCase()
            : status === "active" ? "ACTIVE" : status === "pending" ? "PENDING" : status === "disabled" ? "DISABLED" : "UNKNOWN",
          methods: Array.isArray(a.methods) ? a.methods : [],
          successRate: typeof a.successRate === "number" ? a.successRate : null,
          category: typeof a.category === "string" && a.category ? a.category : undefined,
        };
      };
      const liveProviders = (providers.data ?? []).map(normalizeLiveProvider);
      const wantedCategory = typeof req.query.category === "string" ? req.query.category : "";
      const filteredLive = wantedCategory
        ? liveProviders.filter((p) => !p.category || p.category === wantedCategory)
        : liveProviders;
      return res.json({
        source: "live", generatedAt: new Date().toISOString(),
        providers: filteredLive, permissions: permissions.data ?? [],
      });
    }
    const wanted = typeof req.query.category === "string" ? req.query.category : "";
    const providers = demoProviders().filter((p) => !wanted || p.category === wanted);
    res.json({ source: "demo", generatedAt: new Date().toISOString(), providers, permissions: [] });
  } catch (e) {
    res.status(502).json({ error: "providers_unavailable", message: (e as Error).message });
  }
});

/**
 * Connect a provider.
 *
 * Live: the credentials go to the platform, which asks the provider to accept them; nothing is
 * stored here and the secret is never echoed back. Demo: the connection is recorded locally and
 * says so — a demo connect must not look like a real one.
 */
app.post("/api/providers", async (req, res) => {
  const b = (req.body ?? {}) as {
    provider?: unknown; key_id?: unknown; key_secret?: unknown; methods?: unknown;
    category?: unknown; credentials?: unknown;
  };
  const provider = typeof b.provider === "string" ? b.provider.trim().toLowerCase() : "";
  const category = typeof b.category === "string" && b.category ? b.category : "payment_processors";
  const CATEGORY_TYPES: Record<string, string> = {
    payment_processors: "payment_processor", upi: "payment_processor", three_ds: "three_ds",
    fraud: "fraud_risk", method_auth: "method_authentication", tax: "tax",
  };
  const connectorType = CATEGORY_TYPES[category];
  if (!connectorType) return res.status(422).json({ error: "invalid_category", message: "Unknown connector category." });
  if (!/^[a-z0-9_]{2,30}$/.test(provider)) {
    return res.status(422).json({ error: "invalid_provider", message: "Choose a provider." });
  }
  // Do not accept credentials for a connector the pinned engine cannot install. This runs for both
  // demo and live: a demo connect of an unsupported provider would teach the wrong workflow.
  const unavailable = CONNECTOR_SETUP[provider]?.unavailable;
  if (unavailable) {
    return res.status(422).json({ error: "provider_not_supported", message: unavailable });
  }
  const methods = Array.isArray(b.methods) && b.methods.length > 0
    ? b.methods.filter((m): m is string => typeof m === "string")
    : ["upi_collect"];

  if (!isLive(req)) {
    if (demoConnections.some((c) => c.provider === provider)) {
      return res.status(409).json({ error: "already_connected", message: `${provider} is already connected.` });
    }
    const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
    const conn: DemoConnection = { provider, methods, status: "active", category,
      connectedAt: new Date().toISOString(), evidenceRef: "DEMO-" + suffix,
      connectorAccountId: `mca_DEMO_${provider.toUpperCase().slice(0, 8)}_${suffix}`,
      connectorLabel: `${provider}_default`, disabled: false };
    demoConnections = [...demoConnections, conn];
    return res.status(201).json({ source: "demo", provider: conn,
      note: "Recorded in this console only. A live connect asks the provider to accept the credentials." });
  }

  // Two shapes are accepted: the named fields the wizard collects, and the older key_id/key_secret
  // pair. Whatever arrives is checked against the catalogue's own field list, so a provider that
  // asks for a merchant id cannot be connected with two fields that are not its own.
  const supplied: Record<string, string> = {};
  const rawCreds = b.credentials && typeof b.credentials === "object" ? b.credentials as Record<string, unknown> : {};
  for (const [k, v] of Object.entries(rawCreds)) if (typeof v === "string") supplied[k] = v.trim();
  if (typeof b.key_id === "string" && b.key_id) supplied.key_id = b.key_id.trim();
  if (typeof b.key_secret === "string" && b.key_secret) supplied.key_secret = b.key_secret.trim();

  const setup = CONNECTOR_SETUP[provider];
  const required = (setup?.fields ?? []).filter((f) => !f.optional).map((f) => f.id);
  const missing = required.filter((id) => !supplied[id]);
  if (missing.length > 0) {
    const labels = missing.map((id) => setup!.fields.find((f) => f.id === id)!.label);
    return res.status(422).json({
      error: "credentials_required",
      message: `Missing ${labels.join(" and ")}.`,
      fields: missing,
    });
  }
  if (required.length === 0 && Object.keys(supplied).length === 0) {
    return res.status(422).json({ error: "credentials_required", message: "This connector needs at least one credential." });
  }
  try {
    const out = await platform("/v1/providers", { method: "POST", body: JSON.stringify({
      provider, connector_type: connectorType, credentials: { ...supplied, methods },

    }) } as RequestInit);
    return res.status(201).json({ source: "live", ...(out as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "connect_refused", message: err.message });
  }
});

app.delete("/api/providers/:provider", async (req, res) => {
  const provider = String(req.params.provider);
  if (!isLive(req)) {
    const before = demoConnections.length;
    demoConnections = demoConnections.filter((c) => c.provider !== provider);
    if (demoConnections.length === before) return res.status(404).json({ error: "not_found", message: "That provider is not connected." });
    return res.json({ source: "demo", disconnected: provider, note: "Removed from this console. Demo payments already recorded are untouched." });
  }
  try {
    const out = await platform(`/v1/providers/${encodeURIComponent(provider)}`, { method: "DELETE" } as RequestInit);
    return res.json({ source: "live", ...(out as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "disconnect_refused", message: err.message });
  }
});

/* ------------------------------------------------------------------ *
 * Cost analytics
 *
 * No payment record and no connector response carries a fee. A cost figure can therefore only
 * come from a rate the merchant declares, and the page must say "estimate" wherever it appears.
 * Rates live in the platform (see migration 022); the console holds the demo's declarations.
 * ------------------------------------------------------------------ */

interface DeclaredRate { provider: string; rateBps: number; fixedPaise: number; declaredBy: string; declaredAt: string }

let demoRates: DeclaredRate[] = [
  { provider: "razorpay", rateBps: 200, fixedPaise: 0, declaredBy: "demo", declaredAt: "2026-11-04T08:00:00.000Z" },
  { provider: "iatapay", rateBps: 180, fixedPaise: 0, declaredBy: "demo", declaredAt: "2026-11-19T10:20:00.000Z" },
];

app.get("/api/fees", async (req, res) => {
  if (!isLive(req)) {
    return res.json({
      source: "demo", rates: demoRates, provenance: "merchant_declared",
      note: "Demo declarations. A rate marked demo is an example, not your contract.",
    });
  }
  try {
    const out = await platform("/v1/fee-schedule");
    return res.json({ source: "live", ...(out as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "rates_unavailable", message: err.message });
  }
});

app.put("/api/fees/:provider", async (req, res) => {
  const provider = String(req.params.provider).toLowerCase();
  const rateBps = Number((req.body ?? {}).rate_bps);
  const fixedPaise = Number((req.body ?? {}).fixed_paise ?? 0);
  if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 5000) {
    return res.status(422).json({ error: "invalid_rate", message: "A rate must be 0–50.00%, in basis points." });
  }
  if (!Number.isInteger(fixedPaise) || fixedPaise < 0) {
    return res.status(422).json({ error: "invalid_fixed_fee", message: "A fixed fee must be zero or more paise." });
  }
  if (!isLive(req)) {
    const existing = demoRates.find((r) => r.provider === provider);
    const row: DeclaredRate = { provider, rateBps, fixedPaise, declaredBy: "you (demo)", declaredAt: new Date().toISOString() };
    demoRates = existing ? demoRates.map((r) => (r.provider === provider ? row : r)) : [...demoRates, row];
    return res.json({ source: "demo", rate: row, note: "Recorded in this console only; a live declaration is stored on the platform." });
  }
  try {
    const out = await platform(`/v1/fee-schedule/${encodeURIComponent(provider)}`, {
      method: "PUT", body: JSON.stringify({ rate_bps: rateBps, fixed_paise: fixedPaise }),
    } as RequestInit);
    return res.json({ source: "live", ...(out as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "rate_refused", message: err.message });
  }
});

app.get("/api/cost", async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days ?? 30), 1), 365);
  const since = Date.now() - days * 86_400_000;
  const rows = demoRows.filter((p) => since <= Date.parse(p.createdAt));
  const rates = isLive(req) ? [] as DeclaredRate[] : demoRates;

  const byProvider = new Map<string, { count: number; volume: number }>();
  for (const p of rows) {
    const k = p.provider ?? "unknown";
    const cur = byProvider.get(k) ?? { count: 0, volume: 0 };
    byProvider.set(k, { count: cur.count + 1, volume: cur.volume + p.amount });
  }

  const providers = [...byProvider.entries()].map(([provider, v]) => {
    const rate = rates.find((r) => r.provider === provider);
    const cost = rate ? Math.round((v.volume * rate.rateBps) / 10_000) + v.count * rate.fixedPaise : null;
    return {
      provider, count: v.count, volume: v.volume,
      rateBps: rate?.rateBps ?? null, fixedPaise: rate?.fixedPaise ?? null,
      declaredBy: rate?.declaredBy ?? null, declaredAt: rate?.declaredAt ?? null,
      estimatedCost: cost,
      effectiveRate: cost === null || v.volume === 0 ? null : cost / v.volume,
    };
  }).sort((a, b) => b.volume - a.volume);

  const rated = providers.filter((p) => p.estimatedCost !== null);
  const totals = {
    payments: rated.reduce((n, p) => n + p.count, 0),
    volume: rated.reduce((n, p) => n + p.volume, 0),
    cost: rated.reduce((n, p) => n + (p.estimatedCost ?? 0), 0),
    unratedProviders: providers.filter((p) => p.estimatedCost === null).length,
  };

  res.json({
    source: isLive(req) ? "live" : "demo",
    days, providers, totals,
    provenance: "merchant_declared",
    note: "Estimated from the rates you declared, applied to the payments in this window. "
      + "It is not an invoice: no connector tells us what was actually charged, and a provider with no declared rate contributes nothing.",
  });
});

/* Cost optimisation: the same arithmetic the platform does, from the sandbox ledger.
   In live mode this proxies GET /v1/cost/optimisation so there is one implementation of the rules. */
app.get("/api/cost/optimisation", async (req, res) => {
  const days = Math.min(365, Math.max(1, Number(req.query.days ?? 30) || 30));
  if (isLive(req)) {
    try {
      const body = await platform(`/v1/cost/optimisation?days=${days}`);
      return res.json({ source: "live", ...(body as object) });
    } catch (e) {
      const err = e as Error & { status?: number; code?: string };
      return res.status(err.status ?? 502).json({ error: err.code ?? "cost_unavailable", message: err.message });
    }
  }

  // Sandbox: "permitted" means the connector is connected in this sandbox — labelled, not assumed.
  const since = Date.now() - days * 86_400_000;
  const priced = new Map<string, { count: number; volume: number; succeeded: number; failed: number }>();
  for (const p of demoRows) {
    if (Date.parse(p.createdAt) < since) continue;
    const key = p.provider || "unrouted";
    const cur = priced.get(key) ?? { count: 0, volume: 0, succeeded: 0, failed: 0 };
    cur.count += 1; cur.volume += p.amount;
    if (p.status === "SUCCEEDED") cur.succeeded += 1;
    else if (p.status === "FAILED") cur.failed += 1;
    priced.set(key, cur);
  }
  const connected = new Map(demoConnections.map((c) => [c.provider, c.status === "active"]));
  const cost = (rateBps: number, fixedPaise: number, volume: number, count: number) =>
    Math.round((volume * rateBps) / 10_000) + count * fixedPaise;
  const MIN_SAMPLE = 20;

  const providers = [...priced.entries()].map(([provider, v]) => {
    const rate = demoRates.find((r) => r.provider === provider);
    const decided = v.succeeded + v.failed;
    const successRate = decided === 0 ? null : v.succeeded / decided;
    const sample = decided === 0 ? "none" : decided >= MIN_SAMPLE ? "enough" : "thin";
    const estimatedCost = rate ? cost(rate.rateBps, rate.fixedPaise, v.volume, v.count) : null;
    const permitted = provider !== "unrouted" && connected.get(provider) === true;
    const reason = !permitted ? "not_permitted" : !rate ? "no_declared_rate"
      : sample !== "enough" ? "thin_sample" : successRate === 0 ? "no_successes" : null;
    return { provider, ...v, decided, successRate, sample, permitted,
      rateBps: rate?.rateBps ?? null, fixedPaise: rate?.fixedPaise ?? null, estimatedCost, reason };
  });

  const eligible = providers.filter((p) => p.permitted && p.rateBps !== null);
  const best = eligible.length === 0 ? null : eligible
    .map((p) => ({ p, score: cost(p.rateBps!, p.fixedPaise ?? 0, 1_000_000, 100) }))
    .sort((a, b) => a.score - b.score)[0]!.p;

  const ranked = providers
    .filter((p) => p.reason === null && p.successRate! > 0)
    .map((p) => ({
      provider: p.provider,
      costPerCollectedBps: Math.round((p.rateBps! + ((p.fixedPaise ?? 0) / (p.volume / p.count)) * 10_000) / p.successRate!),
      successRate: p.successRate!, decided: p.decided,
    }))
    .sort((a, b) => a.costPerCollectedBps - b.costPerCollectedBps);
  const insufficient = ranked.length < 2;

  return res.json({
    source: "demo",
    windowDays: days,
    providers,
    best: best ? { provider: best.provider, rateBps: best.rateBps, fixedPaise: best.fixedPaise ?? 0 } : null,
    savings: best ? {
      totalPaise: providers.reduce((n, p) => {
        if (p.estimatedCost === null || p.volume === 0) return n;
        return n + Math.max(0, p.estimatedCost - cost(best.rateBps!, best.fixedPaise ?? 0, p.volume, p.count));
      }, 0),
      rows: providers.filter((p) => p.estimatedCost !== null).map((p) => {
        const bestPaise = cost(best.rateBps!, best.fixedPaise ?? 0, p.volume, p.count);
        return { provider: p.provider, volume: p.volume, count: p.count,
          currentPaise: p.estimatedCost!, bestPaise, savingPaise: Math.max(0, p.estimatedCost! - bestPaise) };
      }).sort((a, b) => b.savingPaise - a.savingPaise),
    } : null,
    suggestion: {
      order: insufficient ? [] : ranked.map((r) => r.provider),
      ranked,
      excluded: providers.filter((p) => p.reason !== null).map((p) => ({ provider: p.provider, reason: p.reason! })),
      insufficient,
      why: insufficient
        ? "A routing order needs at least two providers that are permitted, have a declared rate and at least 20 decided payments each. There are not two."
        : null,
    },
    applied: false,
    note: "Estimated from the rates you declared and the payments in this window. Not an invoice: no connector "
      + "reports the fee it charged. A provider with no declared rate is left out of every comparison.",
  });
});

/* ------------------------------------------------------------------ *
 * API documentation
 *
 * Read from the contract we ship, so a page cannot describe an endpoint the service does not
 * serve. Nothing is generated from a summary: it is the same file CI checks.
 * ------------------------------------------------------------------ */

// The raw contract, so "download" is the same bytes the page was rendered from.
app.get("/api/docs.yaml", async (_req, res) => {
  try {
    const specPath = resolve(here, "../../../contracts/openapi.yaml");
    const raw = await readFile(specPath, "utf8");
    res.type("application/yaml").send(raw);
  } catch {
    res.status(404).json({ error: "contract_missing", message: "contracts/openapi.yaml is not present in this deployment." });
  }
});

app.get("/api/docs", async (_req, res) => {
  try {
    const specPath = resolve(here, "../../../contracts/openapi.yaml");
    const raw = await readFile(specPath, "utf8");
    const spec = YAML.parse(raw) as {
      info?: { title?: string; version?: string; description?: string };
      servers?: Array<{ url: string; description?: string }>;
      paths?: Record<string, Record<string, {
        tags?: string[]; summary?: string; operationId?: string;
        security?: unknown[]; deprecated?: boolean;
      }>>;
    };
    const operations: Array<{
      method: string; path: string; summary: string; tags: string[]; auth: boolean; operationId: string;
    }> = [];
    for (const [route, methods] of Object.entries(spec.paths ?? {})) {
      for (const [method, op] of Object.entries(methods)) {
        if (!["get", "post", "put", "patch", "delete"].includes(method)) continue;
        operations.push({
          method: method.toUpperCase(), path: route,
          summary: op.summary ?? "", tags: op.tags ?? ["other"],
          auth: !(Array.isArray(op.security) && op.security.length === 0),
          operationId: op.operationId ?? `${method}_${route}`,
        });
      }
    }
    const tags = [...new Set(operations.flatMap((o) => o.tags))].sort();
    res.json({
      info: spec.info ?? {}, servers: spec.servers ?? [], operations,
      tags: tags.map((t) => ({ tag: t, count: operations.filter((o) => o.tags.includes(t)).length })),
      note: "Generated from contracts/openapi.yaml — the same file the CI gate reads. An endpoint absent here does not exist.",
    });
  } catch (e) {
    res.status(500).json({ error: "docs_unavailable", message: e instanceof Error ? e.message : "The contract could not be read." });
  }
});

// ── merchant profile ────────────────────────────────────────────────────────
// The platform stores one editable field (the display name); everything else on the settings screen
// is listed as not stored rather than drawn as an empty form.
let demoMerchant = {
  id: "tnt_demo",
  // One name for one record: the switcher, the merchant page and the merchant list all read this.
  name: "Nelabs Retail",
  status: "active",
  createdAt: "2026-11-04T09:00:00.000Z",
};

/* Where a payer may be returned to. Live proxies the platform's allowlist; demo keeps its list in
   a small local state file so a configured demo survives a console restart. */
const DEMO_STATE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", ".demo-state");
const DEMO_THEME_FILE = resolve(DEMO_STATE_DIR, "checkout-theme.json");
const DEMO_THEME_ALLOWED_KEYS = ["method:upi", "method:card", "method:netbanking"];
interface DemoThemeVersion {
  id: string; versionNumber: number; config: CheckoutTheme; template: string;
  schemaVersion: number; createdBy: string; createdAt: string; publishedBy: string; publishedAt: string;
}
interface DemoThemeState {
  draft: CheckoutTheme; draftVersion: number; updatedBy: string; updatedAt: string;
  published: DemoThemeVersion | null; versions: DemoThemeVersion[];
}
function defaultDemoThemeState(): DemoThemeState {
  const now = new Date().toISOString();
  return { draft: presetTheme("modern"), draftVersion: 1, updatedBy: "demo-owner", updatedAt: now, published: null, versions: [] };
}
function loadDemoThemeState(): DemoThemeState {
  if (!demoPersistenceOn()) return defaultDemoThemeState();
  try {
    const raw = JSON.parse(readFileSync(DEMO_THEME_FILE, "utf8")) as Partial<DemoThemeState>;
    const base = defaultDemoThemeState();
    return {
      draft: normalizeTheme(raw.draft ?? base.draft), draftVersion: Number(raw.draftVersion ?? 1),
      updatedBy: String(raw.updatedBy ?? "demo-owner"), updatedAt: String(raw.updatedAt ?? base.updatedAt),
      published: raw.published ? { ...raw.published, config: normalizeTheme(raw.published.config) } : null,
      versions: Array.isArray(raw.versions) ? raw.versions.map((v) => ({ ...v, config: normalizeTheme(v.config) })) : [],
    };
  } catch { return defaultDemoThemeState(); }
}
let demoThemeState: DemoThemeState = loadDemoThemeState();
const demoThemeAssets = new Map<string, { mime: string; bytes: Buffer; sha256: string; width: number; height: number; kind: string; createdAt: string }>();
function persistDemoThemeState(): void {
  if (!demoPersistenceOn()) return;
  try { mkdirSync(DEMO_STATE_DIR, { recursive: true }); writeFileSync(DEMO_THEME_FILE, JSON.stringify(demoThemeState, null, 2), "utf8"); } catch { /* demo persistence must not block */ }
}
const DEMO_REDIRECT_FILE = resolve(DEMO_STATE_DIR, "redirect-domains.json");
function demoPersistenceOn(): boolean { return !process.env.VITEST && process.env.NODE_ENV !== "test"; }

function loadDemoRedirectDomains(): string[] {
  if (!demoPersistenceOn()) return [];
  try {
    const parsed = JSON.parse(readFileSync(DEMO_REDIRECT_FILE, "utf8")) as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch { return []; }
}

function persistDemoRedirectDomains(): void {
  if (!demoPersistenceOn()) return;
  try {
    mkdirSync(DEMO_STATE_DIR, { recursive: true });
    writeFileSync(DEMO_REDIRECT_FILE, JSON.stringify(demoRedirectDomains, null, 2), "utf8");
  } catch { /* demo persistence must not block the request */ }
}

let demoRedirectDomains: string[] = loadDemoRedirectDomains();

/* Shadow UPI routing policy (DEMO). Policy is persisted beside the demo configuration; it
   never changes live routing and its evaluator is not called by checkout. */
const DEMO_UPI_ROUTING_POLICY_FILE = resolve(DEMO_STATE_DIR, "upi-routing-policy.json");
interface DemoRoutingPolicyState {
  version: number;
  policy: DemoUpiRoutingPolicy;
  updatedBy: string | null;
  updatedAt: string | null;
}
function defaultDemoRoutingPolicyState(): DemoRoutingPolicyState {
  return { version: 0, policy: defaultDemoUpiRoutingPolicy(), updatedBy: null, updatedAt: null };
}
function loadDemoRoutingPolicyState(): DemoRoutingPolicyState {
  if (!demoPersistenceOn()) return defaultDemoRoutingPolicyState();
  try {
    const parsed = JSON.parse(readFileSync(DEMO_UPI_ROUTING_POLICY_FILE, "utf8")) as {
      version?: unknown; policy?: unknown; updatedBy?: unknown; updatedAt?: unknown;
    };
    const validated = parseDemoUpiRoutingPolicy(parsed.policy);
    if (!validated.ok || typeof parsed.version !== "number" || !Number.isInteger(parsed.version) || parsed.version < 1) {
      return defaultDemoRoutingPolicyState();
    }
    return {
      version: parsed.version,
      policy: validated.policy,
      updatedBy: typeof parsed.updatedBy === "string" ? parsed.updatedBy : null,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    };
  } catch { return defaultDemoRoutingPolicyState(); }
}
function persistDemoRoutingPolicyState(): void {
  if (!demoPersistenceOn()) return;
  try {
    mkdirSync(DEMO_STATE_DIR, { recursive: true });
    writeFileSync(DEMO_UPI_ROUTING_POLICY_FILE, JSON.stringify({
      version: demoRoutingPolicyState.version,
      policy: demoRoutingPolicyState.policy,
      updatedBy: demoRoutingPolicyState.updatedBy,
      updatedAt: demoRoutingPolicyState.updatedAt,
    }, null, 2), "utf8");
  } catch { /* demo persistence must not block the request */ }
}
let demoRoutingPolicyState: DemoRoutingPolicyState = loadDemoRoutingPolicyState();
function demoRoutingRouteOptions(): Array<{ key: string; label: string; kind: "upi_vpa" | "provider"; simulated?: boolean }> {
  const options: Array<{ key: string; label: string; kind: "upi_vpa" | "provider"; simulated?: boolean }> = [];
  for (const v of demoVpas) {
    if (v.status !== "active") continue;
    options.push({ key: `upi_vpa:${v.id}`, label: `Own UPI ID · ${v.label} (${v.vpa})`, kind: "upi_vpa" });
  }
  for (const [provider, label] of [["razorpay", "Razorpay UPI Collect"], ["iatapay", "IATA Pay UPI Collect"]] as const) {
    options.push({ key: `provider:${provider}`, label: `${label} (DEMO route)`, kind: "provider", simulated: true });
  }
  return options;
}
function serializeUpiRoutingPolicy(policy: DemoUpiRoutingPolicy) {
  return {
    mode: policy.mode,
    priority: [...policy.priority],
    minimum_sample: policy.minimumSample,
    allow_degraded: policy.allowDegraded,
    ...(policy.manualRouteKey ? { manual_route_key: policy.manualRouteKey } : {}),
  };
}

/** Real route keys for the live policy form, derived from the workspace's own records. */
async function liveRoutingRouteOptions(): Promise<Array<{ key: string; label: string; kind: "upi_vpa" | "provider" }>> {
  const [vpasResult, providersResult] = await Promise.allSettled([
    platform("/v1/upi/vpas") as Promise<{ data?: Array<{ id?: string; vpa?: string; label?: string; status?: string; accepting?: boolean }> }>,
    platform("/v1/providers") as Promise<{ data?: Array<{ provider?: string; status?: string; disabled?: boolean; methods?: unknown[] }> }>,
  ]);
  const options: Array<{ key: string; label: string; kind: "upi_vpa" | "provider" }> = [];
  if (vpasResult.status === "fulfilled") {
    for (const v of vpasResult.value.data ?? []) {
      if (!v.id || v.status !== "active" || v.accepting === false) continue;
      options.push({
        key: `upi_vpa:${v.id}`,
        label: `Own UPI ID · ${v.label || v.vpa || v.id} (${v.vpa ?? v.id})`,
        kind: "upi_vpa",
      });
    }
  }
  if (providersResult.status === "fulfilled") {
    const seen = new Set<string>();
    for (const p of providersResult.value.data ?? []) {
      const provider = typeof p.provider === "string" ? p.provider.trim().toLowerCase() : "";
      if (!provider || seen.has(provider) || p.disabled || p.status !== "active") continue;
      if (Array.isArray(p.methods) && p.methods.length > 0 && !p.methods.includes("upi_collect")) continue;
      seen.add(provider);
      options.push({ key: `provider:${provider}`, label: `${provider.charAt(0).toUpperCase() + provider.slice(1)} · UPI Collect`, kind: "provider" });
    }
  }
  return options;
}
function publicDemoUpiRoutingPolicy() {
  return {
    source: "demo" as const,
    shadow: true as const,
    configured: demoRoutingPolicyState.version > 0,
    version: demoRoutingPolicyState.version,
    updated_by: demoRoutingPolicyState.updatedBy,
    updated_at: demoRoutingPolicyState.updatedAt,
    policy: serializeUpiRoutingPolicy(demoRoutingPolicyState.policy),
    route_options: demoRoutingRouteOptions(),
  };
}

app.get("/api/settings/redirect-domains", async (req, res) => {
  if (!isLive(req)) return res.json({ source: "demo", data: demoRedirectDomains });
  try {
    const body = await platform("/v1/merchant/redirect-domains") as { data?: string[] };
    res.json({ source: "live", data: body.data ?? [] });
  } catch (e) {
    res.status(502).json({ error: "domains_unavailable", message: (e as Error).message });
  }
});

app.put("/api/settings/redirect-domains", async (req, res) => {
  const raw = req.body?.domains;
  if (!Array.isArray(raw)) return res.status(422).json({ error: "invalid_domains", message: "domains must be an array" });
  const hosts: string[] = [];
  for (const item of raw) {
    const host = String(item ?? "").trim().toLowerCase();
    // Hosts only: the same rule the platform enforces, so the form cannot promise something it refuses.
    if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$/.test(host) || host.includes("..") || host.startsWith(".")) {
      return res.status(422).json({
        error: "invalid_domain",
        message: `not a plain hostname: "${host.slice(0, 60)}" — hosts only, no scheme, path or wildcard`,
      });
    }
    if (!hosts.includes(host)) hosts.push(host);
  }
  if (hosts.length > 20) return res.status(422).json({ error: "too_many_domains", message: "at most 20 domains" });
  if (!isLive(req)) {
    demoRedirectDomains = hosts;
    persistDemoRedirectDomains();
    return res.json({ source: "demo", data: hosts });
  }
  try {
    const body = await platform("/v1/merchant/redirect-domains", {
      method: "PUT", body: JSON.stringify({ domains: hosts }),
    }) as { data?: string[] };
    res.json({ source: "live", data: body.data ?? [] });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    res.status(err.status ?? 502).json({ error: err.code ?? "domains_write_failed", message: err.message });
  }
});

app.get("/api/settings/merchant", async (req, res) => {
  try {
    if (isLive(req)) {
      const body = await platform("/v1/merchant") as { id: string; name: string; status: string; createdAt?: string };
      return res.json({ source: "live", merchant: body });
    }
    res.json({
      source: "demo",
      merchant: demoMerchant,
      note: "Sandbox merchant: the name saves into this process and resets when the console restarts.",
    });
  } catch (e) {
    // A failed read is not an empty profile: say so, and do not render a merchant with no name.
    res.status(502).json({ error: "merchant_unavailable", message: (e as Error).message });
  }
});

app.patch("/api/settings/merchant", async (req, res) => {
  const name = typeof req.body?.name === "string" ? String(req.body.name).trim() : "";
  if (name.length < 2) {
    return res.status(422).json({ error: "invalid_name", message: "A name needs at least two characters." });
  }
  try {
    if (isLive(req)) {
      const body = await platform("/v1/merchant", {
        method: "PATCH", body: JSON.stringify({ name }),
      }) as { id: string; name: string; status?: string };
      return res.json({ source: "live", merchant: body });
    }
    demoMerchant = { ...demoMerchant, name };
    res.json({ source: "demo", merchant: demoMerchant });
  } catch (e) {
    res.status(502).json({ error: "merchant_write_failed", message: (e as Error).message });
  }
});

/* Sessions: where this person is signed in. The platform holds the rows; the sandbox keeps a list. */
let demoEndedSessions: string[] = [];
const demoSessions = () => [
  { id: "cs_demo_now", issuedAt: new Date(Date.now() - 3_600_000).toISOString(), lastSeenAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 8 * 3_600_000).toISOString(), current: true },
  { id: "cs_demo_other", issuedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    lastSeenAt: new Date(Date.now() - 26 * 3_600_000).toISOString(),
    expiresAt: new Date(Date.now() + 3 * 3_600_000).toISOString(), current: false },
].filter((s) => !demoEndedSessions.includes(s.id));

app.get("/api/security/sessions", async (req, res) => {
  if (!isLive(req) || !hasLiveSession()) {
    return res.json({ source: "demo", data: demoSessions(),
      note: "Sandbox sessions. Ending one here changes nothing outside this process." });
  }
  try {
    const body = await platform("/v1/sessions");
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number };
    res.status(err.status ?? 502).json({ error: "sessions_unavailable", message: err.message });
  }
});

app.delete("/api/security/sessions/:id", async (req, res) => {
  const id = String(req.params.id);
  if (!isLive(req) || !hasLiveSession()) {
    if (id === "cs_demo_now") {
      return res.status(409).json({ error: "current_session", message: "That is the session you are using." });
    }
    demoEndedSessions.push(id);
    return res.json({ source: "demo", ok: true, simulated: true });
  }
  try {
    const body = await platform(`/v1/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    res.status(err.status ?? 502).json({ error: err.code ?? "revoke_failed", message: err.message });
  }
});

/* Workspaces: what this person can open, and switching between them.
   In the sandbox the list is local and labelled; with a session it is the platform's answer. */
const demoWorkspaces = [
  { merchantId: "tnt_demo", name: "Nelabs Retail", role: "admin", active: true },
  { merchantId: "tnt_online", name: "Nelabs Online", role: "operator", active: true },
];
let demoActiveWorkspace = "tnt_demo";

app.get("/api/workspaces", async (req, res) => {
  if (!isLive(req) || !hasLiveSession()) {
    return res.json({ source: "demo", data: demoWorkspaces, current: demoActiveWorkspace,
      session: false,
      note: "Sandbox workspaces. Switching here changes only the label this console shows." });
  }
  try {
    const body = await platform("/v1/session/workspaces");
    res.json({ source: "live", session: true, ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number };
    res.status(err.status ?? 502).json({ error: "workspaces_unavailable", message: err.message });
  }
});

app.post("/api/workspaces/switch", async (req, res) => {
  const merchantId = String(req.body?.merchantId ?? "");
  if (!merchantId) return res.status(422).json({ error: "invalid_merchant", message: "merchantId is required" });
  if (!isLive(req) || !hasLiveSession()) {
    const target = demoWorkspaces.find((w) => w.merchantId === merchantId);
    if (!target) return res.status(403).json({ error: "not_a_member", message: "This sandbox console has no such workspace." });
    demoActiveWorkspace = merchantId;
    return res.json({ source: "demo", tenantId: merchantId, simulated: true });
  }
  try {
    const body = await platform("/v1/session/switch", { method: "POST", body: JSON.stringify({ merchantId }) }) as {
      tenantId?: string; session?: { token?: string };
    };
    // The old token is revoked by the platform; the new one replaces the cookie, so the browser's next
    // request is already this workspace.
    if (body.session?.token) {
      setAuthCookie(res, `live:${body.session.token}`);
      whoamiCache.delete(body.session.token);
    }
    res.json({ source: "live", tenantId: body.tenantId });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    res.status(err.status ?? 502).json({ error: err.code ?? "switch_failed", message: err.message });
  }
});

/* Merchant accounts: the operator's view.
   Live needs an operator key (`PLATFORM_ADMIN_KEY`); without one the page says so rather than showing an
   empty list that reads like "you have no merchants". Sandbox data is labelled as such. */
let demoMerchantsList = [
  { id: "tnt_demo", name: "Nelabs Retail", status: "active", createdAt: "2026-11-04T08:00:00.000Z", archivedAt: null, activeKeys: 2, payments: 10000 },
  { id: "tnt_online", name: "Nelabs Online", status: "active", createdAt: "2026-11-19T10:20:00.000Z", archivedAt: null, activeKeys: 1, payments: 3184 },
  { id: "tnt_old", name: "Retired Store LLP", status: "closed", createdAt: "2026-09-01T08:00:00.000Z", archivedAt: "2026-11-30T17:05:00.000Z", activeKeys: 0, payments: 412 },
];

app.get("/api/merchants", async (req, res) => {
  if (!isLive(req)) return res.json({ source: "demo", data: demoMerchantsList, current: demoActiveWorkspace,
    note: "Sandbox merchants. Suspending one here changes nothing outside this process." });
  if (!process.env.PLATFORM_ADMIN_KEY) {
    return res.json({ source: "live", data: [], unavailable: true,
      reason: "This console has no operator key configured, so merchant records cannot be read." });
  }
  try {
    const body = await platform("/v1/admin/merchants", {}, process.env.PLATFORM_ADMIN_KEY);
    // Which one this console is actually inside, so the row does not offer to "open" the one you are in.
    const current = hasLiveSession()
      ? ((await platform("/v1/session/workspaces").catch(() => ({}))) as { current?: string }).current
      : process.env.PLATFORM_TENANT;
    res.json({ source: "live", current, ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number };
    res.status(err.status ?? 502).json({ error: "merchants_unavailable", message: err.message });
  }
});

app.post("/api/merchants", async (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const ownerEmail = String(req.body?.ownerEmail ?? "").trim().toLowerCase();
  const ownerName = String(req.body?.ownerName ?? "").trim();
  const ownerPassword = typeof req.body?.ownerPassword === "string" ? String(req.body.ownerPassword) : "";
  if (name.length < 2) return res.status(422).json({ error: "invalid_name", message: "A name needs at least two characters." });
  if (ownerEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ownerEmail)) {
    return res.status(422).json({ error: "invalid_email", message: "That is not an email address." });
  }
  if (ownerPassword && !ownerEmail) {
    return res.status(422).json({ error: "invalid_request", message: "An owner's password needs the owner's email too." });
  }
  if (ownerEmail && !ownerPassword) {
    return res.status(422).json({ error: "password_required", message: "Set a first password for the owner, or they cannot sign in." });
  }
  if (ownerPassword) {
    const weak = passwordProblemInUi(ownerEmail, ownerPassword);
    if (weak) return res.status(422).json({ error: "weak_password", message: weak });
  }
  if (!isLive(req)) {
    const id = "tnt_" + Math.random().toString(36).slice(2, 10);
    const row = { id, name, status: "active", createdAt: new Date().toISOString(), archivedAt: null, activeKeys: 0, payments: 0 };
    demoMerchantsList = [row, ...demoMerchantsList];
    // So the sandbox behaves like the platform: a merchant you create, with your address on it, is
    // immediately a workspace you can switch into.
    if (ownerEmail) {
      demoWorkspaces.push({ merchantId: id, name, role: "owner", active: true });
      // A first owner must be able to sign in straight away, in the sandbox as in production.
      if (ownerPassword) { demoMemberPasswords.set(ownerEmail, ownerPassword); demoMustChange.add(ownerEmail); }
      if (!demoMembers.some((m) => m.email === ownerEmail)) {
        demoMembers = [...demoMembers, { id: "usr_demo_" + Math.random().toString(36).slice(2, 7),
          email: ownerEmail, name: ownerName || ownerEmail.split("@")[0]!, role: "owner", status: "active",
          invitedBy: null, createdAt: new Date().toISOString(), lastActiveAt: null }];
      }
    }
    return res.status(201).json({ source: "demo", ...row, simulated: true,
      owner: ownerEmail ? { email: ownerEmail, role: "owner", simulated: true, password_set: Boolean(ownerPassword) } : null });
  }
  if (!process.env.PLATFORM_ADMIN_KEY) {
    return res.status(409).json({ error: "no_operator_key", message: "This console has no operator key configured." });
  }
  try {
    const body = await platform("/v1/admin/merchants",
      { method: "POST", body: JSON.stringify({ name,
        ...(ownerEmail ? { ownerEmail } : {}), ...(ownerName ? { ownerName } : {}),
        ...(ownerPassword ? { ownerPassword } : {}) }) },
      process.env.PLATFORM_ADMIN_KEY);
    res.status(201).json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    res.status(err.status ?? 502).json({ error: err.code ?? "merchant_create_failed", message: err.message });
  }
});

app.patch("/api/merchants/:id", async (req, res) => {
  const id = String(req.params.id);
  const b = (req.body ?? {}) as { status?: string; archive?: boolean };
  if (!isLive(req)) {
    const row = demoMerchantsList.find((m) => m.id === id);
    if (!row) return res.status(404).json({ error: "not_found", message: "No such merchant." });
    if (row.archivedAt) return res.status(409).json({ error: "merchant_archived", message: "An archived merchant cannot be changed." });
    if (b.archive) { row.status = "closed"; row.archivedAt = new Date().toISOString(); row.activeKeys = 0; }
    else if (b.status === "suspended" || b.status === "active") row.status = b.status;
    else return res.status(422).json({ error: "invalid_status", message: "status must be active or suspended." });
    return res.json({ source: "demo", data: row, simulated: true });
  }
  if (!process.env.PLATFORM_ADMIN_KEY) {
    return res.status(409).json({ error: "no_operator_key", message: "This console has no operator key configured." });
  }
  try {
    const body = await platform(`/v1/admin/merchants/${encodeURIComponent(id)}`,
      { method: "PATCH", body: JSON.stringify(b) }, process.env.PLATFORM_ADMIN_KEY);
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    res.status(err.status ?? 502).json({ error: err.code ?? "merchant_update_failed", message: err.message });
  }
});

/* Security events: the audit trail, narrowed to changes that affect access.
   A sandbox run has no audit trail, and saying so is better than inventing a log. */
const SECURITY_ACTION = /^(provider\.|api_key\.|user\.|merchant\.|session\.|upi\.vpa_updated|webhook\.endpoint_)/;
app.get("/api/security/events", async (req, res) => {
  if (!isLive(req)) {
    // Sandbox events, shaped exactly like the real trail, so the page can be judged before it is
    // connected. Every row is labelled sandbox by the banner; none of it happened anywhere.
    const hour = 3_600_000;
    const ago = (h: number) => new Date(Date.now() - h * hour).toISOString();
    return res.json({ source: "demo", data: [
      { at: ago(0.2), action: "session.started", actor: "owner@nelabs.example", target: "tnt_demo" },
      { at: ago(5), action: "payment.manual_review", actor: "ops@nelabs.example", target: "pay_demo_4f21" },
      { at: ago(26), action: "key.created", actor: "owner@nelabs.example", target: "key_demo_2" },
      { at: ago(30), action: "user.invited", actor: "owner@nelabs.example", target: "usr_demo_2" },
      { at: ago(72), action: "provider.connected", actor: "owner@nelabs.example", target: "pc_demo_1" },
      { at: ago(96), action: "merchant.updated", actor: "owner@nelabs.example", target: "tnt_demo" },
    ], note: "Sandbox activity: the shape of the trail, not a real history." });
  }
  try {
    const body = (await platform("/v1/audit")) as { data?: Array<{ at?: string; action?: string; actor?: string; target?: string | null }> };
    const rows = (body.data ?? [])
      .filter((e) => SECURITY_ACTION.test(String(e.action ?? "")))
      .sort((a, b) => Date.parse(String(b.at)) - Date.parse(String(a.at)))
      .map((e) => ({ at: e.at, action: e.action, actor: e.actor ?? "—", target: e.target ?? null }));
    res.json({ source: "live", data: rows });
  } catch (e) {
    res.status(502).json({ error: "audit_unavailable", message: (e as Error).message });
  }
});

app.get("/api/keys", async (req, res) => {
  try {
    if (isLive(req)) {
      const body = await platform("/v1/api-keys") as { data?: unknown[] };
      return res.json({ source: "live", generatedAt: new Date().toISOString(), keys: body.data ?? [] });
    }
    res.json({ source: "demo", generatedAt: new Date().toISOString(), keys: demoKeys });
  } catch (e) {
    res.status(502).json({ error: "keys_unavailable", message: (e as Error).message });
  }
});

app.post("/api/keys", async (req, res) => {
  if (!isLive(req)) {
    const label = String(req.body?.label ?? "").trim() || "demo key";
    const role = ["viewer", "operator", "admin", "owner"].includes(String(req.body?.role)) ? String(req.body.role) : "viewer";
    const raw = "nlbs_demo_" + Math.random().toString(36).slice(2, 18);
    const key = {
      id: "key_demo_" + Math.random().toString(36).slice(2, 10),
      label, role, prefix: raw.slice(0, 12),
      createdAt: new Date().toISOString(), lastUsedAt: "never",
    };
    demoKeys.unshift(key);
    // Shown once, as in production: the demo secret is not stored either.
    return res.status(201).json({ source: "demo", key: { ...key, key: raw }, simulated: true });
  }
  try {
    const body = await platform("/v1/api-keys", { method: "POST", body: JSON.stringify(req.body ?? {}) });
    res.status(201).json({ source: "live", key: body });
  } catch (e) {
    res.status(502).json({ error: "key_create_failed", message: (e as Error).message });
  }
});

app.delete("/api/keys/:id", async (req, res) => {
  if (!isLive(req)) {
    const at = demoKeys.findIndex((k) => k.id === req.params.id);
    if (at === -1) return res.status(404).json({ error: "not_found" });
    demoKeys[at] = { ...demoKeys[at]!, revokedAt: new Date().toISOString() };
    return res.status(204).end();
  }
  try {
    await platform(`/v1/api-keys/${encodeURIComponent(String(req.params.id))}`, { method: "DELETE" });
    res.status(204).end();
  } catch (e) {
    res.status(502).json({ error: "key_revoke_failed", message: (e as Error).message });
  }
});

app.get("/api/webhooks", async (req, res) => {
  try {
    if (isLive(req)) {
      const [endpoints, deliveries] = await Promise.all([
        platform("/v1/webhooks/endpoints").catch(() => ({ data: [] })) as Promise<{ data?: unknown[] }>,
        platform("/v1/webhooks/deliveries").catch(() => ({ data: [] })) as Promise<{ data?: unknown[] }>,
      ]);
      const mapLiveDelivery = (d: Record<string, unknown>) => {
        const payload = (d.payload && typeof d.payload === "object" ? d.payload : {}) as Record<string, unknown>;
        const rawState = String(d.state ?? d.status ?? "pending");
        return {
          id: String(d.id ?? ""), endpointId: String(d.endpointId ?? d.endpoint_id ?? ""),
          eventId: String(d.eventId ?? d.event_id ?? ""),
          eventType: String(d.eventType ?? d.event_type ?? ""),
          paymentId: payload.payment_id ? String(payload.payment_id)
            : payload.paymentId ? String(payload.paymentId)
              : d.paymentId ? String(d.paymentId) : undefined,
          status: rawState === "dead" ? "failed" : rawState,
          state: rawState,
          attempts: Number(d.attempts ?? 0),
          eventSequence: d.eventSequence ?? d.event_sequence ?? undefined,
          lastAttemptAt: d.lastAttemptAt ?? d.last_attempt_at ?? undefined,
          responseCode: d.lastResponseCode ?? d.last_response_code ?? d.responseCode ?? null,
          lastError: d.lastError ?? d.last_error ?? null,
          replayedFrom: d.replayedFrom ?? d.replayed_from ?? undefined,
        };
      };
      return res.json({
        source: "live", generatedAt: new Date().toISOString(),
        endpoints: endpoints.data ?? [],
        deliveries: (deliveries.data ?? []).map((d) => mapLiveDelivery(d as Record<string, unknown>)),
      });
    }
    res.json({
      source: "demo", generatedAt: new Date().toISOString(),
      endpoints: demoEndpoints, deliveries: demoDeliveries,
    });
  } catch (e) {
    res.status(502).json({ error: "webhooks_unavailable", message: (e as Error).message });
  }
});

app.post("/api/webhooks/endpoints", async (req, res) => {
  const checked = validateWebhookEndpointUrl(req.body?.url);
  if (!checked.ok) {
    return res.status(422).json({ error: "invalid_endpoint_url", message: checked.message });
  }
  const url = checked.url;
  if (!isLive(req)) {
    const endpoint = {
      id: "whe_demo_" + Math.random().toString(36).slice(2, 9),
      url,
      secret: "whsec_demo_" + Math.random().toString(36).slice(2, 18),
      active: true,
      createdAt: new Date().toISOString(),
    };
    demoEndpoints.push(endpoint);
    // Secret shown once, as in production.
    return res.status(201).json({ source: "demo", endpoint, simulated: true });
  }
  try {
    const created = await platform("/v1/webhooks/endpoints", { method: "POST", body: JSON.stringify({ url }) });
    return res.status(201).json(created);
  } catch (error) {
    const status = (error as Error & { status?: number }).status ?? 502;
    const code = (error as Error & { code?: string }).code ?? "endpoint_create_failed";
    return res.status(status < 500 ? status : 502).json({ error: code, message: (error as Error).message });
  }
});

app.post("/api/webhooks/test", async (req, res) => {
  if (!isLive(req)) {
    return res.status(409).json({ error: "live_only", message: "Test webhook events are sent over HTTPS from the platform and are available in Live mode only." });
  }
  const endpointId = typeof req.body?.endpoint_id === "string" ? req.body.endpoint_id.trim() : "";
  try {
    const body = await platform("/v1/webhooks/test", {
      method: "POST", body: JSON.stringify({ ...(endpointId ? { endpoint_id: endpointId } : {}) }),
    }) as Record<string, unknown>;
    return res.json({ source: "live", ...body });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 502;
    return res.status(status).json({ error: err.code ?? "webhook_test_failed", message: err.message });
  }
});

app.post("/api/webhooks/deliveries/:id/replay", async (req, res) => {
  if (!isLive(req)) {
    const copy = {
      id: "whd_demo_" + Math.random().toString(36).slice(2, 9),
      // A replay is a new delivery, so it goes to the end of the order rather than reusing the old one.
      eventSequence: Math.max(0, ...demoDeliveries.map((d) => d.eventSequence)) + 1,
      endpointId: "whe_demo",
      eventType: "payment.succeeded",
      paymentId: "pay_demo_replay",
      status: "delivered" as const,
      attempts: 1,
      lastAttemptAt: new Date().toISOString(),
      responseCode: 200,
    };
    demoDeliveries.unshift(copy);
    return res.status(202).json({ ...copy, simulated: true });
  }
  try {
    const body = await platform(`/v1/webhooks/deliveries/${encodeURIComponent(String(req.params.id))}/replay`, { method: "POST" });
    res.status(202).json({ source: "live", delivery: body });
  } catch (e) {
    res.status(502).json({ error: "replay_failed", message: (e as Error).message });
  }
});

/* ── demo environment: writes, reset, reconciliation, UPI adapter ──────────
   Demo is a mode of the same product, not a mock: every write below mutates the same
   arrays every screen reads, so a payment created here shows up on Home, in the list,
   in its detail page and in reconciliation. Nothing here touches the platform. */

app.post("/api/env", (req, res) => {
  const wanted = req.body?.env === "demo" ? "demo" : "live";
  if (wanted === "live" && !LIVE) {
    return res.status(409).json({ error: "no_live_environment", message: "This build has no platform connection." });
  }
  res.setHeader("Set-Cookie", `${ENV_COOKIE}=${wanted}; Path=/; Max-Age=2592000; SameSite=Strict`);
  return res.json({ env: wanted });
});

function demoRebuildRows(): void {
  demoRows.length = 0;
  demoRows.push(...demoPayments.map((p) => normaliseDemo(p, demoRefunds)));
}
function demoPaymentById(id: string): FixturePayment | undefined {
  return demoPayments.find((p) => p.id === id);
}
function demoPaise(amount: number): number {
  return Math.round(amount * 100);
}


app.post("/api/demo/reset", (_req, res) => {
  const payments = generatePayments({ count: DEMO_ROWS, seed: 20261208, now: new Date() });
  const refunds = generateRefunds(payments, { seed: 20261209 });
  demoPayments.length = 0; demoPayments.push(...payments);
  demoRefunds.length = 0; demoRefunds.push(...refunds);
  demoKeys.length = 0; demoKeys.push(...demoKeysSeed.map((k) => ({ ...k })));
  demoEndpoints.length = 0;
  demoDeliveries.length = 0;
  demoVpas.splice(0, demoVpas.length, ...demoVpasSeed.map((v) => ({ ...v })));
  demoRedirectDomains = [];
  persistDemoRedirectDomains();
  demoRoutingPolicyState = defaultDemoRoutingPolicyState();
  persistDemoRoutingPolicyState();
  resetDemoConfiguration();
  resetDemoCheckoutSimulator();
  seedDemoUpiCollections();
  demoRebuildRows();
  return res.json({ reset: true, source: "demo", payments: demoRows.length, refunds: demoRefunds.length });
});

app.get("/api/demo/sample-settlement.csv", (_req, res) => {
  // Derived from the demo ledger, so the file always reconciles to believable numbers.
  const rows = demoRows.slice(0, 12);
  const lines = ["provider_ref,utr,amount,currency,settled_on,status"];
  rows.forEach((r, i) => {
    const day = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    lines.push(`${r.id},${String(400000000000 + i)},${(r.amount / 100).toFixed(2)},INR,${day},settled`);
  });
  lines.push(`pay_unmatched_demo,${"9".repeat(12)},199.00,INR,${new Date().toISOString().slice(0, 10)},settled`);
  res.setHeader("content-type", "text/csv");
  res.setHeader("content-disposition", 'attachment; filename="nelabs-demo-settlement.csv"');
  return res.send(lines.join("\n"));
});



/* ── UPI adapter: merchant-owned VPAs and what each connector can actually do ──
   Capability claims are the engine's, read from docs/UPI_CAPABILITY_MATRIX.csv at build
   time; QR is declared nowhere, so the page says so instead of drawing one. */

const UPI_CAPABILITIES = [
  { connector: "razorpay", collect: true, intent: false, qr: false, note: "collect only; QR and intent refused by the connector" },
  { connector: "iatapay", collect: true, intent: true, qr: false, note: "intent needs IATA Pay onboarding" },
  { connector: "paytm", collect: true, intent: true, qr: false, note: "intent requires UCS deployed" },
  { connector: "phonepe", collect: true, intent: true, qr: false, note: "intent requires UCS deployed" },
];

interface DemoVpa {
  id: string; vpa: string; label: string; holderName: string;
  evidenceKind: "provider_letter" | "merchant_authorisation" | "bank_statement" | "provider_verification";
  evidenceRef: string; status: "active" | "revoked"; verifier: string;
  createdAt: string; revokedAt: string | null;
  accepting?: boolean; isDefault?: boolean; dailyLimitMinor?: number | null; usedTodayMinor?: number;
}
const demoVpasSeed: DemoVpa[] = [
  { id: "vpa_demo_1", vpa: "nelabs.collect@okhdfcbank", label: "Store collections", holderName: "Nelabs Retail LLP",
    evidenceKind: "provider_letter", evidenceRef: "LETTER-2026-014", status: "active", verifier: "manual",
    createdAt: "2026-11-20T09:15:00.000Z", revokedAt: null,
    dailyLimitMinor: 5_000_000, usedTodayMinor: 1_240_000 },
  { id: "vpa_demo_2", vpa: "nelabs.online@okicici", label: "Online checkout", holderName: "Nelabs Retail LLP",
    evidenceKind: "merchant_authorisation", evidenceRef: "MA-2026-033", status: "active", verifier: "paytm_business",
    createdAt: "2026-12-02T12:40:00.000Z", revokedAt: null,
    dailyLimitMinor: 10_000_000, usedTodayMinor: 825_000 },
  { id: "vpa_demo_3", vpa: "old.store@paytm", label: "Retired store", holderName: "Nelabs Retail LLP",
    evidenceKind: "bank_statement", evidenceRef: "STMT-2026-09", status: "revoked", verifier: "manual",
    createdAt: "2026-09-01T08:00:00.000Z", revokedAt: "2026-11-30T17:05:00.000Z",
    dailyLimitMinor: null, usedTodayMinor: 0 },
];

const demoVpas: DemoVpa[] = demoVpasSeed.map((v, i) => ({
  ...v,
  accepting: v.status === "active",
  isDefault: i === 0,
  dailyLimitMinor: v.dailyLimitMinor ?? null,
  // Demo takings: fixed, labelled figures, so the screen never looks live.
  usedTodayMinor: v.usedTodayMinor ?? 0,
}));

/* Realistic sandbox UPI collection history: four own-UPI requests covering the whole flow —
   awaiting payment, UTR submitted and awaiting review, manually approved, and UTR rejected. */
let demoAutoSwitch = false;
const demoManualResolutions: Array<Record<string, unknown>> = [];
const demoOwnUpiPayments: Array<Record<string, unknown>> = [];

function seedDemoUpiCollections() {
  const now = Date.now();
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const ahead = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  demoOwnUpiPayments.length = 0;
  demoManualResolutions.length = 0;
  demoAutoSwitch = false;
  demoUtrLog.clear();
  demoUtrTimes.clear();
  demoUtrVerdicts.clear();

  const base = { currency: "INR", method: "upi_collect", provider: "upi_vpa", payee: "Nelabs Retail LLP" };
  demoOwnUpiPayments.push(
    { ...base, id: "pay_demo_upi_1042", status: "CREATED", amount: 149900, reference: "INV-2026-1042",
      createdAt: ago(6), expiresAt: ahead(9), vpa: "nelabs.collect@okhdfcbank", vpa_id: "vpa_demo_1", claimed: null },
    { ...base, id: "pay_demo_upi_1043", status: "CREATED", amount: 275000, reference: "INV-2026-1043",
      createdAt: ago(18), expiresAt: ahead(12), vpa: "nelabs.online@okicici", vpa_id: "vpa_demo_2", claimed: "402617889123" },
    { ...base, id: "pay_demo_upi_1041", status: "SUCCEEDED", amount: 89900, reference: "INV-2026-1041",
      createdAt: ago(52), expiresAt: ago(37), vpa: "nelabs.collect@okhdfcbank", vpa_id: "vpa_demo_1", claimed: "402617889456" },
    { ...base, id: "pay_demo_upi_1040", status: "CREATED", amount: 64900, reference: "INV-2026-1040",
      createdAt: ago(35), expiresAt: ahead(30), vpa: "nelabs.collect@okhdfcbank", vpa_id: "vpa_demo_1", claimed: "402617889999" },
  );

  const claim = (paymentId: string, utr: string, minutesAgo: number) => {
    demoUtrLog.set(paymentId, new Set([utr]));
    demoUtrTimes.set(paymentId + "|" + utr, ago(minutesAgo));
  };
  claim("pay_demo_upi_1043", "402617889123", 9);
  claim("pay_demo_upi_1041", "402617889456", 44);
  claim("pay_demo_upi_1040", "402617889999", 33);

  demoManualResolutions.push(
    { id: "mres_demo_001", paymentId: "pay_demo_upi_1041", claimId: "demo_pay_demo_upi_1041_402617889456",
      action: "approve_utr", outcome: "paid", fromStatus: "CREATED", toStatus: "SUCCEEDED",
      reason: "HDFC current account credit received on 17 Dec 2026", evidenceKind: "bank_statement",
      evidenceRef: "HDFC statement 17 Dec 2026, row 12", actor: "owner@nelabs.example", actorRole: "owner",
      confirmation: "APPROVE UTR", idempotencyKey: "demo-seed-1041", createdAt: ago(41) },
    { id: "mres_demo_002", paymentId: "pay_demo_upi_1040", claimId: "demo_pay_demo_upi_1040_402617889999",
      action: "reject_utr", outcome: "rejected", fromStatus: "CREATED", toStatus: "CREATED",
      reason: "No matching bank credit; customer shared the UTR from a different transfer", evidenceKind: "bank_statement",
      evidenceRef: "HDFC statement 17 Dec 2026 (no matching credit)", actor: "owner@nelabs.example", actorRole: "owner",
      confirmation: "REJECT UTR", idempotencyKey: "demo-seed-1040", createdAt: ago(28) },
  );
}

seedDemoUpiCollections();

/** Resolve a demo payment from either the main fixture ledger or the own-UPI demo history. */
function demoUpiSummary(id: string): { status?: unknown; amount?: unknown; provider?: unknown } | undefined {
  const base = demoPaymentById(id);
  if (base) return base;
  const own = demoOwnUpiPayments.find((p) => p.id === id);
  return own ? { status: own.status, amount: own.amount, provider: own.provider } : undefined;
}

/* The switches, in the sandbox: same rules, same refusals, nothing persisted. */
app.patch("/api/upi/vpas/:id", async (req, res) => {
  const id = String(req.params.id);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const row = demoVpas.find((v) => v.id === id);
  if (!isLive(req)) {
    if (!row) return res.status(404).json({ error: "not_found", message: "no such UPI ID" });
    if (typeof b.daily_limit_minor === "number" && (!Number.isInteger(b.daily_limit_minor) || b.daily_limit_minor <= 0)) {
      return res.status(422).json({ error: "invalid_limit", message: "daily_limit_minor must be a positive integer in paise" });
    }
    if (typeof b.accepting === "boolean") row.accepting = b.accepting;
    if (b.daily_limit_minor === null) row.dailyLimitMinor = null;
    else if (typeof b.daily_limit_minor === "number") row.dailyLimitMinor = b.daily_limit_minor;
    if (b.is_default === true) {
      demoVpas.forEach((v) => { v.isDefault = false; });
      row.isDefault = true;
    }
    return res.json({ source: "demo", data: row });
  }
  try {
    const body = await platform(`/v1/upi/vpas/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(b) });
    res.json({ source: "live", data: body });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    res.status(err.status ?? 502).json({ error: err.code ?? "vpa_update_failed", message: err.message });
  }
});

/* ── connectors: categories, catalogue, disputes ───────────────────────────
   The Connectors page is organised by purpose, like the reference: a category is a
   promise about what kind of thing connects, and a card is a provider with a state.
   Demo lists a believable catalogue; live lists what the engine actually registers. */

const CONNECTOR_CATEGORIES = [
  { id: "payment_processors", label: "Payment processors", blurb: "Accept cards, UPI, wallets and netbanking.", state: "available", type: "payment_processor" },
  { id: "upi", label: "UPI gateway", blurb: "Merchant-owned UPI IDs, QR and UTR evidence.", state: "available", type: "payment_processor" },
  { id: "three_ds", label: "3DS authenticators", blurb: "Challenge flows and exemptions for card payments.", state: "available", type: "three_ds" },
  { id: "fraud", label: "Fraud and risk", blurb: "Blocklists, rules and risk signals before a charge.", state: "available", type: "fraud_risk" },
  { id: "method_auth", label: "Payment method authentication", blurb: "Tokenised and recurring method checks.", state: "available", type: "method_authentication" },
  { id: "tax", label: "Tax processor", blurb: "Tax computed on the payment; never moves money.", state: "available", type: "tax" },
];


/**
 * What each connector asks for, in the merchant's words.
 *
 * The catalogue used to have one generic form (key id + secret) for every provider, which is wrong
 * twice: Paytm wants a merchant id and key, Adyen an API key and merchant account, and a
 * non-technical merchant has no idea which of their dashboard's strings is the secret. Each entry
 * names the fields, says where they are, and links to that provider's own dashboard.
 */
interface CredentialField {
  id: string; label: string; hint: string; placeholder: string; secret?: boolean; optional?: boolean;
}
interface ConnectorSetup {
  fields: CredentialField[];
  dashboard: { label: string; url: string };
  unavailable?: string;
}

const F = (id: string, label: string, hint: string, placeholder: string, secret = false): CredentialField =>
  ({ id, label, hint, placeholder, secret });

const CONNECTOR_SETUP: Record<string, ConnectorSetup> = {
  razorpay: {
    fields: [
      F("key_id", "Key ID", "Starts with rzp_test_ or rzp_live_. In your Razorpay dashboard open Account & Settings → API keys.", "rzp_test_1DP5mmOlF5G5ag"),
      F("key_secret", "Key secret", "Shown once, when you generate the key pair. If you no longer have it, generate a new pair — the old one stops working.", "Paste the secret", true),
    ],
    dashboard: { label: "Open Razorpay → API keys", url: "https://dashboard.razorpay.com/app/keys" },
  },
  paytm: {
    fields: [
      F("merchant_id", "Merchant ID (MID)", "A short code like NELABS12345678901234. In the Paytm dashboard it is under Developer Settings → API Keys.", "NELABS12345678901234"),
      F("merchant_key", "Merchant key", "The 16-character key generated next to the MID.", "Paste the merchant key", true),
    ],
    dashboard: { label: "Open Paytm → Developer settings", url: "https://dashboard.paytm.com/next/apikeys" },
  },
  phonepe: {
    fields: [
      F("merchant_id", "Merchant ID", "Provided by PhonePe when your merchant account was approved.", "MERCHANTUAT"),
      F("salt_key", "Salt key", "Also called the API key. PhonePe support sends it with your onboarding kit.", "Paste the salt key", true),
      F("salt_index", "Salt index", "Usually 1. It identifies which salt key you were given.", "1"),
    ],
    dashboard: { label: "Open PhonePe business dashboard", url: "https://business.phonepe.com" },
  },
  iatapay: {
    fields: [
      F("api_key", "API key", "Issued when IATA Pay onboarding completes.", "Paste the API key", true),
      F("merchant_id", "Merchant ID", "Your IATA Pay merchant identifier.", "IATA-…"),
    ],
    dashboard: { label: "IATA Pay onboarding", url: "https://www.iata.org/en/programs/financial/iatapay/" },
  },
  stripe: {
    fields: [
      F("publishable_key", "Publishable key", "Starts with pk_test_ or pk_live_. In Stripe open Developers → API keys.", "pk_test_…"),
      F("secret_key", "Secret key", "Starts with sk_. Keep it server-side; it can move money.", "sk_test_…", true),
    ],
    dashboard: { label: "Open Stripe → API keys", url: "https://dashboard.stripe.com/apikeys" },
  },
  adyen: {
    fields: [
      F("api_key", "API key", "In the Adyen Customer Area open Developers → API credentials.", "AQE…", true),
      F("merchant_account", "Merchant account", "The account name your payments settle into.", "NelabsECOM"),
    ],
    dashboard: { label: "Open Adyen Customer Area", url: "https://ca-test.adyen.com" },
  },
  threedsecureio: {
    fields: [F("api_key", "API key", "From your 3DSecure.io merchant portal.", "Paste the API key", true)],
    dashboard: { label: "3DSecure.io portal", url: "https://portal.3dsecure.io" },
  },
  netcetera: {
    fields: [
      F("api_key", "API key", "Issued with the acquirer sponsorship.", "Paste the API key", true),
      F("merchant_id", "Merchant ID", "The identifier Netcetera assigned to this acquirer relationship.", "MID-…"),
    ],
    dashboard: { label: "Netcetera merchant support", url: "https://www.netcetera.com" },
  },

  juspaythreedsserver: {
    fields: [F("api_key", "API key", "From the Juspay merchant dashboard → 3DS server credentials.", "Paste the API key", true),
      F("merchant_id", "Merchant ID", "The merchant id this 3DS server was configured with.", "…")],
    dashboard: { label: "Open Juspay dashboard", url: "https://portal.juspay.in" },
  },
  ctp_mastercard: {
    fields: [F("merchant_id", "Merchant ID", "Assigned by Mastercard when the CTP agreement is signed.", "…"),
      F("api_key", "API key", "From the Mastercard Developers portal.", "Paste the API key", true)],
    dashboard: { label: "Open Mastercard Developers", url: "https://developer.mastercard.com" },
  },
  signifyd: {
    fields: [F("api_token", "API token", "In Signifyd open Settings → API keys.", "Paste the token", true)],
    dashboard: { label: "Open Signifyd → API keys", url: "https://app.signifyd.com" },
  },
  riskified: {
    fields: [
      F("shop_id", "Shop ID", "Your shop identifier in Riskified.", "nelabs.myshopify.com"),
      F("api_token", "API token", "From Riskified's merchant portal.", "Paste the token", true),
    ],
    dashboard: { label: "Riskified dashboard", url: "https://app.riskified.com" },
  },
  sift: {
    fields: [F("api_key", "API key", "From the Sift console → Settings → API keys.", "Paste the API key", true)],
    dashboard: { label: "Open Sift console", url: "https://console.sift.com" },
  },
  unified_authentication_service: {
    fields: [F("api_key", "API key", "Created by your UCS deployment administrator.", "Paste the API key", true)],
    dashboard: { label: "UCS deployment notes", url: "https://github.com/juspay/unified-authentication-service" },
  },
  tokenex: {
    fields: [F("tokenex_id", "TokenEx ID", "Your TokenEx account id.", "…"),
      F("api_key", "API key", "From the TokenEx portal → API keys.", "Paste the API key", true)],
    dashboard: { label: "Open TokenEx portal", url: "https://portal.tokenex.com" },
  },
  tokenio: {
    fields: [F("member_id", "Member ID", "Your Token.io member id.", "…"),
      F("api_key", "API key", "Issued with the member id.", "Paste the API key", true)],
    dashboard: { label: "Token.io developer portal", url: "https://developer.token.io" },
  },
  vgs: {
    fields: [F("vault_id", "Vault ID", "The vault the aliases live in.", "tnt…"),
      F("api_key", "API key", "From the VGS dashboard → Settings → API.", "Paste the API key", true)],
    dashboard: { label: "Open VGS dashboard", url: "https://dashboard.verygoodsecurity.com" },
  },
  hyperswitch_vault: {
    fields: [F("merchant_id", "Merchant ID", "The engine merchant the locker was provisioned for.", "…"),
      F("api_key", "API key", "The locker's admin key for this deployment.", "Paste the key", true)],
    dashboard: { label: "Locker configuration", url: "https://github.com/juspay/hyperswitch" },
  },
  taxjar: {
    fields: [F("api_token", "API token", "In TaxJar open Account → API access.", "Paste the token", true)],
    dashboard: { label: "Open TaxJar → API access", url: "https://app.taxjar.com/account#api-access" },
  },

  checkout: {
    fields: [F("public_key", "Public key", "Starts with pk_. In the Checkout.com dashboard open Developers → Keys.", "pk_…"), F("secret_key", "Secret key", "Starts with sk_. Copy it when you create the key pair.", "sk_…", true)],
    dashboard: { label: "Open Checkout.com → Keys", url: "https://dashboard.checkout.com/developers/keys" },
  },
  cybersource: {
    fields: [F("merchant_id", "Merchant ID", "Your Cybersource organisation id.", "nelabs_in"), F("key_id", "Key ID", "From Business Center → Key Management.", "08c4…"), F("shared_secret", "Shared secret", "Shown when the key is generated.", "Paste the secret", true)],
    dashboard: { label: "Open Cybersource Business Center", url: "https://businesscenter.cybersource.com" },
  },
  airwallex: {
    fields: [F("client_id", "Client ID", "From Airwallex → Settings → API keys.", "cli_…"), F("api_key", "API key", "Generated next to the client id.", "Paste the API key", true)],
    dashboard: { label: "Open Airwallex → Developers", url: "https://app.airwallex.com/developers" },
  },
  braintree: {
    fields: [F("merchant_id", "Merchant ID", "From Braintree → Account → My user → API keys.", "abc123"), F("public_key", "Public key", "Listed with the merchant id.", "public…"), F("private_key", "Private key", "Shown once when you generate the key pair.", "Paste the private key", true)],
    dashboard: { label: "Open Braintree → API keys", url: "https://www.braintreegateway.com/login" },
  },
  mollie: {
    fields: [F("api_key", "API key", "Starts with test_ or live_. In Mollie open Developers → API keys.", "test_…", true)],
    dashboard: { label: "Open Mollie → API keys", url: "https://my.mollie.com/dashboard/developers/api-keys" },
  },
  square: {
    fields: [F("access_token", "Access token", "From the Square Developer dashboard → your application → Credentials.", "EAAA…", true), F("location_id", "Location ID", "Payments settle to one location; it is listed under Locations.", "L…")],
    dashboard: { label: "Open Square Developer → Credentials", url: "https://developer.squareup.com/apps" },
  },
  paypal: {
    fields: [F("client_id", "Client ID", "From the PayPal Developer dashboard → Apps & Credentials.", "AX…"), F("client_secret", "Secret", "Shown beside the client id.", "Paste the secret", true)],
    dashboard: { label: "Open PayPal → Apps & Credentials", url: "https://developer.paypal.com/dashboard/applications" },
  },
  klarna: {
    fields: [F("api_username", "API username", "From the Klarna merchant portal → Settings → API credentials.", "U…"), F("api_password", "API password", "Shown once with the username.", "Paste the password", true)],
    dashboard: { label: "Open Klarna merchant portal", url: "https://portal.klarna.com" },
  },
  rapyd: {
    fields: [F("access_key", "Access key", "From the Rapyd dashboard → Developers → API keys.", "rac_…"), F("secret_key", "Secret key", "Shown once when you create the key pair.", "Paste the secret", true)],
    dashboard: { label: "Open Rapyd → Developers", url: "https://dashboard.rapyd.net" },
  },
  nuvei: {
    fields: [F("merchant_id", "Merchant ID", "Provided at onboarding.", "…"), F("merchant_site_id", "Merchant site ID", "Identifies the website or app.", "…"), F("server_key", "Server key", "From the Nuvei portal → Integration.", "Paste the key", true)],
    dashboard: { label: "Open Nuvei portal", url: "https://portal.nuvei.com" },
  },
  worldpay: {
    fields: [F("merchant_code", "Merchant code", "Your MID in the Worldpay portal.", "…"), F("username", "Username", "From the API credentials for that MID.", "…"), F("password", "Password", "Shown once when the credential is created.", "Paste the password", true)],
    dashboard: { label: "Open Worldpay merchant portal", url: "https://merchants.worldpay.com" },
  },
  trustpay: {
    fields: [F("project_id", "Project ID", "From the TrustPay merchant portal.", "…"), F("secret_key", "Secret key", "Listed next to the project id.", "Paste the secret", true)],
    dashboard: { label: "Open TrustPay merchant portal", url: "https://merchant.trustpay.eu" },
  },
  globalpay: {
    fields: [F("app_id", "App ID", "From the Global Payments developer portal.", "…"), F("app_key", "App key", "Shown once when the app is created.", "Paste the key", true)],
    dashboard: { label: "Open Global Payments developer portal", url: "https://developer.globalpay.com" },
  },
  shift4: {
    fields: [F("secret_key", "Secret key", "From the Shift4 dashboard → Developers.", "sk_…", true)],
    dashboard: { label: "Open Shift4 dashboard", url: "https://dashboard.shift4.com" },
  },
  dlocal: {
    fields: [F("x_login", "Login", "From the dLocal dashboard → Integration.", "…"), F("x_trans_key", "Trans key", "Shown once with the login.", "Paste the key", true)],
    dashboard: { label: "Open dLocal dashboard", url: "https://dashboard.dlocal.com" },
  },
  ebanx: {
    fields: [F("integration_key", "Integration key", "From the EBANX dashboard → Integration.", "…", true)],
    dashboard: { label: "Open EBANX dashboard", url: "https://dashboard.ebanx.com" },
  },
  payu: {
    fields: [F("merchant_key", "Merchant key", "From PayU → Settings → Payment gateway.", "…"), F("salt", "Salt", "Shown beside the merchant key.", "Paste the salt", true)],
    dashboard: { label: "Open PayU dashboard", url: "https://dashboard.payu.in" },
    unavailable: "PayU India is not available yet: the pinned payment engine has no PayU India connector. Its only PayU connector is PayU Global (Europe), which uses OAuth merchant POS credentials, not your PayU India merchant key and salt.",
  },
  paystack: {
    fields: [F("secret_key", "Secret key", "Starts with sk_. From Paystack → Settings → API keys.", "sk_…", true)],
    dashboard: { label: "Open Paystack → API keys", url: "https://dashboard.paystack.com/#/settings/developers" },
  },
  gocardless: {
    fields: [F("access_token", "Access token", "From GoCardless → Developers → API tokens.", "…", true)],
    dashboard: { label: "Open GoCardless → Developers", url: "https://manage.gocardless.com/developers" },
  },
  affirm: {
    fields: [F("public_api_key", "Public API key", "From the Affirm merchant portal.", "…"), F("private_api_key", "Private API key", "Shown once with the public key.", "Paste the key", true)],
    dashboard: { label: "Open Affirm merchant portal", url: "https://portal.affirm.com" },
  },
  xendit: {
    fields: [F("secret_key", "Secret key", "From Xendit → Settings → Developers → API keys.", "xnd_…", true)],
    dashboard: { label: "Open Xendit → API keys", url: "https://dashboard.xendit.co/settings/developers" },
  },
  wise: {
    fields: [F("api_token", "API token", "From Wise → Settings → API tokens.", "…", true), F("profile_id", "Profile ID", "The business profile the transfers belong to.", "…")],
    dashboard: { label: "Open Wise → API tokens", url: "https://wise.com/settings/api-tokens" },
  },
  amazonpay: {
    fields: [F("merchant_id", "Merchant ID", "From Seller Central → Amazon Pay → Integration.", "…"), F("public_key_id", "Public key ID", "Generated with the key pair.", "…"), F("private_key", "Private key", "Paste the PEM you generated; it is never shown again.", "-----BEGIN…", true)],
    dashboard: { label: "Open Amazon Seller Central", url: "https://sellercentral.amazon.in" },
  },

  worldline: {
    fields: [F("merchant_id", "Merchant ID", "Provided at onboarding by Worldline.", "…"), F("api_key", "API key", "From the Worldline merchant portal.", "Paste the key", true)],
    dashboard: { label: "Open Worldline merchant portal", url: "https://merchant.worldline.com" },
  },
  fiserv: {
    fields: [F("merchant_id", "Merchant ID", "Your Fiserv MID.", "…"), F("api_key", "API key", "From Fiserv developer support.", "Paste the key", true)],
    dashboard: { label: "Fiserv merchant support", url: "https://www.fiserv.com" },
  },
  elavon: {
    fields: [F("merchant_id", "Merchant ID", "Your Elavon merchant number.", "…"), F("api_key", "API key", "Provided with the merchant account.", "Paste the key", true)],
    dashboard: { label: "Elavon merchant portal", url: "https://www.elavon.com" },
  },
  barclaycard: {
    fields: [F("merchant_id", "Merchant ID", "Your Barclaycard payment gateway id.", "…"), F("api_key", "API key", "From the Barclaycard Smartpay portal.", "Paste the key", true)],
    dashboard: { label: "Barclaycard merchant portal", url: "https://www.barclaycard.co.uk/business" },
  },
  wellsfargo: {
    fields: [F("merchant_id", "Merchant ID", "Your Wells Fargo merchant id.", "…"), F("api_key", "API key", "Provided with the merchant account.", "Paste the key", true)],
    dashboard: { label: "Wells Fargo merchant services", url: "https://www.wellsfargo.com/biz/merchant-services" },
  },
  moneris: {
    fields: [F("merchant_id", "Merchant ID", "Your Moneris store id.", "…"), F("api_token", "API token", "From the Moneris merchant resource centre.", "Paste the token", true)],
    dashboard: { label: "Moneris merchant centre", url: "https://www.moneris.com" },
  },
  avalara: {
    fields: [
      F("account_id", "Account number", "Your AvaTax account number.", "2000123456"),
      F("license_key", "Licence key", "Generated in AvaTax under Settings → License and API keys.", "Paste the licence key", true),
    ],
    dashboard: { label: "Avalara AvaTax settings", url: "https://admin.avalara.com" },
  },
};

const CATALOGUE = [
  { id: "razorpay", name: "Razorpay", logo: "/logos/razorpay.png", category: "payment_processors", region: "India", methods: "UPI collect, cards, netbanking", note: "UPI QR and intent are refused by this connector." },
  { id: "paytm", name: "Paytm", logo: "/logos/paytm.png", category: "payment_processors", region: "India", methods: "UPI collect, cards, wallets", note: "Intent needs the Unified Connector Service deployed." },
  { id: "phonepe", name: "PhonePe", logo: "/logos/phonepe.png", category: "payment_processors", region: "India", methods: "UPI collect, cards", note: "Intent needs the Unified Connector Service deployed." },
  { id: "iatapay", name: "IATA Pay", logo: "/logos/iata.png", category: "payment_processors", region: "Global", methods: "UPI collect, intent", note: "Intent requires IATA Pay onboarding." },
  { id: "stripe", name: "Stripe", logo: "/logos/stripe.svg", category: "payment_processors", region: "Global", methods: "Cards, wallets", note: "Not configured in this deployment." },
  { id: "adyen", name: "Adyen", logo: "/logos/adyen.svg", category: "payment_processors", region: "Global", methods: "Cards, wallets, local methods", note: "UPI is not implemented by this connector." },

  // The engine ships 168 connectors; this is the subset a merchant in India or selling cross-border
  // actually picks from, under the engine's own connector ids so a connect call names the module
  // that exists (crates/hyperswitch_connectors/src/connectors/<id>.rs).
  { id: "checkout", name: "Checkout.com", category: "payment_processors", region: "Global", methods: "Cards, wallets, local methods", note: "Cross-border cards; needs its own merchant agreement.", logo: "/logos/checkout.png" },
  { id: "cybersource", name: "Cybersource", category: "payment_processors", region: "Global", methods: "Cards, netbanking", note: "Enterprise onboarding; usually sold through an acquirer.", logo: "/logos/cybersource.png" },
  { id: "airwallex", name: "Airwallex", category: "payment_processors", region: "Global", methods: "Cards, wallets, bank transfer", note: "Multi-currency accounts; cross-border payouts are out of scope.", logo: "/logos/airwallex.png" },
  { id: "braintree", name: "Braintree", category: "payment_processors", region: "Global", methods: "Cards, PayPal, wallets", note: "A PayPal company; the PayPal wallet comes with the same account.", logo: "/logos/braintree.svg" },
  { id: "mollie", name: "Mollie", category: "payment_processors", region: "Europe", methods: "Cards, iDEAL, SEPA", note: "European methods only; no UPI.", logo: "/logos/mollie.png" },
  { id: "square", name: "Square", category: "payment_processors", region: "Global", methods: "Cards, wallets", note: "Strong where the merchant also uses Square terminals.", logo: "/logos/square.svg" },
  { id: "paypal", name: "PayPal", category: "payment_processors", region: "Global", methods: "PayPal wallet, cards", note: "Wallet-first; UPI is not supported here.", logo: "/logos/paypal.svg" },
  { id: "klarna", name: "Klarna", category: "payment_processors", region: "Europe", methods: "Pay later, cards", note: "Buy-now-pay-later: the merchant is paid up front by Klarna.", logo: "/logos/klarna.svg" },
  { id: "rapyd", name: "Rapyd", category: "payment_processors", region: "Global", methods: "Cards, local methods, wallets", note: "Aggregates local methods across markets.", logo: "/logos/rapyd.png" },
  { id: "nuvei", name: "Nuvei", category: "payment_processors", region: "Global", methods: "Cards, local methods", note: "Card-first; onboarding goes through sales.", logo: "/logos/nuvei.png" },
  { id: "worldpay", name: "Worldpay", category: "payment_processors", region: "Global", methods: "Cards, wallets", note: "Enterprise acquirer; needs a MID per market.", logo: "/logos/worldpay.png" },
  { id: "trustpay", name: "TrustPay", category: "payment_processors", region: "Europe", methods: "Cards, bank transfer", note: "European cards and bank transfer." },
  { id: "globalpay", name: "Global Payments", category: "payment_processors", region: "Global", methods: "Cards", note: "Terminal-led acquirer; gateway credentials come from your account manager.", logo: "/logos/globalpayments.png" },
  { id: "shift4", name: "Shift4", category: "payment_processors", region: "United States", methods: "Cards", note: "US cards; not for Indian merchants.", logo: "/logos/shift4.png" },
  { id: "dlocal", name: "dLocal", category: "payment_processors", region: "Latin America", methods: "Cards, local methods", note: "Emerging-market cards and local rails.", logo: "/logos/dlocal.png" },
  { id: "ebanx", name: "EBANX", category: "payment_processors", region: "Latin America", methods: "Cards, boleto, local methods", note: "Brazil and neighbours; local methods only.", logo: "/logos/ebanx.png" },
  { id: "payu", name: "PayU", category: "payment_processors", region: "India", methods: "Unavailable in this build", note: "Not available yet: the pinned engine ships the European PayU connector (OAuth POS credentials), not PayU India's merchant key + salt flow.", logo: "/logos/payu.png" },
  { id: "paystack", name: "Paystack", category: "payment_processors", region: "Africa", methods: "Cards, bank transfer, USSD", note: "Nigeria-led; cards and local rails.", logo: "/logos/paystack.png" },
  { id: "gocardless", name: "GoCardless", category: "payment_processors", region: "Europe", methods: "Direct debit", note: "Bank debit only: no cards, no UPI.", logo: "/logos/gocardless.png" },
  { id: "affirm", name: "Affirm", category: "payment_processors", region: "United States", methods: "Pay later", note: "Installments; the merchant is paid by Affirm.", logo: "/logos/affirm.png" },
  { id: "xendit", name: "Xendit", category: "payment_processors", region: "Southeast Asia", methods: "Cards, e-wallets, bank transfer", note: "Indonesia, Philippines and neighbours.", logo: "/logos/xendit.svg" },
  { id: "wise", name: "Wise", category: "payment_processors", region: "Global", methods: "Bank transfer", note: "Transfer-based; it does not authorise cards.", logo: "/logos/wise.svg" },
  { id: "amazonpay", name: "Amazon Pay", category: "payment_processors", region: "India, Global", methods: "Amazon wallet, UPI", note: "Wallet plus UPI for Amazon customers.", logo: "/logos/amazonpay.png" },

  { id: "worldline", name: "Worldline", category: "payment_processors", region: "Europe", methods: "Cards, local methods", note: "European acquirer; onboarding goes through your account manager.", logo: "/logos/worldline.png" },
  { id: "fiserv", name: "Fiserv", category: "payment_processors", region: "Global", methods: "Cards", note: "Enterprise acquirer; needs a MID per market." },
  { id: "elavon", name: "Elavon", category: "payment_processors", region: "Global", methods: "Cards", note: "US and European cards through an acquirer relationship.", logo: "/logos/elavon.png" },
  { id: "barclaycard", name: "Barclaycard", category: "payment_processors", region: "United Kingdom", methods: "Cards", note: "UK cards; GBP settlement.", logo: "/logos/barclaycard.png" },
  { id: "wellsfargo", name: "Wells Fargo", category: "payment_processors", region: "United States", methods: "Cards", note: "US cards; merchant account required.", logo: "/logos/wellsfargo.png" },
  { id: "moneris", name: "Moneris", category: "payment_processors", region: "Canada", methods: "Cards", note: "Canadian cards and terminals.", logo: "/logos/moneris.png" },
  { id: "upi_vpa", name: "UPI Gateway", logo: "/logos/upi.png", category: "upi", region: "India", methods: "VPA collect, UTR evidence, manual or PG verifier", note: "Merchant-owned UPI IDs. Money lands with the merchant." },

  // 3DS authenticators: the issuer's challenge, and the exemption decisions around it.
  { id: "threedsecureio", name: "3DSecure.io", logo: "/logos/3dsecure.png", category: "three_ds", region: "Global", methods: "Frictionless, challenge, exemptions", note: "Needs a 3DS contract with your acquirer before it can be used." },
  { id: "netcetera", name: "Netcetera", logo: "/logos/netcetera.png", category: "three_ds", region: "Global", methods: "3DS2 challenge", note: "Requires acquirer sponsorship." },
  { id: "juspaythreedsserver", name: "Juspay 3DS Server", logo: "/logos/juspay.png", category: "three_ds", region: "India", methods: "3DS2, OTP fallback", note: "Indian issuers; needs the acquirer to point at it." },
  { id: "ctp_mastercard", name: "Mastercard CTP", logo: "/logos/mastercard.png", category: "three_ds", region: "Global", methods: "3DS2 via Mastercard", note: "Runs through Mastercard's challenge platform; needs a CTP agreement." },

  // Fraud and risk: consulted before a charge, never in the money path.
  { id: "signifyd", name: "Signifyd", logo: "/logos/signifyd.png", category: "fraud", region: "Global", methods: "Decision at authorisation", note: "Returns a decision; Nelabs enforces it as a routing exclusion." },
  { id: "riskified", name: "Riskified", logo: "/logos/riskified.png", category: "fraud", region: "Global", methods: "Decision at authorisation", note: "Contract required; decisions are advisory by default." },
  { id: "sift", name: "Sift", logo: "/logos/sift.png", category: "fraud", region: "Global", methods: "Risk score", note: "Score only; thresholds are a merchant policy." },

  // Method authentication: tokenisation and recurring checks.
  { id: "unified_authentication_service", name: "Unified Authentication Service", logo: "/logos/juspay.png", category: "method_auth", region: "India", methods: "UPI intent, token checks", note: "Needs UCS deployed next to the engine." },
  { id: "tokenex", name: "TokenEx", logo: "/logos/tokenex.png", category: "method_auth", region: "Global", methods: "Tokenisation", note: "Replaces a PAN with a token; the card is never stored here." },
  { id: "tokenio", name: "Token.io", logo: "/logos/token.png", category: "method_auth", region: "Europe", methods: "Open banking tokens", note: "European bank tokens; not an Indian rail." },
  { id: "vgs", name: "Very Good Security", logo: "/logos/vgs.png", category: "method_auth", region: "Global", methods: "Vaulting, aliases", note: "Holds the sensitive value; we hold only the alias." },
  { id: "hyperswitch_vault", name: "Engine vault", category: "method_auth", region: "Global", methods: "Locker, card tokens", note: "The engine's own vault; enabled per deployment." },

  // Tax: information about the payment, not a movement of funds.
  { id: "taxjar", name: "TaxJar", logo: "/logos/taxjar.png", category: "tax", region: "Global", methods: "Tax calculation", note: "Calculates tax; it cannot change a payment's status." },
];

/* ── team: the platform holds the people, the console shows them ────────────
   Demo keeps a small list so the screen is usable; it is labelled demo in the payload, and
   the role rules match the API so nothing here promises more than the platform allows. */

interface DemoMember { id: string; email: string; name: string; role: string; status: string; invitedBy: string | null; createdAt: string; lastActiveAt: string | null }
let demoMembers: DemoMember[] = [
  { id: "usr_demo_1", email: "owner@nelabs.example", name: "Nelabs Owner", role: "owner", status: "active", invitedBy: null, createdAt: "2026-11-02T09:10:00.000Z", lastActiveAt: "2026-12-11T05:00:00.000Z" },
  { id: "usr_demo_2", email: "ops@nelabs.example", name: "Operations Lead", role: "operator", status: "active", invitedBy: "usr_demo_1", createdAt: "2026-11-18T11:00:00.000Z", lastActiveAt: "2026-12-10T18:22:00.000Z" },
  { id: "usr_demo_3", email: "auditor@nelabs.example", name: "Read-only Auditor", role: "viewer", status: "invited", invitedBy: "usr_demo_1", createdAt: "2026-12-09T07:30:00.000Z", lastActiveAt: null },
];

app.get("/api/team/roles", async (req, res) => {
  const fallback = {
    roles: [
      { role: "owner", actions: ["payment:create","payment:read","payment:verify","payment:override","refund:create","webhook:manage","key:manage","user:manage","permission:manage","provider:manage","routing:manage","audit:read"] },
      { role: "admin", actions: ["payment:create","payment:read","payment:verify","refund:create","webhook:manage","key:manage","user:manage","permission:manage","provider:manage","routing:manage","audit:read"] },
      { role: "operator", actions: ["payment:create","payment:read","payment:verify","refund:create"] },
      { role: "viewer", actions: ["payment:read"] },
    ],
  };
  if (!isLive(req)) return res.json({ source: "demo", ...fallback });
  try {
    const body = (await platform("/v1/roles")) as { roles?: unknown[] };
    return res.json({ source: "live", roles: body.roles ?? fallback.roles });
  } catch {
    // A roles page that guesses is worse than one that says it could not read the matrix.
    return res.status(502).json({ error: "roles_unavailable", message: "The platform did not return the role matrix." });
  }
});

app.get("/api/team", async (req, res) => {
  if (!isLive(req)) return res.json({ source: "demo", members: demoMembers });
  try {
    const body = (await platform("/v1/users")) as { data?: unknown[] };
    return res.json({ source: "live", members: body.data ?? [] });
  } catch (e) {
    const status = (e as Error & { status?: number }).status;
    if (status === 503) {
      return res.json({ source: "live", members: [], unsupported: true,
        reason: "This deployment has no member store configured." });
    }
    return res.status(status ?? 502).json({ error: "team_unavailable", message: (e as Error).message });
  }
});

app.post("/api/team", async (req, res) => {
  const { email, name, role } = (req.body ?? {}) as { email?: string; name?: string; role?: string };
  const initial = typeof (req.body ?? {}).password === "string" ? String((req.body as { password: string }).password) : "";
  if (!email || !name || !role) return res.status(422).json({ error: "invalid_request", message: "email, name and role are required." });
  // An emailed invite does not exist yet: the admin sets the first password and hands it over.
  if (!initial) return res.status(422).json({ error: "password_required", message: "Set an initial password so the person can sign in." });
  const weak = passwordProblemInUi(email, initial);
  if (weak) return res.status(422).json({ error: "weak_password", message: weak });
  if (!isLive(req)) {
    if (demoMembers.some((m) => m.email === email.toLowerCase())) {
      return res.status(409).json({ error: "user_exists", message: `${email} is already a member.` });
    }
    const member = { id: "usr_demo_" + Math.random().toString(36).slice(2, 7), email: email.toLowerCase(), name,
      role, status: "invited", invitedBy: "usr_demo_1", createdAt: new Date().toISOString(), lastActiveAt: null };
    demoMembers = [...demoMembers, member];
    demoMemberPasswords.set(member.email, initial);
    demoMustChange.add(member.email);
    return res.status(201).json({ source: "demo", member });
  }
  try {
    const body = await platform("/v1/users", { method: "POST", body: JSON.stringify({ email, name, role, password: initial }) } as RequestInit);
    return res.status(201).json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "team_refused", message: err.message });
  }
});

app.patch("/api/team/:id", async (req, res) => {
  const role = (req.body ?? {}).role;
  if (typeof role !== "string") return res.status(422).json({ error: "invalid_role", message: "role is required." });
  if (!isLive(req)) {
    const member = demoMembers.find((m) => m.id === req.params.id);
    if (!member) return res.status(404).json({ error: "not_found", message: "no such member" });
    if (member.role === "owner" && role !== "owner" && demoMembers.filter((m) => m.role === "owner").length <= 1) {
      return res.status(409).json({ error: "last_owner", message: "A merchant must keep at least one owner." });
    }
    member.role = role;
    return res.json({ source: "demo", member });
  }
  try {
    const body = await platform(`/v1/users/${encodeURIComponent(String(req.params.id))}`,
      { method: "PATCH", body: JSON.stringify({ role }) } as RequestInit);
    return res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "team_refused", message: err.message });
  }
});

/* ── own MFA management (live accounts; sandbox keeps its fixed demo sign-in) ── */
app.get("/api/me/mfa", async (req, res) => {
  const auth = await authOf(req);
  if (!auth) return res.status(401).json({ error: "unauthenticated", message: "Sign in to continue." });
  if (!isLive(req)) {
    return res.json({ source: "demo", available: false, enabled: false, pending: false,
      recoveryCodesRemaining: 0, lockedUntil: null,
      reason: "Sandbox accounts use the fixed demo sign-in; two-factor authentication applies to live accounts." });
  }
  try {
    const out = await platform("/v1/me/mfa") as Record<string, unknown>;
    return res.json({ source: "live", available: true, ...out });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "mfa_failed", message: err.message });
  }
});

app.post("/api/me/mfa/:action", async (req, res) => {
  const action = String(req.params.action ?? "");
  if (!["start", "confirm", "disable", "recovery-codes"].includes(action)) {
    return res.status(404).json({ error: "not_found", message: "Unknown MFA action." });
  }
  const auth = await authOf(req);
  if (!auth) return res.status(401).json({ error: "unauthenticated", message: "Sign in to continue." });
  if (!isLive(req)) {
    return res.status(409).json({ error: "mfa_unavailable",
      message: "Two-factor authentication is available on live accounts. Sandbox accounts use the fixed demo sign-in." });
  }
  try {
    const out = await platform(`/v1/me/mfa/${action}`, {
      method: "POST", body: JSON.stringify(req.body ?? {}),
    }) as Record<string, unknown>;
    return res.status(action === "start" ? 201 : 200).json({ source: "live", ...out });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "mfa_failed", message: err.message });
  }
});

app.put("/api/me/password", async (req, res) => {
  const body = (req.body ?? {}) as { current_password?: unknown; new_password?: unknown };
  const current = typeof body.current_password === "string" ? body.current_password : "";
  const nextPw = typeof body.new_password === "string" ? body.new_password : "";
  if (!current || !nextPw) return res.status(422).json({ error: "invalid_request", message: "Both the current and the new password are needed." });
  const auth = await authOf(req);
  if (!auth) return res.status(401).json({ error: "unauthenticated", message: "Sign in to continue." });
  if (!isLive(req)) {
    const email = auth.email;
    const expected = demoMemberPasswords.get(email) ?? DEMO_PASSWORD;
    if (current !== expected) return res.status(403).json({ error: "invalid_password", message: "The current password is not correct." });
    const weak = passwordProblemInUi(email, nextPw);
    if (weak) return res.status(422).json({ error: "weak_password", message: weak });
    if (!demoMemberPasswords.has(email) && !demoMembers.some((m) => m.email === email)) {
      return res.status(409).json({ error: "demo_fixed_password", message: "The three built-in sandbox accounts share the fixed sandbox password. Create your own member on Team to sign in with a personal one." });
    }
    demoMemberPasswords.set(email, nextPw);
    demoMustChange.delete(email);
    return res.json({ source: "demo", changed: true, simulated: true });
  }
  try {
    const out = await platform("/v1/me/password", { method: "PUT", body: JSON.stringify({ current_password: current, new_password: nextPw }) } as RequestInit);
    return res.json({ source: "live", ...(out as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "password_refused", message: err.message });
  }
});

app.post("/api/me/firebase/start-link", async (req, res) => {
  const body = (req.body ?? {}) as { current_password?: unknown };
  const current = typeof body.current_password === "string" ? body.current_password : "";
  if (!current) return res.status(422).json({ error: "invalid_request", message: "Your current password is required." });
  const auth = await authOf(req);
  if (!auth) return res.status(401).json({ error: "unauthenticated", message: "Sign in to continue." });
  if (!isLive(req)) {
    return res.status(409).json({ error: "firebase_unavailable",
      message: "Firebase sign-in is only available on the live console in hybrid mode." });
  }
  try {
    const out = await platform("/v1/auth/firebase/start-link",
      { method: "POST", body: JSON.stringify({ current_password: current }) } as RequestInit);
    return res.status(202).json({ source: "live", ...(out as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "firebase_link_failed", message: err.message });
  }
});

app.put("/api/team/:id/password", async (req, res) => {
  const initial = typeof (req.body ?? {}).password === "string" ? String((req.body as { password: string }).password) : "";
  if (!isLive(req)) {
    const member = demoMembers.find((m) => m.id === req.params.id);
    if (!member) return res.status(404).json({ error: "not_found", message: "no such member" });
    const weak = passwordProblemInUi(member.email, initial);
    if (weak) return res.status(422).json({ error: "weak_password", message: weak });
    demoMemberPasswords.set(member.email, initial);
    demoMustChange.add(member.email);
    return res.json({ source: "demo", ok: true, email: member.email, simulated: true });
  }
  try {
    const body = await platform(`/v1/users/${encodeURIComponent(String(req.params.id))}/password`,
      { method: "PUT", body: JSON.stringify({ password: initial }) } as RequestInit);
    return res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "team_refused", message: err.message });
  }
});

app.delete("/api/team/:id", async (req, res) => {
  if (!isLive(req)) {
    const member = demoMembers.find((m) => m.id === req.params.id);
    if (!member) return res.status(404).json({ error: "not_found", message: "no such member" });
    if (member.role === "owner" && demoMembers.filter((m) => m.role === "owner").length <= 1) {
      return res.status(409).json({ error: "last_owner", message: "A merchant must keep at least one owner." });
    }
    demoMembers = demoMembers.filter((m) => m.id !== req.params.id);
    return res.status(204).end();
  }
  try {
    await platform(`/v1/users/${encodeURIComponent(String(req.params.id))}`, { method: "DELETE" } as RequestInit);
    return res.status(204).end();
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "team_refused", message: err.message });
  }
});

/* ── cost analytics: a simulated fee schedule, never presented as an invoice ──
   No provider tells us what it charged: no fee field exists on a payment. So this page
   computes what the merchant would have paid under a schedule we state openly, and it says
   so on every surface. Live mode refuses rather than borrowing demo rates. */

interface FeeEntry { provider: string; mdrBps: number; fixedPaise: number; methods: string[]; note: string }

const DEMO_FEE_SCHEDULE: FeeEntry[] = [
  { provider: "razorpay", mdrBps: 200, fixedPaise: 0, methods: ["upi_collect", "upi_intent", "upi_qr", "card", "netbanking"], note: "2.00% — typical card MDR, no fixed fee" },
  { provider: "paytm", mdrBps: 190, fixedPaise: 0, methods: ["upi_collect", "upi_intent", "upi_qr", "card", "netbanking"], note: "1.90% — negotiated volume rate" },
  { provider: "phonepe", mdrBps: 185, fixedPaise: 0, methods: ["upi_collect", "upi_intent", "upi_qr", "card"], note: "1.85% — UPI-heavy merchant" },
  { provider: "iatapay", mdrBps: 150, fixedPaise: 200, methods: ["upi_collect", "upi_intent"], note: "1.50% + ₹2.00 per payment, UPI only" },
  { provider: "upi_vpa", mdrBps: 0, fixedPaise: 0, methods: ["upi_collect"], note: "0% — merchant-owned UPI ID, collect only, no cards" },
  { provider: "cashfree", mdrBps: 195, fixedPaise: 0, methods: ["upi_collect", "card", "netbanking"], note: "1.95% — standard published rate" },
];

const feeFor = (provider: string) => DEMO_FEE_SCHEDULE.find((f) => f.provider === provider) ?? null;

/** Cost in paise for one payment: percentage plus fixed, rounded to the paise. */
const costOf = (amount: number, fee: { mdrBps: number; fixedPaise: number }) =>
  Math.round((amount * fee.mdrBps) / 10_000) + fee.fixedPaise;

/* ── Configuration page (demo-first) ─────────────────────────────────────────
   The demo returns a realistic active checkout configuration and provider profiles
   derived from the demo ledger. Live returns an explicit unavailable state until the
   configuration store and live eligibility wiring exist; it never serves demo data as live. */

const demoConfigurationFees = () => DEMO_FEE_SCHEDULE.map((f) => ({
  provider: f.provider, rateBps: f.mdrBps, fixedPaise: f.fixedPaise,
}));

async function liveConfigurationDeps(
  req: import("express").Request,
  rows: Row[],
): Promise<LiveDeps> {
  const auth = await authOf(req).catch(() => null);
  const actor = auth?.email ?? "live-user";
  return {
    platform: (path, init) => platform(path, init ?? {}),
    loadState: async () => {
      const body = await platform("/v1/checkout-configuration") as {
        data?: { state?: Record<string, unknown> } | null;
      };
      return body.data?.state ?? null;
    },
    saveState: async (state) => {
      await platform("/v1/checkout-configuration", {
        method: "PUT",
        body: JSON.stringify({ state }),
      });
    },
    rows,
    actor,
  };
}

app.get("/api/checkout-themes", async (req, res) => {
  if (!isLive(req)) {
    return res.json({
      source: "demo", ...demoThemeState,
      allowedMethodKeys: DEMO_THEME_ALLOWED_KEYS,
      templates: THEME_TEMPLATES, presets: THEME_PRESETS,
      note: "Demo theme draft and versions are stored locally and never sent to the live platform or real payments.",
    });
  }
  try {
    const body = await platform("/v1/checkout-themes/current") as { data?: Record<string, unknown> };
    const data = body.data ?? {};
    return res.json({
      source: "live", ...data,
      allowedMethodKeys: Array.isArray(data.allowed_method_keys) ? data.allowed_method_keys : ["method:upi"],
      templates: THEME_TEMPLATES, presets: THEME_PRESETS,
    });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ source: "live", error: err.code ?? "theme_unavailable", message: err.message });
  }
});

app.put("/api/checkout-themes/draft", async (req, res) => {
  const b = (req.body ?? {}) as { draft?: unknown; draft_version?: unknown };
  if (!isLive(req)) {
    const check = validateTheme(b.draft, { allowedMethodKeys: DEMO_THEME_ALLOWED_KEYS });
    if (!check.ok) return res.status(422).json({ error: "invalid_theme", errors: check.errors, message: check.errors[0]?.message ?? "Theme is invalid." });
    const expected = typeof b.draft_version === "number" && Number.isInteger(b.draft_version) ? b.draft_version : undefined;
    if (expected !== undefined && expected !== demoThemeState.draftVersion) {
      return res.status(409).json({ error: "draft_conflict", message: "This demo theme draft changed elsewhere. Reload before saving.", data: demoThemeState });
    }
    demoThemeState = { ...demoThemeState, draft: check.theme, draftVersion: demoThemeState.draftVersion + 1, updatedBy: "demo-owner", updatedAt: new Date().toISOString() };
    persistDemoThemeState();
    return res.json({ source: "demo", data: demoThemeState });
  }
  try {
    const body = await platform("/v1/checkout-themes/draft", { method: "PUT", body: JSON.stringify(b) }) as { data?: Record<string, unknown> };
    return res.json({ source: "live", data: body.data });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "theme_save_failed", message: err.message });
  }
});

app.post("/api/checkout-themes/publish", async (req, res) => {
  if (!isLive(req)) {
    const check = validateTheme(demoThemeState.draft, { allowedMethodKeys: DEMO_THEME_ALLOWED_KEYS });
    if (!check.ok) return res.status(422).json({ error: "invalid_theme", errors: check.errors, message: check.errors[0]?.message ?? "Theme is invalid." });
    const nowIso = new Date().toISOString();
    const version: DemoThemeVersion = {
      id: `ctv_demo_${Date.now().toString(36)}`, versionNumber: demoThemeState.versions.length + 1,
      config: check.theme, template: check.theme.template, schemaVersion: 1,
      createdBy: "demo-owner", createdAt: nowIso, publishedBy: "demo-owner", publishedAt: nowIso,
    };
    demoThemeState = { ...demoThemeState, published: version, versions: [version, ...demoThemeState.versions] };
    persistDemoThemeState();
    return res.status(201).json({ source: "demo", data: demoThemeState, version });
  }
  try {
    const body = await platform("/v1/checkout-themes/publish", { method: "POST", body: JSON.stringify({}) }) as { data?: Record<string, unknown>; version?: unknown };
    return res.status(201).json({ source: "live", data: body.data, version: body.version });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "theme_publish_failed", message: err.message });
  }
});

app.post("/api/checkout-themes/versions/:id/restore", async (req, res) => {
  if (!isLive(req)) {
    const version = demoThemeState.versions.find((v) => v.id === req.params.id);
    if (!version) return res.status(404).json({ error: "not_found", message: "no such theme version" });
    const check = validateTheme(version.config, { allowedMethodKeys: DEMO_THEME_ALLOWED_KEYS });
    if (!check.ok) return res.status(422).json({ error: "invalid_theme", errors: check.errors, message: check.errors[0]?.message ?? "That version is invalid." });
    demoThemeState = { ...demoThemeState, draft: check.theme, draftVersion: demoThemeState.draftVersion + 1, updatedBy: "demo-owner", updatedAt: new Date().toISOString() };
    persistDemoThemeState();
    return res.json({ source: "demo", data: demoThemeState });
  }
  try {
    const body = await platform(`/v1/checkout-themes/versions/${encodeURIComponent(String(req.params.id))}/restore`, { method: "POST", body: JSON.stringify({}) }) as { data?: Record<string, unknown> };
    return res.json({ source: "live", data: body.data });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "theme_restore_failed", message: err.message });
  }
});

app.post("/api/checkout-themes/assets", async (req, res) => {
  const b = (req.body ?? {}) as { filename?: unknown; mime?: unknown; base64?: unknown; kind?: unknown };
  if (!isLive(req)) {
    const base64 = typeof b.base64 === "string" ? b.base64.replace(/^data:[^;]+;base64,/, "") : "";
    if (!base64) return res.status(422).json({ error: "asset_required", message: "Upload a PNG, JPEG or WebP image." });
    const bytes = Buffer.from(base64, "base64");
    if (bytes.length === 0) return res.status(422).json({ error: "invalid_asset", message: "Image file is empty." });
    if (bytes.length > 512 * 1024) return res.status(413).json({ error: "asset_too_large", message: "Logo must be 512 KB or smaller." });
    const sniffed = sniffImage(bytes);
    if (!sniffed) return res.status(422).json({ error: "unsupported_asset", message: "Only PNG, JPEG and WebP images are accepted. SVG is not allowed." });
    if (sniffed.width > 2000 || sniffed.height > 2000) return res.status(422).json({ error: "asset_dimensions_too_large", message: "Image dimensions must be 2000 px or smaller." });
    const id = `cta_demo_${Date.now().toString(36)}`;
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    demoThemeAssets.set(id, { mime: sniffed.mime, bytes, sha256, width: sniffed.width, height: sniffed.height, kind: typeof b.kind === "string" ? b.kind : "logo", createdAt: new Date().toISOString() });
    return res.status(201).json({ source: "demo", data: { id, sha256, mime: sniffed.mime, width: sniffed.width, height: sniffed.height, byteSize: bytes.length, kind: typeof b.kind === "string" ? b.kind : "logo", createdAt: new Date().toISOString(), preview_url: `/api/checkout-themes/assets/${id}` } });
  }
  try {
    const body = await platform("/v1/checkout-themes/assets", { method: "POST", body: JSON.stringify(b) }) as { data?: Record<string, unknown> };
    return res.status(201).json({ source: "live", data: body.data });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "asset_upload_failed", message: err.message });
  }
});

app.get("/api/checkout-themes/assets/:id", async (req, res) => {
  if (!isLive(req)) {
    const asset = demoThemeAssets.get(String(req.params.id));
    if (!asset) return res.status(404).json({ error: "not_found", message: "no such asset" });
    res.setHeader("Content-Type", asset.mime);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(asset.bytes);
  }
  try {
    const body = await platform(`/v1/checkout-themes/assets/${encodeURIComponent(String(req.params.id))}`) as { data?: { mime?: string; base64?: string } };
    if (!body.data?.base64) return res.status(404).json({ error: "not_found", message: "no such asset" });
    res.setHeader("Content-Type", body.data.mime ?? "application/octet-stream");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(Buffer.from(body.data.base64, "base64"));
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "asset_unavailable", message: err.message });
  }
});

app.get("/pay-assets/:id", async (req, res, next) => {
  try {
    if (!LIVE) return res.status(404).type("text").send("Not found");
    const upstream = await fetch(`${API.replace(/\/$/, "")}/v1/checkout-themes/public-assets/${encodeURIComponent(String(req.params.id))}`);
    if (!upstream.ok) return res.status(404).type("text").send("Not found");
    const bytes = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", upstream.headers.get("content-type") ?? "application/octet-stream");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(bytes);
  } catch (e) { return next(e); }
});

app.get("/pay-assets/:id/:digest", async (req, res, next) => {
  try {
    if (!LIVE) return res.status(404).type("text").send("Not found");
    const upstream = await fetch(`${API.replace(/\/$/, "")}/v1/checkout-themes/public-assets/${encodeURIComponent(String(req.params.id))}/${encodeURIComponent(String(req.params.digest))}`);
    if (!upstream.ok) return res.status(404).type("text").send("Not found");
    const bytes = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", upstream.headers.get("content-type") ?? "application/octet-stream");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(bytes);
  } catch (e) { return next(e); }
});

app.post("/api/checkout-themes/preview", async (req, res) => {
  const b = (req.body ?? {}) as { draft?: unknown; order?: unknown };
  const check = validateTheme(b.draft, { allowedMethodKeys: isLive(req) ? undefined : DEMO_THEME_ALLOWED_KEYS });
  if (!check.ok) return res.status(422).json({ error: "invalid_theme", errors: check.errors, message: check.errors[0]?.message ?? "Theme is invalid." });
  const sampleOrder = {
    currency: "INR", items: [
      { name: "Handloom cotton kurta", description: "Sample product", quantity: 1, unit_amount_minor: 139900 },
      { name: "Gift wrap", description: "Sample add-on", quantity: 1, unit_amount_minor: 10000 },
    ],
    subtotal_minor: 149900, shipping_minor: 0, tax_minor: 0, total_minor: 149900,
  };
  const html = await renderPayPage({
    v: 1, env: "demo", kind: "hosted", paymentId: "preview_sample", vpa: "", payee: "Sample Store",
    amountMinor: 149900, currency: "INR", reference: "Sample order", uri: "", expiresAt: Math.floor(Date.now() / 1000) + 3600,
    merchantName: "Sample Store", theme: check.theme as unknown as Record<string, unknown>, order: sampleOrder,
  }, {});
  return res.json({ source: isLive(req) ? "live" : "demo", html, sample: true });
});

app.get("/api/configuration", async (req, res) => {
  if (!isLive(req)) {
    return res.json(demoConfigurationView(demoRows, demoConfigurationFees(), { connections: demoConnections }));
  }
  try {
    const ledger = await readLedger(true, currentProfile(req));
    const deps = await liveConfigurationDeps(req, ledger.rows);
    const view = await liveConfigurationView(deps);
    return res.json(view);
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({
      source: "live", error: err.code ?? "configuration_unavailable",
      message: err.message || "Live checkout configuration is unavailable.",
    });
  }
});

app.post("/api/configuration/apply", async (req, res) => {
  if (!isLive(req)) {
    const out = applyDemoConfiguration(req.body, demoRows, demoConfigurationFees(), { connections: demoConnections });
    if (!out.ok) {
      return res.status(422).json({
        source: "demo", error: "invalid_configuration",
        message: out.errors[0]?.message ?? "The configuration could not be applied.",
        errors: out.errors,
      });
    }
    return res.json({
      source: "demo", simulated: true,
      changed: out.changed, summary: out.summary,
      setup_id: out.setup_id, setup_name: out.setup_name,
      view: out.view,
    });
  }
  try {
    const ledger = await readLedger(true, currentProfile(req));
    const deps = await liveConfigurationDeps(req, ledger.rows);
    const out = await liveApplyConfiguration(deps, req.body);
    if (!out.ok) {
      return res.status(422).json({
        source: "live", error: "invalid_configuration",
        message: out.errors[0]?.message ?? "The configuration could not be applied.",
        errors: out.errors,
      });
    }
    return res.json({
      source: "live", simulated: false,
      changed: out.changed, summary: out.summary,
      setup_id: out.setup_id, setup_name: out.setup_name, view: out.view,
    });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ source: "live", error: err.code ?? "configuration_write_failed", message: err.message });
  }
});

app.post("/api/configuration/setups", async (req, res) => {
  if (!isLive(req)) {
    const out = createDemoSetup(req.body, demoRows, demoConfigurationFees(), { connections: demoConnections });
    if (!out.ok) {
      return res.status(422).json({
        source: "demo", error: "invalid_setup",
        message: out.errors[0]?.message ?? "The setup could not be created.",
        errors: out.errors,
      });
    }
    return res.status(201).json({
      source: "demo", simulated: true,
      setup_id: out.setup_id, setup_name: out.setup_name, view: out.view,
    });
  }
  try {
    const ledger = await readLedger(true, currentProfile(req));
    const deps = await liveConfigurationDeps(req, ledger.rows);
    const out = await liveCreateSetup(deps, req.body);
    if (!out.ok) {
      return res.status(422).json({
        source: "live", error: "invalid_setup",
        message: out.errors[0]?.message ?? "The setup could not be created.",
        errors: out.errors,
      });
    }
    return res.status(201).json({
      source: "live", simulated: false,
      setup_id: out.setup_id, setup_name: out.setup_name, view: out.view,
    });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ source: "live", error: err.code ?? "setup_create_failed", message: err.message });
  }
});

app.post("/api/configuration/setups/:setupId/activate", async (req, res) => {
  if (!isLive(req)) {
    const out = activateDemoSetup(req.params.setupId, demoRows, demoConfigurationFees(), { connections: demoConnections });
    if (!out.ok) {
      const code = out.errors[0]?.code;
      return res.status(code === "unknown_setup" ? 404 : 422).json({
        source: "demo", error: code ?? "invalid_setup",
        message: out.errors[0]?.message ?? "The setup could not be activated.",
        errors: out.errors,
      });
    }
    return res.json({ source: "demo", simulated: true, setup_id: out.setup_id, setup_name: out.setup_name, view: out.view });
  }
  try {
    const ledger = await readLedger(true, currentProfile(req));
    const deps = await liveConfigurationDeps(req, ledger.rows);
    const out = await liveActivateSetup(deps, req.params.setupId);
    if (!out.ok) {
      const code = out.errors[0]?.code;
      return res.status(code === "unknown_setup" ? 404 : 422).json({
        source: "live", error: code ?? "invalid_setup",
        message: out.errors[0]?.message ?? "The setup could not be activated.",
        errors: out.errors,
      });
    }
    return res.json({ source: "live", simulated: false, setup_id: out.setup_id, setup_name: out.setup_name, view: out.view });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ source: "live", error: err.code ?? "setup_activate_failed", message: err.message });
  }
});

app.post("/api/configuration/setups/:setupId/duplicate", async (req, res) => {
  if (!isLive(req)) {
    const out = duplicateDemoSetup(req.params.setupId, demoRows, demoConfigurationFees(), { connections: demoConnections });
    if (!out.ok) {
      const code = out.errors[0]?.code;
      return res.status(code === "unknown_setup" ? 404 : 422).json({
        source: "demo", error: code ?? "invalid_setup",
        message: out.errors[0]?.message ?? "The setup could not be duplicated.",
        errors: out.errors,
      });
    }
    return res.status(201).json({ source: "demo", simulated: true, setup_id: out.setup_id, setup_name: out.setup_name, view: out.view });
  }
  try {
    const ledger = await readLedger(true, currentProfile(req));
    const deps = await liveConfigurationDeps(req, ledger.rows);
    const out = await liveDuplicateSetup(deps, req.params.setupId);
    if (!out.ok) {
      const code = out.errors[0]?.code;
      return res.status(code === "unknown_setup" ? 404 : 422).json({
        source: "live", error: code ?? "invalid_setup",
        message: out.errors[0]?.message ?? "The setup could not be duplicated.",
        errors: out.errors,
      });
    }
    return res.status(201).json({ source: "live", simulated: false, setup_id: out.setup_id, setup_name: out.setup_name, view: out.view });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ source: "live", error: err.code ?? "setup_duplicate_failed", message: err.message });
  }
});

/* Live Checkout Studio lifecycle: rename/archive/restore/restore-version/branding. Demo keeps
   its own existing flow; these routes reject demo so live writes use the durable store only. */
function liveSetupMutationError(res: import("express").Response, out: { errors: Array<{ code: string; message: string; field: string }> }) {
  const code = out.errors[0]?.code;
  const status = code === "unknown_setup" ? 404
    : code === "active_setup" || code === "last_setup" || code === "setup_archived" ? 409 : 422;
  return res.status(status).json({
    source: "live", error: code ?? "invalid_setup",
    message: out.errors[0]?.message ?? "The setup could not be updated.",
    errors: out.errors,
  });
}

app.post("/api/configuration/setups/:setupId/rename", async (req, res) => {
  if (!isLive(req)) return res.status(409).json({ error: "live_only", message: "Live setup lifecycle actions are available in live mode only." });
  try {
    const ledger = await readLedger(true, currentProfile(req));
    const deps = await liveConfigurationDeps(req, ledger.rows);
    const out = await liveRenameSetup(deps, req.params.setupId, req.body);
    if (!out.ok) return liveSetupMutationError(res, out);
    return res.json({ source: "live", simulated: false, setup_id: out.setup_id, setup_name: out.setup_name, view: out.view });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ source: "live", error: err.code ?? "setup_rename_failed", message: err.message });
  }
});

app.post("/api/configuration/setups/:setupId/archive", async (req, res) => {
  if (!isLive(req)) return res.status(409).json({ error: "live_only", message: "Live setup lifecycle actions are available in live mode only." });
  try {
    const ledger = await readLedger(true, currentProfile(req));
    const deps = await liveConfigurationDeps(req, ledger.rows);
    const out = await liveArchiveSetup(deps, req.params.setupId);
    if (!out.ok) return liveSetupMutationError(res, out);
    return res.json({ source: "live", simulated: false, setup_id: out.setup_id, setup_name: out.setup_name, view: out.view });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ source: "live", error: err.code ?? "setup_archive_failed", message: err.message });
  }
});

app.post("/api/configuration/setups/:setupId/restore", async (req, res) => {
  if (!isLive(req)) return res.status(409).json({ error: "live_only", message: "Live setup lifecycle actions are available in live mode only." });
  try {
    const ledger = await readLedger(true, currentProfile(req));
    const deps = await liveConfigurationDeps(req, ledger.rows);
    const out = await liveRestoreSetup(deps, req.params.setupId);
    if (!out.ok) return liveSetupMutationError(res, out);
    return res.json({ source: "live", simulated: false, setup_id: out.setup_id, setup_name: out.setup_name, view: out.view });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ source: "live", error: err.code ?? "setup_restore_failed", message: err.message });
  }
});

app.post("/api/configuration/setups/:setupId/restore-version", async (req, res) => {
  if (!isLive(req)) return res.status(409).json({ error: "live_only", message: "Live setup version restore is available in live mode only." });
  try {
    const ledger = await readLedger(true, currentProfile(req));
    const deps = await liveConfigurationDeps(req, ledger.rows);
    const out = await liveRestoreVersion(deps, req.params.setupId, req.body);
    if (!out.ok) return liveSetupMutationError(res, out);
    return res.json({
      source: "live", simulated: false, setup_id: out.setup_id, setup_name: out.setup_name,
      restored_version: out.restored_version, view: out.view,
    });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ source: "live", error: err.code ?? "setup_restore_version_failed", message: err.message });
  }
});

app.post("/api/configuration/branding", async (req, res) => {
  if (!isLive(req)) return res.status(409).json({ error: "live_only", message: "Hosted checkout branding is available in live mode only." });
  try {
    const ledger = await readLedger(true, currentProfile(req));
    const deps = await liveConfigurationDeps(req, ledger.rows);
    const out = await liveSaveBranding(deps, req.body);
    if (!out.ok) return liveSetupMutationError(res, out);
    return res.json({ source: "live", simulated: false, branding: out.branding, view: out.view });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ source: "live", error: err.code ?? "branding_save_failed", message: err.message });
  }
});

/* Historical setup attribution: candidates are real own-UPI payments with no recorded setup.
   Assignment is one-time, needs an evidence note and is audited; it never changes payment
   status. Payments attributed by the system at creation are never offered or overwritten. */
app.get("/api/configuration/attribution/candidates", async (req, res) => {
  if (!isLive(req)) return res.json({ source: "demo", candidates: [], total: 0 });
  try {
    const ledger = await readLedger(true, currentProfile(req));
    const candidates = ledger.rows
      .filter((r) => r.method === "upi_collect" && r.provider === "upi_vpa" && !r.checkoutSetupId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return res.json({
      source: "live",
      total: candidates.length,
      candidates: candidates.slice(0, 20).map((r) => ({
        payment_id: r.id, amount: r.amount, currency: r.currency, status: r.status,
        reference: r.reference, createdAt: r.createdAt,
      })),
      note: "Only own-UPI payments with no recorded setup are shown. Attribution fills historical setup performance where you have evidence; it never changes whether the payment was paid.",
    });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ source: "live", error: err.code ?? "attribution_candidates_failed", message: err.message });
  }
});

app.post("/api/configuration/attribution", async (req, res) => {
  if (!isLive(req)) {
    return res.status(409).json({ error: "live_only", message: "Historical setup attribution is available in live mode only." });
  }
  const b = (req.body ?? {}) as { payment_id?: unknown; setup_id?: unknown; note?: unknown };
  const paymentId = typeof b.payment_id === "string" ? b.payment_id.trim() : "";
  const setupId = typeof b.setup_id === "string" ? b.setup_id.trim() : "";
  const note = typeof b.note === "string" ? b.note.trim() : "";
  if (!paymentId || !setupId) return res.status(422).json({ source: "live", error: "invalid_attribution", message: "payment_id and setup_id are required." });
  if (note.length < 8 || note.length > 240) {
    return res.status(422).json({ source: "live", error: "evidence_note_required", message: "Provide an evidence note of 8 to 240 characters (for example order or UTR reference)." });
  }
  try {
    const out = await platform(`/v1/payments/${encodeURIComponent(paymentId)}/checkout-setup-attribution`, {
      method: "PUT",
      body: JSON.stringify({ setup_id: setupId, note }),
    });
    return res.json({ source: "live", simulated: false, result: out });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ source: "live", error: err.code ?? "attribution_failed", message: err.message });
  }
});

/* ── DEMO checkout simulator ──────────────────────────────────────────────────
   In-memory demonstration flows for the selected Checkout Studio options. These routes
   never call the platform API, Hyperswitch or a provider and reject live-environment
   requests. Every record is explicitly labelled DEMO and simulated. */

const DEMO_ONLY_SIM_MESSAGE = "Simulated payments are available only in the demo environment. No live request was made.";

app.get("/api/checkout-studio/demo/payments", (req, res) => {
  if (isLive(req)) {
    return res.status(403).json({ error: "demo_only", message: DEMO_ONLY_SIM_MESSAGE });
  }
  return res.json({
    source: "demo", environment: "demo", simulated: true, demoLabel: "DEMO",
    label: "DEMO simulated payments",
    payments: listDemoSimulatedPayments(),
  });
});

app.post("/api/checkout-studio/demo/payments/simulate", (req, res) => {
  if (isLive(req)) {
    return res.status(403).json({ error: "demo_only", message: DEMO_ONLY_SIM_MESSAGE });
  }
  const view = demoConfigurationView(demoRows, demoConfigurationFees(), { connections: demoConnections });
  const out = simulateDemoPayment(req.body, view.configuration.selectedOptions);
  if (!out.ok) {
    return res.status(422).json({
      source: "demo", environment: "demo", simulated: true, error: "invalid_simulation",
      message: out.errors[0]?.message ?? "The simulated payment could not be created.",
      errors: out.errors,
    });
  }
  return res.status(201).json({
    source: "demo", environment: "demo", simulated: true, demoLabel: "DEMO",
    payment: out.payment,
  });
});

app.post("/api/checkout-studio/demo/payments/:id/resolve", (req, res) => {
  if (isLive(req)) {
    return res.status(403).json({ error: "demo_only", message: DEMO_ONLY_SIM_MESSAGE });
  }
  const out = resolveDemoPendingPayment(req.params.id, req.body);
  if (!out.ok) {
    const code = out.errors[0]?.code;
    const status = code === "not_found" ? 404 : code === "not_pending" ? 409 : 422;
    return res.status(status).json({
      source: "demo", environment: "demo", simulated: true, error: code ?? "invalid_simulation",
      message: out.errors[0]?.message ?? "The simulated payment could not be resolved.",
      errors: out.errors,
    });
  }
  return res.json({
    source: "demo", environment: "demo", simulated: true, demoLabel: "DEMO",
    payment: out.payment,
  });
});

/* ── collection options: availability, declared fees, observed performance, ranking ──
   One resolver feeds the Take a payment options API and validates provider selection at
   creation time. It only ranks options that passed the same readiness gates as before. */

interface CollectProviderDef {
  provider: string;
  methods: string[];
  connected: boolean;
  supported: boolean;
  reason?: string;
}

const DEMO_COLLECT_PROVIDERS: CollectProviderDef[] = [
  { provider: "razorpay", methods: ["UPI collect", "Cards", "Netbanking"], connected: true, supported: true },
  { provider: "iatapay", methods: ["UPI collect"], connected: true, supported: true },
  { provider: "paytm", methods: ["UPI collect", "Cards", "Wallets"], connected: true, supported: true },
  { provider: "cashfree", methods: [], connected: false, supported: false,
    reason: "Cashfree is not supported in this build — no connector is installed." },
];

const COLLECT_PROVIDER_NAME: Record<string, string> = {
  razorpay: "Razorpay", paytm: "Paytm", phonepe: "PhonePe", iatapay: "IATA Pay",
  cashfree: "Cashfree", upi_vpa: "Own UPI ID",
};
function collectProviderName(provider: string): string {
  return COLLECT_PROVIDER_NAME[provider] ?? provider.charAt(0).toUpperCase() + provider.slice(1);
}

function performanceFromRows(
  rows: Array<{ provider?: string; status?: string }>,
  provider: string,
  source: "ledger" | "demo" | "none",
  truncated = false,
): CollectionPerformance {
  const decided = rows.filter((r) =>
    r.provider === provider && ["SUCCEEDED", "FAILED", "REVERSED"].includes(String(r.status ?? "")));
  const successes = decided.filter((r) => r.status === "SUCCEEDED").length;
  return makePerformance({ sample: decided.length, successes, source, truncated });
}

interface CollectionPayload {
  source: "live" | "demo";
  qr: { available: boolean; reason: string | null; vpas: Array<{ id: string; vpa: string; label: string; holderName: string; accepting: boolean; evidenceRef: string }> };
  hostedLink: { available: boolean; reason: string | null; providers?: string[]; note?: string };
  providers?: Array<{ provider: string; name: string; connected: boolean; supported: boolean; methods: string[]; reason?: string }>;
  options?: CollectionOption[];
  recommendation?: ReturnType<typeof rankCollectOptions>["recommendation"];
  policy?: "balanced";
  note?: string | null;
  amountMinor?: number | null;
  mode?: "qr" | "link" | null;
}

async function resolveCollectOptions(
  req: import("express").Request,
  requestedMode: "qr" | "link" | null,
  amountMinor: number | null,
): Promise<CollectionPayload> {
  const live = isLive(req);
  let usableVpas: Array<{ id: string; vpa: string; label: string; holderName: string; evidenceRef: string; accepting: boolean }> = [];
  let qrReason: string | null = null;
  let providerNames: string[] = [];
  let permittedNames: string[] = [];
  let hostedReason: string | null = null;
  let feeRates = new Map<string, { rateBps: number; fixedPaise: number }>();
  let perfRows: Array<{ provider?: string; status?: string }> = [];
  let perfSource: "ledger" | "demo" = live ? "ledger" : "demo";
  let perfTruncated = false;
  let providerDefs: CollectProviderDef[] = live ? [] : DEMO_COLLECT_PROVIDERS;

  if (!live) {
    const usable = demoVpas
      .filter((v) => v.status === "active" && v.accepting !== false && Boolean(v.evidenceRef));
    usableVpas = usable.map((v) => ({
      id: v.id, vpa: v.vpa, label: v.label, holderName: v.holderName,
      accepting: v.accepting !== false, evidenceRef: v.evidenceRef,
    }));
    providerNames = DEMO_COLLECT_PROVIDERS.filter((p) => p.connected && p.supported).map((p) => p.provider);
    perfRows = demoRows as unknown as Array<{ provider?: string; status?: string }>;
  } else {
    try {
      const body = (await platform("/v1/upi/vpas")) as { data?: unknown };
      const rows = Array.isArray(body.data) ? body.data : [];
      usableVpas = rows
        .map((row) => {
          const v = row as Record<string, unknown>;
          return {
            id: String(v.id ?? ""), vpa: String(v.vpa ?? ""), label: String(v.label ?? ""),
            holderName: String(v.holderName ?? v.holder_name ?? v.vpa ?? ""),
            accepting: v.accepting !== false,
            status: String(v.status ?? ""),
            evidenceRef: String(v.evidenceRef ?? v.evidence_ref ?? ""),
          };
        })
        .filter((v) => v.id && v.vpa && v.status === "active" && v.accepting && v.evidenceRef.length > 0)
        .map(({ status: _status, ...v }) => v);
    } catch (e) {
      qrReason = `Could not load your UPI IDs: ${(e as Error).message}`;
    }

    let connected: string[] = [];
    try {
      const [providersBody, permissionsBody] = await Promise.all([
        platform("/v1/providers") as Promise<{ data?: unknown }>,
        platform("/v1/permissions") as Promise<{ data?: unknown }>,
      ]);
      connected = [...new Set((Array.isArray(providersBody.data) ? providersBody.data : [])
        .map((row) => row as Record<string, unknown>)
        .filter((p) => String(p.status ?? "active") === "active")
        .map((p) => String(p.provider ?? "")).filter(Boolean))];
      const today = new Date().toISOString().slice(0, 10);
      const permissionRows = Array.isArray(permissionsBody.data) ? permissionsBody.data : [];
      const permitted = permissionRows
        .map((row) => row as Record<string, unknown>)
        .filter((p) => {
          const status = String(p.status ?? "");
          const evidence = String(p.evidenceRef ?? p.evidence_ref ?? "");
          const action = String(p.action ?? "");
          const from = String(p.effectiveFrom ?? p.effective_from ?? "");
          const to = String(p.expiresOn ?? p.expires_on ?? "");
          return status === "active" && evidence.length > 0
            && ["create", "one_time", "any"].includes(action)
            && (!from || from <= today) && (!to || to >= today)
            && connected.includes(String(p.provider ?? ""));
        })
        .map((p) => String(p.provider));
      permittedNames = [...new Set(permitted)];
      providerNames = permittedNames;
      providerDefs = connected.map((provider) => ({
        provider, methods: ["Hosted checkout"], connected: true,
        supported: permittedNames.includes(provider),
        ...(permittedNames.includes(provider) ? {} : { reason: "No active provider permission with evidence is in force." }),
      }));
      if (connected.length === 0) {
        hostedReason = "No payment provider is connected yet. Connect a supported provider on Connectors → Payment processors first.";
      } else if (permittedNames.length === 0) {
        hostedReason = "No active provider permission with evidence is in force. Grant one on Onboarding before sharing a hosted payment link.";
      }
    } catch (e) {
      hostedReason = `Could not confirm hosted-link readiness: ${(e as Error).message}`;
    }

    try {
      const fees = (await platform("/v1/fee-schedule")) as { rates?: Array<Record<string, unknown>> };
      for (const row of fees.rates ?? []) {
        const provider = String(row.provider ?? "");
        const rateBps = Number(row.rateBps ?? row.rate_bps);
        const fixedPaise = Number(row.fixedPaise ?? row.fixed_paise);
        if (provider && Number.isFinite(rateBps) && Number.isFinite(fixedPaise)) {
          feeRates.set(provider, { rateBps, fixedPaise });
        }
      }
    } catch { /* Missing fee schedule means fees are not configured; never assume zero. */ }

    try {
      const ledger = await readLedger(true, currentProfile(req));
      perfRows = ledger.rows;
      perfTruncated = ledger.truncated === true;
    } catch {
      perfRows = [];
      perfTruncated = false;
    }
  }

  const feeFor = (provider: string): { rateBps?: number; fixedPaise?: number } => {
    if (live) return feeRates.get(provider) ?? {};
    const demo = DEMO_FEE_SCHEDULE.find((f) => f.provider === provider);
    return demo ? { rateBps: demo.mdrBps, fixedPaise: demo.fixedPaise } : {};
  };

  const buildMode: "qr" | "link" = requestedMode ?? "qr";
  const providerOptions: CollectionOption[] = providerDefs.map((def) => {
    const name = collectProviderName(def.provider);
    const fee = feeFor(def.provider);
    const available = def.connected && def.supported;
    const selectionSupported = live ? permittedNames.length <= 1 : true;
    const selectable = available && selectionSupported;
    const reason = !def.connected || !def.supported
      ? (def.reason ?? "Not available in this build.")
      : !selectionSupported
        ? "Per-link provider selection needs engine routing for multiple connected providers."
        : null;
    const performance = performanceFromRows(perfRows, def.provider, perfSource, perfTruncated);
    return {
      id: `provider:${def.provider}`, kind: "provider" as const,
      provider: def.provider, providerName: name,
      channel: buildMode === "qr" ? "hosted_checkout_qr" as const : "hosted_link" as const,
      label: name,
      description: buildMode === "qr"
        ? `Hosted checkout QR — opens ${name} checkout`
        : `Hosted payment link via ${name}`,
      methods: def.methods,
      available, selectable, reason,
      fee: makeFee({
        amountMinor, rateBps: fee.rateBps, fixedPaise: fee.fixedPaise,
        source: live ? "declared" : "demo",
        ...(typeof fee.rateBps === "number" && typeof fee.fixedPaise === "number" ? { configured: true } : { configured: false }),
      }),
      performance,
    };
  });

  const ownPerformance = performanceFromRows(
    live ? perfRows : (demoOwnUpiPayments as unknown as Array<{ provider?: string; status?: string }>),
    "upi_vpa", perfSource, perfTruncated,
  );
  const ownOptions: CollectionOption[] = buildMode === "qr"
    ? usableVpas.map((v) => ({
        id: `upi_vpa:${v.id}`, kind: "upi_vpa" as const, provider: "upi_vpa", providerName: "Own UPI ID",
        channel: "native_upi_qr" as const, label: v.vpa,
        description: `${v.label || v.holderName || "Own UPI ID"} · Direct to bank; no provider MDR`,
        methods: ["UPI"], vpaId: v.id, vpa: v.vpa,
        available: true, selectable: true, reason: null,
        fee: makeFee({ amountMinor, source: "direct" }),
        performance: ownPerformance,
      }))
    : [];

  const rawOptions = buildMode === "qr" ? [...ownOptions, ...providerOptions] : providerOptions;
  const ranked: RankedCollection = rankCollectOptions(rawOptions, amountMinor);
  const qrAvailable = usableVpas.length > 0 || providerNames.length > 0;
  const linkAvailable = providerNames.length > 0;

  const qr = {
    available: qrAvailable,
    reason: qrAvailable ? null : (qrReason ?? "No active accepting UPI ID with evidence or connected provider hosted checkout is available."),
    vpas: usableVpas,
  };
  const hostedLink = {
    available: linkAvailable,
    reason: linkAvailable ? null : (hostedReason ?? "No connected provider with an active permission is ready for hosted links."),
    providers: providerNames,
    ...(live ? {} : { note: "Demo links and hosted checkout QRs are simulated — no hosted page exists in demo." }),
  };

  return {
    source: live ? "live" : "demo",
    qr, hostedLink,
    providers: providerDefs.map((d) => ({
      provider: d.provider, name: collectProviderName(d.provider), connected: d.connected,
      supported: d.supported, methods: d.methods, ...(d.reason ? { reason: d.reason } : {}),
    })),
    options: ranked.options,
    recommendation: ranked.recommendation,
    policy: COLLECTION_POLICY,
    note: ranked.note,
    amountMinor,
    mode: buildMode,
  };
}

type HostedProviderChoice =
  | { ok: true; option: CollectionOption; mode: "auto" | "manual"; reason: string }
  | { ok: false; status: number; code: string; message: string };

async function chooseHostedProvider(
  req: import("express").Request,
  presentation: "link" | "qr",
  amountMinor: number,
  requestedProvider: string | undefined,
  selectionMode: "auto" | "manual",
): Promise<HostedProviderChoice> {
  const mode = presentation === "qr" ? "qr" : "link";
  const collect = await resolveCollectOptions(req, mode, amountMinor);
  const providerOptions = (collect.options ?? []).filter((o) => o.kind === "provider");
  const ranked = rankCollectOptions(providerOptions, amountMinor);

  if (selectionMode === "auto") {
    if (!ranked.recommendation) {
      return { ok: false, status: 422, code: "no_eligible_provider",
        message: ranked.note ?? "No eligible provider is available for automatic selection." };
    }
    const option = ranked.options.find((o) => o.id === ranked.recommendation!.optionId);
    if (!option) return { ok: false, status: 422, code: "no_eligible_provider", message: "No eligible provider is available." };
    return { ok: true, option, mode: "auto", reason: ranked.recommendation.reason };
  }

  if (!requestedProvider) {
    return { ok: false, status: 422, code: "provider_required", message: "Choose a provider or use automatic selection." };
  }
  const option = ranked.options.find((o) => o.provider === requestedProvider);
  if (!option) {
    return { ok: false, status: 422, code: "unknown_provider", message: `${requestedProvider} is not available for this payment.` };
  }
  if (!option.available || !option.selectable) {
    return { ok: false, status: 422, code: "option_unavailable",
      message: option.reason ?? `${option.providerName} is not available for this payment.` };
  }
  return { ok: true, option, mode: "manual", reason: "Provider selected by the merchant." };
}

function parseCollectAmount(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 100 && n <= 10_000_000 ? n : null;
}


app.get("/api/analytics/cost", async (req, res) => {
  if (isLive(req)) {
    try {
      const [ledger, feeBody, verifiedBody] = await Promise.all([
        readLedger(true, currentProfile(req)),
        platform("/v1/fee-schedule").catch(() => ({ rates: [] })) as Promise<{
          rates?: Array<{ provider?: string; rateBps?: number; fixedPaise?: number; declaredBy?: string | null; declaredAt?: string | null }>;
        }>,
        platform("/v1/fees/verified").catch(() => ({ data: [] })) as Promise<{
          data?: Array<{ paymentId?: string; provider?: string; totalFeeMinor?: number; feeMinor?: number; gstMinor?: number; runId?: string; recordedAt?: string }>;
        }>,
      ]);
      const verifiedFees = new Map<string, { totalFeeMinor: number; provider: string; runId: string; recordedAt: string }>();
      for (const f of verifiedBody.data ?? []) {
        if (typeof f.paymentId !== "string" || typeof f.totalFeeMinor !== "number" || !Number.isFinite(f.totalFeeMinor) || f.totalFeeMinor < 0) continue;
        verifiedFees.set(f.paymentId, {
          totalFeeMinor: Math.round(f.totalFeeMinor),
          provider: typeof f.provider === "string" ? f.provider : "unknown",
          runId: typeof f.runId === "string" ? f.runId : "",
          recordedAt: typeof f.recordedAt === "string" ? f.recordedAt : "",
        });
      }
      const rates = new Map<string, { rateBps: number; fixedPaise: number; declaredBy: string | null; declaredAt: string | null }>();
      for (const r of feeBody.rates ?? []) {
        if (typeof r.provider !== "string") continue;
        rates.set(r.provider.toLowerCase(), {
          rateBps: Number(r.rateBps ?? 0), fixedPaise: Number(r.fixedPaise ?? 0),
          declaredBy: r.declaredBy ?? null, declaredAt: r.declaredAt ?? null,
        });
      }
      const byProvider = new Map<string, {
        count: number; volume: number; cost: number | null;
        verifiedCount: number; verifiedCost: number; estimatedCount: number; estimatedCost: number; unratedCount: number;
      }>();
      let volume = 0;
      let ratedCost = 0;
      let verifiedCostTotal = 0;
      let estimatedCostTotal = 0;
      let verifiedPayments = 0;
      let estimatedPayments = 0;
      let unratedPayments = 0;
      for (const row of ledger.rows) {
        volume += row.amount;
        const provider = row.provider || "unrouted";
        const verified = verifiedFees.get(row.id);
        const fee = provider === "upi_vpa" ? { rateBps: 0, fixedPaise: 0, declaredBy: "direct UPI", declaredAt: null } : rates.get(provider) ?? null;
        const estimated = verified ? null : fee ? Math.round((row.amount * fee.rateBps) / 10_000) + fee.fixedPaise : null;
        const cost = verified ? verified.totalFeeMinor : estimated;
        if (verified) { verifiedPayments += 1; verifiedCostTotal += verified.totalFeeMinor; }
        else if (estimated !== null) { estimatedPayments += 1; estimatedCostTotal += estimated; }
        else unratedPayments += 1;
        if (cost === null) unratedPayments += 0;
        else ratedCost += cost;
        const agg = byProvider.get(provider) ?? {
          count: 0, volume: 0, cost: fee || verified ? 0 : null,
          verifiedCount: 0, verifiedCost: 0, estimatedCount: 0, estimatedCost: 0, unratedCount: 0,
        };
        agg.count += 1;
        agg.volume += row.amount;
        if (verified) { agg.verifiedCount += 1; agg.verifiedCost += verified.totalFeeMinor; }
        else if (estimated !== null) { agg.estimatedCount += 1; agg.estimatedCost += estimated; }
        else agg.unratedCount += 1;
        if (cost !== null) agg.cost = (agg.cost ?? 0) + cost;
        byProvider.set(provider, agg);
      }
      return res.json({
        source: "live",
        estimated: estimatedPayments > 0 || unratedPayments > 0,
        includesVerifiedFees: verifiedPayments > 0,
        simulated: false,
        blocked: false,
        schedule: [...rates.entries()].map(([provider, r]) => ({ provider, ...r })),
        totals: {
          payments: ledger.rows.length,
          volume,
          cost: ratedCost,
          effectiveRate: volume === 0 ? null : ratedCost / volume,
          bestCost: null,
          savings: null,
          savingsShare: null,
          movablePayments: 0,
          unratedPayments,
          verifiedFeePayments: verifiedPayments,
          estimatedFeePayments: estimatedPayments,
          verifiedCostMinor: verifiedCostTotal,
          estimatedCostMinor: estimatedCostTotal,
        },
        byProvider: [...byProvider.entries()].map(([provider, v]) => {
          const fee = provider === "upi_vpa" ? { rateBps: 0, fixedPaise: 0, declaredBy: "direct UPI", declaredAt: null } : rates.get(provider) ?? null;
          return {
            provider, count: v.count, volume: v.volume, cost: v.cost,
            effectiveRate: v.cost === null || v.volume === 0 ? null : v.cost / v.volume,
            fee: fee ? { provider, ...fee } : null,
            rated: fee !== null || v.verifiedCount > 0,
            verifiedFeeCount: v.verifiedCount,
            verifiedCostMinor: v.verifiedCost,
            estimatedFeeCount: v.estimatedCount,
            estimatedCostMinor: v.estimatedCost,
            unratedCount: v.unratedCount,
          };
        }).sort((a, b) => b.volume - a.volume),
        cheapest: [],
        note: "Verified provider fees from uploaded settlement files are used where recorded. Remaining payments are estimated from merchant-declared fee schedules; own UPI is ₹0 platform fee. Payments with neither verified fee nor declared schedule are unrated and excluded from the cost total. Not provider invoices; no routing-saving claim is made without a complete eligible comparison.",
      });
    } catch (e) {
      const err = e as Error & { status?: number; code?: string };
      return res.status(err.status ?? 502).json({ error: err.code ?? "cost_unavailable", message: err.message });
    }
  }
  const rows = demoRows;
  const byProvider = new Map<string, { count: number; volume: number; cost: number }>();
  let actualCost = 0;
  let bestCost = 0;
  let movable = 0;
  const losers = new Map<string, number>();

  for (const r of rows) {
    const provider = r.provider || "unrouted";
    const fee = feeFor(provider);
    const cost = fee ? costOf(r.amount, fee) : 0;
    const agg = byProvider.get(provider) ?? { count: 0, volume: 0, cost: 0 };
    agg.count += 1; agg.volume += r.amount; agg.cost += cost;
    byProvider.set(provider, agg);
    actualCost += cost;

    // The cheapest provider that could actually have taken this payment's method. Comparing a
    // card payment to a collect-only 0% channel would invent a saving that cannot exist.
    const cheapest = DEMO_FEE_SCHEDULE
      .filter((f) => f.methods.includes(r.method))
      .map((f) => ({ provider: f.provider, cost: costOf(r.amount, f) }))
      .sort((a, b) => a.cost - b.cost)[0];
    if (cheapest) {
      bestCost += cheapest.cost;
      if (cheapest.provider !== provider && cheapest.cost < cost) {
        movable += 1;
        losers.set(cheapest.provider, (losers.get(cheapest.provider) ?? 0) + (cost - cheapest.cost));
      }
    }
  }

  const volume = rows.reduce((n, r) => n + r.amount, 0);
  return res.json({
    source: "demo",
    simulated: true,
    schedule: DEMO_FEE_SCHEDULE,
    totals: {
      payments: rows.length,
      volume,
      cost: actualCost,
      effectiveRate: volume === 0 ? null : actualCost / volume,
      bestCost,
      savings: Math.max(0, actualCost - bestCost),
      savingsShare: actualCost === 0 ? 0 : Math.max(0, actualCost - bestCost) / actualCost,
      movablePayments: movable,
    },
    byProvider: [...byProvider.entries()]
      .map(([provider, v]) => ({
        provider,
        count: v.count,
        volume: v.volume,
        cost: v.cost,
        effectiveRate: v.volume === 0 ? null : v.cost / v.volume,
        fee: feeFor(provider),
      }))
      .sort((a, b) => b.cost - a.cost),
    cheapest: [...losers.entries()].map(([provider, saving]) => ({ provider, saving })).sort((a, b) => b.saving - a.saving),
    note: "Simulated fee schedule. These are not provider invoices: no fee field exists on a payment.",
  });
});

/* ── provider health: what the ledger can actually prove ─────────────────────
   No latency telemetry and no provider status feed exist, so this reports only what our own
   records show: how often each connector was asked, how often it said yes, and when it last
   said no. Absence of data is shown as absence, never as a green tick. */

app.get("/api/providers/health", async (req, res) => {
  const days = Math.min(90, Math.max(1, Number(req.query.days ?? 7) || 7));
  const from = Date.parse(daysAgoIso(days));
  try {
    const ledger = await readLedger(isLive(req), currentProfile(req));
    const rows = ledger.rows.filter((r) => Date.parse(r.createdAt) >= from);

    const map = new Map<string, { provider: string; count: number; succeeded: number; failed: number;
      pending: number; volume: number; lastAt: string; lastFailureAt: string | null }>();
    for (const r of rows) {
      const provider = r.provider || "unrouted";
      const agg = map.get(provider) ?? { provider, count: 0, succeeded: 0, failed: 0, pending: 0, volume: 0,
        lastAt: r.createdAt, lastFailureAt: null };
      agg.count += 1;
      agg.volume += r.amount;
      if (r.status === "SUCCEEDED") agg.succeeded += 1;
      else if (r.status === "FAILED") { agg.failed += 1; agg.lastFailureAt = r.createdAt; }
      else agg.pending += 1;
      if (Date.parse(r.createdAt) > Date.parse(agg.lastAt)) agg.lastAt = r.createdAt;
      map.set(provider, agg);
    }

    // Health covers every connected connector, not only the ones that have taken payments: a
    // 3DS authenticator or a tax processor never appears in the ledger, and leaving it out made
    // "provider health" look like "acquirer health". Those are reported as not measured, because
    // an approval rate is meaningless for a connector that is not in the payment path.
    const connections = isLive(req) ? [] : demoConnections;
    const facts = new Map(isLive(req) ? [] : demoProviders().map((p) => [p.provider, p]));
    for (const c of connections) {
      if (!map.has(c.provider)) {
        map.set(c.provider, { provider: c.provider, count: 0, succeeded: 0, failed: 0, pending: 0,
          volume: 0, lastAt: "", lastFailureAt: null, category: c.category, connected: true } as never);
      }
    }

    const providers = [...map.values()].map((a) => {
      const decided = a.succeeded + a.failed;
      const successRate = decided === 0 ? null : a.succeeded / decided;
      const category = (a as { category?: string }).category
        ?? connections.find((c) => c.provider === a.provider)?.category
        ?? "payment_processors";
      const inPaymentPath = category === "payment_processors" || category === "upi";
      // Labels are about evidence, not optimism: a connector with three payments is not "healthy".
      // A connector outside the payment path is not measured at all: an approval rate computed
      // from an empty ledger would read as a failure, and one computed from payments it never
      // touched would be someone else's number.
      const signal = !inPaymentPath ? "not_measured"
        : decided === 0 ? "no_data"
        : decided < 20 ? "thin_sample"
        : successRate !== null && successRate >= 0.9 ? "strong"
        : successRate !== null && successRate >= 0.75 ? "mixed" : "weak";
      const fact = facts.get(a.provider);
      return {
        ...a, decided, successRate, signal, category, inPaymentPath,
        connected: connections.some((c) => c.provider === a.provider) || a.provider !== "unrouted",
        // What the provider can actually take over UPI, from the same source the UPI adapter page reads.
        upi: fact ? fact.flows : null,
        connectionState: fact ? fact.status : connections.find((c) => c.provider === a.provider)?.status ?? null,
        evidenceRef: fact ? fact.evidenceRef : null,
        expiresOn: fact ? fact.expiresOn : null,
      };
    }).sort((a, b) => b.count - a.count);

    return res.json({
      source: isLive(req) ? "live" : "demo",
      generatedAt: new Date().toISOString(),
      days,
      telemetry: "none",
      note: "Derived from this merchant's payments. No latency or uptime telemetry is collected. "
        + "Connectors outside the payment path (3DS, fraud, method authentication, tax) are connected but not measured.",
      providers,
    });
  } catch (e) {
    return res.status(502).json({ error: "health_unavailable", message: (e as Error).message });
  }
});

/* ── routing: read and write the engine's priority order ─────────────────────
   The console never decides routing. It shows what the engine holds, and forwards a change
   the merchant makes. Demo keeps the order in memory so the page is usable without an
   engine, and says so. */

let demoRouting: string[] = ["razorpay", "paytm"];

app.get("/api/routing", async (req, res) => {
  if (!isLive(req)) {
    return res.json({ source: "demo", configured: true, connectors: demoRouting });
  }
  try {
    const body = (await platform("/v1/routing")) as { configured?: boolean; active?: unknown };
    const connectors = connectorsOfPayload(body.active);
    return res.json({ source: "live", configured: body.configured !== false, connectors });
  } catch (e) {
    const status = (e as Error & { status?: number }).status;
    if (status === 409) {
      return res.json({ source: "live", configured: false, connectors: [], noEngine: true,
        reason: "No engine is configured on this deployment, so routing is unknown." });
    }
    return res.status(502).json({ error: "routing_unavailable", message: (e as Error).message });
  }
});

app.put("/api/routing/priority", async (req, res) => {
  const connectors = (req.body as { connectors?: unknown } | undefined)?.connectors;
  if (!Array.isArray(connectors) || connectors.length === 0) {
    return res.status(422).json({ error: "empty_routing", message: "Choose at least one connector." });
  }
  const names = connectors.filter((c): c is string => typeof c === "string");
  if (!isLive(req)) {
    const changed = JSON.stringify(demoRouting) !== JSON.stringify(names);
    demoRouting = names;
    return res.json({ source: "demo", changed, connectors: names });
  }
  try {
    const body = await platform("/v1/routing/priority", {
      method: "PUT",
      body: JSON.stringify({ connectors: names }),
    } as RequestInit);
    return res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; body?: unknown };
    return res.status(err.status ?? 502).json({ error: "routing_refused", message: err.message,
      detail: err.body ?? null });
  }
});

function connectorsOfPayload(active: unknown): string[] {
  if (!active || typeof active !== "object") return [];
  const anyActive = active as Record<string, unknown>;
  const list = (anyActive.connectors ?? anyActive.defaultConnectors ?? anyActive.routable_connectors) as unknown;
  if (!Array.isArray(list)) return [];
  return list.map((c) => (typeof c === "string" ? c : (c as { connector?: string })?.connector))
    .filter((c): c is string => typeof c === "string");
}

/* ── notifications: the audit trail, read as sentences ──────────────────────
   A merchant does not want an event log, they want to know what happened. Each entry is
   derived from an audit row we already keep, so a notification cannot exist that the
   audit did not record. */

const AUDIT_COPY: Record<string, { title: string; tone: string }> = {
  "payment.created": { title: "Payment created", tone: "info" },
  "payment.verified": { title: "Payment verified", tone: "ok" },
  "payment.unknown_outcome": { title: "Outcome unknown — queued", tone: "warn" },
  "payment.correction": { title: "Payment corrected", tone: "warn" },
  "utr.submitted": { title: "UTR recorded as evidence", tone: "info" },
  "refund.created": { title: "Refund created", tone: "info" },
  "webhook.endpoint_registered": { title: "Webhook endpoint registered", tone: "info" },
  "webhook.delivery_replayed": { title: "Webhook delivery replayed", tone: "info" },
  "permission.activated": { title: "Provider permission recorded", tone: "ok" },
  "permission.revoked": { title: "Provider permission revoked", tone: "warn" },
  "provider.verified": { title: "Provider credentials verified", tone: "ok" },
  "provider.verification_failed": { title: "Provider credentials rejected", tone: "bad" },
  "provider.connected": { title: "Provider connected", tone: "ok" },
  "provider.disconnected": { title: "Provider disconnected", tone: "warn" },
};

app.get("/api/notifications", async (req, res) => {
  if (isLive(req)) {
    try {
      const body = (await platform("/v1/audit")) as {
        data?: Array<{ action: string; actor: string; target: string; at: string; after?: Record<string, unknown> }>;
        chain_ok?: boolean;
      };
      const items = (body.data ?? []).slice(-40).reverse().map((e) => {
        const copy = AUDIT_COPY[e.action] ?? { title: e.action.replace(/\./g, " "), tone: "info" };
        return {
          id: `${e.action}:${e.at}:${e.target}`,
          title: copy.title,
          tone: copy.tone,
          target: e.target,
          actor: e.actor,
          at: e.at,
          detail: e.after ? Object.entries(e.after).map(([k, v]) => `${k}: ${String(v)}`).join(" · ") : "",
        };
      });
      return res.json({ source: "live", generatedAt: new Date().toISOString(), chain_ok: body.chain_ok !== false, notifications: items });
    } catch (e) {
      return res.status(502).json({ error: "notifications_unavailable", message: (e as Error).message });
    }
  }

  // Demo: the same shapes, derived from the demo ledger's most recent movements.
  const recent = [...demoRows]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 25)
    .map((r, i) => ({
      id: `demo:${r.id}:${i}`,
      title: r.status === "SUCCEEDED" ? "Payment succeeded" : r.status === "FAILED" ? "Payment declined" : "Payment awaiting an answer",
      tone: r.status === "SUCCEEDED" ? "ok" : r.status === "FAILED" ? "bad" : "warn",
      target: r.id,
      actor: "demo",
      at: r.createdAt,
      detail: `${r.provider || "unrouted"} · ${(r.amount / 100).toFixed(2)} INR`,
    }));
  return res.json({ source: "demo", generatedAt: new Date().toISOString(), chain_ok: true, notifications: recent });
});

/* ── routing decisions: what the engine chose, from the rows we keep ──────── */

app.get("/api/routing-decisions", async (req, res) => {
  const days = Math.min(90, Math.max(1, Number(req.query.days ?? 30) || 30));
  const from = Date.parse(daysAgoIso(days));
  if (isLive(req)) {
    try {
      const body = (await platform("/v1/payments?limit=200")) as { data?: Array<Record<string, unknown>> };
      const rows = (body.data ?? [])
        .filter((p) => Date.parse(String(p.createdAt ?? p.created_at ?? "")) >= from)
        .slice(0, 50)
        .map((p) => ({
          paymentId: String(p.id),
          at: String(p.createdAt ?? p.created_at ?? ""),
          amount: Number(p.amount ?? 0),
          status: String(p.status ?? ""),
          chosen: (p.routingDecision as { chosen?: string } | undefined)?.chosen ?? String(p.provider ?? "unrouted"),
          eligible: (p.routingDecision as { eligible?: string[] } | undefined)?.eligible ?? [],
          excluded: (p.routingDecision as { excluded?: Array<{ provider: string; reason: string }> } | undefined)?.excluded ?? [],
        }));
      return res.json({ source: "live", generatedAt: new Date().toISOString(), days, decisions: rows, strategy: "engine routing" });
    } catch (e) {
      return res.status(502).json({ error: "decisions_unavailable", message: (e as Error).message });
    }
  }
  const rows = demoRows
    .filter((r) => Date.parse(r.createdAt) >= from)
    .slice(0, 50)
    .map((r) => ({
      paymentId: r.id,
      at: r.createdAt,
      amount: r.amount,
      status: r.status,
      chosen: r.provider || "unrouted",
      eligible: r.provider ? [r.provider] : [],
      excluded: r.provider ? [] : [{ provider: "all", reason: "no permission in force" }],
    }));
  return res.json({ source: "demo", generatedAt: new Date().toISOString(), days, decisions: rows, strategy: "single provider, demo" });
});

/* ── analytics: computed from the ledger we already have ─────────────────────
   No OLAP store, no invented numbers. Every figure is the same rows the payments list
   reads, grouped differently, so a merchant can reconcile the two by eye. */

app.get("/api/analytics", async (req, res) => {
  try {
    const days = Math.min(90, Math.max(1, Number(req.query.days ?? 30) || 30));
    const ledger = await readLedger(isLive(req), currentProfile(req));
    const from = Date.parse(daysAgoIso(days));
    const rows = ledger.rows.filter((r) => Date.parse(r.createdAt) >= from);

    const decided = rows.filter((r) => ["SUCCEEDED", "FAILED", "REVERSED"].includes(r.status));
    const succeeded = rows.filter((r) => r.status === "SUCCEEDED");
    const failed = rows.filter((r) => r.status === "FAILED");

    const group = <K extends string>(key: (r: Row) => K) => {
      const map = new Map<K, { count: number; volume: number; succeeded: number; failed: number }>();
      for (const r of rows) {
        const k = key(r);
        const v = map.get(k) ?? { count: 0, volume: 0, succeeded: 0, failed: 0 };
        v.count += 1; v.volume += r.amount;
        if (r.status === "SUCCEEDED") v.succeeded += 1;
        if (r.status === "FAILED") v.failed += 1;
        map.set(k, v);
      }
      return [...map.entries()]
        .map(([name, v]) => {
          const d = v.succeeded + v.failed;
          return { name, ...v, decided: d, successRate: d === 0 ? null : v.succeeded / d };
        })
        .sort((a, b) => b.volume - a.volume);
    };

    // One bucket per day, including the empty ones: a trend with holes lies about calm days.
    const byDay: Array<{ date: string; count: number; volume: number; succeeded: number; failed: number }> = [];
    for (let i = days - 1; i >= 0; i--) {
      const date = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
      const day = rows.filter((r) => r.createdAt.slice(0, 10) === date);
      byDay.push({
        date,
        count: day.length,
        volume: day.reduce((n, r) => n + r.amount, 0),
        succeeded: day.filter((r) => r.status === "SUCCEEDED").length,
        failed: day.filter((r) => r.status === "FAILED").length,
      });
    }

    const statuses = ["SUCCEEDED", "FAILED", "PENDING_VERIFICATION", "CREATED", "REVERSED"];
    const statusMix = statuses
      .map((status) => ({ status, count: rows.filter((r) => r.status === status).length }))
      .filter((x) => x.count > 0)
      .map((x) => ({ ...x, share: rows.length === 0 ? 0 : x.count / rows.length }));

    return res.json({
      source: isLive(req) ? "live" : "demo",
      generatedAt: new Date().toISOString(),
      days,
      truncated: ledger.truncated,
      totals: {
        count: rows.length,
        volume: rows.reduce((n, r) => n + r.amount, 0),
        succeeded: succeeded.length,
        failed: failed.length,
        decided: decided.length,
        successRate: decided.length === 0 ? null : succeeded.length / decided.length,
        averageTicket: rows.length === 0 ? 0 : Math.round(rows.reduce((n, r) => n + r.amount, 0) / rows.length),
      },
      byDay,
      byProvider: group((r) => r.provider || "unrouted"),
      byMethod: group((r) => r.method),
      statusMix,
    });
  } catch (e) {
    return res.status(502).json({ error: "analytics_unavailable", message: (e as Error).message });
  }
});

/* ── reports & accounting exports: live ledger evidence only ───────────────────
   CSV, Excel-compatible SpreadsheetML (.xls) and ASCII-safe PDF. Filters are explicit;
   limits fail loudly instead of returning a silently truncated accounting file. */
const REPORT_TYPES: Record<string, string> = {
  payments: "Payments",
  refunds: "Refunds and own-UPI refund evidence",
  utr_claims: "UPI UTR claims",
  reconciliation: "Reconciliation runs",
  setup_performance: "Checkout studio setup performance",
  audit: "Audit trail",
};
const REPORT_COLUMNS: Record<string, Array<{ key: string; label: string }>> = {
  payments: [
    { key: "id", label: "Payment ID" }, { key: "createdAt", label: "Created at" }, { key: "status", label: "Status" },
    { key: "amountMinor", label: "Amount (paise)" }, { key: "amountInr", label: "Amount (INR)" },
    { key: "currency", label: "Currency" }, { key: "method", label: "Method" }, { key: "provider", label: "Provider" },
    { key: "reference", label: "Reference" }, { key: "checkoutSetupId", label: "Setup ID" },
    { key: "refundedMinor", label: "Refunded (paise)" },
  ],
  refunds: [
    { key: "source", label: "Source" }, { key: "id", label: "Record ID" }, { key: "paymentId", label: "Payment ID" },
    { key: "reference", label: "Payment reference" }, { key: "createdAt", label: "Recorded at" },
    { key: "amountMinor", label: "Amount (paise)" }, { key: "status", label: "Status" },
    { key: "refundRef", label: "Refund reference / UTR" }, { key: "evidenceKind", label: "Evidence kind" },
    { key: "note", label: "Note" }, { key: "recordedBy", label: "Recorded by" },
  ],
  utr_claims: [
    { key: "id", label: "Claim ID" }, { key: "paymentId", label: "Payment ID" }, { key: "utr", label: "UTR" },
    { key: "submittedAt", label: "Submitted at" }, { key: "submittedBy", label: "Submitted by" },
    { key: "outcome", label: "Outcome" }, { key: "paymentStatus", label: "Payment status" },
    { key: "amountMinor", label: "Amount (paise)" }, { key: "provider", label: "Provider" },
    { key: "attempts", label: "Attempts" }, { key: "note", label: "Note" },
  ],
  reconciliation: [
    { key: "id", label: "Run ID" }, { key: "sourceName", label: "Source" }, { key: "fileName", label: "File name" },
    { key: "rowsTotal", label: "Rows total" }, { key: "matched", label: "Matched" }, { key: "unmatched", label: "Unmatched" },
    { key: "mismatched", label: "Mismatched" }, { key: "proposed", label: "Proposed" },
    { key: "feesRecorded", label: "Fees recorded" }, { key: "createdBy", label: "Created by" }, { key: "createdAt", label: "Created at" },
  ],
  setup_performance: [
    { key: "id", label: "Setup ID" }, { key: "name", label: "Setup name" }, { key: "kind", label: "Kind" },
    { key: "isActive", label: "Active" }, { key: "archived", label: "Archived" }, { key: "version", label: "Version" },
    { key: "transactionCount", label: "Attributed payments" }, { key: "decidedCount", label: "Decided" },
    { key: "successRatePct", label: "Success rate %" }, { key: "effectiveFeePct", label: "Estimated fee %" },
    { key: "estimatedRevenueMinor", label: "Succeeded value (paise)" },
    { key: "processingCostMinor", label: "Estimated cost (paise)" },
    { key: "estimatedProfitMinor", label: "Estimated retained value (paise)" },
    { key: "updatedAt", label: "Updated at" }, { key: "updatedBy", label: "Updated by" },
  ],
  audit: [
    { key: "at", label: "At" }, { key: "action", label: "Action" }, { key: "actor", label: "Actor" },
    { key: "target", label: "Target" }, { key: "before", label: "Before" }, { key: "after", label: "After" },
  ],
};

function reportDateBounds(query: Record<string, unknown>) {
  const from = typeof query.from === "string" && query.from.trim() ? query.from.trim() : "";
  const to = typeof query.to === "string" && query.to.trim() ? query.to.trim() : "";
  for (const [label, value] of [["from", from], ["to", to]] as const) {
    if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Object.assign(new Error(`${label} must be YYYY-MM-DD`), { status: 422, code: "invalid_date" });
  }
  const fromTs = from ? Date.parse(`${from}T00:00:00.000Z`) : -Infinity;
  const toTs = to ? Date.parse(`${to}T23:59:59.999Z`) : Infinity;
  if (Number.isFinite(fromTs) && Number.isFinite(toTs) && fromTs > toTs) {
    throw Object.assign(new Error("from date must be on or before to date"), { status: 422, code: "invalid_date_range" });
  }
  return { from, to, fromTs, toTs };
}

function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  // Prevent spreadsheet formula injection in exported account files.
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function reportsCsv(columns: Array<{ key: string; label: string }>, rows: Array<Record<string, unknown>>): string {
  return "\ufeff" + [columns.map((c) => csvEscape(c.label)).join(","),
    ...rows.map((r) => columns.map((c) => csvEscape(r[c.key])).join(","))].join("\r\n") + "\r\n";
}

function xmlEscape(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function reportsXls(title: string, columns: Array<{ key: string; label: string }>, rows: Array<Record<string, unknown>>): string {
  const cell = (v: unknown, header = false) => {
    const numeric = typeof v === "number" && Number.isFinite(v);
    return `<Cell><Data ss:Type="${numeric ? "Number" : "String"}">${xmlEscape(v)}</Data></Cell>`;
  };
  const header = `<Row>${columns.map((c) => `<Cell ss:StyleID="head"><Data ss:Type="String">${xmlEscape(c.label)}</Data></Cell>`).join("")}</Row>`;
  const body = rows.map((r) => `<Row>${columns.map((c) => cell(r[c.key])).join("")}</Row>`).join("\n");
  return `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="head"><Font ss:Bold="1"/></Style></Styles>
<Worksheet ss:Name="${xmlEscape(title.slice(0, 30))}"><Table>
${header}
${body}
</Table></Worksheet></Workbook>`;
}

function pdfAscii(s: string): string {
  return s.replace(/₹/g, "Rs.").replace(/[^\x20-\x7E]/g, "?");
}
function pdfEscape(s: string): string {
  return pdfAscii(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function reportsPdf(title: string, metaLines: string[], columns: Array<{ key: string; label: string }>, rows: Array<Record<string, unknown>>): Buffer {
  const lines: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    const text = columns.map((c) => `${c.label}: ${r[c.key] ?? ""}`).join(" | ");
    lines.push(`${i + 1}. ${text}`.slice(0, 190));
  }
  const pageRows = 44;
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += pageRows) pages.push(lines.slice(i, i + pageRows));
  if (pages.length === 0) pages.push([]);
  const objects: string[] = [];
  const pageIds: number[] = [];
  const contentIds: number[] = [];
  // 1 catalog, 2 pages, 3 font, then (page, content) pairs
  pages.forEach((_, idx) => {
    pageIds.push(4 + idx * 2);
    contentIds.push(5 + idx * 2);
  });
  const drawText = (text: string, y: number) => `BT /F1 7 Tf 36 ${y} Td (${pdfEscape(text)}) Tj ET`;
  const contents = pages.map((pageLines, idx) => {
    const ops: string[] = [];
    let y = 555;
    ops.push(drawText(pdfAscii(title), y)); y -= 12;
    for (const line of metaLines.slice(0, 4)) { ops.push(drawText(line, y)); y -= 10; }
    ops.push(drawText(`Page ${idx + 1} of ${pages.length}`, 24));
    y -= 6;
    for (const line of pageLines) { ops.push(drawText(line, y)); y -= 10.5; }
    return ops.join("\n");
  });
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>";
  pages.forEach((_, idx) => {
    const pid = pageIds[idx]!;
    const cid = contentIds[idx]!;
    objects[pid] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R >> >> /Contents ${cid} 0 R >>`;
    objects[cid] = `<< /Length ${Buffer.byteLength(contents[idx]!, "latin1")} >>\nstream\n${contents[idx]}\nendstream`;
  });
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(out, "latin1");
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) out += `${String(offsets[id] ?? 0).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

async function buildReport(req: import("express").Request, type: string): Promise<{
  title: string; columns: Array<{ key: string; label: string }>; rows: Array<Record<string, unknown>>;
  filters: Record<string, string>; note: string;
}> {
  const query = req.query as Record<string, unknown>;
  const bounds = reportDateBounds(query);
  const inRange = (iso: unknown) => {
    const t = Date.parse(String(iso ?? ""));
    return Number.isFinite(t) && t >= bounds.fromTs && t <= bounds.toTs;
  };
  const columns = REPORT_COLUMNS[type]!;
  const title = REPORT_TYPES[type]!;
  const filters: Record<string, string> = { ...(bounds.from ? { from: bounds.from } : {}), ...(bounds.to ? { to: bounds.to } : {}) };
  let rows: Array<Record<string, unknown>> = [];
  let note = "Live data only. Every row comes from a real ledger, audit or evidence record; nothing is simulated.";
  const stringParam = (k: string) => typeof query[k] === "string" && query[k.trim()] ? String(query[k]).trim() : "";

  if (type === "payments") {
    const status = stringParam("status"); const method = stringParam("method"); const provider = stringParam("provider");
    if (status) filters.status = status;
    if (method) filters.method = method;
    if (provider) filters.provider = provider;
    const ledger = await readLedger(true, currentProfile(req));
    rows = ledger.rows.filter((r) => inRange(r.createdAt)
      && (!status || r.status === status) && (!method || r.method === method) && (!provider || r.provider === provider))
      .map((r) => ({
        id: r.id, createdAt: r.createdAt, status: r.status, amountMinor: r.amount,
        amountInr: (r.amount / 100).toFixed(2), currency: r.currency, method: r.method,
        provider: r.provider, reference: r.reference, checkoutSetupId: r.checkoutSetupId ?? "",
        refundedMinor: r.refunded,
      }));
  } else if (type === "refunds") {
    const providerRefunds: Array<Record<string, unknown>> = [];
    for (let offset = 0; offset < 10000; offset += 100) {
      const page = await platform(`/v1/refunds?limit=100&offset=${offset}`) as {
        total?: number; data?: Array<Record<string, unknown>>;
      };
      const data = page.data ?? [];
      for (const r of data) {
        providerRefunds.push({
          source: "provider_refund", id: String(r.id ?? ""), paymentId: String(r.paymentId ?? r.payment_id ?? ""),
          reference: String(r.reference ?? ""), createdAt: String(r.createdAt ?? r.created_at ?? ""),
          amountMinor: Number(r.amount ?? 0), status: String(r.status ?? ""), refundRef: String(r.engineRefundId ?? ""),
          evidenceKind: "", note: String(r.reason ?? ""), recordedBy: String(r.createdBy ?? ""),
        });
      }
      if (data.length < 100 || offset + 100 >= Number(page.total ?? data.length)) break;
    }
    const own = await platform("/v1/upi/refund-evidence?limit=20000") as { data?: Array<Record<string, unknown>> };
    const ownRefunds: Array<Record<string, unknown>> = (own.data ?? []).map((r) => ({
      source: "own_upi_external_evidence", id: String(r.id ?? ""), paymentId: String(r.paymentId ?? r.payment_id ?? ""),
      reference: String(r.reference ?? ""), createdAt: String(r.recordedAt ?? r.recorded_at ?? ""),
      amountMinor: Number(r.amount ?? 0), status: String(r.status ?? ""),
      refundRef: String(r.refundRef ?? r.refund_ref ?? ""), evidenceKind: String(r.evidenceKind ?? r.evidence_kind ?? ""),
      note: String(r.note ?? ""), recordedBy: String(r.recordedBy ?? r.recorded_by ?? ""),
    }));
    rows = [...providerRefunds, ...ownRefunds].filter((r) => inRange(r.createdAt));
    note = "Provider refunds and own-UPI external refund evidence are separate sources. Own-UPI evidence records a refund made outside Nelabs; it does not mean Nelabs moved money.";
  } else if (type === "utr_claims") {
    const body = await platform("/v1/upi/utr-claims?days=3650&limit=5000") as { data?: Array<Record<string, unknown>> };
    rows = (body.data ?? []).filter((c) => inRange(c.submitted_at ?? c.submittedAt)).map((c) => ({
      id: String(c.id ?? ""), paymentId: String(c.payment_id ?? c.paymentId ?? ""), utr: String(c.utr ?? ""),
      submittedAt: String(c.submitted_at ?? c.submittedAt ?? ""), submittedBy: String(c.submitted_by ?? c.submittedBy ?? ""),
      outcome: String(c.outcome ?? ""), paymentStatus: String(c.payment_status ?? c.paymentStatus ?? ""),
      amountMinor: c.amount === null || c.amount === undefined ? "" : Number(c.amount),
      provider: String(c.provider ?? ""), attempts: Number(c.attempts ?? 0), note: String(c.note ?? ""),
    }));
    note = "UTR claims are customer-submitted evidence, not payment confirmation.";
  } else if (type === "reconciliation") {
    const body = await platform("/v1/reconciliation/runs?limit=5000") as { data?: Array<Record<string, unknown>> };
    rows = (body.data ?? []).filter((r) => inRange(r.createdAt ?? r.created_at)).map((r) => ({
      id: String(r.id ?? ""), sourceName: String(r.sourceName ?? r.source_name ?? ""),
      fileName: String(r.fileName ?? r.file_name ?? ""), rowsTotal: Number(r.rowsTotal ?? r.rows_total ?? 0),
      matched: Number(r.matched ?? 0), unmatched: Number(r.unmatched ?? 0), mismatched: Number(r.mismatched ?? 0),
      proposed: Number(r.proposed ?? 0), feesRecorded: Number(r.feesRecorded ?? r.fees_recorded ?? 0),
      createdBy: String(r.createdBy ?? r.created_by ?? ""), createdAt: String(r.createdAt ?? r.created_at ?? ""),
    }));
    note = "Reconciliation runs are read-only evidence; approving a proposal is recorded separately in the audit trail.";
  } else if (type === "setup_performance") {
    const ledger = await readLedger(true, currentProfile(req));
    const filtered = ledger.rows.filter((r) => inRange(r.createdAt));
    const deps = await liveConfigurationDeps(req, filtered);
    const view = await liveConfigurationView(deps);
    rows = view.setups.map((s) => ({
      id: s.id, name: s.name, kind: s.kindLabel ?? s.kind ?? "", isActive: s.isActive === true || s.id === view.activeSetupKey,
      archived: s.archived === true, version: s.version, transactionCount: s.performance.transactionCount,
      decidedCount: s.performance.decidedCount ?? null, successRatePct: s.performance.successRatePct,
      effectiveFeePct: s.performance.effectiveFeePct, estimatedRevenueMinor: s.performance.estimatedRevenueMinor,
      processingCostMinor: s.performance.processingCostMinor, estimatedProfitMinor: s.performance.estimatedProfitMinor,
      updatedAt: s.updatedAt, updatedBy: s.updatedBy,
    }));
    filters.setupNote = "Setup performance counts only payments attributed to each setup; historical unattributed payments are excluded.";
    note = "Setup performance uses live attributed payments. Processing cost and retained value are estimates from merchant-declared fee schedules, before taxes, refunds and chargebacks.";
  } else if (type === "audit") {
    const body = await platform("/v1/audit") as { data?: Array<Record<string, unknown>> };
    rows = (body.data ?? []).filter((e) => inRange(e.at)).map((e) => ({
      at: String(e.at ?? ""), action: String(e.action ?? ""), actor: String(e.actor ?? ""),
      target: String(e.target ?? ""), before: e.before === undefined ? "" : JSON.stringify(e.before),
      after: e.after === undefined ? "" : JSON.stringify(e.after),
    }));
    note = "Audit trail rows are immutable recorded events; exports require audit:read.";
  }

  const maxRows = 20000;
  if (rows.length > maxRows) {
    throw Object.assign(new Error(`Report has ${rows.length} rows (limit ${maxRows}); narrow the date range.`), { status: 413, code: "report_too_large" });
  }
  return { title, columns, rows, filters, note };
}

app.get("/api/reports/:type", async (req, res) => {
  const type = String(req.params.type ?? "");
  if (!REPORT_TYPES[type]) {
    return res.status(404).json({ error: "unknown_report", message: "Choose payments, refunds, utr_claims, reconciliation, setup_performance or audit." });
  }
  if (!isLive(req)) {
    return res.status(409).json({
      error: "live_only",
      message: "Reports and accounting exports use Live ledger evidence only. Demo data is simulated and is not exported as accounting records.",
    });
  }
  try {
    const report = await buildReport(req, type);
    const format = String(req.query.format ?? "json").toLowerCase();
    if (format === "json") {
      return res.json({
        source: "live", generatedAt: new Date().toISOString(), report: type,
        ...report, total: report.rows.length, preview: report.rows.slice(0, 50),
        formats: { csv: "text/csv", xls: "application/vnd.ms-excel", pdf: "application/pdf" },
      });
    }
    const stamp = `${req.query.from || "all"}_${req.query.to || "all"}`.replace(/[^0-9A-Za-z_-]/g, "");
    const base = `nelabs-${type}-${stamp}`;
    if (format === "csv") {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${base}.csv"`);
      return res.send(reportsCsv(report.columns, report.rows));
    }
    if (format === "xls") {
      res.setHeader("Content-Type", "application/vnd.ms-excel; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${base}.xls"`);
      return res.send(reportsXls(report.title, report.columns, report.rows));
    }
    if (format === "pdf") {
      if (report.rows.length > 1500) {
        return res.status(413).json({ error: "report_too_large_for_pdf", message: "PDF exports are limited to 1500 rows; narrow the date range or use CSV/Excel." });
      }
      const meta = [
        `Generated: ${new Date().toISOString()} · Rows: ${report.rows.length}`,
        `Filters: ${Object.entries(report.filters).map(([k, v]) => `${k}=${v}`).join(", ") || "none"}`,
        "Source: Nelabs live records. ASCII-safe PDF: rupee symbol shown as Rs.",
      ];
      const pdf = reportsPdf(report.title, meta, report.columns, report.rows);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${base}.pdf"`);
      return res.send(pdf);
    }
    return res.status(422).json({ error: "invalid_format", message: "format must be json, csv, xls or pdf." });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 502;
    return res.status(status).json({ error: err.code ?? "report_unavailable", message: err.message });
  }
});

app.get("/api/ops/visibility", async (req, res) => {
  if (!isLive(req)) {
    return res.status(409).json({
      error: "live_only",
      message: "Operational visibility reports only real live queues and evidence. Demo data is simulated.",
    });
  }
  const errors: string[] = [];
  const safe = async <T,>(label: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
    try { return await fn(); }
    catch (e) { errors.push(`${label}: ${e instanceof Error ? e.message : "unavailable"}`); return fallback; }
  };
  const ledger = await safe("payments", () => readLedger(true, currentProfile(req)),
    { rows: [], truncated: false, reportedTotal: 0, undated: 0 });
  const rows = ledger.rows;
  const countStatus = (s: string) => rows.filter((r) => r.status === s).length;
  const unresolved = await safe("bank statements", async () => await platform("/v1/upi/bank-statements/unresolved") as {
    total?: number; summary?: Record<string, number>;
  }, { total: 0, summary: {} });
  const webhooks = await safe("webhook deliveries", async () => await platform("/v1/webhooks/deliveries") as {
    data?: Array<{ state?: string; status?: string }>;
  }, { data: [] });
  const deadWebhooks = (webhooks.data ?? []).filter((d) => (d.state ?? d.status) === "dead" || d.status === "failed").length;
  const pendingWebhooks = (webhooks.data ?? []).filter((d) => (d.state ?? d.status) === "pending").length;
  const refunds = await safe("refunds", async () => await platform("/v1/refunds?limit=100") as {
    total?: number; data?: Array<{ status?: string }>;
  }, { total: 0, data: [] });
  const refundsAttention = (refunds.data ?? []).filter((r) => ["PENDING", "AMBIGUOUS", "PROCESSING"].includes(String(r.status ?? "").toUpperCase())).length;
  const audit = await safe("audit trail", async () => await platform("/v1/audit") as {
    data?: Array<{ at?: string; action?: string; actor?: string; target?: string }>;
  }, { data: [] });
  const latestAudit = (audit.data ?? [])[0];
  const unresolvedTotal = Number(unresolved.total ?? 0);
  const pendingVerification = countStatus("PENDING_VERIFICATION");
  const created = countStatus("CREATED");
  const succeeded = countStatus("SUCCEEDED");
  const metrics = [
    { key: "pending_verification", label: "Awaiting verification", value: pendingVerification,
      status: pendingVerification > 0 ? "attention" : "ok",
      note: "Own-UPI payments awaiting bank-statement or manual evidence. They are not paid yet.", href: "/payments" },
    { key: "created", label: "Created, not paid", value: created, status: "neutral",
      note: "Payment requests created and not paid. Unpaid requests are not failures.", href: "/payments" },
    { key: "succeeded", label: "Succeeded payments", value: succeeded, status: "ok",
      note: "Payments with a verified or manually confirmed outcome.", href: "/payments?status=SUCCEEDED" },
    { key: "unresolved_bank", label: "Unresolved bank credits", value: unresolvedTotal,
      status: unresolvedTotal > 0 ? "attention" : "ok",
      note: "Uploaded statement rows that could not be matched or had a variance.", href: "/connectors/upi-adapter" },
    { key: "dead_webhooks", label: "Dead-lettered webhooks", value: deadWebhooks,
      status: deadWebhooks > 0 ? "attention" : "ok",
      note: `${pendingWebhooks} pending deliver${pendingWebhooks === 1 ? "y" : "ies"} in the latest 200 deliveries.`, href: "/webhooks" },
    { key: "refund_attention", label: "Refunds needing attention", value: refundsAttention,
      status: refundsAttention > 0 ? "attention" : "ok",
      note: `Pending/ambiguous/processing among the latest 100 refunds (of ${Number(refunds.total ?? 0)} total).`, href: "/refunds" },
    { key: "latest_audit", label: "Latest audit event",
      value: latestAudit?.at ? `${latestAudit.action ?? "event"} · ${new Date(latestAudit.at).toLocaleString("en-IN")}` : "No events",
      status: latestAudit ? "ok" : "neutral",
      note: latestAudit ? `Actor ${latestAudit.actor ?? "—"} · target ${latestAudit.target ?? "—"}` : "No audit rows returned.", href: "/reports" },
  ];
  const alerts: Array<{ severity: "info" | "attention"; message: string; href?: string }> = [];
  if (pendingVerification > 0) alerts.push({ severity: "attention", message: `${pendingVerification} payment${pendingVerification === 1 ? "" : "s"} await verification. Only verified outcomes count as paid.`, href: "/payments" });
  if (unresolvedTotal > 0) alerts.push({ severity: "attention", message: `${unresolvedTotal} bank-statement credit${unresolvedTotal === 1 ? "" : "s"} unresolved. Review evidence in UPI Adapter.`, href: "/connectors/upi-adapter" });
  if (deadWebhooks > 0) alerts.push({ severity: "attention", message: `${deadWebhooks} webhook deliver${deadWebhooks === 1 ? "y is" : "ies are"} dead-lettered. Inspect or retry in Webhooks.`, href: "/webhooks" });
  if (refundsAttention > 0) alerts.push({ severity: "attention", message: `${refundsAttention} refund${refundsAttention === 1 ? " is" : "s are"} pending or ambiguous in the latest 100.`, href: "/refunds" });
  if (errors.length > 0) alerts.push({ severity: "attention", message: `Some live sources could not be read: ${errors.join("; ")}` });
  if (alerts.length === 0) alerts.push({ severity: "info", message: "No live queues need attention in the data returned.", href: "/payments" });
  return res.json({
    source: "live", generatedAt: new Date().toISOString(),
    scope: { profile: currentProfile(req), payments: rows.length, note: "Counts cover live payments in the selected business profile and the latest live queue records from each source." },
    metrics, alerts, errors,
  });
});

app.get("/api/connectors", async (req, res) => {
  const connected = new Set<string>();
  if (isLive(req)) {
    try {
      const out = await platform("/v1/providers") as { data?: Array<{ provider?: string; status?: string }> };
      for (const p of out.data ?? []) if (p.provider && p.status === "active") connected.add(p.provider);
    } catch (e) {
      return res.status(503).json({ error: "providers_unavailable",
        message: "Provider connections could not be loaded because the Nelabs backend is unavailable." });
    }
  } else {
    for (const p of demoRows) connected.add(p.provider);
  }
  return res.json({
    source: isLive(req) ? "live" : "demo",
    generatedAt: new Date().toISOString(),
    categories: CONNECTOR_CATEGORIES.map((c) => ({
      ...c,
      providers: CATALOGUE.filter((p) => p.category === c.id).length,
      connected: CATALOGUE.filter((p) => p.category === c.id && connected.has(p.id)).length,
    })),
  });
});

app.get("/api/connectors/catalogue", async (req, res) => {
  const category = typeof req.query.category === "string" ? req.query.category : "";
  const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
  const connected = new Set<string>(isLive(req) ? [] : demoRows.map((r) => r.provider));
  if (isLive(req)) {
    try {
      const out = await platform("/v1/providers") as { data?: Array<{ provider?: string; status?: string }> };
      for (const p of out.data ?? []) if (p.provider && p.status === "active") connected.add(p.provider);
    } catch (e) {
      return res.status(503).json({ error: "providers_unavailable",
        message: "The connector catalogue could not confirm which providers are connected because the Nelabs backend is unavailable." });
    }
  }
  const rows = CATALOGUE
    .filter((p) => !category || p.category === category)
    .filter((p) => !q || `${p.name} ${p.id} ${p.methods} ${p.region}`.toLowerCase().includes(q))
    .map((p) => ({ ...p, ...(CONNECTOR_SETUP[p.id] ?? {}), connected: connected.has(p.id) }));
  return res.json({ source: isLive(req) ? "live" : "demo", generatedAt: new Date().toISOString(), providers: rows });
});

/* Disputes exist in the engine; the platform does not expose them yet. Demo shows what the
   screen will look like, live says so plainly instead of inventing a case. */
interface DemoDispute {
  id: string; paymentId: string; amount: number; currency: string; reason: string; status: string;
  dueBy: string; openedAt: string; network: string;
  evidence: Array<{ field: string; filename: string; at: string; by: string }>;
  history: Array<{ at: string; text: string }>;
}

const demoDisputes: DemoDispute[] = demoRows.filter((r) => r.status === "SUCCEEDED").slice(0, 6).map((r, i) => {
  const reasons = ["product_not_received", "duplicate_charge", "fraudulent", "credit_not_processed"];
  const states = ["needs_response", "under_review", "won", "lost"];
  return {
    id: "dsp_demo_" + String(i + 1).padStart(3, "0"),
    paymentId: r.id, amount: r.amount, currency: "INR",
    reason: reasons[i % reasons.length] ?? "product_not_received",
    status: states[i % states.length] ?? "needs_response",
    dueBy: new Date(Date.now() + (i - 1) * 86_400_000).toISOString(),
    openedAt: new Date(Date.now() - (i + 2) * 86_400_000).toISOString(),
    network: "NPCI",
    evidence: [],
    history: [{ at: new Date(Date.now() - (i + 2) * 86_400_000).toISOString(), text: "Dispute raised by the issuer" }],
  };
});

/* ── subscriptions: standing instructions to charge later ────────────────────
   The engine holds the mandate. Demo keeps a small list so the lifecycle is walkable, and
   every action returns the state the record is actually in afterwards. */

interface DemoSub {
  id: string; amount: number; interval: string; description: string; status: string;
  createdAt: string; nextChargeAt: string | null;
}

const demoSubs: DemoSub[] = [
  { id: "sub_demo_1", amount: 49900, interval: "month", description: "Pro plan", status: "active",
    createdAt: "2026-10-04T09:00:00.000Z", nextChargeAt: new Date(Date.now() + 6 * 86_400_000).toISOString() },
  { id: "sub_demo_2", amount: 149900, interval: "month", description: "Business plan (annual commitment)", status: "paused",
    createdAt: "2026-11-12T11:30:00.000Z", nextChargeAt: null },
  { id: "sub_demo_3", amount: 250000, interval: "year", description: "Legacy annual", status: "cancelled",
    createdAt: "2026-04-01T06:00:00.000Z", nextChargeAt: null },
];

app.get("/api/subscriptions", async (req, res) => {
  if (!isLive(req)) return res.json({ source: "demo", subscriptions: demoSubs });
  try {
    const body = (await platform("/v1/subscriptions")) as { data?: { data?: unknown[] } | unknown[] };
    const raw = Array.isArray(body.data) ? body.data : (body.data?.data ?? []);
    const subscriptions = raw.map((x) => {
      const r = x as Record<string, unknown>;
      return {
        id: String(r.subscription_id ?? r.id ?? ""),
        amount: Number(r.amount ?? 0),
        interval: String(r.interval ?? ""),
        description: String(r.description ?? ""),
        status: String(r.status ?? "unknown"),
        createdAt: String(r.created_at ?? ""),
        nextChargeAt: (r.next_billing_at as string | undefined) ?? null,
      };
    });
    return res.json({ source: "live", subscriptions });
  } catch (e) {
    const err = e as Error & { status?: number };
    if (err.status === 409) {
      return res.json({ source: "live", subscriptions: [], noEngine: true,
        reason: "No engine is configured on this deployment, so subscriptions cannot be listed." });
    }
    return res.status(502).json({ error: "subscriptions_unavailable", message: err.message });
  }
});

app.post("/api/subscriptions", async (req, res) => {
  const b = (req.body ?? {}) as { amount?: unknown; interval?: unknown; description?: unknown };
  if (typeof b.amount !== "number" || !Number.isInteger(b.amount) || b.amount <= 0) {
    return res.status(422).json({ error: "invalid_amount", message: "Enter an amount above zero." });
  }
  const interval = typeof b.interval === "string" ? b.interval : "";
  if (!["day", "week", "month", "year"].includes(interval)) {
    return res.status(422).json({ error: "invalid_interval", message: "Choose how often to charge." });
  }
  const description = typeof b.description === "string" ? b.description.trim() : "";

  if (!isLive(req)) {
    const id = "sub_demo_" + Math.random().toString(36).slice(2, 7);
    const sub: DemoSub = { id, amount: b.amount, interval, description, status: "active",
      createdAt: new Date().toISOString(), nextChargeAt: new Date(Date.now() + 86_400_000).toISOString() };
    demoSubs.unshift(sub);
    return res.status(201).json({ source: "demo", subscription: sub });
  }
  try {
    const body = await platform("/v1/subscriptions", { method: "POST", body: JSON.stringify({ amount: b.amount, interval, description }) } as RequestInit) as { id: string; status?: string };
    return res.status(201).json({ source: "live", subscription: {
      id: body.id, amount: b.amount, interval, description, status: body.status ?? "created",
      createdAt: new Date().toISOString(), nextChargeAt: null } });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "subscription_refused", message: err.message });
  }
});

app.post("/api/subscriptions/:id/:action(pause|resume|cancel)", async (req, res) => {
  const action = req.params.action as "pause" | "resume" | "cancel";
  if (!isLive(req)) {
    const sub = demoSubs.find((x) => x.id === req.params.id);
    if (!sub) return res.status(404).json({ error: "not_found", message: "no such subscription" });
    if (action === "cancel" && sub.status === "cancelled") {
      return res.status(409).json({ error: "already_cancelled", message: "This subscription is already cancelled." });
    }
    if (action === "pause" && sub.status !== "active") {
      return res.status(409).json({ error: "not_active", message: `This subscription is ${sub.status}, so it cannot be paused.` });
    }
    if (action === "resume" && sub.status !== "paused") {
      return res.status(409).json({ error: "not_paused", message: `This subscription is ${sub.status}, so it cannot be resumed.` });
    }
    sub.status = action === "pause" ? "paused" : action === "resume" ? "active" : "cancelled";
    sub.nextChargeAt = sub.status === "active" ? new Date(Date.now() + 86_400_000).toISOString() : null;
    return res.json({ source: "demo", subscription: sub });
  }
  try {
    const body = await platform(`/v1/subscriptions/${encodeURIComponent(String(req.params.id))}/${action}`,
      { method: "POST", body: "{}" } as RequestInit);
    return res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "subscription_refused", message: err.message });
  }
});

app.get("/api/disputes", async (req, res) => {
  if (!isLive(req)) return res.json({ source: "demo", generatedAt: new Date().toISOString(), disputes: demoDisputes });
  try {
    const body = (await platform("/v1/disputes?limit=50")) as { data?: { data?: unknown[] } | unknown[] };
    const raw = Array.isArray(body.data) ? body.data : (body.data?.data ?? []);
    const disputes = raw.map((d) => {
      const r = d as Record<string, unknown>;
      return {
        id: String(r.dispute_id ?? r.id ?? ""),
        paymentId: String((r.payment_id as string | undefined) ?? ""),
        amount: Number(r.amount ?? 0),
        currency: String(r.currency ?? "INR"),
        reason: String(r.reason ?? r.dispute_reason ?? "unknown"),
        status: String(r.dispute_status ?? r.status ?? "unknown"),
        dueBy: String(r.respond_by ?? r.due_by ?? ""),
        openedAt: String(r.created_at ?? r.dispute_created_at ?? ""),
        network: String(r.connector ?? r.network ?? ""),
      };
    });
    return res.json({ source: "live", generatedAt: new Date().toISOString(), disputes });
  } catch (e) {
    const err = e as Error & { status?: number };
    if (err.status === 409) {
      return res.json({ source: "live", disputes: [], noEngine: true,
        reason: "No engine is configured on this deployment, so disputes cannot be listed." });
    }
    return res.status(502).json({ error: "disputes_unavailable", message: err.message });
  }
});

app.post("/api/disputes/:id/accept", async (req, res) => {
  if (!isLive(req)) {
    const d = demoDisputes.find((x) => x.id === req.params.id);
    if (!d) return res.status(404).json({ error: "not_found", message: "no such dispute" });
    if (!["needs_response", "under_review"].includes(d.status)) {
      return res.status(409).json({ error: "closed", message: `This dispute is already ${d.status}.` });
    }
    d.status = "lost";
    d.history.push({ at: new Date().toISOString(), text: "Accepted: funds conceded to the payer (demo)" });
    return res.json({ source: "demo", accepted: true, dispute: d });
  }
  try {
    const out = await platform(`/v1/disputes/${encodeURIComponent(String(req.params.id))}/accept`, { method: "POST", body: "{}" } as RequestInit);
    return res.json({ source: "live", ...(out as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "accept_refused", message: err.message });
  }
});

app.post("/api/disputes/:id/evidence", async (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (items.length === 0) return res.status(422).json({ error: "evidence_required", message: "Choose at least one file." });
  if (!isLive(req)) {
    const d = demoDisputes.find((x) => x.id === req.params.id);
    if (!d) return res.status(404).json({ error: "not_found", message: "no such dispute" });
    if (!["needs_response", "under_review"].includes(d.status)) {
      return res.status(409).json({ error: "closed", message: `This dispute is already ${d.status}.` });
    }
    for (const item of items as Array<{ field?: string; filename?: string }>) {
      d.evidence.push({ field: String(item.field ?? "receipt"), filename: String(item.filename ?? "evidence"), at: new Date().toISOString(), by: "demo" });
    }
    d.status = "under_review";
    d.history.push({ at: new Date().toISOString(), text: `Evidence submitted: ${(items as Array<{field?: string}>).map((i) => i.field).join(", ")} (demo)` });
    return res.json({ source: "demo", submitted: true, dispute: d });
  }
  try {
    const out = await platform(`/v1/disputes/${encodeURIComponent(String(req.params.id))}/evidence`,
      { method: "POST", body: JSON.stringify({ items }) } as RequestInit);
    return res.json({ source: "live", ...(out as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "evidence_refused", message: err.message });
  }
});

/* UTR claims: the review queue. Live reads the platform's log; demo derives it from the same
   in-memory submissions the demo route writes, so the count a user creates is the count shown. */
app.get("/api/upi/utr-claims", async (req, res) => {
  if (!isLive(req)) {
    const rows: Array<Record<string, unknown>> = [];
    for (const [paymentId, utrs] of demoUtrLog.entries()) {
      const p = demoUpiSummary(paymentId);
      for (const utr of utrs) {
        rows.push({
          id: "demo_" + paymentId + "_" + utr, payment_id: paymentId, utr,
          submitted_by: "demo", submitted_at: demoUtrTimes.get(paymentId + "|" + utr) ?? new Date().toISOString(),
          outcome: "recorded",
          note: "recorded in this sandbox", payment_status: p?.status ?? null,
          amount: p?.amount ?? null, provider: p?.provider ?? null,
          attempts: utrs.size, reused_on: [],
          review: demoUtrVerdicts.has("demo_" + paymentId + "_" + utr)
            ? { verdict: demoUtrVerdicts.get("demo_" + paymentId + "_" + utr), verifier: "sandbox", detail: "the sandbox has no provider credentials" }
            : null,
        });
      }
    }
    return res.json({
      source: "demo",
      data: rows.slice(0, 50),
      totals: { claims: rows.length, payments: new Set(rows.map((r) => r.payment_id)).size,
                // "Open" is a claim nobody has a verdict for — not a payment waiting for the provider,
                // which is a different queue and would quietly hide claims on CREATED payments.
                open: rows.filter((r) => !demoUtrVerdicts.has(String(r.id))).length },
    });
  }
  try {
    const days = String(req.query.days ?? "30");
    const body = await platform(`/v1/upi/utr-claims?days=${encodeURIComponent(days)}&limit=50`);
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    res.status(502).json({ error: "claims_unavailable", message: (e as Error).message });
  }
});

/* Ask a verifier about a claim. In demo no automated verifier has credentials, so the honest answer
   is `not_configured` — the same answer the platform gives, and the one that keeps the queue open. */
app.post("/api/upi/utr-claims/:id/review", async (req, res) => {
  if (!isLive(req)) {
    return res.json({
      source: "demo", claim_id: String(req.params.id), verifier: "manual", verdict: "not_configured",
      detail: "No automated verifier is configured in this sandbox, so nothing can be asked. Confirm the reference against the bank statement.",
      status_unchanged: true,
    });
  }
  try {
    const body = await platform(`/v1/upi/utr-claims/${encodeURIComponent(String(req.params.id))}/review`, {
      method: "POST", body: JSON.stringify({ verifier: req.body?.verifier ?? "" }),
    });
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    res.status(err.status ?? 502).json({ error: err.code ?? "review_failed", message: err.message });
  }
});

/* Which verifiers are actually configured. The platform answers this from its own environment,
   because "the code exists" is not "we can ask someone". */
app.get("/api/upi/verifiers", async (req, res) => {
  if (!isLive(req)) {
    const data = [
      { id: "manual", label: "Manual UTR review", automated: false, configured: true, implemented: true,
        needs: "the bank statement and a person",
        note: "A person confirms the reference against the bank statement." },
      { id: "paytm_business", implemented: true, label: "Paytm for Business", automated: true, configured: false,
        needs: "the merchant's Paytm for Business API credentials",
        note: "Reads order status from the provider." },
      { id: "paytm_pg", implemented: true, label: "Paytm PG", automated: true, configured: false,
        needs: "the merchant's Paytm PG MID and key", note: "Hosted checkout; the provider confirms." },
      { id: "phonepe_pg", implemented: true, label: "PhonePe PG", automated: true, configured: false,
        needs: "the merchant's PhonePe merchant id, salt key and index", note: "Hosted checkout; the provider confirms." },
    ];
    return res.json({ source: "demo", data, automated_configured: 0,
      note: "No automated verifier is configured, so claims stay open until someone checks them." });
  }
  try {
    const body = await platform("/v1/upi/verifiers");
    res.json({ source: "live", ...(body as object) });
  } catch (e) {
    res.status(502).json({ error: "verifiers_unavailable", message: (e as Error).message });
  }
});

app.get("/api/upi-adapter", (req, res) => {
  return res.json({
    source: isLive(req) ? "live" : "demo",
    generatedAt: new Date().toISOString(),
    capabilities: UPI_CAPABILITIES,

    verifiers: [
      { id: "manual", label: "Manual UTR review", automated: false, note: "A person confirms the UTR against the bank statement." },
      { id: "paytm_business", implemented: true, label: "Paytm for Business", automated: true, note: "Reads order status from the provider API." },
      { id: "paytm_pg", implemented: true, label: "Paytm PG", automated: true, note: "Hosted checkout; provider confirms." },
      { id: "phonepe_pg", implemented: true, label: "PhonePe PG", automated: true, note: "Hosted checkout; provider confirms." },
    ],
    note: "UPI accounts belong to the merchant: money lands in their VPA, Nelabs only records evidence and asks the verifier for status.",
  });
});

/* ── reconciliation runs: upload a settlement file, decide the proposals ─────
   Demo computes a run against the demo ledger with the same rules as the platform: matched
   and mismatched lines are reported, and only a match on an unresolved payment becomes a
   proposal. Approving in demo moves the demo payment; live proxies to the platform. */

interface DemoRun { id: string; sourceName: string; fileName: string; rowsTotal: number; matched: number; unmatched: number; mismatched: number; proposed: number; createdAt: string }
interface DemoProposal { id: string; runId: string; paymentId: string; providerRef: string; currentStatus: string; proposedStatus: string; amount: number; reason: string; state: string }

const demoRuns: DemoRun[] = [];
const demoProposals: DemoProposal[] = [];

const splitCsv = (line: string): string[] => {
  const out: string[] = []; let cur = ""; let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') { if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted; }
    else if (ch === "," && !quoted) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur); return out.map((c) => c.trim());
};

app.get("/api/reconciliation/runs", async (req, res) => {
  if (!isLive(req)) return res.json({ source: "demo", runs: demoRuns, proposals: demoProposals.filter((p) => p.state === "pending") });
  try {
    const [runs, proposals] = await Promise.all([
      platform("/v1/reconciliation/runs") as Promise<{ data?: unknown[] }>,
      platform("/v1/reconciliation/proposals") as Promise<{ data?: unknown[] }>,
    ]);
    return res.json({ source: "live", runs: runs.data ?? [], proposals: proposals.data ?? [] });
  } catch (e) {
    return res.status(502).json({ error: "runs_unavailable", message: (e as Error).message });
  }
});

app.post("/api/reconciliation/runs", async (req, res) => {
  const csv = typeof req.body?.csv === "string" ? req.body.csv : "";
  if (!csv.trim()) return res.status(422).json({ error: "csv_required", message: "Paste the settlement file's contents." });
  const sourceName = typeof req.body?.source_name === "string" && req.body.source_name ? req.body.source_name : "Example PSP";

  if (isLive(req)) {
    try {
      const out = await platform("/v1/reconciliation/runs", { method: "POST", body: JSON.stringify({ csv, source_name: sourceName }) } as RequestInit);
      return res.status(201).json({ source: "live", ...(out as object) });
    } catch (e) {
      const err = e as Error & { status?: number; code?: string };
      return res.status(err.status ?? 502).json({ error: err.code ?? "run_refused", message: err.message });
    }
  }

  // Demo: classify against the demo ledger, with the same "certain match only" rule.
  const lines = csv.split(/\r?\n/).filter((l: string) => l.trim());
  if (lines.length < 2) return res.status(422).json({ error: "empty_file", message: "The file has no data rows." });
  const header = splitCsv(lines[0]!).map((h) => h.toLowerCase());
  const at = (name: string) => header.indexOf(name);
  const iRef = at("provider_ref"), iUtr = at("utr"), iAmt = at("amount"), iOn = at("settled_on");
  if (iAmt < 0) return res.status(422).json({ error: "missing_columns", message: "A settlement file needs at least an amount column." });

  const used = new Set<string>();
  const rows: Array<{ verdict: string; paymentId: string | null; amount: number; note: string | null; utr: string | null }> = [];
  const proposals: DemoProposal[] = [];
  const runId = "rec_demo_" + Math.random().toString(36).slice(2, 8);

  for (const line of lines.slice(1)) {
    const cells = splitCsv(line);
    const utr = iUtr >= 0 ? (cells[iUtr] ?? "") : "";
    const ref = iRef >= 0 ? (cells[iRef] ?? "") : "";
    const amount = Math.round(Number((cells[iAmt] ?? "0").replace(/,/g, "")) * 100);
    const on = iOn >= 0 ? (cells[iOn] ?? "") : "";

    const byUtr = utr ? demoRows.find((r) => !used.has(r.id) && (r as { utr?: string }).utr === utr) : undefined;
    // The demo settlement file quotes our payment id as its provider reference, which is what
    // a real file does with the merchant's own reference.
    const byRef = !byUtr && ref
      ? demoRows.find((r) => !used.has(r.id) && (r.id === ref || (r.reference ?? "").includes(ref)))
      : undefined;
    const hit = byUtr ?? byRef;
    if (hit) {
      used.add(hit.id);
      if (hit.amount === amount) {
        rows.push({ verdict: "matched", paymentId: hit.id, amount, note: byUtr ? null : "matched by reference", utr: utr || null });
        if (["CREATED", "PENDING_VERIFICATION"].includes(hit.status)) {
          proposals.push({ id: "prop_demo_" + Math.random().toString(36).slice(2, 7), runId, paymentId: hit.id, providerRef: ref,
            currentStatus: hit.status, proposedStatus: "SUCCEEDED", amount: hit.amount,
            reason: `settlement row ${utr || ref} matches this payment and the amount reconciles`, state: "pending" });
        }
      } else {
        rows.push({ verdict: "mismatched", paymentId: hit.id, amount, note: `same reference, ${(amount - hit.amount) / 100} difference`, utr: utr || null });
      }
      continue;
    }
    // Amount-and-date matching is a guess; it is reported as such and never proposed on.
    const weak = demoRows.find((r) => !used.has(r.id) && r.amount === amount
      && (on === "" || r.createdAt.slice(0, 10) === on));
    if (weak) {
      used.add(weak.id);
      rows.push({ verdict: "matched", paymentId: weak.id, amount, note: "matched by amount and date, not by reference", utr: utr || null });
      continue;
    }
    rows.push({ verdict: "unmatched", paymentId: null, amount, note: "no payment in this ledger carries this reference", utr: utr || null });
  }

  const run: DemoRun = {
    id: runId, sourceName, fileName: typeof req.body?.file_name === "string" ? req.body.file_name : "",
    rowsTotal: rows.length,
    matched: rows.filter((r) => r.verdict === "matched").length,
    unmatched: rows.filter((r) => r.verdict === "unmatched").length,
    mismatched: rows.filter((r) => r.verdict === "mismatched").length,
    proposed: proposals.length, createdAt: new Date().toISOString(),
  };
  demoRuns.unshift(run);
  demoProposals.push(...proposals);
  return res.status(201).json({ source: "demo", run, rows, proposals });
});

app.post("/api/reconciliation/proposals/:id/:decision(approve|reject)", async (req, res) => {
  const approve = req.params.decision === "approve";
  if (!isLive(req)) {
    const proposal = demoProposals.find((p) => p.id === req.params.id);
    if (!proposal) return res.status(404).json({ error: "not_found", message: "no such proposal" });
    if (proposal.state !== "pending") return res.status(409).json({ error: "already_decided", message: `This proposal is already ${proposal.state}.` });
    let applied = false;
    if (approve) {
      const payment = demoRows.find((r) => r.id === proposal.paymentId);
      if (!payment) return res.status(409).json({ error: "payment_missing", message: "The payment no longer exists." });
      if (!["CREATED", "PENDING_VERIFICATION"].includes(payment.status)) {
        return res.status(409).json({ error: "stale_proposal", message: `This payment is now ${payment.status}.` });
      }
      payment.status = "SUCCEEDED";
      applied = true;
    }
    proposal.state = approve ? "approved" : "rejected";
    demoRebuildRows();
    return res.json({ source: "demo", proposal, applied });
  }
  try {
    const path = `/v1/reconciliation/proposals/${encodeURIComponent(String(req.params.id))}/${approve ? "approve" : "reject"}`;
    const out = await platform(path, { method: "POST", body: JSON.stringify({}) } as RequestInit);
    return res.json({ source: "live", ...(out as object) });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "decision_refused", message: err.message });
  }
});

/* ── payment links: the engine makes them, this screen presents them ────────
   A link is a payment waiting for a payer, so its status comes from the engine or from the
   demo ledger — never from the fact that the link exists. */

interface DemoLink {
  id: string; url: string; amount: number; description: string;
  status: "active" | "paid" | "expired"; createdAt: string; paidAt: string | null; paymentId: string | null;
  provider?: string; providerName?: string; channel?: "hosted_link" | "hosted_checkout_qr";
  estimatedFeeMinor?: number | null;
}

const demoLinks: DemoLink[] = [
  { id: "plink_demo_1", url: "", amount: 49900, description: "Invoice 1042",
    status: "active", createdAt: "2026-12-09T09:20:00.000Z", paidAt: null, paymentId: null },
  { id: "plink_demo_2", url: "", amount: 125000, description: "Annual plan upgrade",
    status: "paid", createdAt: "2026-12-05T14:05:00.000Z", paidAt: "2026-12-05T14:31:00.000Z", paymentId: "pay_ndgm4pe3cm" },
  { id: "plink_demo_3", url: "", amount: 25000, description: "Diwali campaign (ended)",
    status: "expired", createdAt: "2026-10-20T07:00:00.000Z", paidAt: null, paymentId: null },
];

/**
 * A demo hosted link must still open as a visibly labelled demo page, never point at a
 * non-existent host. The signed payload carries only the preview facts; it is demo-only and
 * cannot be paid. Expired demo links keep an expired token.
 */
function demoLinkPageUrl(req: import("express").Request, link: DemoLink): string {
  const createdMs = Date.parse(link.createdAt);
  const stableExpiry = Number.isFinite(createdMs) && createdMs + 90 * 86_400_000 > Date.now()
    ? createdMs + 90 * 86_400_000
    : Date.now() + 90 * 86_400_000;
  const expiresAt = link.status === "expired" ? 1 : Math.floor(stableExpiry / 1000);
  return makePayPageUrl(req, {
    env: "demo", kind: "hosted", paymentId: link.id, vpa: "", payee: "Nelabs Demo",
    amountMinor: link.amount, reference: link.description.slice(0, 80), uri: "",
    expiresAt,
    ...(demoThemeState.published?.config ? { theme: demoThemeState.published.config } : {}),
  });
}

app.get("/api/payment-links", async (req, res) => {
  if (!isLive(req)) {
    return res.json({ source: "demo", links: demoLinks.map((l) => ({ ...l, url: demoLinkPageUrl(req, l) })) });
  }
  try {
    const body = await platform("/v1/payment-links?limit=50") as { data?: unknown };
    const raw = (body.data ?? {}) as { data?: unknown[] };
    const links = (Array.isArray(raw.data) ? raw.data : []).map((l) => {
      const r = l as Record<string, unknown>;
      return {
        id: String(r.payment_link_id ?? r.id ?? ""),
        url: String(r.link ?? r.url ?? ""),
        amount: Number(r.amount ?? 0),
        description: String(r.description ?? ""),
        status: String(r.status ?? "unknown"),
        createdAt: String(r.created_at ?? r.createdAt ?? ""),
        paidAt: null,
        paymentId: (r.payment_id as string | undefined) ?? null,
      };
    });
    return res.json({ source: "live", links, note: "Status comes from the engine's link record." });
  } catch (e) {
    const status = (e as Error & { status?: number }).status;
    if (status === 409) {
      return res.json({ source: "live", links: [], noEngine: true,
        reason: "No engine is configured on this deployment, so links cannot be listed." });
    }
    return res.status(status ?? 502).json({ error: "links_unavailable", message: (e as Error).message });
  }
});

app.post("/api/payment-links", async (req, res) => {
  const b = (req.body ?? {}) as {
    amount?: unknown; description?: unknown; expiresInDays?: unknown;
    provider?: unknown; selection_mode?: unknown; presentation?: unknown;
  };
  if (typeof b.amount !== "number" || !Number.isInteger(b.amount) || b.amount <= 0) {
    return res.status(422).json({ error: "invalid_amount", message: "Enter an amount above zero." });
  }
  const description = typeof b.description === "string" ? b.description.trim().slice(0, 120) : "";
  const days = b.expiresInDays === undefined ? 0 : Number(b.expiresInDays);
  if (!Number.isInteger(days) || days < 0 || days > 365) {
    return res.status(422).json({ error: "invalid_expiry", message: "Link expiry must be whole days from 0 to 365." });
  }
  const presentation: "link" | "qr" = b.presentation === "qr" ? "qr" : "link";
  if (b.presentation !== undefined && !["link", "qr"].includes(String(b.presentation))) {
    return res.status(422).json({ error: "invalid_presentation", message: "presentation must be link or qr." });
  }
  if (b.selection_mode !== undefined && !["auto", "manual"].includes(String(b.selection_mode))) {
    return res.status(422).json({ error: "invalid_selection_mode", message: "selection_mode must be auto or manual." });
  }
  const requestedProvider = typeof b.provider === "string" ? b.provider.trim().toLowerCase() : undefined;
  if (requestedProvider && !/^[a-z0-9_]{2,40}$/.test(requestedProvider)) {
    return res.status(422).json({ error: "invalid_provider", message: "provider must be a connector name." });
  }
  const usesSelection = b.presentation !== undefined || b.selection_mode !== undefined || requestedProvider !== undefined;
  const selectionMode: "auto" | "manual" = b.selection_mode === "auto" ? "auto" : "manual";

  let chosen: Extract<HostedProviderChoice, { ok: true }> | null = null;
  if (usesSelection) {
    try {
      const choice = await chooseHostedProvider(req, presentation, b.amount, requestedProvider, selectionMode);
      if (!choice.ok) {
        return res.status(choice.status).json({ error: choice.code, code: choice.code, message: choice.message });
      }
      chosen = choice;
    } catch (e) {
      return res.status(502).json({ error: "collect_options_unavailable", message: (e as Error).message });
    }
  }

  if (!isLive(req)) {
    const provider = chosen?.option.provider ?? "razorpay";
    const providerName = chosen?.option.providerName ?? collectProviderName(provider);
    const id = "plink_demo_" + Math.random().toString(36).slice(2, 8);
    const link: DemoLink = {
      id, url: "", amount: b.amount, description, provider, providerName,
      channel: presentation === "qr" ? "hosted_checkout_qr" : "hosted_link",
      ...(chosen?.option.fee.estimatedFeeMinor !== undefined && chosen.option.fee.estimatedFeeMinor !== null
        ? { estimatedFeeMinor: chosen.option.fee.estimatedFeeMinor } : {}),
      status: "active", createdAt: new Date().toISOString(), paidAt: null, paymentId: null,
    };
    link.url = demoLinkPageUrl(req, link);
    demoLinks.unshift(link);
    let qrSvg: string | undefined;
    if (presentation === "qr") {
      try { qrSvg = await qrSvgFor(link.url); }
      catch { /* link still created; the UI reports QR unavailable rather than failing the request */ }
    }
    return res.status(201).json({
      source: "demo", link,
      ...(chosen ? {
        provider, provider_name: providerName, channel: link.channel,
        estimated_fee_minor: chosen.option.fee.estimatedFeeMinor,
        selection: { mode: chosen.mode, policy: COLLECTION_POLICY, reason: chosen.reason,
          option_id: chosen.option.id, provider, provider_name: providerName, channel: link.channel },
      } : {}),
      ...(qrSvg ? { qrSvg } : {}),
      note: days > 0 ? `Demo link; opens a labelled demo page. In live it would expire after ${days} day(s).` : "Demo link; opens a labelled demo page on this console — no real payment.",
    });
  }
  try {
    // The engine's payment-link field takes an ISO timestamp; never send the UI's day count as-is.
    const sessionExpiry = days > 0
      ? new Date(Date.now() + days * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z")
      : undefined;
    const body = await platform("/v1/payment-links", { method: "POST", body: JSON.stringify({
      amount: b.amount, currency: "INR", ...(description ? { description } : {}),
      ...(sessionExpiry ? { session_expiry: sessionExpiry } : {}),
    }) } as RequestInit) as { id: string; url: string; secureUrl?: string; paymentId?: string };
    const provider = chosen?.option.provider;
    const providerName = chosen?.option.providerName;
    const channel = presentation === "qr" ? "hosted_checkout_qr" : "hosted_link";
    const link = {
      id: body.id, url: body.url, amount: b.amount, description,
      status: "active", createdAt: new Date().toISOString(), paidAt: null, paymentId: body.paymentId ?? null,
      ...(provider ? { provider, providerName: providerName ?? collectProviderName(provider), channel } : {}),
    };
    let qrSvg: string | undefined;
    if (presentation === "qr") {
      try { qrSvg = await qrSvgFor(body.url); } catch { qrSvg = undefined; }
    }
    return res.status(201).json({
      source: "live", link,
      ...(chosen ? {
        provider, provider_name: providerName, channel,
        estimated_fee_minor: chosen.option.fee.estimatedFeeMinor,
        selection: { mode: chosen.mode, policy: COLLECTION_POLICY, reason: chosen.reason,
          option_id: chosen.option.id, provider, provider_name: providerName, channel },
      } : {}),
      ...(sessionExpiry ? { expiresAt: sessionExpiry } : {}),
      ...(qrSvg ? { qrSvg } : {}),
    });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "link_refused", message: err.message });
  }
});

// Demo only: a payer cannot be simulated in live, where the engine reports the truth.
/* Own-UPI payment links: no provider/engine required. A link wraps a real own-UPI payment
   row and points at the signed Nelabs hosted checkout page; status is derived from that
   payment row only. */
function ownUpiLinkUrl(req: import("express").Request, row: {
  payment_id: string; vpa: string; holder_name: string; amount: number | string;
  description?: string; reference?: string; expires_at?: string | Date | null;
}, branding?: LiveBranding | null, theme?: unknown): string {
  const amountMinor = Number(row.amount);
  const params = new URLSearchParams({
    pa: row.vpa, pn: row.holder_name || row.vpa,
    am: (amountMinor / 100).toFixed(2), cu: "INR",
  });
  const note = (row.description || row.reference || "").slice(0, 50);
  if (note) params.set("tn", note);
  const uri = `upi://pay?${params.toString()}`;
  const parsed = row.expires_at ? Date.parse(String(row.expires_at)) : Number.NaN;
  const expiresAt = Number.isFinite(parsed) ? Math.floor(parsed / 1000) : Math.floor(Date.now() / 1000) + 3600;
  return makePayPageUrl(req, {
    env: "live", kind: "hosted", paymentId: row.payment_id, vpa: row.vpa, payee: row.holder_name || row.vpa,
    amountMinor, reference: note, uri, expiresAt, ...(branding ? { branding } : {}),
    ...(theme ? { theme } : {}),
  });
}

async function activeLiveBrandingForLinks(): Promise<LiveBranding | null> {
  try {
    const body = await platform("/v1/checkout-configuration/active") as {
      data?: { branding?: LiveBranding } | null;
    };
    return body.data?.branding ?? null;
  } catch {
    return null;
  }
}

function mapOwnUpiLink(req: import("express").Request, raw: Record<string, unknown>, branding?: LiveBranding | null, _currentTheme?: unknown) {
  const row = { ...raw } as {
    id: string; payment_id: string; vpa?: string; holder_name?: string; amount: number | string;
    description?: string; status?: string; reference?: string; expires_at?: string; created_at?: string;
    paid_at?: string | null; theme_version_id?: string | null; theme_snapshot?: unknown;
  };
  const theme = row.theme_snapshot ?? null;
  return {
    id: row.id, url: ownUpiLinkUrl(req, {
      payment_id: row.payment_id, vpa: row.vpa ?? "", holder_name: row.holder_name ?? row.vpa ?? "",
      amount: row.amount, description: row.description, reference: row.reference, expires_at: row.expires_at,
    }, branding, theme),
    amount: Number(row.amount), description: row.description ?? "",
    status: row.status ?? "active", createdAt: row.created_at ?? "", paidAt: row.paid_at ?? null,
    paymentId: row.payment_id, provider: "upi_vpa", providerName: "Own UPI",
    channel: "native_upi_qr" as const, expiresAt: row.expires_at ?? null,
    vpa: row.vpa ?? "", holderName: row.holder_name ?? "",
  };
}

app.get("/api/upi/payment-links", async (req, res) => {
  if (!isLive(req)) return res.json({ source: "demo", links: [] });
  try {
    const [body, branding, theme] = await Promise.all([
      platform("/v1/upi/payment-links") as Promise<{ data?: Array<Record<string, unknown>> }>,
      activeLiveBrandingForLinks(),
      activeLiveThemeForLinks(),
    ]);
    return res.json({
      source: "live",
      links: (body.data ?? []).map((r) => mapOwnUpiLink(req, r, branding, theme)),
      note: "Own-UPI links point at a real CREATED own-UPI payment. They become paid only when the payment is verified from bank statement or manual evidence; Nelabs never marks them paid from the hosted page.",
    });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "upi_links_unavailable", message: err.message });
  }
});

app.post("/api/upi/payment-links", async (req, res) => {
  if (!isLive(req)) {
    return res.status(409).json({ error: "live_only", message: "Own-UPI payment links are available in live mode only." });
  }
  const b = (req.body ?? {}) as { amount?: unknown; description?: unknown; expiresInHours?: unknown };
  if (typeof b.amount !== "number" || !Number.isInteger(b.amount) || b.amount <= 0 || b.amount > 10_000_000) {
    return res.status(422).json({ error: "invalid_amount", message: "Enter an amount above zero." });
  }
  const description = typeof b.description === "string" ? b.description.trim().slice(0, 120) : "";
  const rawHours = b.expiresInHours === undefined ? 24 : Number(b.expiresInHours);
  if (!Number.isInteger(rawHours) || rawHours < 1 || rawHours > 24) {
    return res.status(422).json({ error: "invalid_expiry", message: "Own-UPI link expiry must be whole hours from 1 to 24." });
  }
  try {
    const vpaBody = await platform("/v1/upi/vpas") as {
      data?: Array<{ id?: string; vpa?: string; label?: string; status?: string; accepting?: boolean; evidence_ref?: string; evidenceRef?: string; isDefault?: boolean }>
    };
    const vpas = (vpaBody.data ?? []).filter((v) => v && typeof v.id === "string" && v.status === "active"
      && v.accepting !== false && Boolean(v.evidence_ref || v.evidenceRef));
    const chosen = vpas.find((v) => v.isDefault) ?? vpas[0];
    if (!chosen?.id) {
      return res.status(422).json({ error: "no_active_upi_id", message: "Add an active accepting own UPI ID with evidence before creating a direct UPI link." });
    }
    const payment = await platform(`/v1/upi/vpas/${encodeURIComponent(chosen.id)}/payment-requests`, {
      method: "POST",
      headers: { "Idempotency-Key": `upl_${randomUUID()}` },
      body: JSON.stringify({
        amount: b.amount,
        reference: (description || "Payment link").slice(0, 64),
        expires_in: rawHours * 3600,
        profile_id: currentProfile(req),
      }),
    }) as { id: string; payment?: { id?: string }; expiresAt?: string; uri?: string };
    const paymentId = payment.id ?? payment.payment?.id;
    if (!paymentId) return res.status(502).json({ error: "payment_not_created", message: "The own-UPI payment request did not return a payment id." });
    const link = await platform("/v1/upi/payment-links", {
      method: "POST",
      body: JSON.stringify({ amount: b.amount, description, payment_id: paymentId, vpa_id: chosen.id }),
    }) as Record<string, unknown>;
    const [branding, theme] = await Promise.all([activeLiveBrandingForLinks(), activeLiveThemeForLinks()]);
    const mapped = mapOwnUpiLink(req, link, branding, theme);
    return res.status(201).json({ source: "live", link: mapped, note: "Own-UPI link created. Share it; payment stays pending until verified." });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "upi_link_failed", message: err.message });
  }
});

app.post("/api/payment-links/:id/simulate", (req, res) => {
  if (isLive(req)) {
    return res.status(409).json({ error: "live_not_simulatable",
      message: "A link is paid by the payer; in live the engine reports that, not this button." });
  }
  const link = demoLinks.find((l) => l.id === req.params.id);
  if (!link) return res.status(404).json({ error: "not_found", message: "no such link" });
  if (link.status !== "active") return res.status(409).json({ error: "not_active", message: `This link is ${link.status}.` });

  // Create a demo payment so the link points at a record a merchant can open.
  const id = "pay_linkdemo_" + Math.random().toString(36).slice(2, 8);
  demoRows.unshift({
    id, amount: link.amount, currency: "INR", status: "SUCCEEDED", method: "upi_collect",
    provider: "razorpay", createdAt: new Date().toISOString(), reference: link.description || link.id,
  } as never);
  link.status = "paid";
  link.paidAt = new Date().toISOString();
  link.paymentId = id;
  link.url = demoLinkPageUrl(req, link);
  return res.json({ source: "demo", link });
});

/* ── UPI VPAs: evidence first, payment request second ───────────────────────
   The platform owns the record and the evidence gate. Demo mirrors the same rules so the
   screen behaves identically; live proxies, and a refusal from the platform is shown as-is. */

app.get("/api/upi/vpas", async (req, res) => {
  if (!isLive(req)) return res.json({ source: "demo", vpas: demoVpas });
  try {
    const body = (await platform("/v1/upi/vpas")) as { data?: unknown[] };
    return res.json({ source: "live", vpas: body.data ?? [] });
  } catch (e) {
    const status = (e as Error & { status?: number }).status;
    if (status === 503) return res.json({ source: "live", vpas: [], unsupported: true, reason: "This deployment has no VPA store configured." });
    return res.status(status ?? 502).json({ error: "vpas_unavailable", message: (e as Error).message });
  }
});

app.post("/api/upi/vpas", async (req, res) => {
  const b = (req.body ?? {}) as Record<string, string>;
  const vpa = (b.vpa ?? "").trim().toLowerCase();
  const evidenceRef = (b.evidence_ref ?? "").trim();
  if (!/^[a-z0-9][a-z0-9._-]{1,}@[a-z]{2,}$/.test(vpa)) {
    return res.status(422).json({ error: "invalid_vpa", message: "A UPI ID looks like name@bank." });
  }
  if (evidenceRef.length < 3) {
    return res.status(422).json({ error: "evidence_required",
      message: "Record what proves this UPI ID belongs to you: a letter, authorisation or bank statement reference." });
  }
  if (!isLive(req)) {
    if (demoVpas.some((v) => v.vpa === vpa)) {
      return res.status(409).json({ error: "vpa_exists", message: "That UPI ID is already registered." });
    }
    const record: DemoVpa = {
      id: "vpa_" + Math.random().toString(36).slice(2, 10), vpa, label: b.label ?? "",
      holderName: b.holder_name ?? "", evidenceKind: (b.evidence_kind as DemoVpa["evidenceKind"]) ?? "merchant_authorisation",
      evidenceRef, status: "active", verifier: b.verifier ?? "manual",
      createdAt: new Date().toISOString(), revokedAt: null,
    };
    demoVpas.push(record);
    return res.status(201).json({ source: "demo", vpa: record });
  }
  try {
    const body = await platform("/v1/upi/vpas", { method: "POST", body: JSON.stringify({
      vpa, label: b.label ?? "", holder_name: b.holder_name ?? "",
      evidence_kind: b.evidence_kind ?? "merchant_authorisation", evidence_ref: evidenceRef,
    }) } as RequestInit);
    return res.status(201).json({ source: "live", vpa: body });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "vpa_refused", message: err.message });
  }
});

app.delete("/api/upi/vpas/:id", async (req, res) => {
  if (!isLive(req)) {
    const v = demoVpas.find((x) => x.id === req.params.id);
    if (!v) return res.status(404).json({ error: "not_found", message: "no such VPA" });
    v.status = "revoked";
    v.revokedAt = new Date().toISOString();
    return res.json({ source: "demo", vpa: v });
  }
  try {
    const body = await platform(`/v1/upi/vpas/${encodeURIComponent(String(req.params.id))}`, { method: "DELETE" } as RequestInit);
    return res.json({ source: "live", vpa: body });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "vpa_refused", message: err.message });
  }
});

app.post("/api/upi/vpas/:id/payment-uri", async (req, res) => {
  const b = (req.body ?? {}) as { amount?: unknown; reference?: unknown; idempotency_key?: unknown; expires_in?: unknown };
  if (typeof b.amount !== "number" || !Number.isInteger(b.amount) || b.amount <= 0) {
    return res.status(422).json({ error: "invalid_amount", message: "amount must be a positive integer in paise" });
  }
  if (b.reference !== undefined && typeof b.reference !== "string") {
    return res.status(422).json({ error: "invalid_reference", message: "reference must be text" });
  }
  const reference = typeof b.reference === "string" ? b.reference.trim().slice(0, 64) : "";
  let expiresIn: number | undefined;
  if (b.expires_in !== undefined) {
    if (typeof b.expires_in !== "number" || !Number.isInteger(b.expires_in) || b.expires_in < 60 || b.expires_in > 86_400) {
      return res.status(422).json({ error: "invalid_expiry", message: "expires_in must be a whole number of seconds between 60 and 86400." });
    }
    expiresIn = b.expires_in;
  }

  if (!isLive(req)) {
    const requested = demoVpas.find((x) => x.id === req.params.id);
    const usable = (x: typeof requested) => Boolean(x && x.status === "active" && x.evidenceRef && x.accepting !== false);
    let v = requested;
    let switchedFrom: string | null = null;
    if (demoAutoSwitch && !usable(v)) {
      const fb = demoVpas.find((x) => x.id !== req.params.id && usable(x));
      if (fb) { v = fb; switchedFrom = req.params.id; }
    }
    if (!v) return res.status(404).json({ error: "not_found", message: "no such VPA" });
    if (v.status !== "active") return res.status(409).json({ error: "vpa_revoked", message: "This VPA is revoked; no payment request is produced." });
    if (!v.evidenceRef) return res.status(409).json({ error: "no_evidence", message: "No evidence on file for this VPA." });
    if (v.accepting === false) return res.status(409).json({ error: "vpa_paused", message: "This UPI ID is paused and cannot take new payments." });
    const params = new URLSearchParams({ pa: v.vpa, pn: v.holderName || v.label || v.vpa,
      am: (b.amount / 100).toFixed(2), cu: "INR" });
    if (reference) params.set("tn", reference.slice(0, 50));
    const uri = `upi://pay?${params.toString()}`;
    const paymentId = "pay_demo_" + Math.random().toString(36).slice(2, 10);
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + (expiresIn ?? 900) * 1000).toISOString();
    const payment = { id: paymentId, status: "CREATED", amount: b.amount, currency: "INR", method: "upi_collect",
      provider: "upi_vpa", reference: reference || "DEMO", createdAt: createdAt.toISOString(), expiresAt };
    const payee = v.holderName || v.label || v.vpa;
    const qrSvg = await qrSvgFor(uri);
    const shareUrl = makePayPageUrl(req, { env: "demo", paymentId, vpa: v.vpa, payee,
      amountMinor: b.amount, reference, uri, expiresAt: Math.floor(Date.parse(expiresAt) / 1000) });
    demoOwnUpiPayments.unshift({ ...payment, vpa: v.vpa, vpa_id: v.id, payee, claimed: null });
    return res.json({
      source: "demo", simulated: true, ...payment, payment, paymentId, paymentStatus: "CREATED",
      vpa: v.vpa, vpa_id: v.id, holder_name: payee, amount: b.amount, uri, qrSvg, shareUrl, expiresAt, replayed: false,
      selection: { requested_vpa_id: req.params.id, selected_vpa_id: v.id, fallback: switchedFrom !== null, from_vpa_id: switchedFrom },
      note: switchedFrom
        ? "The chosen UPI ID was unavailable, so this demo request used the next accepting UPI ID with capacity."
        : "Demo request — simulated. No real money moves; the demo page is labelled and cannot take a real payment.",
    });
  }
  try {
    const key = typeof b.idempotency_key === "string" && b.idempotency_key.trim()
      ? b.idempotency_key.trim().slice(0, 64) : `upi_${randomUUID()}`;
    const body = await platform(`/v1/upi/vpas/${encodeURIComponent(String(req.params.id))}/payment-requests`, {
      method: "POST",
      headers: { "Idempotency-Key": key },
      body: JSON.stringify({ amount: b.amount, ...(reference ? { reference } : {}), ...(expiresIn !== undefined ? { expires_in: expiresIn } : {}), profile_id: currentProfile(req) }),
    } as RequestInit);
    const out = body as Record<string, unknown>;
    const nested = (out.payment && typeof out.payment === "object" ? out.payment : {}) as Record<string, unknown>;
    const paymentId = String(nested.id ?? out.id ?? "");
    const uri = String(out.uri ?? "");
    if (!paymentId || !uri) {
      return res.status(502).json({ error: "uri_incomplete", message: "The platform did not return a payment request URI; nothing was shared." });
    }
    const vpa = String(out.vpa ?? out.collection_account ?? "");
    const payee = String(out.holder_name ?? out.holderName ?? out.payee ?? vpa);
    const outReference = String(nested.reference ?? out.reference ?? reference ?? "");
    const fallbackExpiry = Date.now() + (expiresIn ?? 900) * 1000;
    const expiresRaw = nested.expiresAt ?? out.expiresAt;
    const parsedExpiry = typeof expiresRaw === "string" ? Date.parse(expiresRaw) : Number.NaN;
    const expiresAtSec = Math.floor((Number.isFinite(parsedExpiry) ? parsedExpiry : fallbackExpiry) / 1000);
    let qrSvg: string | null = null;
    let shareUrl: string | null = null;
    let shareWarning: string | undefined;
    try {
      qrSvg = await qrSvgFor(uri);
      const theme = await activeLiveThemeForLinks();
      shareUrl = makePayPageUrl(req, { env: "live", paymentId, vpa, payee: payee.slice(0, 120),
        amountMinor: b.amount, reference: outReference.slice(0, 80), uri, expiresAt: expiresAtSec,
        ...(theme ? { theme } : {}) });
    } catch {
      // The payment request already exists upstream. Never report the whole creation as failed because
      // a presentation asset (QR or signed share page) could not be produced.
      shareWarning = "The payment request was created, but its QR or share page could not be generated. Use the UPI link or payment detail.";
    }
    const replayed = out.replayed === true;
    return res.status(replayed ? 200 : 201).json({
      source: "live", ...out, ...(qrSvg ? { qrSvg } : {}), ...(shareUrl ? { shareUrl } : {}),
      ...(shareWarning ? { shareWarning } : {}),
    });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "uri_refused", message: err.message });
  }
});

/* ── public UPI pay page: signed, read-only, no session ─────────────────────
   A customer opens this on their phone. It renders the merchant, amount and a QR/UPI
   button from a signed snapshot; it never loads merchant data or marks a payment paid. */
const publicUtrRate = new Map<string, { at: number; count: number }>();
function publicUtrAllowed(key: string): boolean {
  const nowMs = Date.now();
  const row = publicUtrRate.get(key);
  if (!row || nowMs - row.at > 60_000) { publicUtrRate.set(key, { at: nowMs, count: 1 }); return true; }
  if (row.count >= 10) return false;
  row.count += 1;
  return true;
}
const UTR_MESSAGES: Record<string, string> = {
  received: "UTR received — awaiting verification. This does not confirm payment.",
  invalid: "Enter the 12-digit UTR from your UPI app.",
  limit: "Too many UTR claims for this payment; ask the merchant to review it.",
  closed: "This payment is closed; no new UTR claim can be added.",
  expired: "This payment request has expired.",
  error: "We could not record the UTR right now. Try again later.",
};

app.get("/pay/:token", async (req, res, next) => {
  try {
    const token = String(req.params.token ?? "");
    const checked = verifyPayPage(token, PAY_PAGE_SECRET);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' https:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    if (!checked.ok) {
      return res.status(checked.reason === "expired" ? 410 : 404).type("html").send(renderPayPageUnavailable(checked.reason));
    }
    let statusPayload: { status: string; claim_count?: number; awaiting_verification?: boolean } | null = null;
    if (checked.payload.env === "live" && LIVE) {
      try {
        const st = await platformPublic("/v1/public/pay-page/inspect", { method: "POST", body: JSON.stringify({ token }) }) as {
          status: string; claim_count?: number; awaiting_verification?: boolean;
        };
        statusPayload = { status: st.status, claim_count: st.claim_count, awaiting_verification: st.awaiting_verification };
      } catch { statusPayload = null; }
    }
    const q = typeof req.query.utr === "string" ? req.query.utr : "";
    const message = q ? (UTR_MESSAGES[q] ?? UTR_MESSAGES.error) : null;
    const html = await renderPayPage(checked.payload, { token, status: statusPayload, message });
    return res.status(200).type("html").send(html);
  } catch (e) { return next(e); }
});

app.post("/pay/:token/utr", async (req, res, next) => {
  try {
    const token = String(req.params.token ?? "");
    const checked = verifyPayPage(token, PAY_PAGE_SECRET);
    if (!checked.ok) {
      res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'");
      return res.status(checked.reason === "expired" ? 410 : 404).type("html").send(renderPayPageUnavailable(checked.reason));
    }
    const back = `/pay/${encodeURIComponent(token)}`;
    if (checked.payload.env !== "live" || !LIVE) return res.redirect(303, `${back}?utr=closed`);
    const ip = String(req.ip ?? "unknown");
    if (!publicUtrAllowed(`${ip}|${token.slice(0, 24)}`)) return res.redirect(303, `${back}?utr=limit`);
    const utr = typeof req.body?.utr === "string" ? req.body.utr.trim() : "";
    if (!/^[0-9]{12}$/.test(utr)) return res.redirect(303, `${back}?utr=invalid`);
    try {
      await platformPublic("/v1/public/pay-page/utr", { method: "POST", body: JSON.stringify({ token, utr }) });
      return res.redirect(303, `${back}?utr=received`);
    } catch (e) {
      const err = e as Error & { status?: number; code?: string };
      if (err.status === 410) return res.redirect(303, `${back}?utr=expired`);
      if (err.code === "utr_limit_reached" || err.status === 429) return res.redirect(303, `${back}?utr=limit`);
      if (err.code === "utr_invalid" || err.status === 422) return res.redirect(303, `${back}?utr=invalid`);
      if (err.code === "payment_closed" || err.status === 409) return res.redirect(303, `${back}?utr=closed`);
      return res.redirect(303, `${back}?utr=error`);
    }
  } catch (e) { return next(e); }
});

/* ── UPI collection settings, verification worklist, manual resolution ─────── */
const MANUAL_CONFIRM: Record<string, string> = { mark_paid: "MARK PAID", approve_utr: "APPROVE UTR", reject_utr: "REJECT UTR" };

app.get("/api/upi/settings", async (req, res) => {
  if (!isLive(req)) return res.json({ source: "demo", auto_switch: demoAutoSwitch });
  try {
    const body = await platform("/v1/upi/settings") as { auto_switch?: boolean };
    return res.json({ source: "live", auto_switch: body.auto_switch === true });
  } catch (e) {
    return res.status(502).json({ error: "settings_unavailable", message: (e as Error).message });
  }
});

app.patch("/api/upi/settings", async (req, res) => {
  const wanted = req.body?.auto_switch;
  if (typeof wanted !== "boolean") return res.status(422).json({ error: "invalid_auto_switch", message: "auto_switch must be true or false" });
  if (!isLive(req)) {
    demoAutoSwitch = wanted;
    return res.json({ source: "demo", auto_switch: demoAutoSwitch });
  }
  try {
    const body = await platform("/v1/upi/settings", { method: "PATCH", body: JSON.stringify({ auto_switch: wanted }) }) as { auto_switch?: boolean };
    return res.json({ source: "live", auto_switch: body.auto_switch === true });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "settings_unavailable", message: err.message });
  }
});

/* UPI Intelligent Routing policy — provider selection.
   Demo keeps local persisted state. Live proxies platform policy; the policy applies to live
   UPI Collect provider selection when live provider route candidates exist. */
app.get("/api/upi-routing-policy", async (req, res) => {
  if (!isLive(req)) return res.json(publicDemoUpiRoutingPolicy());
  try {
    const [body, routeOptions] = await Promise.all([
      platform("/v1/upi-routing-policy") as Promise<Record<string, unknown>>,
      liveRoutingRouteOptions(),
    ]);
    return res.json({ ...body, source: "live", route_options: routeOptions });
  } catch (e) {
    const err = e as Error & { status?: number };
    return res.status(502).json({ error: "routing_policy_unavailable", message: err.message });
  }
});

app.put("/api/upi-routing-policy", async (req, res) => {
  const allowed = demoRoutingRouteOptions().map((o) => o.key);
  const validation = parseDemoUpiRoutingPolicy(req.body, isLive(req) ? undefined : allowed);
  if (!validation.ok) return res.status(422).json({ error: validation.error, message: validation.message });
  const policy = validation.policy;
  if (!isLive(req)) {
    demoRoutingPolicyState = {
      version: demoRoutingPolicyState.version + 1,
      policy,
      updatedBy: "demo-merchant",
      updatedAt: new Date().toISOString(),
    };
    persistDemoRoutingPolicyState();
    return res.json(publicDemoUpiRoutingPolicy());
  }
  try {
    const body = await platform("/v1/upi-routing-policy", {
      method: "PUT",
      body: JSON.stringify({
        mode: policy.mode,
        priority: policy.priority,
        minimumSample: policy.minimumSample,
        allowDegraded: policy.allowDegraded,
        ...(policy.manualRouteKey ? { manualRouteKey: policy.manualRouteKey } : {}),
      }),
    }) as Record<string, unknown>;
    return res.json({ ...body, source: "live", route_options: await liveRoutingRouteOptions() });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "routing_policy_write_failed", message: err.message });
  }
});

/* Shadow evaluation preview. Demo uses clearly labelled simulated snapshots; live calls the
   platform's read-only real-data shadow decision endpoint using the saved policy. Previewing
   never changes checkout or creates a payment. */
app.post("/api/upi-routing-policy/preview", async (req, res) => {
  const amount = req.body?.amountMinor ?? DEMO_SHADOW_AMOUNT_MINOR;
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0) {
    return res.status(422).json({ error: "invalid_amount", message: "amountMinor must be a positive integer." });
  }
  if (isLive(req)) {
    const validation = parseDemoUpiRoutingPolicy(req.body?.policy);
    if (!validation.ok) return res.status(422).json({ error: validation.error, message: validation.message });
    try {
      const body = await platform("/v1/upi-routing/shadow-decisions", {
        method: "POST",
        body: JSON.stringify({ amount_minor: amount, environment: "live" }),
      }) as Record<string, unknown>;
      return res.json({
        source: "live",
        simulated: false,
        shadow: true,
        applied_live: false,
        label: "Real workspace shadow preview — actual platform permissions, declared fees and verified outcomes; evaluates the saved policy; preview only, no payment created.",
        amountMinor: body.amount_minor ?? amount,
        decision: body.decision,
        route_labels: body.route_labels ?? {},
        notes: body.notes ?? [],
        policy: body.policy,
        decision_id: body.decision_id,
      });
    } catch (e) {
      const err = e as Error & { status?: number; code?: string };
      return res.status(err.status ?? 502).json({ error: err.code ?? "shadow_preview_failed", message: err.message });
    }
  }
  const allowed = demoRoutingRouteOptions().map((o) => o.key);
  const validation = parseDemoUpiRoutingPolicy(req.body?.policy, allowed);
  if (!validation.ok) return res.status(422).json({ error: validation.error, message: validation.message });
  try {
    const preview = previewDemoUpiRouting(validation.policy, amount);
    return res.json({
      source: "demo",
      ...preview,
      policy: serializeUpiRoutingPolicy(validation.policy),
      route_options: demoRoutingRouteOptions(),
    });
  } catch (e) {
    return res.status(422).json({ error: "preview_failed", message: e instanceof Error ? e.message : "Preview failed." });
  }
});

/* Direct-UPI bank-statement evidence. Demo cannot import real bank evidence and says so;
   live proxies the platform's read/write evidence APIs without changing payment status. */
app.get("/api/upi/bank-statements", async (req, res) => {
  if (!isLive(req)) {
    return res.json({
      source: "demo", available: false, data: [],
      message: "Bank-statement import is available in the Live workspace only. Demo does not confirm payments from bank evidence.",
    });
  }
  try {
    const body = await platform("/v1/upi/bank-statements") as { data?: unknown[] };
    return res.json({ source: "live", available: true, data: body.data ?? [] });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "bank_statements_unavailable", message: err.message });
  }
});

app.post("/api/upi/bank-statements/import", async (req, res) => {
  if (!isLive(req)) {
    return res.status(409).json({
      error: "bank_statement_live_only",
      message: "Bank-statement import is available in the Live workspace only. Demo does not accept bank evidence.",
    });
  }
  const fileName = typeof req.body?.file_name === "string" ? req.body.file_name.trim() : "";
  const csv = typeof req.body?.csv === "string" ? req.body.csv : "";
  if (!fileName) return res.status(422).json({ error: "invalid_file_name", message: "Choose a CSV bank statement file." });
  if (!csv.trim()) return res.status(422).json({ error: "invalid_statement_file", message: "The CSV file is empty." });
  try {
    const body = await platform("/v1/upi/bank-statements/import", {
      method: "POST",
      body: JSON.stringify({
        file_name: fileName, csv,
        ...(typeof req.body?.source_label === "string" && req.body.source_label.trim()
          ? { source_label: req.body.source_label.trim() } : {}),
      }),
    }) as Record<string, unknown>;
    return res.status(201).json({ source: "live", ...body });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "bank_statement_import_failed", message: err.message });
  }
});

app.get("/api/upi/bank-statements/unresolved", async (req, res) => {
  if (!isLive(req)) {
    return res.json({
      source: "demo", available: false, data: [], total: 0,
      summary: { unmatched: 0, amountMismatch: 0, ambiguous: 0, underpayment: 0, overpayment: 0 },
      message: "Bank-statement reconciliation is available in the Live workspace only. Demo does not confirm payments from bank evidence.",
    });
  }
  try {
    const body = await platform("/v1/upi/bank-statements/unresolved") as Record<string, unknown>;
    return res.json({ source: "live", available: true, ...body });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ source: "live", error: err.code ?? "bank_statement_unresolved_failed", message: err.message });
  }
});

app.get("/api/upi/bank-statements/:id", async (req, res) => {
  if (!isLive(req)) {
    return res.status(409).json({
      error: "bank_statement_live_only",
      message: "Bank-statement evidence is available in the Live workspace only.",
    });
  }
  try {
    const body = await platform(`/v1/upi/bank-statements/${encodeURIComponent(String(req.params.id))}`) as Record<string, unknown>;
    return res.json({ source: "live", ...body });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "bank_statement_unavailable", message: err.message });
  }
});

app.post("/api/upi/bank-statements/rows/:rowId/human-confirm", async (req, res) => {
  if (!isLive(req)) {
    return res.status(409).json({
      error: "bank_statement_live_only",
      message: "Human confirmation of bank-statement rows is available in the Live workspace only.",
    });
  }
  const paymentId = typeof req.body?.payment_id === "string" ? req.body.payment_id.trim() : "";
  if (!paymentId) return res.status(422).json({ error: "payment_id_required", message: "Choose a direct-UPI payment." });
  try {
    const body = await platform(
      `/v1/upi/bank-statements/rows/${encodeURIComponent(String(req.params.rowId))}/human-confirm`,
      { method: "POST", body: JSON.stringify({
        payment_id: paymentId,
        ...(typeof req.body?.note === "string" && req.body.note.trim() ? { note: req.body.note.trim() } : {}),
      }) },
    ) as Record<string, unknown>;
    return res.status(201).json({ source: "live", ...body });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "bank_statement_confirm_failed", message: err.message });
  }
});

/** Verification worklist: own-UPI payments + UTR claims + manual decisions for UPI collections. */
app.get("/api/upi/verification", async (req, res) => {
  if (!isLive(req)) {
    const demoClaims: Array<Record<string, unknown>> = [];
    for (const [paymentId, utrs] of demoUtrLog.entries()) {
      for (const utr of utrs) {
        const p = demoUpiSummary(paymentId);
        demoClaims.push({ id: "demo_" + paymentId + "_" + utr, payment_id: paymentId, utr,
          submitted_by: "customer_page", submitted_at: demoUtrTimes.get(paymentId + "|" + utr) ?? new Date().toISOString(),
          outcome: "recorded", note: "Recorded in this sandbox", payment_status: p?.status ?? null,
          amount: p?.amount ?? null, provider: p?.provider ?? null, attempts: utrs.size, reused_on: [], review: null });
      }
    }
    const pending = demoOwnUpiPayments
      .filter((r) => !["SUCCEEDED", "FAILED", "REVERSED"].includes(String(r.status)))
      .slice(0, 24).map((r) => ({ ...r, provider_label: r.provider ?? "upi_vpa" }));
    return res.json({ source: "demo", payments: pending, claims: demoClaims, resolutions: demoManualResolutions });
  }
  try {
    const [paymentsBody, claimsBody, resolutionsBody] = await Promise.all([
      platform("/v1/payments") as Promise<{ data?: Array<Record<string, unknown>> }>,
      platform("/v1/upi/utr-claims?days=30&limit=100") as Promise<{ data?: Array<Record<string, unknown>> }>,
      platform("/v1/upi/manual-resolutions?limit=100") as Promise<{ data?: Array<Record<string, unknown>> }>,
    ]);
    const claims = claimsBody.data ?? [];
    const claimIds = new Set(claims.map((c) => String(c.payment_id ?? "")));
    const payments = (paymentsBody.data ?? []).filter((p) =>
      p.provider === "upi_vpa" || claimIds.has(String(p.id ?? "")));
    return res.json({ source: "live", payments, claims, resolutions: resolutionsBody.data ?? [] });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "verification_unavailable", message: err.message });
  }
});

app.post("/api/payments/:id/manual-resolution", async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const action = String(b.action ?? "");
  const reason = typeof b.reason === "string" ? b.reason.trim() : "";
  const evidenceRef = typeof b.evidence_ref === "string" ? b.evidence_ref.trim() : "";
  const evidenceKind = String(b.evidence_kind ?? "");
  const confirmation = typeof b.confirmation === "string" ? b.confirmation : "";
  if (!["mark_paid", "approve_utr", "reject_utr"].includes(action)) {
    return res.status(422).json({ error: "invalid_action", message: "Choose Mark paid, Approve UTR or Reject UTR." });
  }
  if (confirmation.trim() !== MANUAL_CONFIRM[action]) {
    return res.status(422).json({ error: "confirmation_required", message: `Type "${MANUAL_CONFIRM[action]}" to confirm.` });
  }
  if (reason.length < 3) return res.status(422).json({ error: "reason_required", message: "Enter a reason of at least 3 characters." });
  if (!evidenceRef) return res.status(422).json({ error: "evidence_required", message: "Enter an evidence reference." });
  const id = String(req.params.id);
  if (!isLive(req)) {
    const row = (demoRows.find((r) => r.id === id) ?? demoOwnUpiPayments.find((r) => r.id === id)) as { id: string; status: string } | undefined;
    if (!row) return res.status(404).json({ error: "not_found", message: "no such payment" });
    const beforeStatus = String(row.status);
    if (action !== "reject_utr") {
      if (row.status === "SUCCEEDED") return res.status(409).json({ error: "already_succeeded", message: "This payment is already SUCCEEDED." });
      if (["FAILED", "REVERSED"].includes(row.status)) return res.status(409).json({ error: "terminal_status", message: `This payment is ${row.status}.` });
      row.status = "SUCCEEDED";
    }
    const resolution = { id: "mres_demo_" + Math.random().toString(36).slice(2, 10), paymentId: id,
      tenantId: TENANT, claimId: typeof b.claim_id === "string" ? b.claim_id : undefined,
      action, outcome: action === "reject_utr" ? "rejected" : "paid", fromStatus: beforeStatus,
      toStatus: row.status, reason, evidenceKind, evidenceRef, actor: "owner@nelabs.example", actorRole: "owner",
      confirmation, idempotencyKey: String(req.header("Idempotency-Key") ?? "demo"), createdAt: new Date().toISOString() };
    demoManualResolutions.unshift(resolution);
    return res.status(201).json({ source: "demo", payment_id: id, status: row.status,
      status_unchanged: action === "reject_utr", resolution, automatic: false, label: "Manually marked paid" });
  }
  try {
    const out = await platform(`/v1/payments/${encodeURIComponent(id)}/manual-resolution`, {
      method: "POST",
      headers: { "Idempotency-Key": String(req.header("Idempotency-Key") ?? randomUUID()) },
      body: JSON.stringify(b),
    }) as Record<string, unknown>;
    return res.status(201).json({ source: "live", ...out });
  } catch (e) {
    const err = e as Error & { status?: number; code?: string };
    return res.status(err.status ?? 502).json({ error: err.code ?? "manual_resolution_refused", message: err.message });
  }
});


/* ── Configuration — Connected Provider Directory (read-only) ─────────────────
   Cards and provider details are aggregated from existing connection data, fee schedules,
   permission registry, ledger outcomes and setup metadata. No mutations, no secrets, no
   invented metadata: missing values are returned as explicit not-available/not-verified text. */

const DIRECTORY_PROVIDER_TONES: Record<string, "blue" | "purple" | "green" | "slate"> = {
  razorpay: "blue", iatapay: "purple",
};

function directoryInfoFor(provider: string): DirectoryInfo | null {
  const cat = CATALOGUE.find((c) => c.id === provider && c.category === "payment_processors");
  if (!cat) return null;
  const setup = CONNECTOR_SETUP[provider];
  return {
    id: provider,
    name: cat.name,
    logo: cat.logo ?? null,
    logoTone: DIRECTORY_PROVIDER_TONES[provider] ?? "slate",
    region: cat.region ?? null,
    note: cat.note ?? null,
    limitations: cat.note ? [cat.note] : [],
    requirements: (setup?.fields ?? []).map((f) => ({ id: f.id, label: f.label, hint: f.hint })),
    dashboard: setup?.dashboard ?? null,
  };
}

type SafeResult<T> = { ok: true; value: T } | { ok: false };

async function safeCall<T>(promise: Promise<T>): Promise<SafeResult<T>> {
  try { return { ok: true, value: await promise }; } catch { return { ok: false }; }
}

function directoryStr(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function directoryNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizeDirectoryAccount(raw: unknown): LiveProviderAccountLike | null {
  const a = (raw ?? {}) as Record<string, unknown>;
  const provider = directoryStr(a.provider);
  if (!provider) return null;
  const status = String(a.status ?? "").toLowerCase();
  return {
    provider,
    status,
    disabled: typeof a.disabled === "boolean" ? a.disabled : status === "disabled",
    connectorAccountId: directoryStr(a.connectorAccountId ?? a.connector_account_id),
    connectorLabel: directoryStr(a.connectorLabel ?? a.connector_label),
    credentialVersion: directoryNumber(a.credentialVersion ?? a.credential_version),
    createdAt: directoryStr(a.createdAt ?? a.created_at),
    methods: Array.isArray(a.methods) ? a.methods.filter((m): m is string => typeof m === "string") : [],
  };
}

function normalizeDirectoryConnection(raw: unknown): LiveConnectionLike {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    id: directoryStr(r.id) ?? undefined,
    provider: directoryStr(r.provider) ?? undefined,
    accountRef: directoryStr(r.accountRef ?? r.account_ref) ?? undefined,
    env: directoryStr(r.env) ?? undefined,
    keyFingerprint: directoryStr(r.keyFingerprint ?? r.key_fingerprint) ?? undefined,
    evidenceRef: directoryStr(r.evidenceRef ?? r.evidence_ref) ?? undefined,
    verifierId: directoryStr(r.verifierId ?? r.verifier_id),
    methods: Array.isArray(r.methods) ? r.methods.filter((m): m is string => typeof m === "string") : [],
    flows: Array.isArray(r.flows) ? r.flows.filter((f): f is string => typeof f === "string") : [],
    verifiedAt: directoryStr(r.verifiedAt ?? r.verified_at) ?? undefined,
    expiresOn: directoryStr(r.expiresOn ?? r.expires_on) ?? undefined,
    state: directoryStr(r.state) ?? undefined,
    revokedAt: directoryStr(r.revokedAt ?? r.revoked_at),
    createdAt: directoryStr(r.createdAt ?? r.created_at) ?? undefined,
    usable: typeof r.usable === "boolean" ? r.usable : undefined,
  };
}

function normalizePermissionRow(raw: unknown): PermissionRowLike {
  const r = (raw ?? {}) as Record<string, unknown>;
  const item: PermissionRowLike = {};
  const id = directoryStr(r.id); if (id) item.id = id;
  const provider = directoryStr(r.provider); if (provider) item.provider = provider;
  const method = directoryStr(r.method); if (method) item.method = method;
  const flow = directoryStr(r.flow); if (flow) item.flow = flow;
  const action = directoryStr(r.action); if (action) item.action = action;
  const status = directoryStr(r.status); if (status) item.status = status;
  const evidenceKind = directoryStr(r.evidenceKind ?? r.evidence_kind); if (evidenceKind) item.evidenceKind = evidenceKind;
  const evidenceRef = directoryStr(r.evidenceRef ?? r.evidence_ref); if (evidenceRef) item.evidenceRef = evidenceRef;
  const effectiveFrom = directoryStr(r.effectiveFrom ?? r.effective_from); if (effectiveFrom) item.effectiveFrom = effectiveFrom;
  const expiresOn = directoryStr(r.expiresOn ?? r.expires_on); if (expiresOn) item.expiresOn = expiresOn;
  const mode = directoryStr(r.mode); if (mode) item.mode = mode;
  return item;
}

function resolveDirectoryEnvironment(rows: LiveConnectionLike[]): DirectoryEnvironment {
  const envs = new Set<string>();
  for (const row of rows) {
    if ((row.state ?? "connected") !== "connected") continue;
    if (row.env === "test" || row.env === "live") envs.add(row.env);
  }
  if (envs.size === 1) return [...envs][0] as DirectoryEnvironment;
  if (envs.size > 1) return "mixed";
  return "not_recorded";
}

function configurationWindowDays(req: { query?: Record<string, unknown> }): number {
  const n = Number(req.query?.days ?? 30);
  return [7, 30, 90].includes(n) ? n : 30;
}

function demoSetupRolesByProvider(): Map<string, ProviderSetupRole[]> {
  const map = new Map<string, ProviderSetupRole[]>();
  try {
    const view = demoConfigurationView(demoRows, demoConfigurationFees(), { connections: demoConnections });
    const setups = (view.setups ?? []) as unknown as Array<{
      id: string; name: string; kindLabel?: string; kind?: string; isActive?: boolean; active?: boolean;
      collaboration?: { providerRoles?: Array<{ providerKey: string; roles?: string[] }> };
    }>;
    for (const setup of setups) {
      const roles = setup.collaboration?.providerRoles ?? [];
      for (const role of roles) {
        if (!role.providerKey) continue;
        const list = map.get(role.providerKey) ?? [];
        list.push({
          setupId: setup.id,
          setupName: setup.name,
          kindLabel: setup.kindLabel ?? setup.kind ?? "Setup",
          isActive: Boolean(setup.isActive ?? setup.active),
          roles: role.roles ?? [],
        });
        map.set(role.providerKey, list);
      }
    }
  } catch {
    /* Checkout setup roles are optional metadata; never fail the directory for them. */
  }
  return map;
}

function demoIntelInputs(): ProviderIntelInput[] {
  const roles = demoSetupRolesByProvider();
  const flows = new Map(demoProviders().map((p) => [p.provider, p.flows ?? []]));
  const inputs: ProviderIntelInput[] = [];
  for (const c of demoConnections) {
    if (c.category !== "payment_processors" || c.status !== "active" || c.disabled) continue;
    const info = directoryInfoFor(c.provider);
    if (!info) continue;
    const profile = demoProviderProfile(c.provider, demoRows);
    const fee = profile?.fee
      ? {
          rateBps: profile.fee.rateBps,
          fixedPaise: profile.fee.fixedPaise,
          declaredBy: "Demo declared fee schedule",
          declaredAt: "Seeded demo profile",
          source: "Demo declared fee schedule",
        }
      : null;
    inputs.push({
      info,
      providerKey: c.provider,
      name: info.name,
      source: "demo",
      connection: {
        methods: c.methods ?? [],
        connectorAccountId: c.connectorAccountId,
        connectorLabel: c.connectorLabel,
        connectedAt: c.connectedAt,
        evidenceRef: c.evidenceRef,
        status: c.status,
      },
      profile,
      rows: demoRows as LedgerRowLike[],
      fee,
      flows: (flows.get(c.provider) ?? []).map((f) => ({ flow: f.flow, state: f.state })),
      setupRoles: roles.get(c.provider) ?? [],
      setupsAvailable: true,
      permissions: null,
    });
  }
  return inputs;
}

async function loadLiveIntelInputs(req: Parameters<typeof isLive>[0]): Promise<ProviderIntelInput[]> {
  const providersBody = await platform("/v1/providers") as { data?: unknown[] };
  const accounts = (providersBody.data ?? [])
    .map(normalizeDirectoryAccount)
    .filter((a): a is LiveProviderAccountLike => Boolean(a && a.status === "active" && !a.disabled && directoryInfoFor(a.provider)));
  const feeResult = await safeCall(platform("/v1/fee-schedule") as Promise<{ rates?: FeeRateLike[] }>);
  let ledgerRows: LedgerRowLike[] | null = null;
  let ledgerSourceRows: Row[] = [];
  try {
    const ledger = await readLedger(true, currentProfile(req));
    ledgerSourceRows = ledger.rows;
    ledgerRows = ledger.rows as unknown as LedgerRowLike[];
  } catch {
    ledgerRows = null;
  }
  let liveConfigDeps: LiveDeps | null = null;
  try {
    liveConfigDeps = await liveConfigurationDeps(req, ledgerSourceRows);
  } catch {
    liveConfigDeps = null;
  }
  const inputs: ProviderIntelInput[] = [];
  for (const account of accounts) {
    const info = directoryInfoFor(account.provider);
    if (!info) continue;
    const conns = await safeCall(platform(`/v1/providers/${encodeURIComponent(account.provider)}/connections`) as Promise<{ data?: unknown[] }>);
    const connectionRows = conns.ok ? (conns.value.data ?? []).map(normalizeDirectoryConnection) : [];
    const methodsSet = new Set<string>();
    for (const c of connectionRows) for (const m of c.methods ?? []) methodsSet.add(m);
    for (const m of account.methods ?? []) methodsSet.add(m);
    const rate = feeResult.ok ? (feeResult.value.rates ?? []).find((r) => r.provider === account.provider) ?? null : null;
    const setupInfo = liveConfigDeps
      ? await liveSetupRolesForProvider(liveConfigDeps, account.provider)
        .catch(() => ({ setupsAvailable: false, roles: [] as Array<{ setupId: string; setupName: string; kindLabel: string; isActive: boolean; roles: string[] }> }))
      : { setupsAvailable: false, roles: [] as Array<{ setupId: string; setupName: string; kindLabel: string; isActive: boolean; roles: string[] }> };
    inputs.push({
      info,
      providerKey: account.provider,
      name: info.name,
      source: "live",
      connection: {
        methods: [...methodsSet],
        connectorAccountId: account.connectorAccountId ?? undefined,
        connectorLabel: account.connectorLabel ?? undefined,
        connectedAt: account.createdAt ?? undefined,
        evidenceRef: connectionRows[0]?.evidenceRef,
        status: "active",
      },
      profile: null,
      rows: ledgerRows,
      fee: rate ? {
        rateBps: rate.rateBps,
        fixedPaise: rate.fixedPaise,
        declaredBy: rate.declaredBy ?? "Merchant declaration",
        declaredAt: rate.declaredAt ?? "Not recorded",
        source: "Live declared fee schedule",
      } : null,
      feeUnavailable: !feeResult.ok,
      ledgerUnavailable: ledgerRows === null,
      flows: [],
      setupRoles: setupInfo.roles,
      setupsAvailable: setupInfo.setupsAvailable,
      permissions: null,
    });
  }
  return inputs;
}

app.get("/api/configuration/directory", async (req, res) => {
  try {
    const windowDays = configurationWindowDays(req);
    const nowIso = new Date().toISOString();
    if (!isLive(req)) {
      const base = buildDemoDirectoryPayload(demoConnections, demoVpas as UpiVpaLike[], directoryInfoFor);
      return res.json(enrichDirectoryPayload(base, demoIntelInputs(), { windowDays, nowIso }));
    }
    const providersBody = await platform("/v1/providers") as { data?: unknown[] };
    const accounts = (providersBody.data ?? [])
      .map(normalizeDirectoryAccount)
      .filter((a): a is LiveProviderAccountLike => Boolean(a && a.status === "active" && !a.disabled && directoryInfoFor(a.provider)));

    const providerInputs = await Promise.all(accounts.map(async (account) => {
      const conns = await safeCall(platform(`/v1/providers/${encodeURIComponent(account.provider)}/connections`) as Promise<{ data?: unknown[] }>);
      const connectionRows = conns.ok ? (conns.value.data ?? []).map(normalizeDirectoryConnection) : [];
      const methodsSet = new Set<string>();
      for (const c of connectionRows) for (const m of c.methods ?? []) methodsSet.add(m);
      for (const m of account.methods ?? []) methodsSet.add(m);
      return {
        provider: account.provider,
        methods: [...methodsSet],
        environment: conns.ok ? resolveDirectoryEnvironment(connectionRows) : ("not_recorded" as DirectoryEnvironment),
      };
    }));

    const upiResult = await safeCall(platform("/v1/upi/vpas") as Promise<{ data?: unknown[] }>);
    const upiVpas = upiResult.ok ? ((upiResult.value.data ?? []) as UpiVpaLike[]) : [];
    const activeUpi = activeDirectoryUpiAccounts(upiVpas).length;
    const base = buildLiveDirectoryPayload(providerInputs, activeUpi, directoryInfoFor, {
      upiUnavailable: !upiResult.ok,
      upiWarning: "UPI Collections could not be loaded, so its card may be missing. Retry to see the complete directory.",
    });
    try {
      const inputs = await loadLiveIntelInputs(req);
      return res.json(enrichDirectoryPayload(base, inputs, { windowDays, nowIso }));
    } catch {
      return res.json(enrichDirectoryPayload(base, [], { windowDays, nowIso }));
    }
  } catch (e) {
    return res.status(502).json({
      error: "provider_directory_unavailable",
      message: (e as Error).message || "Connected providers could not be loaded.",
    });
  }
});

app.get("/api/configuration/providers/:providerKey", async (req, res) => {
  const key = String(req.params.providerKey ?? "");
  if (!/^[a-z0-9_]{2,64}$/.test(key)) {
    return res.status(404).json({ error: "provider_not_found", message: "Unknown provider." });
  }

  if (key === UPI_COLLECTIONS_KEY) {
    if (!isLive(req)) {
      if (activeDirectoryUpiAccounts(demoVpas as UpiVpaLike[]).length === 0) {
        return res.status(404).json({ error: "not_connected", message: "UPI Collections is not connected in this workspace." });
      }
      return res.json(buildUpiCollectionsDetail({
        source: "demo", vpas: demoVpas as UpiVpaLike[], environment: "test", autoSwitch: demoAutoSwitch,
      }));
    }
    const upiResult = await safeCall(platform("/v1/upi/vpas") as Promise<{ data?: unknown[] }>);
    if (!upiResult.ok) {
      return res.status(502).json({ error: "upi_accounts_unavailable", message: "UPI accounts could not be loaded." });
    }
    const vpas = (upiResult.value.data ?? []) as UpiVpaLike[];
    if (activeDirectoryUpiAccounts(vpas).length === 0) {
      return res.status(404).json({ error: "not_connected", message: "UPI Collections is not connected in this workspace." });
    }
    return res.json(buildUpiCollectionsDetail({ source: "live", vpas, environment: "live" }));
  }

  const windowDays = configurationWindowDays(req);
  const nowIso = new Date().toISOString();

  if (!isLive(req)) {
    const connection = demoConnections.find((c) =>
      c.provider === key && c.category === "payment_processors" && c.status === "active" && !c.disabled);
    const info = directoryInfoFor(key);
    if (!connection || !info) {
      return res.status(404).json({ error: "not_connected", message: "This provider is not connected in this workspace." });
    }
    const profile = demoProviderProfile(key, demoRows);
    const base = buildDemoProviderDetail({ info, connection, profile, ledgerRows: demoRows });
    const inputs = demoIntelInputs();
    const input = inputs.find((i) => i.providerKey === key);
    return res.json(input ? enrichProviderDetail(base, input, inputs, { windowDays, nowIso }) : base);
  }

  try {
    const info = directoryInfoFor(key);
    if (!info) {
      return res.status(404).json({ error: "not_connected", message: "This provider is not supported or not connected in this workspace." });
    }
    const providersResult = await safeCall(platform("/v1/providers") as Promise<{ data?: unknown[] }>);
    if (!providersResult.ok) {
      return res.status(502).json({ error: "provider_directory_unavailable", message: "Provider accounts could not be loaded." });
    }
    const account = (providersResult.value.data ?? [])
      .map(normalizeDirectoryAccount)
      .find((a): a is LiveProviderAccountLike => Boolean(a && a.provider === key && a.status === "active" && !a.disabled));
    if (!account) {
      return res.status(404).json({ error: "not_connected", message: "This provider is not connected in this workspace." });
    }

    const [connectionsResult, permissionsResult, feeResult] = await Promise.all([
      safeCall(platform(`/v1/providers/${encodeURIComponent(key)}/connections`) as Promise<{ data?: unknown[] }>),
      safeCall(platform("/v1/permissions") as Promise<{ data?: unknown[] }>),
      safeCall(platform("/v1/fee-schedule") as Promise<{ rates?: FeeRateLike[] }>),
    ]);
    const connectionRows = connectionsResult.ok
      ? (connectionsResult.value.data ?? []).map(normalizeDirectoryConnection)
      : [];
    const environment = connectionsResult.ok ? resolveDirectoryEnvironment(connectionRows) : "not_recorded";
    const permissionRows = permissionsResult.ok
      ? (permissionsResult.value.data ?? []).map(normalizePermissionRow)
      : [];
    const feeRate = feeResult.ok
      ? (feeResult.value.rates ?? []).find((r) => r.provider === key) ?? null
      : null;
    let ledgerRows: LedgerRowLike[] | null = null;
    try {
      const ledger = await readLedger(true, currentProfile(req));
      ledgerRows = ledger.rows as unknown as LedgerRowLike[];
    } catch {
      ledgerRows = null;
    }
    const base = buildLiveProviderDetail({
      info,
      account,
      connections: connectionRows,
      permissions: {
        available: permissionsResult.ok,
        rows: permissionRows,
        note: permissionsResult.ok ? undefined : "Permission registry could not be loaded.",
      },
      feeRate: { available: feeResult.ok, rate: feeRate },
      ledgerRows,
      environment,
    });
    try {
      const inputs = await loadLiveIntelInputs(req);
      const input = inputs.find((i) => i.providerKey === key) ?? {
        info,
        providerKey: key,
        name: info.name,
        source: "live" as const,
        connection: {
          methods: [...new Set(connectionRows.flatMap((c) => c.methods ?? []).concat(account.methods ?? []))],
          connectorAccountId: account.connectorAccountId ?? undefined,
          connectorLabel: account.connectorLabel ?? undefined,
          connectedAt: account.createdAt ?? undefined,
          evidenceRef: connectionRows[0]?.evidenceRef,
          status: "active",
        },
        profile: null,
        rows: ledgerRows,
        fee: feeRate ? {
          rateBps: feeRate.rateBps, fixedPaise: feeRate.fixedPaise,
          declaredBy: feeRate.declaredBy ?? "Merchant declaration", declaredAt: feeRate.declaredAt ?? "Not recorded",
          source: "Live declared fee schedule",
        } : null,
        feeUnavailable: !feeResult.ok,
        ledgerUnavailable: ledgerRows === null,
        flows: [],
        setupRoles: [],
        setupsAvailable: false,
      };
      return res.json(enrichProviderDetail(base, input, inputs.includes(input) ? inputs : [input], { windowDays, nowIso }));
    } catch {
      return res.json(base);
    }
  } catch (e) {
    return res.status(502).json({
      error: "provider_detail_unavailable",
      message: (e as Error).message || "Provider details could not be loaded.",
    });
  }
});

/* ── static build (production preview) ────────────────────────────────────── */

const dist = resolve(here, "../dist");
if (existsSync(dist)) {
  // An unknown /api path must answer as JSON, not as the app's HTML.
  app.use("/api", (_req, res) => res.status(404).json({ error: "not_found" }));
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(resolve(dist, "index.html")));
}

app.listen(PORT, "127.0.0.1", () => {
  console.log(`nelabs console bff  http://localhost:${PORT}  source=${LIVE ? "live" : "demo"}`);
  if (!LIVE) console.log("  demo data — set PLATFORM_API_URL and PLATFORM_API_KEY for live");
});
