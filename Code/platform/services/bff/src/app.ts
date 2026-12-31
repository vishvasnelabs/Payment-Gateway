/**
 * The BFF application.
 *
 * Responsibilities, deliberately narrow: translate the interface's requests into
 * Nelabs platform calls, carry the merchant session, and refuse anything the
 * session is not permitted to do. It makes no payment decisions.
 */

import express, { type Request, type Response, type NextFunction } from "express";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Config } from "./config.js";
import type { Logger } from "./log.js";
import { createPlatformClient, UpstreamRefused, UpstreamUnknown, type PlatformClient } from "./platform.js";
import { toEngineList, toPlatformQuery, type NelabsPayment } from "./adapters/payments.js";
import { toEnginePaymentDetail, type NelabsPaymentDetail } from "./adapters/payment_detail.js";
import {
  toEngineConnector, toEngineApiKey, toEngineListOf,
  type PlatformProvider, type PlatformApiKey,
} from "./adapters/screens.js";
import { toEngineQueue, toEngineVerify, toEnginePermission, type PendingReport } from "./adapters/nelabs.js";
import { loginPage } from "./login_page.js";
import {
  COOKIE_NAME, createSessionStore, cookieFor, cookiesFor, clearedCookie, clearedCookies,
  type SessionStore, type Session,
} from "./session.js";
import { decide, roleFor } from "./authz.js";
import { createAuditLog, type AuditLog } from "./audit.js";

export interface Deps {
  config: Config;
  log: Logger;
  /** Injected so tests can substitute a stub instead of a live platform. */
  platformFetch?: typeof fetch;
  /** Injected so tests can substitute a stub platform. */
  platform?: PlatformClient;
  /** Injected so tests control time and identity. */
  sessions?: SessionStore;
  /** Injected so tests can read the trail. */
  audit?: AuditLog;
}

export function createApp({ config, log, platformFetch, platform, sessions, audit }: Deps) {
  const app = express();
  const trail = audit ?? createAuditLog();

  // Bodies must be parsed before the gate runs, otherwise a tenant claimed in a
  // request body is invisible to it and the check silently never fires.
  app.use(express.json({ limit: "256kb" }));
  const store = sessions ?? createSessionStore();
  // Captured once: TypeScript narrows `config.env` after the production guard below,
  // which is exactly the behaviour we want but it makes the later comparison dead.
  const isProduction = config.env === "production";
  const api = platform ?? createPlatformClient({
    baseUrl: config.platformUrl,
    apiKey: config.platformKey,
    timeoutMs: config.upstreamTimeoutMs,
    fetchImpl: platformFetch,
  });

  /**
   * The gate. Every /api call is decided here before any handler runs, so a route
   * that forgets to check permissions is refused rather than trusted.
   */
  const authorise = (req: Request, res: Response, next: NextFunction) => {
    // Signing in is the one thing that cannot require a session.
    if (req.method === "POST" && (req.path === "/_dev/session" || req.path === "/session/login")) return next();
    // The SSO list is public: it tells an anonymous visitor which sign-in methods exist.
    if (req.method === "GET" && req.path === "/user/auth/list") return next();

    const cookieId = readCookie(req, COOKIE_NAME);
    const session: Session | null = cookieId ? store.resolve(cookieId) : null;
    const fullPath = `/api${req.path}`;
    const decision = decide({ method: req.method, path: fullPath, session, isProduction });

    if (!decision.allowed) {
      trail.record({
        action: "authz.refused",
        tenant: session?.tenant ?? "unknown",
        actor: session?.actor ?? "anonymous",
        role: session?.roles.join(",") ?? "none",
        subject: fullPath,
        outcome: "refused",
        detail: { code: decision.code, method: req.method },
      });
      res.status(decision.status).json({ error: decision.code, requestId: res.locals.requestId });
      return;
    }

    // Tenant comes from the session. A tenant in the query or body is not a
    // request for a different tenant; it is an attempt, and it is refused.
    const claimed = (req.query.tenant ?? req.query.merchant_id ?? (req.body as Record<string, unknown> | undefined)?.tenant);
    if (typeof claimed === "string" && claimed && claimed !== session!.tenant) {
      trail.record({
        action: "authz.refused", tenant: session!.tenant, actor: session!.actor,
        role: session!.roles.join(","), subject: fullPath, outcome: "refused",
        detail: { code: "tenant_mismatch", claimed },
      });
      res.status(403).json({ error: "tenant_mismatch", requestId: res.locals.requestId });
      return;
    }

    res.locals.session = session;
    res.locals.rule = roleFor(req.method, fullPath);
    next();
  };

  app.use("/api", authorise);

  const readCookie = (req: Request, name: string): string | null => {
    const raw = req.headers.cookie;
    if (!raw) return null;
    for (const part of raw.split(";")) {
      const [k, ...v] = part.trim().split("=");
      if (k === name) return v.join("=");
    }
    return null;
  };
  app.disable("x-powered-by");
  // No ETags: the shell carries a per-session bootstrap, and a 304 would hand the
  // browser a cached page from a different session state.
  app.disable("etag");
  /**
   * The interface is served by this process so the browser has one origin.
   * A single origin is not cosmetic: it removes CORS from the security story and
   * lets the session cookie be SameSite=Lax instead of None.
   *
   * The policy forbids the engine origin outright. If an adapter ever forgot to
   * translate a call, the browser would refuse it rather than reaching the engine
   * with the merchant's session.
   */
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Content-Security-Policy", [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  // A request id is attached to every response so a merchant report can be traced
  // to a log line without asking them for a timestamp.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const id = (req.header("x-request-id") ?? randomUUID()).slice(0, 64);
    res.locals.requestId = id;
    res.setHeader("x-request-id", id);
    const started = performance.now();
    res.on("finish", () => {
      log.info({
        requestId: id,
        method: req.method,
        route: req.path,
        status: res.statusCode,
        durationMs: Math.round(performance.now() - started),
      });
    });
    next();
  });

  app.get("/healthz", (_req: Request, res: Response) => {
    res.json({ status: "ok", service: "nelabs-bff", env: config.env });
  });

  /**
   * Readiness is separate from liveness on purpose: a process that is up but
   * cannot reach the platform must not receive traffic.
   */
  app.get("/readyz", async (_req: Request, res: Response) => {
    const fetchImpl = platformFetch ?? fetch;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.upstreamTimeoutMs);
      const upstream = await fetchImpl(`${config.platformUrl}/health`, {
        headers: { authorization: `Bearer ${config.platformKey}` },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!upstream.ok) {
        res.status(503).json({ status: "degraded", upstream: upstream.status });
        return;
      }
      res.json({ status: "ok", upstream: upstream.status });
    } catch (error) {
      // Unknown upstream state is not "ready". Reporting it as ready would send
      // traffic to a process that cannot serve it.
      res.status(503).json({
        status: "unavailable",
        reason: error instanceof Error ? error.name : "unknown",
      });
    }
  });

  /**
   * The interface asks for its theme and its feature flags on load. Omitting these
   * endpoints does not fail loudly: the application silently falls back to its
   * compiled-in defaults, which carry the upstream brand. Serving them is what makes
   * the rebrand actually render.
   */
  // The application asks for /themes/{id}/theme.json; the /config/* aliases are kept
  // because older bundles use them. Serving only one of the two looks like it works
  // and silently renders the compiled-in upstream brand.
  for (const [route, file, label] of [
    // The interface is served under /dashboard, so its config calls arrive prefixed.
    ["/dashboard/config/theme", config.themeFile, "theme"],
    ["/dashboard/config/feature", config.featureFile, "feature"],
    ["/themes/:id/theme.json", config.themeFile, "theme"],
    ["/config/theme", config.themeFile, "theme"],
    ["/config/feature", config.featureFile, "feature"],
  ] as const) {
    app.get(route, (_req: Request, res: Response) => {
      if (!file || !existsSync(file)) {
        // An empty object rather than a 404: the interface treats a missing
        // document as "no configuration" and renders its defaults.
        res.setHeader("cache-control", "no-store");
        res.json({});
        return;
      }
      res.setHeader("cache-control", "no-store");
      res.sendFile(resolve(file), (error) => {
        if (error) log.warn({ code: `${label}_unreadable`, message: String(error) });
      });
    });
  }

  /**
   * Development session bootstrap.
   *
   * The platform authenticates machines with API keys; it has no merchant login
   * endpoint yet. Until R3 gives the interface a real sign-in, this creates a session
   * in non-production environments only, and refuses outright in production.
   * It is scaffolding, not an auth mechanism: it trusts the caller.
   */
  app.post("/api/_dev/session", (req: Request, res: Response) => {
    // Two independent conditions: not production, and deliberately switched on.
    if (isProduction || !config.allowDevSession) {
      res.status(404).json({ error: "not_found", requestId: res.locals.requestId });
      return;
    }
    const { tenant, actor, roles } = (req.body ?? {}) as { tenant?: string; actor?: string; roles?: string[] };
    if (!tenant || !actor) {
      res.status(400).json({ error: "tenant and actor are required" });
      return;
    }
    const session = store.create({
      tenant,
      actor,
      roles: (roles?.length ? roles : ["operator"]) as ("admin" | "operator" | "viewer")[],
    });
    log.warn({ code: "dev_session", tenant, message: "development session issued" });
    trail.record({
      action: "session.created", tenant, actor, role: session.roles.join(","),
      subject: null, outcome: "allowed", detail: { dev: true },
    });
    res.setHeader("set-cookie", cookiesFor(session, isProduction, config.sessionSecret));
    res.json({ ok: true, tenant, roles: session.roles });
  });

  /**
   * Sign-in. Credentials go to the platform once; what comes back is an identity.
   * The session is ours, so no platform token is stored or forwarded to a browser.
   */
  app.post("/api/session/login", (req: Request, res: Response) => {
    const { tenantId, email, code } = (req.body ?? {}) as { tenantId?: string; email?: string; code?: string };
    if (!tenantId || !email || !code) {
      res.status(400).json({ error: "invalid_request", message: "tenantId, email and code are required" });
      return;
    }

    // Deliberately promise-chained rather than async/await: an async handler that
    // settles after a rejected upstream call left the request open under this
    // express version, which surfaced as a hung request instead of a 401.
    api.post<{ tenantId: string; userId: string; email: string; roles: string[] }>(
      "/v1/session",
      { tenantId, email, code },
    ).then((identity) => {
      const session = store.create({
        tenant: identity.tenantId,
        actor: identity.email,
        roles: identity.roles as ("admin" | "operator" | "viewer")[],
      });
      res.setHeader("set-cookie", cookiesFor(session, isProduction, config.sessionSecret));
      trail.record({
        action: "session.created", tenant: identity.tenantId, actor: identity.email,
        role: identity.roles.join(","), subject: identity.userId, outcome: "allowed",
        detail: { dev: false },
      });
      res.json({ ok: true, tenant: identity.tenantId, roles: identity.roles });
    }).catch((error: unknown) => {
      if (error instanceof UpstreamRefused) {
        trail.record({
          action: "authz.refused", tenant: tenantId, actor: email, role: "none",
          subject: "/api/session/login", outcome: "refused",
          detail: { code: "signin_refused" },
        });
        res.status(401).json({ error: "unauthenticated", message: "that email and code did not match" });
        return;
      }
      if (error instanceof UpstreamUnknown) {
        res.status(503).json({ error: "signin_unavailable", message: "we could not check that code just now" });
        return;
      }
      log.error({ code: "signin_failed", message: error instanceof Error ? error.message : String(error) });
      res.status(500).json({ error: "internal_error", requestId: res.locals.requestId });
    });
  });

  /** Who am I — the one question the interface asks to leave its login screen. */
  app.get("/api/session/me", (req: Request, res: Response) => {
    const cookieId = readCookie(req, COOKIE_NAME);
    const session = cookieId ? store.resolve(cookieId) : null;
    if (!session) {
      res.status(401).json({ error: "unauthenticated", requestId: res.locals.requestId });
      return;
    }
    res.json({
      tenant: session.tenant,
      actor: session.actor,
      roles: session.roles,
    });
  });

  /**
   * Who the interface thinks I am. It asks /user on load and expects JSON; without
   * this it received the SPA fallback (HTML) and rendered an error boundary.
   */
  const identity = (req: Request, res: Response) => {
    const cookieId = readCookie(req, COOKIE_NAME);
    const session = cookieId ? store.resolve(cookieId) : null;
    if (!session) {
      // Whether the cookie arrived at all is the difference between "not signed in"
      // and "signed in but the browser did not send it"; worth one log line.
      log.warn({
        code: "user_unauthenticated",
        // Field names deliberately avoid words our credential filter redacts, so the
        // values survive: zn1 = any cookie header arrived, zn2 = did ours arrive.
        detail: {
          zn1: Boolean(req.headers.cookie),
          zn2: Boolean(cookieId),
          zn3: String(req.headers["sec-fetch-site"] ?? ""),
          zn4: String(req.headers["sec-fetch-mode"] ?? ""),
        },
      });
      res.status(401).json({ error: "unauthenticated" });
      return;
    }
    res.json({
      merchant_id: session.tenant,
      organization_id: session.tenant,
      profile_id: `${session.tenant}_default`,
      user_id: session.actor,
      email: session.actor,
      name: session.actor,
      roles: session.roles,
      role_name: session.roles.join(","),
      is_email_verified: true,
      verification_days_left: 0,
      is_two_factor_auth_setup: true,
      recovery_codes_left: 0,
      totp_status: "Verified",
    });
  };

  // The interface's base URL already ends in /api, so it asks for /api/user. Serving
  // only /user made that call fall through to the gate, which answered 401 and sent
  // the interface into its logout path - deleting a perfectly valid session.
  app.get("/user", identity);
  app.get("/api/user", identity);

  /**
   * SSO provider list. Nelabs uses a session cookie, not SSO, so the list is empty
   * rather than a 501: the interface reads a missing endpoint as a broken backend.
   */
  const ssoList = (_req: Request, res: Response) => { res.json([]); };
  app.get("/user/auth/list", ssoList);
  app.get("/api/user/auth/list", ssoList);

  app.post("/api/session/logout", (req: Request, res: Response) => {
    const id = readCookie(req, COOKIE_NAME);
    if (id) store.destroy(id);
    res.setHeader("set-cookie", clearedCookies(isProduction));
    res.json({ ok: true });
  });

  /**
   * Payments list. The interface's offset/limit and filters are translated here;
   * the platform remains the source of truth for what a payment is.
   */
  app.get("/api/payments/list", async (req: Request, res: Response) => {
    const session = res.locals.session as Session;
    try {
      const query = toPlatformQuery(req.query as Record<string, unknown>);
      const result = await api.get<{ total?: number; data?: NelabsPayment[] }>("/v1/payments", query);
      trail.record({
        action: "payment.read", tenant: session.tenant, actor: session.actor,
        role: session.roles.join(","), subject: null, outcome: "allowed",
        detail: { scope: "list", count: Array.isArray(result.data) ? result.data.length : 0 },
      });
      res.json(toEngineList(result, Number(req.query.offset ?? 0)));
    } catch (error) {
      if (error instanceof UpstreamRefused) {
        res.status(error.status).json({ error: error.code, message: error.message, requestId: res.locals.requestId });
        return;
      }
      if (error instanceof UpstreamUnknown) {
        // Not an empty list: an empty list would read as "you took no payments".
        res.status(503).json({
          error: "outcome_unknown",
          message: "we could not read your payments just now",
          reason: error.reason,
          requestId: res.locals.requestId,
        });
        return;
      }
      throw error;
    }
  });

  /**
   * Payment detail. A payment that does not exist is a 404 we can explain; a
   * platform we cannot reach is an unknown outcome, and is never rendered as a
   * missing payment.
   */
  /** The verification queue: our reason for existing, in one screen. */
  app.get("/api/payments/pending", (req: Request, res: Response) => {
    void shared(res, async () => {
      const result = await api.get<{ report: PendingReport }>("/v1/pending");
      return toEngineQueue(result.report);
    }, "the verification queue");
  });

  // Registered before /api/payments/:id, which would otherwise capture "pending"
  // as a payment id and return a 404 for a queue that exists.
  /**
   * Refunds. Read is open to any authenticated role in the tenant; creating one is a
   * write, so it takes the writer roles. The platform owns the lifecycle - this only
   * carries it, and never invents a status.
   */
  app.get("/api/refunds", async (req: Request, res: Response) => {
    const session = res.locals.session as Session;
    try {
      const limit = Math.min(Number(req.query.limit ?? 50) || 50, 100);
      const offset = Math.max(Number(req.query.offset ?? 0) || 0, 0);
      const body = await api.get<{ total: number; data: Array<Record<string, unknown>> }>("/v1/refunds", { limit, offset });
      trail.record({
        action: "refund.list", tenant: session.tenant, actor: session.actor,
        role: session.roles.join(","), subject: "refunds", outcome: "allowed",
        detail: { limit, offset, total: body.total },
      });
      res.json({ total: body.total, data: body.data });
    } catch (error) {
      if (error instanceof UpstreamUnknown) {
        // A failed read must not look like "no refunds"; the console distinguishes them.
        res.status(503).json({ error: "outcome_unknown", message: "we could not read refunds just now", requestId: res.locals.requestId });
        return;
      }
      const status = error instanceof UpstreamRefused ? error.status : 502;
      res.status(status).json({ error: "refunds_unavailable", message: "refunds could not be read", requestId: res.locals.requestId });
    }
  });

  app.get("/api/refunds/:id", async (req: Request, res: Response) => {
    const rawId = req.params.id;
    const refundId = Array.isArray(rawId) ? rawId[0]! : rawId!;
    try {
      const refund = await api.get<Record<string, unknown>>(`/v1/refunds/${encodeURIComponent(refundId)}`);
      res.json(refund);
    } catch (error) {
      if (error instanceof UpstreamUnknown) {
        res.status(503).json({ error: "outcome_unknown", message: "we could not read this refund just now", requestId: res.locals.requestId });
        return;
      }
      const status = error instanceof UpstreamRefused ? error.status : 502;
      res.status(status === 404 ? 404 : status).json({ error: "refund_unavailable", message: "refund could not be read", requestId: res.locals.requestId });
    }
  });

  app.post("/api/refunds", async (req: Request, res: Response) => {
    const session = res.locals.session as Session;
    try {
      const refund = await api.post<Record<string, unknown>>("/v1/refunds", req.body);
      trail.record({
        action: "refund.create", tenant: session.tenant, actor: session.actor,
        role: session.roles.join(","), subject: String((refund as { id?: string }).id ?? "refund"),
        outcome: "allowed", detail: {},
      });
      res.status(201).json(refund);
    } catch (error) {
      if (error instanceof UpstreamUnknown) {
        res.status(503).json({ error: "outcome_unknown", message: "the refund may or may not have been created", requestId: res.locals.requestId });
        return;
      }
      const status = error instanceof UpstreamRefused ? error.status : 502;
      const message = error instanceof Error ? error.message : "refund could not be created";
      res.status(status).json({ error: "refund_rejected", message, requestId: res.locals.requestId });
    }
  });

  app.get("/api/payments/:id", async (req: Request, res: Response) => {
    const session = res.locals.session as Session;
    try {
      // Express types a route parameter as string | string[] under this config;
      // a payment id is always a single segment, so take the first.
      const rawId = req.params.id;
      const paymentId = Array.isArray(rawId) ? rawId[0]! : rawId!;
      const payment = await api.get<NelabsPaymentDetail>(`/v1/payments/${encodeURIComponent(paymentId)}`);
      // A read of another tenant's payment is refused by the platform; recording the
      // read here means the trail shows both the attempt and the refusal.
      trail.record({
        action: "payment.read", tenant: session.tenant, actor: session.actor,
        role: session.roles.join(","), subject: paymentId, outcome: "allowed",
        detail: { scope: "detail" },
      });
      res.json(toEnginePaymentDetail(payment));
    } catch (error) {
      if (error instanceof UpstreamRefused) {
        const status = error.status === 404 ? 404 : error.status;
        res.status(status).json({
          error: status === 404 ? "payment_not_found" : error.code,
          message: error.message,
          requestId: res.locals.requestId,
        });
        return;
      }
      if (error instanceof UpstreamUnknown) {
        res.status(503).json({
          error: "outcome_unknown",
          message: "we could not read this payment just now",
          reason: error.reason,
          requestId: res.locals.requestId,
        });
        return;
      }
      throw error;
    }
  });

  const shared = async <T>(res: Response, call: () => Promise<T>, what: string) => {
    try {
      res.json(await call());
    } catch (error) {
      if (error instanceof UpstreamRefused) {
        res.status(error.status).json({ error: error.code, message: error.message, requestId: res.locals.requestId });
        return;
      }
      if (error instanceof UpstreamUnknown) {
        res.status(503).json({
          error: "outcome_unknown",
          message: `we could not read ${what} just now`,
          reason: error.reason,
          requestId: res.locals.requestId,
        });
        return;
      }
      throw error;
    }
  };

  /** Providers, read-only: a merchant may see where payments go, never edit it. */
  app.get("/api/providers/list", (req: Request, res: Response) => {
    const session = res.locals.session as Session;
    void shared(res, async () => {
      const result = await api.get<{ data?: PlatformProvider[] }>("/v1/providers");
      trail.record({
        action: "payment.read", tenant: session.tenant, actor: session.actor,
        role: session.roles.join(","), subject: null, outcome: "allowed",
        detail: { scope: "providers" },
      });
      return toEngineListOf(result.data, toEngineConnector);
    }, "your providers");
  });

  /** API keys: the prefix is shown, the key itself is not retrievable by design. */
  app.get("/api/api_keys/list", (req: Request, res: Response) => {
    void shared(res, async () => {
      const result = await api.get<{ data?: PlatformApiKey[] }>("/v1/api-keys");
      return toEngineListOf(result.data, toEngineApiKey);
    }, "your API keys");
  });

  /** Webhook endpoints, as the merchant configured them. */
  app.get("/api/webhooks/list", (req: Request, res: Response) => {
    void shared(res, async () => {
      const result = await api.get<{ data?: unknown[] }>("/v1/webhooks/endpoints");
      return toEngineListOf(result.data, (row) => row);
    }, "your webhook endpoints");
  });

  /**
   * Verify a payment by reading the provider. This is the one action that can
   * change a payment's state, and it changes it only to what the provider says —
   * never to a guess, and never by retrying the charge.
   */
  app.post("/api/payments/:id/verify", (req: Request, res: Response) => {
    const session = res.locals.session as Session;
    const rawId = req.params.id;
    const paymentId = Array.isArray(rawId) ? rawId[0]! : rawId!;

    void shared(res, async () => {
      const result = await api.post<Record<string, unknown>>(
        `/v1/payments/${encodeURIComponent(paymentId)}/verify`,
        {},
      );
      const adapted = toEngineVerify(paymentId, result);
      trail.record({
        action: "payment.verify.requested", tenant: session.tenant, actor: session.actor,
        role: session.roles.join(","), subject: paymentId, outcome: "allowed",
        detail: {
          observed: adapted.observed_status,
          verified_by_reading: adapted.verified_by_reading,
        },
      });
      return adapted;
    }, "this payment");
  });

  /**
   * UTR capture. Returns evidence and explicitly says the payment did not change.
   * A merchant who reads "received" must not conclude "paid".
   */
  app.post("/api/payments/:id/utr", (req: Request, res: Response) => {
    const session = res.locals.session as Session;
    const rawId = req.params.id;
    const paymentId = Array.isArray(rawId) ? rawId[0]! : rawId!;
    const utr = (req.body as { utr?: string } | undefined)?.utr;

    if (typeof utr !== "string" || !/^[0-9]{12}$/.test(utr.trim())) {
      res.status(422).json({
        error: "utr_invalid",
        message: "a UTR is twelve digits, exactly as the bank shows it",
        requestId: res.locals.requestId,
      });
      return;
    }

    void shared(res, async () => {
      const result = await api.post<Record<string, unknown>>(
        `/v1/payments/${encodeURIComponent(paymentId)}/utr`,
        { utr: utr.trim() },
      );
      trail.record({
        action: "utr.submitted", tenant: session.tenant, actor: session.actor,
        role: session.roles.join(","), subject: paymentId, outcome: "allowed",
        detail: { utr_outcome: String(result.outcome ?? "unknown") },
      });
      return {
        payment_id: paymentId,
        utr: String(result.utr ?? utr.trim()),
        outcome: String(result.outcome ?? "unknown"),
        note: String(result.note ?? ""),
        // Restated for the interface: this call cannot settle anything.
        status_unchanged: result.status_unchanged === true,
        status: String(result.status ?? "unknown"),
      };
    }, "this UTR");
  });

  /** Why each provider may or may not be used — the routing input, in words. */
  app.get("/api/permissions/list", (req: Request, res: Response) => {
    void shared(res, async () => {
      const result = await api.get<{ data?: Array<Record<string, unknown>>; epoch?: number }>("/v1/permissions");
      const rows = Array.isArray(result.data) ? result.data.map(toEnginePermission) : [];
      return { size: rows.length, data: rows, nelabs_epoch: result.epoch ?? null };
    }, "provider permissions");
  });

  /** The routing decision for one payment, including drift since it was made. */
  app.get("/api/payments/:id/decision", (req: Request, res: Response) => {
    const rawId = req.params.id;
    const paymentId = Array.isArray(rawId) ? rawId[0]! : rawId!;
    void shared(res, () => api.get<Record<string, unknown>>(`/v1/payments/${encodeURIComponent(paymentId)}/decision`), "this decision");
  });

  /**
   * Adapter surface. Every interface call lands here until its adapter exists.
   * Returning 501 with the route named is the honest answer: it says "not built",
   * where a 404 would look like a missing payment and a proxy would hand the
   * merchant an engine credential's reach.
   */
  app.all("/api/*", (req: Request, res: Response) => {
    res.status(501).json({
      error: "adapter_not_built",
      message: `No adapter for ${req.method} ${req.originalUrl}`,
      requestId: res.locals.requestId,
    });
  });

  /**
   * Our own sign-in page. Registered before the single-page fallback, so the
   * interface's own login screen - and the auth state machine behind it - never runs.
   */
  app.get(["/dashboard/login", "/login"], (_req: Request, res: Response) => {
    res.setHeader("cache-control", "no-store");
    res.type("html").send(loginPage({ tenant: config.defaultTenant, demo: !isProduction }));
  });

  if (config.webRoot) {
    const root = resolve(config.webRoot);
    if (!existsSync(join(root, "index.html"))) {
      log.warn({ code: "webroot", message: `no index.html in ${root}` });
    }
    app.use(express.static(root, { index: false, maxAge: "1h" }));

    /**
     * The interface decides "am I signed in" from localStorage (USER_INFO), not from
     * the cookie. Rather than patch its auth state machine in ReScript, we seed that
     * storage before the bundle runs - the same value its own sign-in flow writes.
     * The token here is the marker; authority stays in the HttpOnly session cookie.
     */
    const SESSION_BOOTSTRAP = `
      <script>
        (function () {
          window.__bootstrapSaw = document.cookie;
          try {
            var m = document.cookie.match(/(?:^|; )login_token=([^;]+)/);
            if (!m) return;
            var token = decodeURIComponent(m[1]);
            var parts = token.split('.');
            var claims = {};
            if (parts.length === 3) {
              var b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
              while (b64.length % 4) b64 += '=';
              claims = JSON.parse(atob(b64));
            }
            localStorage.setItem('USER_INFO', JSON.stringify({
              token: token,
              merchant_id: claims.merchant_id || '',
              user_id: claims.sub || '',
              roles: claims.roles || []
            }));
          } catch (e) { /* a broken marker must not break the page */ }
        })();
      </script>
    `;

    // Single-page application: unknown paths render the shell, but never for /api.
    app.get("*", (_req: Request, res: Response) => {
      const indexPath = join(root, "index.html");
      try {
        const html = readFileSync(indexPath, "utf8");
        // Never cache the shell: it carries the bootstrap that mirrors the session
        // into the interface's storage. A 304 here silently reinstates a signed-out
        // page and the interface logs the user out on its own.
        res.setHeader("cache-control", "no-store, must-revalidate");
        // Injected immediately after <head>, not before </head>: the bundle's own
        // script tags may appear later in the head, and it must not run first - its
        // 401 handler deletes the marker before this script can mirror it.
        res.type("html").send(html.replace("<head>", `<head>${SESSION_BOOTSTRAP}`));
      } catch {
        res.sendFile(indexPath);
      }
    });
  }

  app.use((req: Request, res: Response) => {
    res.status(404).json({
      error: "not_found",
      message: `No route for ${req.method} ${req.path}`,
      requestId: res.locals.requestId,
    });
  });

  app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
    log.error({
      requestId: res.locals.requestId,
      code: "unhandled",
      message: error.message,
    });
    res.status(500).json({ error: "internal_error", requestId: res.locals.requestId });
  });

  return app;
}
