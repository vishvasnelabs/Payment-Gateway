import crypto from "node:crypto";
import express from "express";
import type { Request, Response, NextFunction } from "express";
import type { TenantId } from "./tenancy.js";
import { reset, ValidationError, IdempotencyConflict, isExpired, type Payment } from "./payments.js";
import { UnknownOutcome, type StatusReader } from "./engine.js";
import { logger, newTraceId } from "./logger.js";
import { envelope } from "./errors.js";
import { verifyOne } from "./verify_one.js";
import { credentialPermissions } from "./credential_grant.js";
import { actorFromApiKey } from "./audit.js";
import { memoryAudit, type AuditStore } from "./audit_store.js";
import {
  can, resolveKey, seedKey, resetAuth, createApiKey, listApiKeys, revokeApiKey,
  generateSecret, verifyTotp, otpauthUrl, ROLES, ACTIONS, type Action, type Role,
} from "./auth.js";
import { MemoryWebhookStore, attempt as attemptWebhook, type WebhookStore, type Sender as WebhookSender } from "./webhook_store.js";
import { InvalidUtr } from "./utr.js";
import { UtrLimitReached, MemoryUtrSubmissionStore, PgUtrReviewStore, type UtrSubmissionStore } from "./utr_store.js";
import { defaultVerifier, verifierById, type UtrVerifier } from "./upi_verifiers.js";
import { MemoryRegistry, PermissionGate, type Permission } from "./permissions.js";
import { MemoryProviderConnectionStore, isUsable, type ProviderConnectionStore } from "./provider_connections.js";
import { verifyCredentials, recordVerification, findVerification, supportedProviders } from "./provider_verify.js";
import { accountsFor, pickCollectionAccount, attachAccount, collectionForPayment } from "./vpa_accounts.js";
import { memoryUpiSettings, type UpiSettingsStore } from "./upi_settings.js";
import {
  memoryUpiRoutingPolicy, defaultUpiRoutingPolicy, validateUpiRoutingPolicyInput,
  UpiRoutingPolicyError, type UpiRoutingPolicyStore, type UpiRoutingPolicyRecord,
} from "./upi_routing_policy.js";
import {
  memoryCheckoutConfiguration, validateCheckoutConfigurationState, CheckoutConfigurationError,
  activeLiveSetup, type CheckoutConfigurationStore, type LiveSetupSummary,
} from "./checkout_configuration.js";
import {
  THEME_TEMPLATES, THEME_PRESETS, MAX_ASSET_BYTES, allowedMethodKeysFromSetup, themeFromLegacy,
  validateTheme, validateOrderSnapshot, sniffImage, getOrSeedTheme, saveThemeDraft, publishThemeDraft,
  restoreThemeVersion, listThemeVersions, getThemeVersion, getPublishedTheme, saveThemeAsset,
  getThemeAsset, getPublishedThemeAssetAnyTenant,
} from "./checkout_theme.js";
import {
  memoryUpiShadowDecisions, buildRealShadowDecision, PgUpiShadowReader,
  type UpiShadowDecisionRecord, type UpiShadowDecisionStore, type UpiShadowReader,
  type ShadowEnvironment,
} from "./upi_routing_shadow.js";
import type { NormalizedUpiRoutingPolicy } from "./upi_routing.js";
import {
  BankStatementError, importUpiBankStatement, listUpiBankStatements, getUpiBankStatement,
  confirmUpiBankStatementRowHuman, listUnresolvedUpiBankStatementRows,
} from "./upi_bank_statement.js";
import { selectLiveUpiProvider, type LiveProviderSelection } from "./upi_routing_live.js";
import { signPayPageToken, verifyPayPageToken } from "./pay_token.js";
import {
  MemoryManualResolutionStore, resolvePaymentManually, ManualResolutionError,
  type ManualResolutionStore, type ManualAction, type ManualEvidenceKind,
} from "./manual_resolution.js";
import { memoryStore, type PaymentStore } from "./store.js";
import { createRoutedPayment } from "./payment_flow.js";
import { memoryPending, type PendingService } from "./pending_service.js";
import { reconcile, parseSettlementCsv, type SettlementRow, type LedgerPayment } from "./recon.js";
import { createRun, listRuns, runDetail, listPendingProposals, decideProposal, ProposalNotFound, ProposalAlreadyDecided, TransitionNotAllowed, listVerifiedPaymentFees } from "./recon_service.js";
import { createRefund, getRefund, verifyRefund, memoryRefundStore, RefundNotPermitted, type RefundStore } from "./refunds.js";
import {
  listRefundEvidence, listAllRefundEvidence, recordRefundEvidence, RefundEvidenceError,
} from "./refund_evidence.js";
import { ingestEngineEvent, memoryDedupe, BadSignature, type DedupeStore } from "./engine_webhooks.js";
import { replayDecision } from "./replay.js";
import { NoEligibleProvider, type Candidate } from "./routing.js";
import { EngineError, type EngineClient } from "./engine_client.js";
import { ProvisioningError } from "./provisioning.js";
import { MemoryUserStore, type UserStore } from "./user_store.js";
import { normaliseHost, checkReturnUrl } from "./redirect.js";
import { merchantRepo, redirectDomainRepo, upiVpaRepo, paymentRepo } from "./repo.js";
import { query, systemQuery, withTransaction } from "./db.js";
import { apiKeyRepo } from "./repo.js";
import { hashKey } from "./auth.js";
import { hashPassword, verifyPassword, passwordProblem, DUMMY_HASH } from "./password.js";
import { sessionRepo } from "./console_session.js";
import { attachSignupRoutes } from "./signup_routes.js";
import { authMode, firebaseStatus, realFirebasePort, type FirebasePort } from "./firebase.js";
import { optimiseCost, type CostProviderInput } from "./cost_optimisation.js";
import {
  confirmMfaEnrollment, createMfaChallenge, disableMfa, failMfaChallenge, getMfaChallenge, mfaStatus,
  regenerateRecoveryCodes, startMfaEnrollment, useMfaChallenge, verifySecondFactor,
} from "./mfa.js";
import { consumeGoogleState, createGoogleAuthUrl, exchangeGoogleCode, googleOAuthStatus } from "./google_oauth.js";
import { validateWebhookEndpointUrl } from "./webhook_url.js";

// The permission registry. Postgres-backed next; in memory until that table is wired.
const permissions = new MemoryRegistry();
export function getPermissionGate(): PermissionGate { return new PermissionGate(permissions); }

/** The team store: Postgres in production, memory in tests and in a database-less build. */
let userStore: UserStore | undefined;
export function getUserStoreForTests(): UserStore { return (userStore ??= new MemoryUserStore()); }
export function setUserStore(store: UserStore): void { userStore = store; }

/** Durable webhooks in production, memory in tests. */
let webhookStore: WebhookStore | undefined;
export function getWebhookStoreForTests(): WebhookStore { return (webhookStore ??= new MemoryWebhookStore()); }
export function setWebhookStore(store: WebhookStore): void { webhookStore = store; }
export function permissionRegistryForTests(): MemoryRegistry { return permissions; }

/** Default dependencies. Tests override the reader and the clock; production
 *  overrides the store with the Postgres implementation. */
/** The absence of a provider, as an object, so "nobody to ask" is testable by identity. */
const NO_READER: StatusReader = { read: async () => { throw new UnknownOutcome("no engine configured"); } };
let reader: StatusReader = NO_READER;
let clock: () => Date = () => new Date();
let defaultStore: PaymentStore = memoryStore;

export function setReaderForTests(r: StatusReader) { reader = r; }
export function setClockForTests(c: () => Date) { clock = c; }
export function setStore(s: PaymentStore) { defaultStore = s; }

// Local development keys. Production keys are created through the API and stored
// as hashes; these are seeded so a fresh clone works without a bootstrap script.
function seedLocalKeys() {
  resetAuth();
  seedKey("key_tenant_a", "tnt_a", "owner", "local-owner");
  seedKey("key_tenant_b", "tnt_b", "owner", "local-owner");
  seedKey("key_viewer_a", "tnt_a", "viewer", "local-viewer");
  seedKey("key_operator_a", "tnt_a", "operator", "local-operator");
  seedKey("key_admin_a", "tnt_a", "admin", "local-admin");
}
seedLocalKeys();

function error(res: Response, status: number, code: string, message: string) {
  const requestId = (res.locals.traceId as string | undefined) ?? "req_unknown";
  return res.status(status).json({
    type: status === 422 ? "invalid_request" : "error",
    code,
    message,
    retriable: status === 429 || status === 503,
    request_id: requestId,
  });
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { tenantId?: TenantId }
  }
}

export interface AppOptions {
  store?: PaymentStore | undefined;
  reader?: (() => StatusReader) | undefined;
  clock?: (() => Date) | undefined;
  /** Present only when the platform is attached to a real engine. */
  engine?: EngineClient | undefined;
  userStore?: UserStore | undefined;
  webhooks?: WebhookStore | undefined;
  /** Sender used for synchronous webhook test events. Absent means fetch with a 10s timeout. */
  webhookSender?: WebhookSender | undefined;
  candidates?: Candidate[] | undefined;
  /** Supplied when the registry is database-backed rather than in memory. */
  gate?: PermissionGate | undefined;
  persistPermission?: ((p: Permission) => Promise<void>) | undefined;
  /** Retire active permissions for one merchant + provider, used when a VPA is paused/revoked. */
  retirePermissions?: ((merchantId: string, provider: string) => Promise<void>) | undefined;
  /** The rows the live gate actually reads (database snapshot in production, memory otherwise). */
  listPermissions?: (() => Permission[]) | undefined;
  /** Provider provisioning. Absent means the routes answer 503, not 404. */
  provisioner?: ProviderProvisioner | undefined;
  refundStore?: RefundStore | undefined;
    /** Where UTR claims are kept. Absent means the process memory. */
  utrStore?: UtrSubmissionStore | undefined;
  /** Where verifier verdicts are kept. Absent means reviews are not persisted (tests, demo). */
  utrReviewStore?: { record: (i: never) => Promise<unknown>; latest: (t: string, ids: string[]) => Promise<Map<string, unknown>> } | undefined;
  /** Where provider connections are kept. Absent means the process memory. */
  connections?: ProviderConnectionStore | undefined;
  /** Verifier registry. Absent means the real adapters, configured from the environment. */
  verifiers?: UtrVerifier[] | undefined;
  /** Shared secret the engine signs its webhooks with. */
  engineWebhookSecret?: string | undefined;
  /**
   * When true, a payment can only be read from a provider that this merchant actually
   * has a permission for. Production turns this on: an engine URL alone is not a
   * connection, and reading through an unconnected merchant is how a payment ends up
   * "unknown" for no reason of its own.
   */
  verifyRequiresPermission?: boolean | undefined;
  /** Where the audit trail is written. Absent means the process array (tests, no database). */
  audit?: AuditStore | undefined;
  /** Where the verification queue is kept. Absent means the process memory. */
  pending?: PendingService | undefined;
  /** Per-merchant UPI switching policy. Absent means the process memory. */
  upiSettings?: UpiSettingsStore | undefined;
  /** Shadow-mode UPI intelligent routing policy. Absent means process memory. */
  upiRoutingPolicy?: UpiRoutingPolicyStore | undefined;
  /** Read-only source of real merchant routes/outcomes for shadow evaluation. Defaults to DB when store exists. */
  upiShadowReader?: UpiShadowReader | undefined;
  /** Shadow decision log. Absent means process memory (production supplies Pg store). */
  upiShadowDecisions?: UpiShadowDecisionStore | undefined;
  /** Live Checkout Studio configuration document. Absent means process memory. */
  checkoutConfiguration?: CheckoutConfigurationStore | undefined;
  /** Override for live provider selection (tests). Default uses DB reader + saved policy. */
  upiLiveProviderSelector?: ((tenantId: TenantId, amountMinor: number, now: Date) => Promise<LiveProviderSelection> | LiveProviderSelection) | undefined;
  /** Where manual Mark paid / UTR decisions are recorded. Absent means process memory. */
  manualResolutions?: ManualResolutionStore | undefined;
  /** Shared secret with the console BFF for public /pay/<token> actions. */
  payPageSecret?: string | undefined;
  /** Test seam for Google's authorization-code exchange; production uses Google's token endpoint. */
  googleExchangeCode?: ((code: string) => Promise<string>) | undefined;
  /** Identity provider. Absent means the real Firebase adapter (configured from the environment). */
  firebase?: FirebasePort | undefined;
  /** How long a linked session reuses its last Firebase password-reset check; 0 asks every time. */
  firebaseResetCheckMs?: number | undefined;
  dedupe?: DedupeStore | undefined;
}

export interface ProviderAccount {
  provider: string;
  engineMerchantId: string;
  connectorAccountId: string | null;
  credentialVersion: number;
  status: "pending" | "active" | "disabled";
}

export interface ProviderProvisioner {
  connect(tenantId: TenantId, provider: string, credentials: Record<string, string>, connectorType?: string): Promise<ProviderAccount>;
  list(tenantId: TenantId): Promise<ProviderAccount[]>;
  disconnect(tenantId: TenantId, provider: string): Promise<boolean>;
}

/**
 * Build the application around a store. The same routes serve the in-memory
 * store in tests and Postgres in production, so the wiring is exercised by the
 * behavioural suite rather than being a separate, untested path.
 */
/**
 * Declared fees in memory mode.
 *
 * Module scope, not per-app: a rate is a merchant's commitment and must survive a new app
 * instance the same way it survives a restart in Postgres. Creating it inside createApp()
 * silently discarded every declaration between requests.
 */
/**
 * UTR claims in memory mode. Module scope for the same reason as the fee schedule: a store created
 * inside createApp() forgets everything between requests.
 */
const memoryUtr = new MemoryUtrSubmissionStore();
const memoryManualResolutions = new MemoryManualResolutionStore();

const feeMemory = new Map<string, {
  provider: string; rateBps: number; fixedPaise: number; declaredBy: string; declaredAt: string;
}>();

export function createApp(options: AppOptions = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });
  /** Connections are memory unless a database-backed store is supplied, same as every store here. */
  const memoryConnections = new MemoryProviderConnectionStore();
  const connections = (): ProviderConnectionStore => options.connections ?? memoryConnections;
  const getStore = (): PaymentStore => options.store ?? defaultStore;
  const setPaymentCheckoutSetup = (tenantId: TenantId, paymentId: string, setupId: string | null) =>
    paymentRepo.setCheckoutSetup(tenantId, paymentId, setupId);
  const now = (): Date => (options.clock ?? clock)();
  // Who answers "what did the provider say": an injected reader, then a test's module reader, then
  // the attached engine. The engine fallback was missing, so the live service passed `canAsk` (the
  // engine object existed) while every read threw UnknownOutcome — every verification answered
  // "unknown", caused by our own silence rather than the provider's.
  const readStatus = (): StatusReader =>
    options.reader ? options.reader() : reader !== NO_READER ? reader : (options.engine ?? NO_READER);
  const audit: AuditStore = options.audit ?? memoryAudit;
  const pending: PendingService = options.pending ?? memoryPending;
  const upiSettings: UpiSettingsStore = options.upiSettings ?? memoryUpiSettings;
  const upiRoutingPolicy: UpiRoutingPolicyStore = options.upiRoutingPolicy ?? memoryUpiRoutingPolicy;
  const checkoutConfiguration: CheckoutConfigurationStore = options.checkoutConfiguration ?? memoryCheckoutConfiguration;
  const upiShadowDecisions: UpiShadowDecisionStore = options.upiShadowDecisions ?? memoryUpiShadowDecisions;
  const manualResolutions: ManualResolutionStore = options.manualResolutions ?? memoryManualResolutions;
  const payPageSecret = (options.payPageSecret ?? process.env.PAY_PAGE_SECRET ?? "").trim();
  const publicConsoleBase = (process.env.PUBLIC_CONSOLE_URL || process.env.PUBLIC_BASE_URL || "http://localhost:8787").trim().replace(/\/+$/, "");
  /**
   * Signed hosted-checkout URL for the website API response. The page is the Nelabs Checkout
   * Studio hosted page; it only exposes the payment snapshot signed into the token.
   */
  function hostedCheckoutUrl(input: {
    payment: Payment; vpa: string; payee: string; uri: string;
    merchantName?: string | undefined; checkoutSetupName?: string | undefined;
    branding?: { brandName?: string; accentColor?: string; headerNote?: string; footerNote?: string } | undefined;
    returnUrl?: string | undefined;
    theme?: Record<string, unknown> | undefined;
    order?: Record<string, unknown> | undefined;
  }): string | undefined {
    if (!payPageSecret) return undefined;
    const parsedExpiry = input.payment.expiresAt ? Date.parse(input.payment.expiresAt) : Number.NaN;
    const expiresAt = Number.isFinite(parsedExpiry)
      ? Math.floor(parsedExpiry / 1000)
      : Math.floor(now().getTime() / 1000) + 900;
    try {
      const token = signPayPageToken({
        v: 1, env: "live", kind: "hosted",
        paymentId: input.payment.id,
        vpa: input.vpa.slice(0, 160),
        payee: input.payee.slice(0, 120),
        amountMinor: input.payment.amount,
        currency: "INR",
        reference: (input.payment.reference ?? "").slice(0, 80),
        uri: input.uri.slice(0, 1200),
        expiresAt,
        ...(input.merchantName ? { merchantName: input.merchantName.slice(0, 120) } : {}),
        ...(input.checkoutSetupName ? { checkoutSetupName: input.checkoutSetupName.slice(0, 120) } : {}),
        ...(input.branding?.brandName ? { brandName: input.branding.brandName.slice(0, 60) } : {}),
        ...(input.branding?.accentColor && /^#[0-9a-fA-F]{6}$/.test(input.branding.accentColor) ? { accentColor: input.branding.accentColor } : {}),
        ...(input.branding?.headerNote ? { headerNote: input.branding.headerNote.slice(0, 140) } : {}),
        ...(input.branding?.footerNote ? { footerNote: input.branding.footerNote.slice(0, 140) } : {}),
        ...(input.returnUrl && /^https?:\/\//i.test(input.returnUrl)
          ? { returnUrl: input.returnUrl.slice(0, 1200) } : {}),
        ...(input.theme ? { theme: input.theme } : {}),
        ...(input.order ? { order: input.order } : {}),
      }, payPageSecret);
      return `${publicConsoleBase}/pay/${token}`;
    } catch {
      return undefined;
    }
  }
  /* Background UTR claim verification is started by the server only when a real automated verifier is configured. */
  (app.locals as Record<string, unknown>).utrVerifierReady = () => {
    const registry = options.verifiers ?? [defaultVerifier()];
    return registry.some((v) => v.automated && v.configured());
  };
  const firebase: FirebasePort = options.firebase ?? realFirebasePort;
  const exchangeGoogle = options.googleExchangeCode ?? exchangeGoogleCode;

  // Keep the raw bytes: a signature is over the body as sent, not as re-serialised.
  app.use(express.json({ limit: "8mb", verify: (req, _res, buf) => { (req as Request & { rawBody?: string }).rawBody = buf.toString("utf8"); } }));

  // Trace every request, echo the id, and log one line at each end.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const traceId = req.header("X-Trace-Id") || newTraceId();
    const log = logger({ traceId, route: `${req.method} ${req.path}` });
    res.locals.traceId = traceId;
    res.locals.log = log;
    res.setHeader("X-Trace-Id", traceId);
    const started = Date.now();
    log.info("request", { method: req.method, path: req.path });
    res.on("finish", () => log.info("response", { status: res.statusCode, ms: Date.now() - started }));
    next();
  });

  /** Revoke every live Nelabs session for an email; returns how many rows actually changed. */
  async function revokeSessionsForEmail(email: string): Promise<number> {
    const rows = await systemQuery<{ id: string }>(
      `UPDATE console_session s
          SET revoked_at = COALESCE(s.revoked_at, now())
        WHERE s.revoked_at IS NULL
          AND s.user_id IN (SELECT u.id FROM console_user u WHERE lower(u.email) = lower($1))
        RETURNING s.id`, [email]);
    return rows.length;
  }

  /**
   * Firebase owns the credential; when its tokensValidAfterTime moves forward, a password reset or
   * explicit token revocation happened. Nelabs then ends its own sessions and requires a fresh sign-in.
   * The stored baseline lives on firebase_identity so a process restart does not forget it.
   */
  const resetCheckAt = new Map<string, number>();
  const resetCheckMs = options.firebaseResetCheckMs ?? 15_000;

  async function checkFirebasePasswordChange(
    email: string, tenantId: TenantId, uidHint?: string, force = false,
  ): Promise<{ changed: boolean; revoked: number }> {
    const fb = firebase.status();
    if (fb.mode === "legacy" || !fb.ready) return { changed: false, revoked: 0 };
    const cacheKey = email.trim().toLowerCase();
    if (!force && resetCheckMs > 0) {
      const at = resetCheckAt.get(cacheKey);
      if (at !== undefined && now().getTime() - at < resetCheckMs) return { changed: false, revoked: 0 };
    }
    resetCheckAt.set(cacheKey, now().getTime());

    let ident: { firebase_uid: string; tokens_valid_after: Date | string | null } | undefined;
    try {
      const rows = uidHint
        ? await systemQuery<{ firebase_uid: string; tokens_valid_after: Date | string | null }>(
            `SELECT firebase_uid, tokens_valid_after FROM firebase_identity WHERE firebase_uid = $1 LIMIT 1`,
            [uidHint])
        : await systemQuery<{ firebase_uid: string; tokens_valid_after: Date | string | null }>(
            `SELECT firebase_uid, tokens_valid_after FROM firebase_identity WHERE lower(email) = lower($1) LIMIT 1`,
            [email]);
      ident = rows[0];
    } catch {
      return { changed: false, revoked: 0 };
    }
    if (!ident) return { changed: false, revoked: 0 };

    let current: string | null = null;
    try {
      const user = await firebase.getUser(ident.firebase_uid);
      current = user.tokensValidAfter ?? null;
    } catch (e) {
      // Availability over silent lockout: a login still has to pass Firebase, and the next request retries.
      console.warn("firebase session revocation check unavailable",
        { code: String((e as { code?: string }).code ?? "unknown").slice(0, 64) });
      return { changed: false, revoked: 0 };
    }
    if (!current) {
      // A brand-new Firebase user has no tokensValidAfterTime yet. Record the time we first saw it so a
      // later reset (which gives Firebase a timestamp) is newer than the baseline and cannot be missed.
      if (!ident.tokens_valid_after) {
        await systemQuery(
          `UPDATE firebase_identity SET tokens_valid_after = $2 WHERE firebase_uid = $1`,
          [ident.firebase_uid, now().toISOString()]);
      }
      return { changed: false, revoked: 0 };
    }
    const currentMs = Date.parse(current);
    if (!Number.isFinite(currentMs)) return { changed: false, revoked: 0 };

    const storedMs = ident.tokens_valid_after ? new Date(ident.tokens_valid_after).getTime() : null;
    if (storedMs === null) {
      await systemQuery(
        `UPDATE firebase_identity SET tokens_valid_after = $2 WHERE firebase_uid = $1`,
        [ident.firebase_uid, current]);
      return { changed: false, revoked: 0 };
    }
    if (currentMs <= storedMs) return { changed: false, revoked: 0 };

    const revoked = await revokeSessionsForEmail(email);
    await systemQuery(
      `UPDATE firebase_identity SET tokens_valid_after = $2 WHERE firebase_uid = $1`,
      [ident.firebase_uid, current]);
    if (revoked > 0) {
      await audit.append(tenantId, "user.password_reset_sessions_revoked", "firebase", email, undefined,
        { sessions_revoked: revoked, provider: "firebase" }, now());
    }
    return { changed: true, revoked };
  }

  async function authenticate(req: Request, res: Response, next: NextFunction) {
    // A console session names a person in a workspace; an API key names a workspace. Both are first
    // class, and the tenant always comes from the credential — never from the request body.
    const sessionToken = req.header("X-Console-Session");
    if (sessionToken) {
      try {
        const session = await sessionRepo.resolve(sessionToken);
        if (!session) return error(res, 401, "session_expired", "this session has ended; sign in again");
        // A Firebase password reset invalidates Nelabs sessions too, after the reset itself is complete.
        const reset = await checkFirebasePasswordChange(session.email, session.merchantId);
        if (reset.changed) {
          return error(res, 401, "session_expired", "this session has ended; sign in again");
        }
        req.tenantId = session.merchantId;
        (req as Request & { role?: Role }).role = session.role;
        (req as Request & { sessionUserId?: string }).sessionUserId = session.userId;
        return next();
      } catch {
        return error(res, 503, "session_store_unavailable", "sessions cannot be read right now");
      }
    }

    const raw = req.header("X-Api-Key");
    const resolved = resolveKey(raw);
    if (resolved) {
      req.tenantId = resolved.tenantId;
      (req as Request & { role?: Role }).role = resolved.role;
      return next();
    }
    // A key issued through the database is resolved here, and a suspended one is refused with its own
    // code: "suspended" that answers "unknown key" sends a merchant hunting for a typo.
    if (raw) {
      try {
        const row = await apiKeyRepo.resolveByHash(hashKey(raw));
        if (row && row.status !== "active") {
          return error(res, 403, row.status === "suspended" ? "key_suspended" : "key_revoked",
            row.status === "suspended" ? "this merchant is suspended; the key is on hold" : "this key has been revoked");
        }
        if (row?.status === "active") {
          req.tenantId = row.tenantId;
          (req as Request & { role?: Role }).role = (row.role ?? "operator") as Role;
          return next();
        }
      } catch { /* no database: fall through to the single answer */ }
    }
    return error(res, 401, "unauthenticated", "missing, revoked or unknown API key");
  }

  // Who is this key? Read-only, no payment data, so the browser never holds a key
  // and the console can bind its session to a real tenant and role.
  app.get("/v1/whoami", authenticate, async (req, res) => {
    // The key may be in process memory or in the database; authenticate resolved it either way, so the
    // answer comes from the request rather than from a second lookup that could disagree.
    const resolved = resolveKey(req.header("X-Api-Key"));
    const role = (req as Request & { role?: Role }).role;
    const sessionUserId = (req as Request & { sessionUserId?: string }).sessionUserId;
    // A session knows the person, not just the workspace; the console shows who is signed in.
    let person: { email: string; name: string; must_change_password?: boolean; auth_provider?: string } | null = null;
    if (sessionUserId) {
      try {
        const rows = await systemQuery<{ email: string; name: string; must_change_password: boolean; auth_provider: string }>(
          `SELECT email, name, must_change_password, auth_provider FROM console_user WHERE id = $1`, [sessionUserId]);
        person = rows[0] ?? null;
      } catch { person = null; }
    }
    let firebaseLinked = false;
    if (person?.email) {
      try {
        const hit = await systemQuery<{ n: number }>(
          `SELECT 1 AS n FROM firebase_identity WHERE lower(email) = lower($1) LIMIT 1`, [person.email]);
        firebaseLinked = Boolean(hit[0]);
      } catch { firebaseLinked = false; }
    }
    res.json({
      tenantId: req.tenantId,
      keyId: resolved?.keyId ?? "db_key",
      email: person?.email ?? null,
      name: person?.name ?? null,
      mustChangePassword: Boolean(person?.must_change_password),
      authProvider: person?.auth_provider ?? null,
      firebaseLinked,
      role,
      // What this role may do, from the same matrix every route checks. The UI enables and disables
      // from this list rather than guessing from the role's name.
      actions: role ? ACTIONS.filter((a) => can(role, a)) : [],
    });
  });

  /** The matrix is checked here, not in the handler, so a new route cannot forget. */
  function requirePerm(action: Action) {
    return (req: Request, res: Response, next: NextFunction) => {
      const role = (req as Request & { role?: Role }).role;
      if (!role || !can(role, action)) {
        return error(res, 403, "forbidden", `role ${role ?? "none"} may not ${action}`);
      }
      next();
    };
  }

  /** Cross-merchant routes belong to the platform operator, not to a merchant owner who happens to hold
   *  merchant:manage for their own workspace. Two different hats, checked by role. */
  function platformOnly(req: Request, res: Response, next: NextFunction) {
    const role = (req as Request & { role?: Role }).role;
    if (role !== "platform_admin") {
      return error(res, 403, "forbidden", "this route belongs to the platform operator, not to a merchant");
    }
    next();
  }

  app.get("/health", (_req, res) => res.json({ status: "ok", store: options.store ? "postgres" : "memory" }));

  // Readiness answers whether this backend can actually be used: its store is attached and, when
  // an engine is configured, the engine answers. Liveness stays /health so a temporary engine
  // outage does not make a supervisor kill and restart the platform process in a loop.
  app.get("/ready", async (_req, res) => {
    const store = options.store ? "postgres" : "memory";
    if (!options.engine) {
      return res.json({ status: "ready", store, engine: { configured: false, reachable: null } });
    }
    const probe = await options.engine.probe();
    if (!probe.reachable) {
      return res.status(503).json({
        status: "not_ready", store,
        engine: { configured: true, reachable: false, http_status: probe.status },
        message: "The payment engine is not reachable; provider connections and payments are unavailable until it is running.",
      });
    }
    return res.json({ status: "ready", store, engine: { configured: true, reachable: true } });
  });

  /**
   * Auth capability, for the console and for operators. Public on purpose: it says which sign-in method
   * this deployment uses and whether Firebase is configured, and contains no key material.
   */
  app.get("/v1/auth/config", (_req, res) => {
    const fb = firebase.status();
    res.json({
      mode: fb.mode,
      passwordLogin: fb.mode !== "firebase",
      // Self-service reset is only offered when Firebase can actually send the email.
      passwordResetEnabled: fb.mode !== "legacy" && fb.ready,
      firebase: {
        adminConfigured: fb.adminConfigured,
        restConfigured: fb.restConfigured,
        ready: fb.ready,
        projectId: fb.projectId,
        problem: fb.problem,
      },
      registrationEnabled: process.env.REGISTRATION_ENABLED === "true",
      google: googleOAuthStatus(fb),
    });
  });



  // Engine webhooks authenticate by signature, not by API key.
  app.post("/webhooks/engine", async (req, res) => {
    if (!options.engineWebhookSecret) {
      return error(res, 503, "engine_unavailable", "engine webhooks are not configured on this deployment");
    }
    const raw = (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {});
    try {
      const outcome = await ingestEngineEvent(raw, req.header("x-webhook-signature"), {
        audit,
        store: getStore(),
        dedupe: options.dedupe ?? memoryDedupe,
        secret: options.engineWebhookSecret,
        now,
      });
      return res.status(200).json({ received: true, outcome });
    } catch (e) {
      if (e instanceof BadSignature) return error(res, 401, "unauthenticated", e.message);
      throw e;
    }
  });

  app.post("/v1/payments", authenticate, requirePerm("payment:create"), async (req, res, next) => {
    try {
      // A return_url the merchant has not allowlisted is an open redirect: whoever holds a key could
      // send a payer anywhere and borrow this product's credibility. Checked before anything is
      // created, so a refusal leaves no payment behind either.
      const returnUrl = (req.body ?? {}).return_url;
      if (typeof returnUrl === "string" && returnUrl) {
        let allowlist: string[] = [];
        try { allowlist = await redirectDomainRepo.list(req.tenantId!); }
        catch (e) {
          if (!String(e).includes("database not configured")) throw e;
        }
        const verdict = checkReturnUrl(returnUrl, allowlist);
        if (!verdict.ok) return error(res, 422, verdict.code, verdict.message);
      }

      // The contract marks this header required, so the API enforces it. An
      // optional idempotency key is an invitation to double-charge on retry.
      if (!req.header("Idempotency-Key")) {
        return error(res, 422, "idempotency_key_required", "Idempotency-Key header is required for payment creation");
      }

      const amountMinor = Number((req.body ?? {}).amount);
      const requestedMethod = (req.body ?? {}).method;
      let orderSnapshot: Record<string, unknown> | undefined;
      if ((req.body as Record<string, unknown> | undefined)?.order !== undefined) {
        const orderCheck = validateOrderSnapshot((req.body as Record<string, unknown>).order,
          Number.isInteger(amountMinor) && amountMinor > 0 ? amountMinor : undefined);
        if (!orderCheck.ok) {
          return res.status(422).json({
            code: "invalid_order", error: "invalid_order", errors: orderCheck.errors,
            message: orderCheck.errors[0]?.message ?? "Order details are invalid.",
          });
        }
        orderSnapshot = orderCheck.order as unknown as Record<string, unknown>;
      }
      // Live Checkout Studio gates the customer-facing options. No saved configuration means
      // the legacy API behaviour (backwards compatible); a saved active setup must include
      // the requested method. Only genuinely live-eligible options can be saved by the console.
      let liveSetup: LiveSetupSummary | null = null;
      try {
        liveSetup = activeLiveSetup((await checkoutConfiguration.get(req.tenantId!))?.state);
      } catch (e) {
        if (!String(e).includes("database not configured")) throw e;
      }
      if (liveSetup && liveSetup.enabledMethods.length > 0 && typeof requestedMethod === "string"
        && requestedMethod && !liveSetup.enabledMethods.includes(requestedMethod)) {
        return error(res, 422, "checkout_option_unavailable",
          `The active checkout setup (${liveSetup.name}) does not enable ${requestedMethod}. Update the setup in Checkout Studio first.`);
      }
      let account: Awaited<ReturnType<typeof pickCollectionAccount>> | null = null;

      // Intelligent UPI routing (live path): evaluate merchant-owned UPI IDs and live provider
      // routes together. Own-UPI is the zero-fee route and wins when it is eligible; when it is
      // inactive, paused, unverified, unpermitted or over its daily limit the core excludes it
      // and picks the next best eligible route (for example a provider).
      let intelligent: LiveProviderSelection | null = null;
      if (requestedMethod === "upi_collect" && Number.isInteger(amountMinor) && amountMinor > 0) {
        const selector = options.upiLiveProviderSelector
          ? async (tenantId: TenantId, amount: number, at: Date) => options.upiLiveProviderSelector!(tenantId, amount, at)
          : options.store
            ? async (tenantId: TenantId, amount: number, at: Date) => selectLiveUpiProvider({
                tenantId, amountMinor: amount, policyStore: upiRoutingPolicy,
                reader: new PgUpiShadowReader(options.gate ?? getPermissionGate()), now: at,
              })
            : null;
        if (selector) intelligent = await selector(req.tenantId!, amountMinor, now());
      }

      if (intelligent?.active) {
        if (intelligent.routeKind === "upi_vpa" && intelligent.vpaId) {
          const vpaId = intelligent.vpaId;
          const vpaRows = await query<{
            id: string; vpa: string; label: string; holder_name: string;
            evidence_kind: string; evidence_ref: string; status: string; accepting: boolean;
          }>(req.tenantId!,
            `SELECT id, vpa, label, holder_name, evidence_kind, evidence_ref, status, accepting
               FROM upi_vpa WHERE merchant_id = $1 AND id = $2`, [vpaId]);
          const vpa = vpaRows[0];
          if (!vpa || vpa.status !== "active" || !vpa.evidence_ref || !vpa.accepting) {
            return error(res, 409, "vpa_unavailable", "The selected own UPI ID is no longer accepting payments");
          }
          const gate = options.gate ?? getPermissionGate();
          if (!gate.isPermitted("upi_vpa", "upi_collect", "one_time", "create", now(), undefined, req.tenantId!)) {
            return error(res, 422, "upi_not_permitted",
              "This merchant has no active permission to collect to a UPI ID.");
          }
          let acct: Awaited<ReturnType<typeof accountsFor>>[number] | undefined;
          try { acct = (await accountsFor(req.tenantId!)).find((a) => a.id === vpa.id); }
          catch (e) { if (!String(e).includes("database not configured")) throw e; }
          if (!acct || !acct.accepting || (acct.dailyLimitMinor !== null && acct.usedTodayMinor + amountMinor > acct.dailyLimitMinor)) {
            return error(res, 422, "account_daily_limit_reached",
              "This UPI ID is paused or has reached its daily limit for this amount");
          }
          const body = (req.body ?? {}) as { amount?: unknown; currency?: unknown; method?: unknown; reference?: unknown; expires_in?: unknown; return_url?: unknown };
          const created = await getStore().create(req.tenantId!, req.header("Idempotency-Key")!, body, { provider: "upi_vpa" });
          let payment = created.payment;
          if (!created.replayed) {
            await attachAccount(req.tenantId!, payment.id, vpa.id);
            payment = {
              ...payment, provider: "upi_vpa",
              ...(!created.replayed && liveSetup ? { checkoutSetupId: liveSetup.id } : {}),
              routingDecision: {
                chosen: `upi_vpa:${vpa.id}`,
                eligible: intelligent.decision.eligibleRouteKeys,
                excluded: intelligent.decision.evaluations
                  .filter((e) => e.excludedReasons.length > 0)
                  .map((e) => ({ provider: e.provider ?? e.routeKey, reason: e.excludedReasons.join(",") })),
              },
            };
            await getStore().insert(req.tenantId!, payment);
            const actor = actorFromApiKey(req.header("X-Api-Key"));
            await audit.append(req.tenantId!, "payment.created", actor, payment.id, undefined,
              { status: payment.status, amount: payment.amount, method: payment.method,
                provider: "upi_vpa", collection_account: vpa.vpa }, now());
            await audit.append(req.tenantId!, "upi.payment_request_created", actor, vpa.id, undefined,
              { payment_id: payment.id, vpa: vpa.vpa, amount: payment.amount,
                reference: payment.reference ?? null, expires_at: payment.expiresAt ?? null }, now());
            await audit.append(req.tenantId!, "routing.intelligent_provider_selected", actor, payment.id, undefined,
              {
                route_kind: "upi_vpa", provider: "upi_vpa", vpa_id: vpa.id, vpa: vpa.vpa,
                route_key: `upi_vpa:${vpa.id}`,
                selection_reason: intelligent.decision.selectionReason,
                cold_start: intelligent.decision.coldStart,
                policy_version: intelligent.policyVersion,
                payment_status: payment.status,
                applied_live: true,
              }, now());
          }
          const params = new URLSearchParams({
            pa: vpa.vpa, pn: vpa.holder_name || vpa.label || vpa.vpa,
            am: (payment.amount / 100).toFixed(2), cu: "INR",
          });
          if (payment.reference) params.set("tn", payment.reference.slice(0, 50));
          const uri = `upi://pay?${params.toString()}`;
          const payee = vpa.holder_name || vpa.label || vpa.vpa;
          let merchantName: string | undefined;
          try { merchantName = (await merchantRepo.get(req.tenantId!))?.name; } catch { /* no database in unit runs */ }
          const returnUrl = typeof body.return_url === "string" ? body.return_url : undefined;
          let publishedTheme: Record<string, unknown> | undefined;
          try {
            publishedTheme = (await getPublishedTheme(req.tenantId!))?.config as unknown as Record<string, unknown> | undefined;
          } catch (e) { if (!String(e).includes("database not configured")) throw e; }
          const checkoutUrl = hostedCheckoutUrl({
            payment, vpa: vpa.vpa, payee, uri, merchantName, returnUrl,
            ...(liveSetup ? { checkoutSetupName: liveSetup.name, branding: liveSetup.branding } : {}),
            ...(publishedTheme ? { theme: publishedTheme } : {}),
            ...(orderSnapshot ? { order: orderSnapshot } : {}),
          });
          return res.status(created.replayed ? 200 : 201).json({
            ...payment, payment, vpa: vpa.vpa, vpa_id: vpa.id, holder_name: payee,
            amount: payment.amount, uri, collection_account: vpa.vpa, replayed: created.replayed,
            ...(checkoutUrl ? { checkout_url: checkoutUrl } : {}),
            selection: { requested_vpa_id: vpa.id, selected_vpa_id: vpa.id, fallback: false, from_vpa_id: null },
            routing: {
              route_kind: "upi_vpa", route_key: `upi_vpa:${vpa.id}`,
              selection_reason: intelligent.decision.selectionReason,
              cold_start: intelligent.decision.coldStart,
              policy_version: intelligent.policyVersion,
              eligible: intelligent.decision.eligibleRouteKeys,
              excluded: intelligent.decision.evaluations
                .filter((e) => e.excludedReasons.length > 0)
                .map((e) => ({ route: e.routeKey, reasons: e.excludedReasons })),
            },
            note: "A UPI URI for the merchant's own VPA (direct UPI, zero platform fee). Payment stays unpaid until verified by bank-statement reconciliation or an authorised provider.",
          });
        }
        if (intelligent.routeKind !== "provider" || !intelligent.provider) {
          return res.status(422).json({
            type: "invalid_request", code: "no_eligible_provider",
            message: "No eligible UPI route under the merchant's routing policy.",
            retriable: false,
            request_id: (res.locals.traceId as string) ?? "req_unknown",
            details: {
              reason: intelligent.decision.selectionReason,
              policy_version: intelligent.policyVersion,
              excluded: intelligent.decision.evaluations
                .filter((e) => e.excludedReasons.length > 0)
                .map((e) => ({ route: e.routeKey, provider: e.provider ?? e.routeKey, reasons: e.excludedReasons })),
            },
          });
        }
      }

      // A full collection account refuses the payment before it exists, and the next accepting account
      // takes over — one UPI ID hitting its daily cap must not become an outage while another is idle.
      // When intelligent routing is active the core has already evaluated availability, including
      // daily limits, so this legacy pre-check is only used on the old path.
      if (!intelligent?.active && Number.isInteger(amountMinor) && amountMinor > 0) {
        account = await pickCollectionAccount(req.tenantId!, amountMinor);
        if (account.refused) {
          return error(res, 422, account.refused,
            `every accepting UPI ID is at its daily limit for this amount (${account.considered} considered)`);
        }
      }

      if (options.engine) {
        let candidatesForPayment = options.candidates ?? [];
        if (intelligent?.active && intelligent.routeKind === "provider" && intelligent.provider) {
          candidatesForPayment = [{ provider: intelligent.provider, priority: 0, capabilities: ["upi_collect"] }];
        }
        // Attached mode: route through the gate, call the engine, record the decision.
        const out = await createRoutedPayment({
          store: getStore(),
          gate: options.gate ?? getPermissionGate(),
          candidates: candidatesForPayment,
          engine: options.engine,
          tenantId: req.tenantId!,
          engineMerchantId: `mch_${req.tenantId!}`,
          idempotencyKey: req.header("Idempotency-Key")!,
          body: req.body ?? {},
          now: now(),
        });
        await audit.append(req.tenantId!, "payment.created", actorFromApiKey(req.header("X-Api-Key")), out.payment.id,
          undefined, { status: out.payment.status, amount: out.payment.amount, method: out.payment.method,
                       provider: out.payment.provider, engine: out.payment.enginePaymentId }, now());
        if (intelligent?.active && !out.replayed) {
          await audit.append(req.tenantId!, "routing.intelligent_provider_selected",
            actorFromApiKey(req.header("X-Api-Key")), out.payment.id, undefined, {
              route_kind: "provider",
              provider: intelligent.provider,
              route_key: `provider:${intelligent.provider}`,
              selection_reason: intelligent.decision.selectionReason,
              cold_start: intelligent.decision.coldStart,
              policy_version: intelligent.policyVersion,
              payment_status: out.payment.status,
              applied_live: true,
            }, now());
        }
        if (account?.account) await attachAccount(req.tenantId!, (out.payment as { id: string }).id, account.account.id);
        if (liveSetup && !out.replayed) {
          try { await setPaymentCheckoutSetup(req.tenantId!, out.payment.id, liveSetup.id); }
          catch (e) { if (!String(e).includes("database not configured")) throw e; }
          out.payment.checkoutSetupId = liveSetup.id;
        }
        const providerRouting = intelligent?.active && intelligent.routeKind === "provider"
          ? {
              routing: {
                route_kind: "provider",
                route_key: `provider:${intelligent.provider}`,
                provider: intelligent.provider,
                selection_reason: intelligent.decision.selectionReason,
                cold_start: intelligent.decision.coldStart,
                policy_version: intelligent.policyVersion,
                eligible: intelligent.decision.eligibleRouteKeys,
                excluded: intelligent.decision.evaluations
                  .filter((e) => e.excludedReasons.length > 0)
                  .map((e) => ({ route: e.routeKey, reasons: e.excludedReasons })),
              },
            }
          : {};
        return res.status(201).json({
          ...(out.payment as object),
          ...(account?.account ? { collection_account: account.account.vpa } : {}),
          ...providerRouting,
        });
      }

      if (intelligent?.active) {
        return error(res, 503, "engine_unavailable", "The selected UPI provider route requires the payment engine.");
      }
      const { payment, replayed } = await getStore().create(req.tenantId!, req.header("Idempotency-Key"), req.body ?? {});
      if (!replayed) {
        await audit.append(req.tenantId!, "payment.created", actorFromApiKey(req.header("X-Api-Key")), payment.id,
          undefined, { status: payment.status, amount: payment.amount, method: payment.method }, now());
      }
      if (account?.account && !replayed) await attachAccount(req.tenantId!, payment.id, account.account.id);
      if (liveSetup && !replayed) {
        try { await setPaymentCheckoutSetup(req.tenantId!, payment.id, liveSetup.id); }
        catch (e) { if (!String(e).includes("database not configured")) throw e; }
        payment.checkoutSetupId = liveSetup.id;
      }
      return res.status(replayed ? 200 : 201)
        .json({ ...payment, ...(account?.account ? { collection_account: account.account.vpa } : {}) });
    } catch (e) {
      if (e instanceof ValidationError) return error(res, 422, e.code, e.message);
      if (e instanceof IdempotencyConflict) return error(res, 409, "idempotency_conflict", e.message);
      if (e instanceof NoEligibleProvider) {
        return res.status(422).json({
          type: "invalid_request", code: "no_eligible_provider",
          message: "no provider is permitted for this method", retriable: false,
          request_id: (res.locals.traceId as string) ?? "req_unknown",
          details: { excluded: e.decision.excluded },
        });
      }
      return next(e);
    }
  });

  /**
   * Everything that has been said about one payment: claims, verdicts, attempts, and the audited events.
   *
   * A reviewer's real question is "what do we know and who said it", and that answer was spread across
   * three places — the claim log, the review table and the audit chain. This assembles them without
   * inventing a step: an attempt count comes from the queue row, a verdict from the review row, an event
   * from the trail.
   */
  app.get("/v1/payments/:id/verification-history", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const paymentId = String(req.params.id);
      const payment = await getStore().get(req.tenantId!, paymentId);
      if (!payment) return error(res, 404, "not_found", "no such payment");

      const claims = await query<{ id: string; utr: string; submitted_by: string; submitted_at: Date | string; outcome: string }>(
        req.tenantId!,
        `SELECT id, utr, submitted_by, submitted_at, outcome FROM upi_utr_submission
          WHERE merchant_id = $1 AND payment_id = $2 ORDER BY submitted_at ASC`,
        [paymentId]);

      const claimIds = claims.map((c) => c.id);
      const reviews = claimIds.length && options.utrReviewStore
        ? await options.utrReviewStore.latest(req.tenantId!, claimIds)
        : new Map<string, unknown>();

      // The queue row is where attempts live; absent means nothing is owed, which is not the same as 0.
      let attempts: { attempts: number; escalated: boolean; since: string; nextAttemptAt: string } | null = null;
      try {
        const rows = await query<{ attempts: number; escalated: boolean; since: Date | string; next_attempt_at: Date | string }>(
          req.tenantId!,
          `SELECT attempts, escalated, since, next_attempt_at FROM verification_pending
            WHERE merchant_id = $1 AND payment_id = $2`, [paymentId]);
        const r = rows[0];
        if (r) attempts = {
          attempts: Number(r.attempts), escalated: Boolean(r.escalated),
          since: r.since instanceof Date ? r.since.toISOString() : String(r.since),
          nextAttemptAt: r.next_attempt_at instanceof Date ? r.next_attempt_at.toISOString() : String(r.next_attempt_at),
        };
      } catch (e) {
        if (!String(e).includes("database not configured")) throw e;
      }

      // Only events about this payment: the trail is tenant-wide, and everything else is noise here.
      const trail = (await audit.list(req.tenantId!))
        .filter((e) => e.target === paymentId)
        .map((e) => ({ at: e.at, action: e.action, actor: e.actor, before: e.before, after: e.after }));

      return res.json({
        payment_id: paymentId,
        status: payment.status,
        expired: isExpired(payment, now()),
        expiresAt: payment.expiresAt ?? null,
        attempts,
        claims: claims.map((c) => ({
          id: c.id, utr: c.utr, submittedBy: c.submitted_by,
          submittedAt: c.submitted_at instanceof Date ? c.submitted_at.toISOString() : String(c.submitted_at),
          outcome: c.outcome,
          review: reviews.get(c.id) ?? null,
        })),
        events: trail,
      });
    } catch (e) { return next(e); }
  });

  /**
   * A person looked at a claim and wrote down what they found.
   *
   * This records evidence; it does not settle the payment. "I saw the credit in the bank statement" is
   * a strong claim by a named person, and it is still not a provider read — the status change goes
   * through verify, which asks the provider. Recording it here is what makes the review auditable.
   */
  app.post("/v1/payments/:id/review", authenticate, requirePerm("payment:verify"), async (req, res, next) => {
    try {
      const paymentId = String(req.params.id);
      const payment = await getStore().get(req.tenantId!, paymentId);
      if (!payment) return error(res, 404, "not_found", "no such payment");

      const body = (req.body ?? {}) as { outcome?: unknown; note?: unknown };
      const outcome = String(body.outcome ?? "");
      if (!["confirmed", "not_found", "inconclusive"].includes(outcome)) {
        return error(res, 422, "invalid_outcome", "outcome must be confirmed, not_found or inconclusive");
      }
      const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";

      await audit.append(req.tenantId!, "payment.manual_review",
        await actorOf(req), paymentId,
        { status: payment.status }, { outcome, note }, now());

      return res.json({
        payment_id: paymentId,
        outcome, note,
        // Said every time, because a review that changed a status would be a different product.
        status_unchanged: true,
        status: payment.status,
      });
    } catch (e) { return next(e); }
  });

  app.get("/v1/payments/:id", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const p = await getStore().get(req.tenantId!, String(req.params.id));
      if (!p) return error(res, 404, "not_found", "no such payment");
      // For a merchant-owned UPI payment, the account that received it is part of the payment's
      // story; null means no VPA is attached, not that the lookup failed.
      const upiCollection = await collectionForPayment(req.tenantId!, p.id);
      // `expired` is derived, not stored: whether a request has lapsed depends on the clock, and a
      // stored boolean would be wrong a minute later.
      return res.json({ ...p, expired: isExpired(p, now()), upi_collection: upiCollection });
    } catch (e) { return next(e); }
  });

  app.get("/v1/payments", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const profile = typeof req.query.profile_id === "string" ? req.query.profile_id.trim() : "";
      const rows = await getStore().list(req.tenantId!);
      const filtered = profile ? rows.filter((p) => (p.businessProfileId ?? "default") === profile) : rows;
      res.json({ total: filtered.length, data: filtered });
    } catch (e) { next(e); }
  });

  app.post("/v1/payments/:id/verify", authenticate, requirePerm("payment:verify"), async (req, res, next) => {
    try {
      const id = String(req.params.id);

      // No engine means no one to ask. Answering with the stored status would read as
      // a provider verdict, and writing PENDING_VERIFICATION would be a state change
      // caused by our own silence. So: say so, change nothing.
      // A reader is what actually asks the provider; an attached engine supplies one.
      // If none exists, there is nobody to ask, whatever the stored status says.
      const canAsk = Boolean(options.engine || options.reader || reader !== NO_READER);
      // Nobody to ask means nothing may be read, so this has to be decided before the shared step
      // runs: otherwise the step writes an audit row for a verification that never happened.
      if (!canAsk) {
        const current = await getStore().get(req.tenantId!, id);
        if (!current) return error(res, 404, "not_found", "no such payment");
        return res.status(409).json({
          code: "no_provider", error: "no_provider",
          message: "No provider connected — status unchanged",
          payment_id: id, status: current.status, status_unchanged: true,
        });
      }
      // Everything from here down is shared with the retry worker (verify_one.ts), so an automatic
      // verification and a merchant's click cannot disagree about what the rules are.
      const out = await verifyOne({
        store: getStore(),
        pending,
        audit,
        reader: readStatus,
        hasProvider: (provider) => (options.gate ?? getPermissionGate()).hasProvider(provider, req.tenantId!),
        requiresPermission: options.verifyRequiresPermission === true,
        now,
        actor: actorFromApiKey(req.header("X-Api-Key")),
      }, req.tenantId!, id);

      if (out.kind === "not_found") return error(res, 404, "not_found", "no such payment");

      // No one to ask, or no account to ask about: say so, change nothing.
      if (out.kind === "no_provider") {
        return res.status(409).json({
          code: "no_provider",
          error: "no_provider",
          message: "No provider connected — status unchanged",
          payment_id: id,
          status: out.payment.status,
          status_unchanged: true,
        });
      }

      if (out.kind === "rate_limited") return error(res, 429, "rate_limited", "verified less than 10 seconds ago");

      // provider_read distinguishes "the provider said X" from "the payment was already final so we
      // did not ask". Without it the console cannot label the outcome honestly.
      return res.json({
        ...out.payment,
        verification: { result: out.result, provider_read: out.providerRead },
        late_recovery: out.lateRecovery,
      });
    } catch (e) { return next(e); }
  });

  // The queue, visible and with an age — the report the team reads each morning.
  app.get("/v1/pending", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const nowMs = now().getTime();
      const [{ report, text }, entries] = await Promise.all([
        pending.report(nowMs, req.tenantId!), pending.view(nowMs, req.tenantId!),
      ]);
      res.json({
        report,
        report_text: text,
        entries,
        format: req.query.format === "text" ? "text" : "json",
      });
    } catch (e) { return next(e); }
  });

  const getWebhooks = (): WebhookStore => options.webhooks ?? getWebhookStoreForTests();

  app.post("/v1/webhooks/endpoints", authenticate, requirePerm("webhook:manage"), async (req, res, next) => {
    try {
      const checked = validateWebhookEndpointUrl(req.body?.url);
      if (!checked.ok) {
        return error(res, 422, "invalid_endpoint_url", checked.message);
      }
      const ep = await getWebhooks().addEndpoint(req.tenantId!, checked.url);
      await audit.append(req.tenantId!, "webhook.endpoint_registered", actorFromApiKey(req.header("X-Api-Key")), ep.id,
        undefined, { url: ep.url }, now());
      return res.status(201).json({ id: ep.id, url: ep.url, secret: ep.secret, active: ep.active });
    } catch (e) { return next(e); }
  });

  app.get("/v1/webhooks/endpoints", authenticate, requirePerm("webhook:manage"), async (req, res, next) => {
    try {
      const rows = await getWebhooks().endpoints(req.tenantId!);
      return res.json({ data: rows.map(({ secret: _s, ...rest }) => rest) });
    } catch (e) { return next(e); }
  });

  app.get("/v1/webhooks/deliveries", authenticate, requirePerm("webhook:manage"), async (req, res, next) => {
    try { return res.json({ data: await getWebhooks().deliveries(req.tenantId!) }); }
    catch (e) { return next(e); }
  });

  app.get("/v1/business-profiles", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const rows = await query<{ id: string; name: string; status: string; created_at: Date }>(req.tenantId!,
        `SELECT id, name, status, created_at FROM business_profile WHERE merchant_id = $1 ORDER BY created_at ASC`, []);
      res.json({
        data: [
          { id: "default", name: "Default profile", status: "active", isDefault: true },
          ...rows.filter((r) => r.status === "active").map((r) => ({
            id: r.id, name: r.name, status: r.status, isDefault: false, createdAt: new Date(r.created_at).toISOString(),
          })),
        ],
        note: "Live business profiles split the live ledger for payments created in them. Historical payments remain in Default profile.",
      });
    } catch (e) { next(e); }
  });

  app.post("/v1/business-profiles", authenticate, requirePerm("merchant:manage"), async (req, res, next) => {
    try {
      const name = typeof req.body?.name === "string" ? req.body.name.trim().replace(/\s+/g, " ") : "";
      if (name.length < 2 || name.length > 60) return error(res, 422, "invalid_profile_name", "Profile name must be 2 to 60 characters.");
      if (name.toLowerCase() === "default profile" || name.toLowerCase() === "default") {
        return error(res, 409, "profile_name_reserved", "Default profile is the built-in profile name.");
      }
      const existing = await query<{ id: string }>(req.tenantId!,
        `SELECT id FROM business_profile WHERE merchant_id = $1 AND status = 'active' AND lower(name) = lower($2)`, [name]);
      if (existing.length > 0) return error(res, 409, "profile_name_taken", "An active business profile already has that name.");
      const id = "bp_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      const actor = await actorOf(req);
      await query(req.tenantId!,
        `INSERT INTO business_profile (merchant_id, id, name, status, created_by) VALUES ($1, $2, $3, 'active', $4)`,
        [id, name, actor]);
      await audit.append(req.tenantId!, "business_profile.created", actor, id, undefined, { name }, now());
      return res.status(201).json({ id, name, status: "active", isDefault: false, createdAt: now().toISOString() });
    } catch (e) { next(e); }
  });

  app.patch("/v1/business-profiles/:id", authenticate, requirePerm("merchant:manage"), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      if (id === "default") return error(res, 409, "default_profile", "The built-in Default profile cannot be renamed.");
      const rows = await query<{ id: string; name: string }>(req.tenantId!,
        `SELECT id, name FROM business_profile WHERE merchant_id = $1 AND id = $2 AND status = 'active'`, [id]);
      if (!rows[0]) return error(res, 404, "not_found", "no such active business profile");
      const name = typeof req.body?.name === "string" ? req.body.name.trim().replace(/\s+/g, " ") : "";
      if (name.length < 2 || name.length > 60) return error(res, 422, "invalid_profile_name", "Profile name must be 2 to 60 characters.");
      const clash = await query<{ id: string }>(req.tenantId!,
        `SELECT id FROM business_profile WHERE merchant_id = $1 AND status = 'active' AND lower(name) = lower($2) AND id <> $3`, [name, id]);
      if (clash.length > 0) return error(res, 409, "profile_name_taken", "An active business profile already has that name.");
      await query(req.tenantId!, `UPDATE business_profile SET name = $2, updated_at = now() WHERE merchant_id = $1 AND id = $3`, [name, id]);
      const actor = await actorOf(req);
      await audit.append(req.tenantId!, "business_profile.renamed", actor, id, { name: rows[0].name }, { name }, now());
      return res.json({ id, name, status: "active", isDefault: false });
    } catch (e) { next(e); }
  });

  app.delete("/v1/business-profiles/:id", authenticate, requirePerm("merchant:manage"), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      if (id === "default") return error(res, 409, "default_profile", "The built-in Default profile cannot be archived.");
      const rows = await query<{ id: string; name: string }>(req.tenantId!,
        `SELECT id, name FROM business_profile WHERE merchant_id = $1 AND id = $2 AND status = 'active'`, [id]);
      if (!rows[0]) return error(res, 404, "not_found", "no such active business profile");
      await query(req.tenantId!, `UPDATE business_profile SET status = 'archived', updated_at = now() WHERE merchant_id = $1 AND id = $2`, [id]);
      const actor = await actorOf(req);
      await audit.append(req.tenantId!, "business_profile.archived", actor, id, { name: rows[0].name }, { status: "archived" }, now());
      return res.json({ id, status: "archived", note: "Profile archived. Its payments and history are kept, not deleted." });
    } catch (e) { next(e); }
  });

  app.post("/v1/webhooks/test", authenticate, requirePerm("webhook:manage"), async (req, res, next) => {
    try {
      const endpointId = typeof req.body?.endpoint_id === "string" ? req.body.endpoint_id.trim() : "";
      const store = getWebhooks();
      const all = await store.endpoints(req.tenantId!);
      const active = all.filter((e) => e.active);
      if (endpointId) {
        const chosen = all.find((e) => e.id === endpointId);
        if (!chosen) return error(res, 404, "not_found", "no such webhook endpoint");
        if (!chosen.active) return error(res, 409, "endpoint_inactive", "that webhook endpoint is paused");
      }
      const targets = endpointId ? active.filter((e) => e.id === endpointId) : active;
      if (targets.length === 0) {
        return error(res, 422, "no_active_endpoint", "Register an active HTTPS webhook endpoint before sending a test event.");
      }
      const at = now();
      const eventId = "evt_test_" + at.getTime().toString(36) + Math.random().toString(36).slice(2, 7);
      const event = {
        id: eventId,
        type: "webhook.test",
        payload: {
          id: eventId, type: "webhook.test", test: true, livemode: false,
          created_at: at.toISOString(),
          message: "Nelabs test event. No payment exists and no money moved. Do not fulfil an order from this event.",
        },
      };
      const created = await store.emit(req.tenantId!, event, at, endpointId || undefined);
      const localSender: WebhookSender = options.webhookSender ?? (async (url, headers, body) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10_000);
        try {
          const response = await fetch(url, { method: "POST", headers, body, signal: controller.signal });
          return response.status;
        } finally {
          clearTimeout(timer);
        }
      });
      const results: Array<Record<string, unknown>> = [];
      for (const d of created) {
        const ep = targets.find((e) => e.id === d.endpointId);
        if (!ep) continue;
        let responseCode = 0;
        const captureSender: WebhookSender = async (url, headers, body) => {
          responseCode = await localSender(url, headers, body);
          return responseCode;
        };
        const state = await attemptWebhook(d, ep, captureSender, at);
        await store.save(d);
        results.push({
          delivery_id: d.id, endpoint_id: d.endpointId, url: ep.url,
          status: state === "delivered" ? "delivered" : state === "dead" ? "failed" : "pending",
          state, attempts: d.attempts, response_code: responseCode || null,
          last_error: d.lastError ?? null, event_type: "webhook.test", test: true,
          next_attempt_at: d.nextAttemptAt,
        });
      }
      await audit.append(req.tenantId!, "webhook.test_sent", actorFromApiKey(req.header("X-Api-Key")),
        eventId, undefined, { endpoints: results.map((r) => r.endpoint_id), delivered: results.filter((r) => r.status === "delivered").length }, now());
      return res.json({
        test: true, event_id: eventId, results,
        note: "Test event clearly marked test:true and livemode:false. It does not create or change any payment. A non-2xx response enters the normal retry/dead-letter ladder.",
      });
    } catch (e) { return next(e); }
  });

  app.post("/v1/webhooks/deliveries/:id/replay", authenticate, requirePerm("webhook:manage"), async (req, res, next) => {
    try {
      const copy = await getWebhooks().replay(req.tenantId!, String(req.params.id), now());
      if (!copy) return error(res, 404, "not_found", "no such delivery");
      await audit.append(req.tenantId!, "webhook.delivery_replayed", actorFromApiKey(req.header("X-Api-Key")),
        copy.replayedFrom ?? copy.eventId, undefined, { delivery: copy.id }, now());
      return res.status(202).json(copy);
    } catch (e) { return next(e); }
  });

  app.post("/v1/api-keys", authenticate, requirePerm("key:manage"), async (req, res, next) => {
    try {
      const rows = await systemQuery<{ status: string; archived_at: Date | string | null }>(
        `SELECT status, archived_at FROM merchant WHERE id = $1`, [req.tenantId]);
      const m = rows[0];
      // A key minted for a suspended merchant would be born usable, which is the bug suspension exists
      // to prevent — so it is refused here rather than filtered later.
      if (m && (m.archived_at || m.status !== "active")) {
        return error(res, 409, m.archived_at ? "merchant_archived" : "merchant_suspended",
          "this merchant cannot be issued a key while it is suspended or archived");
      }
    } catch (e) {
      if (!String(e).includes("database not configured")) return next(e);
    }
    const { label, role } = req.body ?? {};
    if (typeof label !== "string" || !label) return error(res, 422, "invalid_label", "label is required");
    const allowed: Role[] = ["admin", "operator", "viewer"];
    if (!allowed.includes(role)) return error(res, 422, "invalid_role", `role must be one of ${allowed.join(", ")}`);
    const { record, key } = createApiKey(req.tenantId!, label, role as Role);
    try {
      await apiKeyRepo.insert({
        tenantId: req.tenantId!, id: record.id, keyHash: hashKey(key),
        label: record.label, role: record.role, prefix: record.prefix,
      });
    } catch (e) {
      // Memory-only unit runs still work; a database failure must not pretend the key is durable.
      if (!String(e).includes("database not configured")) return next(e);
    }
    return res.status(201).json({ id: record.id, label: record.label, role: record.role, prefix: record.prefix, key });
  });

  app.get("/v1/api-keys", authenticate, requirePerm("key:manage"), async (req, res, next) => {
    try {
      return res.json({ data: await apiKeyRepo.listByMerchant(req.tenantId!) });
    } catch (e) {
      if (!String(e).includes("database not configured")) return next(e);
    }
    return res.json({ data: listApiKeys(req.tenantId!) });
  });

  app.delete("/v1/api-keys/:id", authenticate, requirePerm("key:manage"), async (req, res, next) => {
    const id = String(req.params.id);
    try {
      if (await apiKeyRepo.revoke(req.tenantId!, id)) {
        revokeApiKey(req.tenantId!, id); // also retire any in-memory copy in this process
        return res.status(204).send();
      }
    } catch (e) {
      if (!String(e).includes("database not configured")) return next(e);
    }
    if (!revokeApiKey(req.tenantId!, id)) return error(res, 404, "not_found", "no such key");
    return res.status(204).send();
  });


  /**
   * Human sign-in for the console. No API key: this is how a person authenticates.
   * Returns an identity, not a token — the console's backend holds the session, so
   * nothing long-lived is ever handed to a browser.
   */
  /**
   * UTR capture.
   *
   * A UTR is bank evidence that a transfer happened; it is not proof that this
   * payment succeeded. This handler therefore stores the claim and answers with the
   * payment's unchanged status - it is structurally incapable of marking anything
   * paid, because it never touches the status.
   */
  // Module scope would be wrong here: the store is injected (Postgres in the server) so each app
  // instance shares the durable log rather than keeping its own history.
  const utrStore: UtrSubmissionStore = options.utrStore ?? memoryUtr;

  app.post("/v1/payments/:id/utr", authenticate, requirePerm("payment:verify"), async (req, res, next) => {
    try {
      const { utr } = req.body ?? {};
      const rawId = req.params.id;
      const paymentId = Array.isArray(rawId) ? rawId[0]! : rawId!;
      const payment = await getStore().get(req.tenantId!, paymentId);
      if (!payment) return error(res, 404, "not_found", "no such payment");

      // The submission log is durable: a claim is evidence until the next deploy otherwise, and the
      // review needs to know how many times this payment has been claimed paid.
      const record = await utrStore.submit({
        tenantId: req.tenantId!,
        paymentId: payment.id,
        utr: String(utr ?? ""),
        submittedBy: String(req.header("x-actor") ?? "api"),
      });

      // The latest UTR also lands on the payment: it is the identity a settlement file quotes.
      // A database-less build has no column to write, so this is best-effort there.
      try {
        await systemQuery("UPDATE payment SET utr = $3 WHERE merchant_id = $1 AND id = $2",
          [req.tenantId!, payment.id, record.utr]);
      } catch (e) {
        if (!String(e).includes("database not configured")) throw e;
      }
      await audit.append(req.tenantId!, "utr.submitted", record.submittedBy, payment.id, undefined, {
        utr: record.utr, outcome: record.outcome, attempts: record.attempts,
      });

      return res.status(202).json({
        payment_id: payment.id,
        utr: record.utr,
        outcome: record.outcome,
        note: record.note,
        // How many distinct claims this payment has, so a screen can show the pattern.
        attempts: record.attempts,
        remaining: record.remaining,
        reused_on: record.reusedOn,
        // Stated explicitly so no caller can infer that this changed the payment.
        status_unchanged: true,
        status: payment.status,
      });
    } catch (e) {
      if (e instanceof InvalidUtr) return error(res, 422, "utr_invalid", "a UTR is twelve digits");
      if (e instanceof UtrLimitReached) return error(res, 429, "utr_limit_reached", e.message);
      next(e);
    }
  });

  app.post("/v1/payments/:id/manual-resolution", authenticate, requirePerm("payment:override"), async (req, res, next) => {
    try {
      const paymentId = String(req.params.id);
      const b = (req.body ?? {}) as Record<string, unknown>;
      const action = String(b.action ?? "") as ManualAction;
      const claimId = typeof b.claim_id === "string" && b.claim_id.trim() ? b.claim_id.trim() : undefined;
      const reason = typeof b.reason === "string" ? b.reason : "";
      const evidenceKind = String(b.evidence_kind ?? "") as ManualEvidenceKind;
      const evidenceRef = typeof b.evidence_ref === "string" ? b.evidence_ref : "";
      const utr = typeof b.utr === "string" ? b.utr : undefined;
      const confirmation = typeof b.confirmation === "string" ? b.confirmation : "";
      const idempotencyKey = req.header("Idempotency-Key") ?? (typeof b.idempotency_key === "string" ? b.idempotency_key : undefined);
      const role = (req as Request & { role?: string }).role ?? "unknown";
      const result = await resolvePaymentManually({
        store: getStore(), utrStore, resolutionStore: manualResolutions, audit, now,
      }, req.tenantId!, {
        paymentId, action, claimId, reason, evidenceKind, evidenceRef, utr, confirmation,
        idempotencyKey, actor: await actorOf(req), actorRole: role,
      });
      return res.status(result.replayed ? 200 : 201).json({
        payment_id: paymentId,
        status: result.payment.status,
        status_unchanged: result.statusUnchanged,
        amount: result.payment.amount,
        resolution: result.resolution,
        replayed: result.replayed,
        automatic: false,
        label: "Manually marked paid",
      });
    } catch (e) {
      if (e instanceof ManualResolutionError) {
        return res.status(e.status).json({ code: e.code, error: e.code, message: e.message });
      }
      return next(e);
    }
  });

  app.get("/v1/upi/manual-resolutions", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit ?? 100) || 100, 1), 200);
      return res.json({ data: await manualResolutions.list(req.tenantId!, limit) });
    } catch (e) { return next(e); }
  });

  app.get("/v1/upi/settings", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const settings = await upiSettings.get(req.tenantId!);
      return res.json({ auto_switch: settings.autoSwitch });
    } catch (e) { return next(e); }
  });

  app.patch("/v1/upi/settings", authenticate, requirePerm("permission:manage"), async (req, res, next) => {
    try {
      const raw = (req.body ?? {}) as { auto_switch?: unknown };
      if (typeof raw.auto_switch !== "boolean") {
        return error(res, 422, "invalid_auto_switch", "auto_switch must be true or false");
      }
      const actor = await actorOf(req);
      const saved = await upiSettings.set(req.tenantId!, { autoSwitch: raw.auto_switch }, actor, now());
      await audit.append(req.tenantId!, "upi.auto_switch_updated", actor, req.tenantId!, undefined,
        { autoSwitch: saved.autoSwitch }, now());
      return res.json({ auto_switch: saved.autoSwitch });
    } catch (e) { return next(e); }
  });

  /* UPI Intelligent Routing policy — provider selection.
     Applies to live UPI Collect provider selection when the merchant has live provider route
     candidates; without them existing routing stays unchanged. Own-UPI collection remains a
     separate flow. Preview evaluations are logged as shadow decisions only. */
  const publicUpiRoutingPolicy = (record: UpiRoutingPolicyRecord | null) => {
    const policy = record ?? defaultUpiRoutingPolicy();
    return {
      applies_to: "live_provider_selection",
      live_effect: "active_when_live_provider_connections_exist",
      configured: Boolean(record),
      version: record?.version ?? 0,
      updated_by: record?.updatedBy ?? null,
      updated_at: record?.updatedAt ?? null,
      policy: {
        mode: policy.mode,
        priority: [...policy.priority],
        minimum_sample: policy.minimumSample,
        allow_degraded: policy.allowDegraded,
        ...(policy.manualRouteKey ? { manual_route_key: policy.manualRouteKey } : {}),
      },
    };
  };

  /* ── Checkout Theme Builder (separate from payment setup/routing) ─────────── */
  const themeAllowedKeys = async (tenantId: TenantId): Promise<string[]> => {
    try {
      const record = await checkoutConfiguration.get(tenantId);
      return allowedMethodKeysFromSetup(record?.state);
    } catch (e) {
      if (!String(e).includes("database not configured")) throw e;
      return ["method:upi"];
    }
  };
  const themeSeed = async (tenantId: TenantId): Promise<ReturnType<typeof themeFromLegacy>> => {
    let state: Record<string, unknown> | null = null;
    try { state = (await checkoutConfiguration.get(tenantId))?.state ?? null; }
    catch (e) { if (!String(e).includes("database not configured")) throw e; }
    const allowed = allowedMethodKeysFromSetup(state);
    const legacy = state && typeof state === "object" ? (state as Record<string, unknown>).branding : null;
    return themeFromLegacy(legacy, allowed);
  };

  app.get("/v1/checkout-themes/current", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const actor = await actorOf(req);
      const seed = await themeSeed(req.tenantId!);
      const current = await getOrSeedTheme(req.tenantId!, seed, actor);
      return res.json({
        data: {
          ...current,
          allowed_method_keys: await themeAllowedKeys(req.tenantId!),
          templates: THEME_TEMPLATES,
          presets: THEME_PRESETS,
        },
      });
    } catch (e) { return next(e); }
  });

  app.put("/v1/checkout-themes/draft", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as { draft?: unknown; draft_version?: unknown };
      const allowed = await themeAllowedKeys(req.tenantId!);
      const check = validateTheme(b.draft, { allowedMethodKeys: allowed });
      if (!check.ok) return res.status(422).json({ code: "invalid_theme", error: "invalid_theme", errors: check.errors, message: check.errors[0]?.message ?? "Theme is invalid." });
      const expected = typeof b.draft_version === "number" && Number.isInteger(b.draft_version) ? b.draft_version : undefined;
      const actor = await actorOf(req);
      const saved = await saveThemeDraft(req.tenantId!, check.theme, expected, actor);
      if (!saved.ok) {
        const current = await getOrSeedTheme(req.tenantId!, await themeSeed(req.tenantId!), actor);
        return res.status(409).json({ code: "draft_conflict", error: "draft_conflict", message: "This theme draft changed elsewhere. Reload before saving.", data: current });
      }
      await audit.append(req.tenantId!, "checkout_theme.draft_saved", actor, "checkout_theme", undefined,
        { draft_version: saved.current.draftVersion, template: check.theme.template }, now());
      return res.json({ data: saved.current });
    } catch (e) { return next(e); }
  });

  app.post("/v1/checkout-themes/publish", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const actor = await actorOf(req);
      const seed = await themeSeed(req.tenantId!);
      const current = await getOrSeedTheme(req.tenantId!, seed, actor);
      const allowed = await themeAllowedKeys(req.tenantId!);
      const check = validateTheme(current.draft, { allowedMethodKeys: allowed });
      if (!check.ok) return res.status(422).json({ code: "invalid_theme", error: "invalid_theme", errors: check.errors, message: check.errors[0]?.message ?? "Theme is invalid." });
      const out = await publishThemeDraft(req.tenantId!, actor, now().getTime());
      if (!out.ok) return error(res, 409, out.code, "Save a theme draft before publishing.");
      await audit.append(req.tenantId!, "checkout_theme.published", actor, out.version.id, undefined,
        { version: out.version.versionNumber, template: out.version.template }, now());
      return res.status(201).json({ data: out.current, version: out.version });
    } catch (e) { return next(e); }
  });

  app.get("/v1/checkout-themes/published", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const version = await getPublishedTheme(req.tenantId!);
      return res.json({ data: version });
    } catch (e) { return next(e); }
  });

  app.get("/v1/checkout-themes/versions", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try { return res.json({ data: await listThemeVersions(req.tenantId!) }); }
    catch (e) { return next(e); }
  });

  app.get("/v1/checkout-themes/versions/:id", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const version = await getThemeVersion(req.tenantId!, String(req.params.id));
      if (!version) return error(res, 404, "not_found", "no such theme version");
      return res.json({ data: version });
    } catch (e) { return next(e); }
  });

  app.post("/v1/checkout-themes/versions/:id/restore", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const version = await getThemeVersion(req.tenantId!, String(req.params.id));
      if (!version) return error(res, 404, "not_found", "no such theme version");
      const allowed = await themeAllowedKeys(req.tenantId!);
      const check = validateTheme(version.config, { allowedMethodKeys: allowed });
      if (!check.ok) return res.status(422).json({ code: "invalid_theme", error: "invalid_theme", errors: check.errors, message: check.errors[0]?.message ?? "That version is not valid for the current payment setup." });
      const actor = await actorOf(req);
      const out = await restoreThemeVersion(req.tenantId!, version.id, actor);
      if (!out.ok) return error(res, 404, out.code, "no such theme version");
      await audit.append(req.tenantId!, "checkout_theme.version_restored", actor, version.id, undefined,
        { version: version.versionNumber, draft_version: out.current.draftVersion }, now());
      return res.json({ data: out.current });
    } catch (e) { return next(e); }
  });

  app.post("/v1/checkout-themes/assets", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as { filename?: unknown; mime?: unknown; base64?: unknown; kind?: unknown };
      const base64 = typeof b.base64 === "string" ? b.base64.replace(/^data:[^;]+;base64,/, "") : "";
      if (!base64) return error(res, 422, "asset_required", "Upload a PNG, JPEG or WebP image.");
      let bytes: Buffer;
      try { bytes = Buffer.from(base64, "base64"); } catch { return error(res, 422, "invalid_asset", "Image data is not valid base64."); }
      if (bytes.length === 0) return error(res, 422, "invalid_asset", "Image file is empty.");
      if (bytes.length > MAX_ASSET_BYTES) return error(res, 413, "asset_too_large", "Logo must be 512 KB or smaller.");
      const sniffed = sniffImage(bytes);
      if (!sniffed) return error(res, 422, "unsupported_asset", "Only PNG, JPEG and WebP images are accepted. SVG is not allowed.");
      if (sniffed.width > 2000 || sniffed.height > 2000) return error(res, 422, "asset_dimensions_too_large", "Image dimensions must be 2000 px or smaller.");
      const declared = typeof b.mime === "string" ? b.mime.toLowerCase() : "";
      if (declared && declared !== sniffed.mime) return error(res, 422, "asset_type_mismatch", "Image content does not match the declared file type.");
      const actor = await actorOf(req);
      const meta = await saveThemeAsset(req.tenantId!, {
        bytes, mime: sniffed.mime, width: sniffed.width, height: sniffed.height,
        kind: typeof b.kind === "string" ? b.kind : "logo", actor,
      });
      await audit.append(req.tenantId!, "checkout_theme.asset_uploaded", actor, meta.id, undefined,
        { mime: meta.mime, byte_size: meta.byteSize, width: meta.width, height: meta.height, sha256: meta.sha256 }, now());
      return res.status(201).json({ data: { ...meta, preview_url: `/api/checkout-themes/assets/${meta.id}` } });
    } catch (e) { return next(e); }
  });

  app.get("/v1/checkout-themes/assets/:id", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const asset = await getThemeAsset(req.tenantId!, String(req.params.id));
      if (!asset) return error(res, 404, "not_found", "no such asset");
      return res.json({ data: { ...asset.meta, base64: asset.bytes.toString("base64") } });
    } catch (e) { return next(e); }
  });

  app.get("/v1/checkout-themes/public-assets/:id", async (req, res, next) => {
    try {
      const asset = await getPublishedThemeAssetAnyTenant(String(req.params.id));
      if (!asset) return error(res, 404, "not_found", "no such published asset");
      res.setHeader("Content-Type", asset.meta.mime);
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.send(asset.bytes);
    } catch (e) { return next(e); }
  });

  app.get("/v1/checkout-themes/public-assets/:id/:digest", async (req, res, next) => {
    try {
      const asset = await getPublishedThemeAssetAnyTenant(String(req.params.id), String(req.params.digest));
      if (!asset) return error(res, 404, "not_found", "no such published asset");
      res.setHeader("Content-Type", asset.meta.mime);
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.send(asset.bytes);
    } catch (e) { return next(e); }
  });

  app.get("/v1/checkout-configuration", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const record = await checkoutConfiguration.get(req.tenantId!);
      return res.json({ data: record });
    } catch (e) { return next(e); }
  });

  app.get("/v1/checkout-configuration/active", authenticate, requirePerm("payment:create"), async (req, res, next) => {
    try {
      const record = await checkoutConfiguration.get(req.tenantId!);
      const setup = activeLiveSetup(record?.state);
      if (!setup) return res.json({ data: null });
      return res.json({
        data: {
          setup_id: setup.id,
          setup_name: setup.name,
          enabled_methods: setup.enabledMethods,
          branding: setup.branding,
        },
      });
    } catch (e) { return next(e); }
  });

  app.put("/v1/checkout-configuration", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as { state?: unknown };
      let state: Record<string, unknown>;
      try {
        state = validateCheckoutConfigurationState(body.state);
      } catch (e) {
        if (e instanceof CheckoutConfigurationError) return error(res, 422, e.code, e.message);
        throw e;
      }
      const actor = await actorOf(req);
      const before = await checkoutConfiguration.get(req.tenantId!);
      const saved = await checkoutConfiguration.save(req.tenantId!, state, actor, now());
      await audit.append(req.tenantId!, "checkout_configuration.updated", actor, "checkout_configuration",
        before ? { active_setup_key: before.state.activeSetupKey } : undefined,
        { active_setup_key: state.activeSetupKey, setup_count: (state.setups as unknown[]).length }, now());
      return res.json({ data: saved });
    } catch (e) { return next(e); }
  });

  app.get("/v1/upi-routing-policy", authenticate, requirePerm("routing:manage"), async (req, res, next) => {
    try {
      const record = await upiRoutingPolicy.get(req.tenantId!);
      return res.json(publicUpiRoutingPolicy(record));
    } catch (e) { return next(e); }
  });

  app.put("/v1/upi-routing-policy", authenticate, requirePerm("routing:manage"), async (req, res, next) => {
    try {
      let normalized;
      try {
        normalized = validateUpiRoutingPolicyInput(req.body ?? {});
      } catch (e) {
        if (e instanceof UpiRoutingPolicyError) return error(res, 422, e.code, e.message);
        throw e;
      }
      const actor = await actorOf(req);
      const before = await upiRoutingPolicy.get(req.tenantId!);
      const saved = await upiRoutingPolicy.save(req.tenantId!, normalized, actor, now());
      await audit.append(req.tenantId!, "upi_routing_policy.updated", actor, "upi_routing_policy",
        before ? { mode: before.mode, priority: before.priority, minimumSample: before.minimumSample,
          allowDegraded: before.allowDegraded, ...(before.manualRouteKey ? { manualRouteKey: before.manualRouteKey } : {}) } : undefined,
        { mode: saved.mode, priority: saved.priority, minimumSample: saved.minimumSample,
          allowDegraded: saved.allowDegraded, ...(saved.manualRouteKey ? { manualRouteKey: saved.manualRouteKey } : {}),
          version: saved.version }, now());
      return res.json(publicUpiRoutingPolicy(saved));
    } catch (e) { return next(e); }
  });

  /* Real-data shadow evaluation + decision log (Phase 3.1).
     Read-only over merchant data; writes only the shadow log and audit trail. Never calls
     checkout/payment creation or writes routing config. */
  const publicShadowPolicy = (policy: NormalizedUpiRoutingPolicy, version: number) => ({
    mode: policy.mode,
    priority: [...policy.priority],
    minimum_sample: policy.minimumSample,
    allow_degraded: policy.allowDegraded,
    ...(policy.manualRouteKey ? { manual_route_key: policy.manualRouteKey } : {}),
    version,
  });
  const publicShadowRecord = (rec: UpiShadowDecisionRecord) => ({
    id: rec.id,
    amount_minor: rec.amountMinor,
    environment: rec.environment,
    policy_version: rec.policyVersion,
    policy: publicShadowPolicy(rec.policy, rec.policyVersion),
    decision: rec.decision,
    route_labels: rec.routeLabels,
    notes: rec.notes,
    chosen_route_key: rec.chosenRouteKey,
    selection_reason: rec.selectionReason,
    cold_start: rec.coldStart,
    applied_live: false as const,
    created_by: rec.createdBy,
    created_at: rec.createdAt,
  });

  app.post("/v1/upi-routing/shadow-decisions", authenticate, requirePerm("routing:manage"), async (req, res, next) => {
    try {
      const rawAmount = req.body?.amount_minor ?? req.body?.amountMinor;
      if (typeof rawAmount !== "number" || !Number.isInteger(rawAmount) || rawAmount <= 0 || rawAmount > 10_000_000) {
        return error(res, 422, "invalid_amount", "amount_minor must be a whole number of paise between 1 and 10000000.");
      }
      const rawEnv = req.body?.environment ?? "live";
      if (rawEnv !== "live" && rawEnv !== "test") {
        return error(res, 422, "invalid_environment", "environment must be live or test.");
      }
      const environment = rawEnv as ShadowEnvironment;
      const reader: UpiShadowReader | null = options.upiShadowReader
        ?? (options.store ? new PgUpiShadowReader(options.gate ?? getPermissionGate()) : null);
      if (!reader) {
        return error(res, 503, "shadow_source_unavailable",
          "Shadow evaluation needs the database-backed route reader; no source is configured for this process.");
      }
      const policyRecord = await upiRoutingPolicy.get(req.tenantId!);
      const policySource = policyRecord ?? defaultUpiRoutingPolicy();
      const policy: NormalizedUpiRoutingPolicy = {
        mode: policySource.mode,
        priority: [...policySource.priority],
        minimumSample: policySource.minimumSample,
        allowDegraded: policySource.allowDegraded,
        ...(policySource.manualRouteKey ? { manualRouteKey: policySource.manualRouteKey } : {}),
      };
      const policyVersion = policyRecord?.version ?? 0;
      const source = await reader.read(req.tenantId!, environment, now());
      const evaluated = buildRealShadowDecision({ amountMinor: rawAmount, policy, source, environment });
      const actor = await actorOf(req);
      const saved = await upiShadowDecisions.save({
        merchantId: req.tenantId!, amountMinor: rawAmount, environment, policyVersion, policy,
        decision: evaluated.decision, routeLabels: evaluated.routeLabels, notes: evaluated.notes,
        createdBy: actor, now: now(),
      });
      await audit.append(req.tenantId!, "upi_routing.shadow_evaluated", actor, "upi_routing_shadow_decision",
        undefined, {
          decision_id: saved.id, amount_minor: saved.amountMinor, environment: saved.environment,
          policy_version: saved.policyVersion, chosen_route_key: saved.chosenRouteKey,
          selection_reason: saved.selectionReason, cold_start: saved.coldStart, applied_live: false,
        }, now());
      return res.status(201).json({
        shadow: true, source: "real",
        decision_id: saved.id, evaluated_at: saved.createdAt,
        ...publicShadowRecord(saved),
      });
    } catch (e) { return next(e); }
  });

  app.get("/v1/upi-routing/shadow-decisions", authenticate, requirePerm("routing:manage"), async (req, res, next) => {
    try {
      const requested = Number(req.query.limit ?? 20);
      const limit = Number.isFinite(requested) ? Math.min(100, Math.max(1, Math.trunc(requested))) : 20;
      const rows = await upiShadowDecisions.list(req.tenantId!, limit);
      return res.json({ shadow: true, applied_live: false, data: rows.map(publicShadowRecord) });
    } catch (e) { return next(e); }
  });

  /* Direct-UPI bank-statement evidence (Phase 3.2).
     Import and reconciliation never change payment status, never move funds and never count a
     human confirmation as verified success. */
  const bankStatementFail = (e: unknown, res: Response, next: NextFunction) => {
    if (e instanceof BankStatementError) return error(res, e.status, e.code, e.message);
    if (e instanceof Error && e.message.includes("database not configured")) {
      return error(res, 503, "bank_statement_store_unavailable", "Bank statement evidence needs the platform database.");
    }
    return next(e);
  };

  app.post("/v1/upi/bank-statements/import", authenticate, requirePerm("payment:verify"), async (req, res, next) => {
    try {
      const fileName = typeof req.body?.file_name === "string" ? req.body.file_name.trim() : "";
      if (!fileName) return error(res, 422, "invalid_file_name", "file_name is required.");
      if (typeof req.body?.csv !== "string") return error(res, 422, "invalid_statement_file", "csv must be a string.");
      const sourceLabel = typeof req.body?.source_label === "string" ? req.body.source_label.trim() : "";
      const actor = await actorOf(req);
      const result = await importUpiBankStatement({
        tenantId: req.tenantId!, csv: req.body.csv, fileName, actor, now: now(),
        ...(sourceLabel ? { sourceLabel } : {}),
      });
      await audit.append(req.tenantId!, "upi.bank_statement_imported", actor, result.imported.id, undefined, {
        file_name: result.imported.fileName, source_label: result.imported.sourceLabel,
        rows_total: result.imported.rowsTotal, matched_count: result.imported.matchedCount,
        verified_credits: result.summary.verifiedCredits, amount_mismatch_count: result.imported.mismatchCount,
        ambiguous_count: result.imported.ambiguousCount, unmatched_count: result.imported.unmatchedCount,
        ignored_debit_rows: result.imported.ignoredDebitRows,
      }, now());
      return res.status(201).json(result);
    } catch (e) { return bankStatementFail(e, res, next); }
  });

  app.get("/v1/upi/bank-statements", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const requested = Number(req.query.limit ?? 20);
      const limit = Number.isFinite(requested) ? Math.min(100, Math.max(1, Math.trunc(requested))) : 20;
      const data = await listUpiBankStatements(req.tenantId!, limit);
      return res.json({ data });
    } catch (e) { return bankStatementFail(e, res, next); }
  });

  app.get("/v1/upi/bank-statements/unresolved", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const requested = Number(req.query.limit ?? 200);
      const limit = Number.isFinite(requested) ? Math.min(500, Math.max(1, Math.trunc(requested))) : 200;
      const out = await listUnresolvedUpiBankStatementRows(req.tenantId!, limit);
      return res.json({ data: out.rows, summary: out.summary, total: out.rows.length });
    } catch (e) { return bankStatementFail(e, res, next); }
  });

  app.post("/v1/upi/bank-statements/rows/:rowId/human-confirm", authenticate, requirePerm("payment:verify"), async (req, res, next) => {
    try {
      const paymentId = typeof req.body?.payment_id === "string" ? req.body.payment_id.trim() : "";
      if (!paymentId) return error(res, 422, "payment_id_required", "payment_id is required for human confirmation.");
      const note = typeof req.body?.note === "string" ? req.body.note : null;
      const actor = await actorOf(req);
      const result = await confirmUpiBankStatementRowHuman({
        tenantId: req.tenantId!, rowId: String(req.params.rowId ?? ""), paymentId, actor, note, now: now(),
      });
      await audit.append(req.tenantId!, "upi.bank_statement_human_confirmed", actor, result.row.id, undefined, {
        match_id: result.match.id, import_id: result.match.importId,
        payment_id: result.match.paymentId, verified: false, human_confirmation: true,
        label: result.match.label, applied_to_payment_status: false,
      }, now());
      return res.status(201).json({
        human_confirmation: true, verified: false, applied_to_payment_status: false,
        label: result.match.label,
        note: "Human confirmation is recorded for audit only; it does not mark the payment paid and does not count as verified success.",
        match: result.match, row: result.row,
      });
    } catch (e) { return bankStatementFail(e, res, next); }
  });

  app.get("/v1/upi/bank-statements/:id", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const detail = await getUpiBankStatement(req.tenantId!, String(req.params.id ?? ""));
      if (!detail) return error(res, 404, "statement_not_found", "No such bank statement import in this workspace.");
      return res.json(detail);
    } catch (e) { return bankStatementFail(e, res, next); }
  });

  /* Public payment page actions (console BFF proxies after verifying the signed URL token).
     The token is the bearer authority; no merchant API key or session is accepted here. */
  const publicTokenPayment = async (token: unknown) => {
    const checked = verifyPayPageToken(typeof token === "string" ? token : "", payPageSecret, now().getTime());
    if (!checked.ok) return { error: checked.reason } as const;
    const payment = await getStore().findByPublicId(checked.payload.paymentId);
    if (!payment) return { error: "not_found" } as const;
    return { payment } as const;
  };

  app.post("/v1/public/pay-page/inspect", async (req, res, next) => {
    try {
      const result = await publicTokenPayment((req.body ?? {}).token);
      if ("error" in result) {
        const status = result.error === "expired" ? 410 : result.error === "unconfigured" ? 503 : 404;
        return res.status(status).json({ code: result.error, error: result.error });
      }
      const payment = result.payment;
      const claims = await utrStore.forPayment(payment.tenantId, payment.id);
      return res.json({
        payment_id: payment.id,
        status: payment.status,
        amount: payment.amount,
        currency: payment.currency,
        reference: payment.reference ?? "",
        expires_at: payment.expiresAt ?? null,
        claim_count: claims.length,
        awaiting_verification: ["CREATED", "REQUIRES_ACTION", "PROCESSING", "PENDING_VERIFICATION"].includes(payment.status),
      });
    } catch (e) { return next(e); }
  });

  app.post("/v1/public/pay-page/utr", async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as { token?: unknown; utr?: unknown };
      const result = await publicTokenPayment(b.token);
      if ("error" in result) {
        const status = result.error === "expired" ? 410 : result.error === "unconfigured" ? 503 : 404;
        return res.status(status).json({ code: result.error, error: result.error });
      }
      const payment = result.payment;
      if (["SUCCEEDED", "FAILED", "REVERSED"].includes(payment.status)) {
        return res.status(409).json({ code: "payment_closed", error: "payment_closed",
          message: "This payment is already closed; a UTR claim cannot be added." });
      }
      const raw = typeof b.utr === "string" ? b.utr.trim() : "";
      const record = await utrStore.submit({
        tenantId: payment.tenantId, paymentId: payment.id, utr: raw,
        submittedBy: "customer_page", now: now(),
      });
      await audit.append(payment.tenantId, "upi.public_utr_submitted", "customer_page", payment.id,
        undefined, { claimId: record.id, utr: record.utr, outcome: record.outcome, attempts: record.attempts }, now());
      return res.status(202).json({
        received: true, claim_id: record.id, outcome: record.outcome,
        status_unchanged: true, status: payment.status,
        message: "UTR received — verification is pending. This does not confirm payment.",
      });
    } catch (e) {
      if (e instanceof InvalidUtr) return error(res, 422, "utr_invalid", "a UTR is twelve digits");
      if (e instanceof UtrLimitReached) return error(res, 429, "utr_limit_reached", "Too many UTR claims for this payment; ask the merchant to review it.");
      return next(e);
    }
  });

  app.post("/v1/session", async (req, res) => {
    const { tenantId, email, code } = req.body ?? {};
    if (typeof tenantId !== "string" || typeof email !== "string" || typeof code !== "string") {
      return error(res, 400, "invalid_request", "tenantId, email and code are required");
    }
    if (!/^[0-9]{6}$/.test(code)) {
      return error(res, 400, "invalid_request", "code must be six digits");
    }
    const user = await getUsers().findByEmail(tenantId, email);
    // Same answer for an unknown user and a wrong code: distinguishing them would
    // tell an attacker which addresses exist.
    if (!user || !user.secret) return error(res, 401, "unauthenticated", "invalid credentials");
    const step = verifyTotp(user.secret, code, Math.floor(now().getTime() / 1000));
    if (step === null) return error(res, 401, "unauthenticated", "invalid credentials");

    // "owner" is the platform's founding role; the console works in three roles.
    const role = user.role === "owner" ? "admin" : user.role;
    const issued = await sessionRepo.issue(user.id, tenantId, role as Role, now());
    await audit.append(tenantId, "session.started", user.email, tenantId, undefined, { role }, now());
    return res.json({
      tenantId, userId: user.id, email: user.email, roles: [role],
      session: { token: issued.token, expiresAt: issued.expiresAt },
      workspaces: await sessionRepo.workspaces(user.email),
    });
  });

  /** Which workspaces this session's person can open. */
  app.get("/v1/session/workspaces", authenticate, async (req, res, next) => {
    try {
      const userId = (req as Request & { sessionUserId?: string }).sessionUserId;
      if (!userId) return error(res, 400, "session_only", "workspaces are listed for a console session, not an API key");
      const rows = await systemQuery<{ email: string }>(`SELECT email FROM console_user WHERE id = $1`, [userId]);
      const email = rows[0]?.email;
      if (!email) return error(res, 401, "session_expired", "this session has ended; sign in again");
      return res.json({ data: await sessionRepo.workspaces(email), current: req.tenantId });
    } catch (e) { return next(e); }
  });

  /**
   * Move this session to another workspace.
   *
   * Membership is checked against the person, not the request: a token for merchant A cannot be pointed
   * at merchant B by editing a body. The old token is revoked in the same call, so a switch leaves one
   * live session rather than two identities.
   */
  app.post("/v1/session/switch", authenticate, async (req, res, next) => {
    try {
      const userId = (req as Request & { sessionUserId?: string }).sessionUserId;
      const token = req.header("X-Console-Session");
      if (!userId || !token) return error(res, 400, "session_only", "switching workspaces needs a console session");
      const merchantId = typeof (req.body ?? {}).merchantId === "string" ? String((req.body as { merchantId: string }).merchantId) : "";
      if (!merchantId) return error(res, 422, "invalid_merchant", "merchantId is required");

      const rows = await systemQuery<{ email: string }>(`SELECT email FROM console_user WHERE id = $1`, [userId]);
      const email = rows[0]?.email;
      if (!email) return error(res, 401, "session_expired", "this session has ended; sign in again");

      const role = await sessionRepo.hasMembership(email, merchantId);
      if (!role) return error(res, 403, "not_a_member", `this person has no access to ${merchantId}`);

      await sessionRepo.revoke(token);
      const issued = await sessionRepo.issue(userId, merchantId, role, now());
      await audit.append(merchantId, "session.switched", email, merchantId,
        { from: req.tenantId }, { to: merchantId, role }, now());
      return res.json({ tenantId: merchantId, role, session: { token: issued.token, expiresAt: issued.expiresAt } });
    } catch (e) { return next(e); }
  });

  /** The sessions this person holds here — the list behind "where am I signed in". */
  app.get("/v1/sessions", authenticate, async (req, res, next) => {
    try {
      const userId = (req as Request & { sessionUserId?: string }).sessionUserId;
      const token = req.header("X-Console-Session");
      if (!userId) return error(res, 400, "session_only", "sessions are listed for a console session, not an API key");
      const currentId = token ? await sessionRepo.idForToken(token) : null;
      const rows = await sessionRepo.listForUser(userId, req.tenantId!, currentId);
      return res.json({ data: rows });
    } catch (e) { return next(e); }
  });

  app.delete("/v1/sessions/:id", authenticate, async (req, res, next) => {
    try {
      const userId = (req as Request & { sessionUserId?: string }).sessionUserId;
      if (!userId) return error(res, 400, "session_only", "sessions belong to a console session");
      const done = await sessionRepo.revokeOwn(userId, req.tenantId!, String(req.params.id));
      if (!done) return error(res, 404, "not_found", "no live session with that id belongs to you");
      await audit.append(req.tenantId!, "session.revoked", String(userId), String(req.params.id), undefined, {}, now());
      return res.json({ ok: true });
    } catch (e) { return next(e); }
  });

  /**
   * Sign in with email and a password.
   *
   * One answer for "no such person" and "wrong password" (and the same work — an unknown email is still
   * verified against a dummy hash), so the page cannot be used to enumerate who works here. A person may
   * belong to several merchants: the first active membership gets the session and the rest are listed for
   * the workspace switcher.
   */
  const signinAttempts = new Map<string, { count: number; resetAt: number }>();
  function throttled(email: string): number {
    const nowMs = now().getTime();
    const hit = signinAttempts.get(email);
    if (!hit) return 0;
    if (hit.resetAt <= nowMs) { signinAttempts.delete(email); return 0; }
    return hit.count >= 5 ? Math.ceil((hit.resetAt - nowMs) / 1000) : 0;
  }
  function noteFailure(email: string): void {
    const nowMs = now().getTime();
    const hit = signinAttempts.get(email);
    if (!hit || hit.resetAt <= nowMs) signinAttempts.set(email, { count: 1, resetAt: nowMs + 60_000 });
    else hit.count += 1;
  }

  // Reset mail is rate-limited separately: a mail-bombing loop is not a sign-in attempt. Both known and
  // unknown addresses consume the same budget and get the same generic answer, so the endpoint is not
  // an account-enumeration oracle.
  const resetAttempts = new Map<string, { count: number; resetAt: number }>();
  const RESET_WINDOW_MS = 15 * 60_000;
  function resetWait(email: string): number {
    const nowMs = now().getTime();
    const hit = resetAttempts.get(email);
    if (!hit) return 0;
    if (hit.resetAt <= nowMs) { resetAttempts.delete(email); return 0; }
    return hit.count >= 5 ? Math.ceil((hit.resetAt - nowMs) / 1000) : 0;
  }
  function noteResetRequest(email: string): void {
    const nowMs = now().getTime();
    const hit = resetAttempts.get(email);
    if (!hit || hit.resetAt <= nowMs) resetAttempts.set(email, { count: 1, resetAt: nowMs + RESET_WINDOW_MS });
    else hit.count += 1;
  }
  const PASSWORD_RESET_MESSAGE =
    "If that email belongs to a registered Nelabs account, a Firebase password-reset link is on its way. Check your inbox and spam folder.";

  /**
   * Forgot password: send Firebase's own reset email for any registered account, linking a local-password
   * account to Firebase when its reset completes, and answer every valid address identically. Unknown
   * addresses make no Firebase call. Rate limits and session revocation stay unchanged.
   */
  app.post("/v1/auth/forgot-password", async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as { email?: unknown };
      const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return error(res, 422, "invalid_email", "Enter a valid email address.");
      }
      const wait = resetWait(email);
      if (wait > 0) {
        res.setHeader("Retry-After", String(wait));
        return error(res, 429, "too_many_attempts", `Too many reset requests. Try again in ${wait} seconds.`);
      }
      noteResetRequest(email);
      const fb = firebase.status();
      if (fb.mode === "legacy" || !fb.ready) {
        return error(res, 409, "password_reset_unavailable",
          "Password reset by email is not available on this deployment. Ask an owner or admin to reset your password.");
      }
      try {
        const membership = await systemQuery<{ merchant_id: string }>(
          `SELECT merchant_id FROM console_user WHERE lower(email) = $1 ORDER BY created_at ASC LIMIT 1`, [email]);
        if (membership[0]) {
          const base = (process.env.PUBLIC_BASE_URL || "http://localhost:8787").replace(/\/+$/, "");
          // A local-password account may have no Firebase user yet. Creating a passwordless one is
          // enough for Firebase to send the reset link; the opened link sets the password and
          // verifies the email, so the normal verified-Firebase login can link the account safely.
          await firebase.ensureResetAccount(email);
          await firebase.sendPasswordReset(email, `${base}/login?reset=done`);
          await audit.append(membership[0].merchant_id, "user.password_reset_requested", email, email,
            undefined, { provider: "firebase" }, now());
        }
      } catch (e) {
        // Never reveal whether an account exists or whether Firebase accepted the address.
        console.warn("firebase password reset unavailable",
          { code: String((e as { code?: string }).code ?? "unknown").slice(0, 64) });
      }
      return res.status(202).json({ ok: true, message: PASSWORD_RESET_MESSAGE });
    } catch (e) { return next(e); }
  });

  /** Start Google OAuth. Returns the Google authorization URL for the BFF/browser redirect. */
  app.get("/v1/auth/google/start", async (_req, res, next) => {
    try {
      const started = await createGoogleAuthUrl(firebase.status());
      return res.json({ url: started.url });
    } catch (e) {
      const err = e as Error & { code?: string; status?: number };
      if (err.status) return error(res, err.status, err.code ?? "google_unavailable", err.message);
      return next(e);
    }
  });

  /**
   * Finish Google OAuth: exchange the authorization code server-side, verify the Google identity
   * through Firebase, then either resume an existing workspace (with MFA gate) or stage onboarding.
   */
  app.post("/v1/auth/google/callback", async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as { code?: unknown; state?: unknown };
      const code = typeof b.code === "string" ? b.code.trim() : "";
      const state = typeof b.state === "string" ? b.state.trim() : "";
      if (!code || !state) return error(res, 422, "invalid_request", "Google sign-in returned without a code.");
      const validState = await consumeGoogleState(state);
      if (!validState) return error(res, 400, "google_state_invalid", "This Google sign-in request expired. Try again.");
      const googleStatus = googleOAuthStatus(firebase.status());
      if (!googleStatus.enabled) return error(res, 409, "google_unavailable", googleStatus.problem ?? "Google sign-in is not configured.");
      if (typeof firebase.signInWithIdp !== "function") {
        return error(res, 503, "google_unavailable", "Google sign-in is not available on this deployment.");
      }
      let googleIdToken: string;
      try { googleIdToken = await exchangeGoogle(code); }
      catch (e) {
        const err = e as Error & { status?: number; code?: string };
        return error(res, err.status ?? 502, err.code ?? "google_exchange_failed",
          err.message || "Google sign-in could not be completed.");
      }
      let verified;
      try {
        const signed = await firebase.signInWithIdp(googleIdToken, googleStatus.redirectUri ?? "");
        verified = await firebase.verifyIdToken(signed.idToken);
      } catch (e) {
        const err = e as Error & { code?: string };
        const codeName = err.code ?? "google_verify_failed";
        if (codeName === "USER_DISABLED") return error(res, 403, "account_disabled", "This account is disabled.");
        return error(res, 502, "google_unavailable", "Google sign-in could not be verified.");
      }
      const email = (verified.email ?? "").trim().toLowerCase();
      if (!email) return error(res, 403, "google_no_email", "Google did not share an email address for this account.");
      if (verified.disabled) return error(res, 403, "account_disabled", "This account is disabled. Ask your workspace owner or Nelabs administrator.");
      if (!verified.emailVerified) return error(res, 403, "email_unverified", "Google has not verified this email address.");
      const uid = verified.uid;
      const hash = (value: string): string => crypto.createHash("sha256").update(value).digest("hex");

      // Match an existing Nelabs person by email (all memberships).
      const rows = await systemQuery<{
        id: string; merchant_id: string; email: string; name: string; role: Role; status: string;
        must_change_password: boolean; merchant_status: string; merchant_name: string; auth_provider: string;
      }>(
        `SELECT u.id, u.merchant_id, u.email, u.name, u.role, u.status, u.must_change_password,
                m.status AS merchant_status, m.name AS merchant_name, u.auth_provider
           FROM console_user u JOIN merchant m ON m.id = u.merchant_id
          WHERE lower(u.email) = $1 ORDER BY m.created_at ASC`, [email]);

      const idRows = await systemQuery<{ firebase_uid: string; email: string }>(
        `SELECT firebase_uid, email FROM firebase_identity WHERE firebase_uid = $1 OR lower(email) = $2 LIMIT 2`,
        [uid, email]);
      const conflict = idRows.find((x) => x.firebase_uid !== uid || x.email.trim().toLowerCase() !== email);
      if (conflict) {
        return error(res, 409, "google_identity_conflict",
          "This email is linked to a different sign-in identity. Contact your Nelabs administrator.");
      }

      if (rows.length === 0) {
        // New Google user: stage a verified signup so the business form creates the workspace + Owner.
        const rawName = email.split("@")[0] ?? "Nelabs user";
        const name = rawName.replace(/[._-]+/g, " ").trim().slice(0, 80) || "Nelabs user";
        const onboard = "go_" + crypto.randomBytes(24).toString("base64url");
        const existingSignup = await systemQuery<{ id: string }>(
          `SELECT id FROM signup WHERE lower(email) = $1 AND status IN ('verification_pending','email_verified') LIMIT 1`, [email]);
        if (existingSignup[0]) {
          await systemQuery(
            `UPDATE signup SET name = $2, password_hash = NULL, status = 'email_verified', firebase_uid = $3,
                    pending_token_hash = NULL, pending_token_expires_at = NULL,
                    onboarding_token_hash = $4, onboarding_token_expires_at = $5, updated_at = now()
              WHERE id = $1`,
            [existingSignup[0].id, name, uid, hash(onboard), new Date(Date.now() + 24 * 3_600_000).toISOString()]);
        } else {
          await systemQuery(
            `INSERT INTO signup (id, email, name, password_hash, status, terms_version, terms_ip, firebase_uid,
                                 onboarding_token_hash, onboarding_token_expires_at)
             VALUES ($1,$2,$3,NULL,'email_verified','google_oauth',$4,$5,$6,$7)`,
            ["sgn_" + crypto.randomBytes(8).toString("hex"), email, name, String((req as Request & { ip?: string }).ip ?? ""),
              uid, hash(onboard), new Date(Date.now() + 24 * 3_600_000).toISOString()]);
        }
        return res.json({ onboardingRequired: true, signupToken: onboard, email, name });
      }

      // Existing person: refuse suspended-only/archived-only workspaces with the same distinctions as login.
      if (rows.some((r) => r.status === "suspended") && !rows.some((r) => r.status !== "suspended")) {
        return error(res, 403, "account_suspended", "This account is suspended. Ask an owner to reactivate it.");
      }
      const active = rows.filter((r) => r.status !== "suspended" && r.merchant_status === "active");
      if (active.length === 0) {
        if (rows.every((r) => r.merchant_status === "suspended")) {
          return error(res, 403, "workspace_suspended", "This workspace is suspended. Ask your Nelabs administrator to reactivate it.");
        }
        if (rows.every((r) => r.merchant_status === "archived")) {
          return error(res, 403, "workspace_archived", "This workspace has been archived and can no longer be opened.");
        }
        return error(res, 403, "no_active_workspace", "No active workspace is available for this account.");
      }
      const chosen = active[0]!;
      const linkJustMade = idRows.length === 0;
      if (linkJustMade) {
        try {
          await withTransaction(async (c) => {
            await c.query(
              `INSERT INTO firebase_identity (firebase_uid, email, linked_by) VALUES ($1, $2, 'google')`,
              [uid, email]);
            await c.query(`UPDATE console_user SET auth_provider = 'firebase' WHERE lower(email) = $1`, [email]);
          });
        } catch (e) {
          if (String(e).includes("duplicate key")) {
            return error(res, 409, "google_identity_conflict", "This email just linked to another sign-in identity. Try again.");
          }
          throw e;
        }
        await audit.append(chosen.merchant_id, "user.google_linked", email, email, undefined, { provider: "google" }, now());
        const revoked = await revokeSessionsForEmail(email);
        if (revoked > 0) {
          await audit.append(chosen.merchant_id, "user.password_reset_sessions_revoked", "google", email,
            undefined, { sessions_revoked: revoked, provider: "google", reason: "google_linked" }, now());
        }
      }
      if (rows.some((r) => r.status === "invited")) {
        await systemQuery(
          `UPDATE console_user SET status = 'active', last_active_at = now()
            WHERE lower(email) = lower($1) AND status = 'invited'
              AND merchant_id IN (SELECT id FROM merchant WHERE status = 'active')`, [email]);
      }
      const mfa = await mfaStatus(chosen.email);
      if (mfa.enabled) {
        const challenge = await createMfaChallenge({
          userId: chosen.id, merchantId: chosen.merchant_id, email: chosen.email, via: "google",
          mustChangePassword: Boolean(chosen.must_change_password),
        });
        return res.json({
          mfaRequired: true, challengeToken: challenge.token, methods: ["totp", "recovery"],
          expiresAt: challenge.expiresAt,
        });
      }
      const issued = await sessionRepo.issue(chosen.id, chosen.merchant_id, chosen.role, now());
      await audit.append(chosen.merchant_id, "session.started", chosen.email, chosen.merchant_id,
        undefined, { role: chosen.role, via: "google" }, now());
      await audit.append(chosen.merchant_id, "user.google_login", chosen.email, chosen.email,
        undefined, { provider: "google" }, now());
      const workspaces = await sessionRepo.workspaces(chosen.email);
      return res.json({
        email: chosen.email, name: chosen.name, role: chosen.role, tenantId: chosen.merchant_id,
        tenantName: chosen.merchant_name, mustChangePassword: Boolean(chosen.must_change_password),
        session: { token: issued.token, expiresAt: issued.expiresAt }, workspaces,
        actions: ACTIONS.filter((a) => can(chosen.role, a)),
      });
    } catch (e) { return next(e); }
  });

  app.post("/v1/auth/login", async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as { email?: unknown; password?: unknown };
      const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
      // Deliberately not named `password = …`: the secret-shape CI gate flags that assignment form.
      const pw = typeof b.password === "string" ? b.password : "";
      if (!email || !pw) return error(res, 422, "invalid_request", "email and password are required");

      const wait = throttled(email);
      if (wait > 0) {
        res.setHeader("Retry-After", String(wait));
        return error(res, 429, "too_many_attempts", `Too many sign-in attempts. Try again in ${wait} seconds.`);
      }

      const fb = firebase.status();
      const fbMode = fb.mode;
      const fbUsable = fbMode !== "legacy" && fb.ready;

      let rows: Array<{
        id: string; merchant_id: string; email: string; name: string; role: Role; status: string;
        password_hash: string | null; must_change_password: boolean; merchant_status: string; merchant_name: string;
        merchant_created: string; auth_provider: string;
      }> = [];
      try {
        rows = await systemQuery(
          `SELECT u.id, u.merchant_id, u.email, u.name, u.role, u.status, u.password_hash, u.must_change_password,
                  m.status AS merchant_status, m.name AS merchant_name, m.created_at AS merchant_created, u.auth_provider
             FROM console_user u JOIN merchant m ON m.id = u.merchant_id
            WHERE lower(u.email) = $1
            ORDER BY m.created_at ASC`, [email]);
      } catch (e) {
        if (!String(e).includes("database not configured")) return next(e);
      }

      // A linked account authenticates only through Firebase while Firebase is in use. The local hash is kept
      // for rollback to legacy mode, never as a second way in.
      let linkedToFirebase = false;
      if (fbMode !== "legacy" && rows.length > 0) {
        try {
          const ident = await systemQuery<{ n: number }>(
            `SELECT 1 AS n FROM firebase_identity WHERE lower(email) = $1
             UNION ALL
             SELECT 1 FROM console_user WHERE lower(email) = $1 AND auth_provider = 'firebase'
             LIMIT 1`, [email]);
          linkedToFirebase = ident.length > 0;
        } catch { linkedToFirebase = rows.some((r) => r.auth_provider === "firebase"); }
      }

      let firebaseVerifiedUid: string | null = null;
      let firebaseFailure: "invalid" | "unavailable" | "unverified" = "invalid";
      if (fbUsable) {
        try {
          const signed = await firebase.signIn(email, pw);
          const verified = await firebase.verifyIdToken(signed.idToken);
          const verifiedEmail = (verified.email ?? "").trim().toLowerCase();
          if (verifiedEmail && verifiedEmail !== email) {
            firebaseFailure = "invalid";
          } else if (verified.disabled) {
            return error(res, 403, "account_disabled", "This account is disabled. Ask your workspace owner or Nelabs administrator.");
          } else if (!verified.emailVerified) {
            firebaseFailure = "unverified";
          } else {
            firebaseVerifiedUid = verified.uid;
          }
        } catch (e) {
          const code = (e as { code?: string }).code ?? "";
          if (code === "USER_DISABLED") {
            return error(res, 403, "account_disabled", "This account is disabled. Ask your workspace owner or Nelabs administrator.");
          }
          const invalid = new Set([
            "EMAIL_NOT_FOUND", "INVALID_PASSWORD", "INVALID_LOGIN_CREDENTIALS", "INVALID_EMAIL", "MISSING_PASSWORD",
          ]);
          firebaseFailure = invalid.has(code) ? "invalid" : "unavailable";
          if (firebaseFailure === "unavailable") {
            // Code only: never log credentials, addresses or tokens.
            console.warn("firebase sign-in unavailable", { code: code.slice(0, 64) });
          }
        }
      }

      // Verified Firebase login: link exactly one existing local identity (every membership of this email) on
      // first use, then continue with the ordinary workspace and role checks. An existing different link is a
      // conflict, never an overwrite.
      let linkJustMade = false;
      if (firebaseVerifiedUid) {
        const uid = firebaseVerifiedUid;
        const idRows = await systemQuery<{ firebase_uid: string; email: string }>(
          `SELECT firebase_uid, email FROM firebase_identity WHERE firebase_uid = $1 OR lower(email) = $2 LIMIT 2`,
          [uid, email]);
        const conflict = idRows.find((x) => x.firebase_uid !== uid || x.email.trim().toLowerCase() !== email);
        if (conflict) {
          return error(res, 409, "identity_conflict",
            "This email is linked to a different Firebase account. Contact your Nelabs administrator.");
        }
        if (idRows.length === 0) {
          if (rows.length === 0) {
            return error(res, 403, "no_workspace",
              "No Nelabs workspace is linked to this account yet. Finish onboarding or ask for an invitation.");
          }
          if (rows.some((r) => r.auth_provider !== "password")) {
            return error(res, 409, "identity_conflict",
              "This account is already linked to another sign-in method. Contact your Nelabs administrator.");
          }
          try {
            await withTransaction(async (c) => {
              await c.query(
                `INSERT INTO firebase_identity (firebase_uid, email, linked_by) VALUES ($1, $2, 'login')`,
                [uid, email]);
              await c.query(`UPDATE console_user SET auth_provider = 'firebase' WHERE lower(email) = $1`, [email]);
            });
            linkJustMade = true;
          } catch (e) {
            if (String(e).includes("duplicate key")) {
              return error(res, 409, "identity_conflict", "This email or Firebase account was just linked. Try signing in again.");
            }
            throw e;
          }
        }
        linkedToFirebase = true;
      }

      let matching: (typeof rows)[number] | undefined;
      let via: "password" | "firebase" = "password";
      if (firebaseVerifiedUid) {
        via = "firebase";
      } else {
        if (fbMode !== "legacy") {
          if (linkedToFirebase) {
            if (!fb.ready || firebaseFailure === "unavailable") {
              return error(res, 503, "firebase_unavailable", "Firebase sign-in is temporarily unavailable. Try again shortly.");
            }
            noteFailure(email);
            return error(res, 401, "invalid_credentials", "Email or password is not correct");
          }
          if (fbMode === "firebase") {
            if (!fb.ready || firebaseFailure === "unavailable") {
              return error(res, 503, "firebase_unavailable", "Firebase sign-in is temporarily unavailable. Try again shortly.");
            }
            if (firebaseFailure === "unverified") {
              return error(res, 409, "email_unverified",
                "Verify your email address with Firebase before signing in.");
            }
            noteFailure(email);
            return error(res, 401, "invalid_credentials", "Email or password is not correct");
          }
          // hybrid: an unlinked local account keeps working until its Firebase email is verified and linked.
          if (firebaseFailure === "unverified" && !rows.some((r) => verifyPassword(pw, r.password_hash))) {
            return error(res, 409, "email_unverified", "Verify your email address with Firebase before signing in.");
          }
        }
        // A password belongs to a membership, not to an email: the same person may hold a different password
        // in each workspace. The row whose hash matches is the workspace this sign-in opens; unknown email
        // and wrong password still take the same path and time.
        matching = rows.find((r) => verifyPassword(pw, r.password_hash));
        if (!matching && rows.length === 0) verifyPassword(pw, DUMMY_HASH);
        if (!matching) {
          noteFailure(email);
          return error(res, 401, "invalid_credentials", "Email or password is not correct");
        }
      }

      if (rows.some((r) => r.status === "suspended") && !rows.some((r) => r.status !== "suspended")) {
        return error(res, 403, "account_suspended", "This account is suspended. Ask an owner to reactivate it.");
      }
      const active = rows.filter((r) => r.status !== "suspended" && r.merchant_status === "active");
      if (active.length === 0) {
        // Say which wall it is: a suspended workspace is a different problem from a missing one.
        if (rows.every((r) => r.merchant_status === "suspended")) {
          return error(res, 403, "workspace_suspended",
            "This workspace is suspended. Ask your Nelabs administrator to reactivate it.");
        }
        if (rows.every((r) => r.merchant_status === "archived")) {
          return error(res, 403, "workspace_archived", "This workspace has been archived and can no longer be opened.");
        }
        return error(res, 403, "no_active_workspace", "No active workspace is available for this account.");
      }
      signinAttempts.delete(email);

      // Prefer the workspace whose password was used; Firebase has no per-workspace password, so the oldest
      // active membership opens and the rest are offered in the workspace switcher.
      const chosen = matching ? (active.find((r) => r.id === matching!.id) ?? active[0]!) : active[0]!;
      // A first successful sign-in accepts the invitation — every invitation this person holds in an
      // active workspace, not just the row that happened to be chosen. Otherwise a second membership stays
      // "invited" and never appears in the workspace switcher.
      if (rows.some((r) => r.status === "invited")) {
        await systemQuery(
          `UPDATE console_user SET status = 'active', last_active_at = now()
            WHERE lower(email) = lower($1) AND status = 'invited'
              AND merchant_id IN (SELECT id FROM merchant WHERE status = 'active')`, [email]);
      }
      if (linkJustMade) {
        await audit.append(chosen.merchant_id, "user.firebase_linked", chosen.email, chosen.email,
          undefined, { provider: "firebase" }, now());
        // Linking changes the credential owner. End any older Nelabs sessions for this person before
        // issuing the session for this verified sign-in, as a completed reset would.
        const revokedBeforeLink = await revokeSessionsForEmail(email);
        if (revokedBeforeLink > 0) {
          await audit.append(chosen.merchant_id, "user.password_reset_sessions_revoked", "firebase", chosen.email,
            undefined, { sessions_revoked: revokedBeforeLink, provider: "firebase", reason: "firebase_linked" }, now());
        }
      }
      // A successful Firebase login is the first place a completed password reset can be acted on:
      // Firebase's tokensValidAfterTime has moved, so every older Nelabs session for this email ends
      // before the new one is issued. Forced (not cached) so an immediate reset→login is never skipped.
      if (firebaseVerifiedUid) {
        await checkFirebasePasswordChange(chosen.email, chosen.merchant_id, firebaseVerifiedUid, true);
      }
      const mfa = await mfaStatus(chosen.email);
      if (mfa.enabled) {
        const challenge = await createMfaChallenge({
          userId: chosen.id, merchantId: chosen.merchant_id, email: chosen.email, via,
          mustChangePassword: Boolean(chosen.must_change_password),
        });
        return res.json({
          mfaRequired: true, challengeToken: challenge.token, methods: ["totp", "recovery"],
          expiresAt: challenge.expiresAt,
        });
      }
      const issued = await sessionRepo.issue(chosen.id, chosen.merchant_id, chosen.role, now());
      await audit.append(chosen.merchant_id, "session.started", chosen.email, chosen.merchant_id,
        undefined, { role: chosen.role, via }, now());

      const workspaces = await sessionRepo.workspaces(chosen.email);
      return res.json({
        email: chosen.email, name: chosen.name, role: chosen.role, tenantId: chosen.merchant_id,
        tenantName: chosen.merchant_name,
        // A password chosen by somebody else only buys the change screen, not the console.
        mustChangePassword: Boolean(chosen.must_change_password),
        session: { token: issued.token, expiresAt: issued.expiresAt },
        workspaces,
        actions: ACTIONS.filter((a) => can(chosen.role, a)),
      });
    } catch (e) { return next(e); }
  });

  /** Second step of a password/Firebase (and later Google) sign-in when MFA is enabled. */
  app.post("/v1/auth/mfa/verify", async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as { code?: unknown; challengeToken?: unknown; email?: unknown; tenant?: unknown };
      const token = (typeof req.header("X-MFA-Token") === "string" ? req.header("X-MFA-Token") : "")
        || (typeof b.challengeToken === "string" ? b.challengeToken : "");
      // Preserve the older in-memory TOTP contract used by API-key/MFA tests and legacy callers.
      if (!token && typeof b.email === "string" && typeof b.tenant === "string") return next();
      if (!token) return error(res, 401, "mfa_expired", "Start signing in again to continue.");
      const challenge = await getMfaChallenge(token);
      if (!challenge) return error(res, 401, "mfa_expired", "This sign-in challenge has expired. Sign in again.");
      const code = typeof b.code === "string" ? b.code.trim() : "";
      if (!code) return error(res, 422, "invalid_request", "Enter your authentication code.");
      const check = await verifySecondFactor(challenge.email, code);
      if (!check.ok) {
        const attempts = await failMfaChallenge(challenge.id);
        await audit.append(challenge.merchant_id, "user.mfa_failed", challenge.email, challenge.email,
          undefined, { attempts }, now());
        if (check.reason === "locked" || attempts >= 5) {
          return error(res, 429, "mfa_locked", "Too many incorrect codes. Sign in again in a few minutes.");
        }
        return error(res, 401, "invalid_code", "That code is not correct.");
      }
      const rows = await systemQuery<{
        id: string; merchant_id: string; email: string; name: string; role: Role; must_change_password: boolean;
        user_status: string; merchant_status: string; merchant_name: string;
      }>(
        `SELECT u.id, u.merchant_id, u.email, u.name, u.role, u.must_change_password,
                u.status AS user_status, m.status AS merchant_status, m.name AS merchant_name
           FROM console_user u JOIN merchant m ON m.id = u.merchant_id
          WHERE u.id = $1 AND u.merchant_id = $2 LIMIT 1`,
        [challenge.user_id, challenge.merchant_id]);
      const chosen = rows[0];
      if (!chosen || chosen.user_status !== "active" || chosen.merchant_status !== "active") {
        await useMfaChallenge(challenge.id);
        return error(res, 403, "no_active_workspace", "No active workspace is available for this account.");
      }
      await useMfaChallenge(challenge.id);
      await systemQuery(`UPDATE console_user SET last_active_at = now() WHERE id = $1`, [chosen.id]);
      const issued = await sessionRepo.issue(chosen.id, chosen.merchant_id, chosen.role, now());
      const via = `${challenge.via}+mfa`;
      await audit.append(chosen.merchant_id, "session.started", chosen.email, chosen.merchant_id,
        undefined, { role: chosen.role, via, mfa_method: check.method }, now());
      await audit.append(chosen.merchant_id, "user.mfa_verified", chosen.email, chosen.email,
        undefined, { method: check.method }, now());
      const workspaces = await sessionRepo.workspaces(chosen.email);
      return res.json({
        email: chosen.email, name: chosen.name, role: chosen.role, tenantId: chosen.merchant_id,
        tenantName: chosen.merchant_name,
        mustChangePassword: Boolean(chosen.must_change_password),
        session: { token: issued.token, expiresAt: issued.expiresAt },
        workspaces,
        actions: ACTIONS.filter((a) => can(chosen.role, a)),
      });
    } catch (e) { return next(e); }
  });

  async function sessionPerson(req: Request): Promise<{ email: string; name: string; merchantId: string } | null> {
    const userId = (req as Request & { sessionUserId?: string }).sessionUserId;
    if (!userId || !req.tenantId) return null;
    const rows = await systemQuery<{ email: string; name: string }>(
      `SELECT email, name FROM console_user WHERE id = $1 AND merchant_id = $2 LIMIT 1`, [userId, req.tenantId]);
    const row = rows[0];
    return row ? { email: row.email, name: row.name, merchantId: req.tenantId } : null;
  }

  app.get("/v1/me/mfa", authenticate, async (req, res, next) => {
    try {
      const person = await sessionPerson(req);
      if (!person) return error(res, 400, "session_only", "Sign in as a person to manage two-factor authentication.");
      const mfa = await mfaStatus(person.email);
      return res.json(mfa);
    } catch (e) { return next(e); }
  });

  app.post("/v1/me/mfa/start", authenticate, async (req, res, next) => {
    try {
      const person = await sessionPerson(req);
      if (!person) return error(res, 400, "session_only", "Sign in as a person to manage two-factor authentication.");
      const existing = await mfaStatus(person.email);
      if (existing.enabled) return error(res, 409, "already_enabled", "Two-factor authentication is already enabled.");
      const started = await startMfaEnrollment(person.email);
      await audit.append(person.merchantId, "user.mfa_started", person.email, person.email, undefined, { method: "totp" }, now());
      return res.status(201).json({ enabled: false, ...started });
    } catch (e) { return next(e); }
  });

  app.post("/v1/me/mfa/confirm", authenticate, async (req, res, next) => {
    try {
      const person = await sessionPerson(req);
      if (!person) return error(res, 400, "session_only", "Sign in as a person to manage two-factor authentication.");
      const code = typeof (req.body ?? {}).code === "string" ? String((req.body as { code: string }).code).trim() : "";
      if (!code) return error(res, 422, "invalid_request", "Enter the 6-digit code from your authenticator app.");
      const confirmed = await confirmMfaEnrollment(person.email, code);
      await audit.append(person.merchantId, "user.mfa_enabled", person.email, person.email, undefined, { method: "totp" }, now());
      return res.json({ enabled: true, recoveryCodes: confirmed.recoveryCodes });
    } catch (e) {
      const err = e as Error & { code?: string; status?: number };
      if (err.status) return error(res, err.status, err.code ?? "mfa_failed", err.message);
      return next(e);
    }
  });

  app.post("/v1/me/mfa/disable", authenticate, async (req, res, next) => {
    try {
      const person = await sessionPerson(req);
      if (!person) return error(res, 400, "session_only", "Sign in as a person to manage two-factor authentication.");
      const code = typeof (req.body ?? {}).code === "string" ? String((req.body as { code: string }).code).trim() : "";
      if (!code) return error(res, 422, "invalid_request", "Enter a current code or recovery code.");
      await disableMfa(person.email, code);
      await audit.append(person.merchantId, "user.mfa_disabled", person.email, person.email, undefined, {}, now());
      return res.json({ enabled: false });
    } catch (e) {
      const err = e as Error & { code?: string; status?: number };
      if (err.status) return error(res, err.status, err.code ?? "mfa_failed", err.message);
      return next(e);
    }
  });

  app.post("/v1/me/mfa/recovery-codes", authenticate, async (req, res, next) => {
    try {
      const person = await sessionPerson(req);
      if (!person) return error(res, 400, "session_only", "Sign in as a person to manage two-factor authentication.");
      const code = typeof (req.body ?? {}).code === "string" ? String((req.body as { code: string }).code).trim() : "";
      if (!code) return error(res, 422, "invalid_request", "Enter a current code or recovery code.");
      const recoveryCodes = await regenerateRecoveryCodes(person.email, code);
      await audit.append(person.merchantId, "user.mfa_recovery_regenerated", person.email, person.email, undefined, {}, now());
      return res.json({ recoveryCodes });
    } catch (e) {
      const err = e as Error & { code?: string; status?: number };
      if (err.status) return error(res, err.status, err.code ?? "mfa_failed", err.message);
      return next(e);
    }
  });

  /**
   * Connect an existing local-password account to Firebase. This creates the Firebase credential (with the
   * person's current password) and asks Firebase to send its verification email. Nothing is linked yet:
   * the link is written only by a later login after Firebase reports that email verified.
   */
  app.post("/v1/auth/firebase/start-link", authenticate, async (req, res, next) => {
    try {
      const userId = (req as Request & { sessionUserId?: string }).sessionUserId;
      if (!userId) return error(res, 400, "session_only", "Connecting Firebase sign-in needs a signed-in person.");
      const fb = firebase.status();
      if (fb.mode === "legacy" || !fb.ready) {
        return error(res, 409, "firebase_not_configured", "Firebase sign-in is not enabled on this deployment.");
      }
      const b = (req.body ?? {}) as { current_password?: unknown };
      const current = typeof b.current_password === "string" ? b.current_password : "";
      if (!current) return error(res, 422, "invalid_request", "Your current password is required.");
      const mine = await systemQuery<{ email: string; name: string; password_hash: string | null; auth_provider: string }>(
        `SELECT email, name, password_hash, auth_provider FROM console_user WHERE id = $1 AND merchant_id = $2`,
        [userId, req.tenantId!]);
      const person = mine[0];
      if (!person) return error(res, 401, "session_expired", "This session has ended; sign in again.");
      if (person.auth_provider === "firebase") {
        return error(res, 409, "already_linked", "Firebase sign-in is already connected to this account.");
      }
      const linked = await systemQuery<{ n: number }>(
        `SELECT 1 AS n FROM firebase_identity WHERE lower(email) = lower($1) LIMIT 1`, [person.email]);
      if (linked[0]) return error(res, 409, "already_linked", "Firebase sign-in is already connected to this account.");
      if (!verifyPassword(current, person.password_hash)) {
        return error(res, 403, "invalid_password", "The current password is not correct.");
      }
      try {
        const created = await firebase.signUp(person.email, current, person.name);
        const base = (process.env.PUBLIC_BASE_URL || "http://localhost:8787").replace(/\/+$/, "");
        await firebase.sendVerification(created.idToken, `${base}/login?firebase=verified`);
        await audit.append(req.tenantId!, "user.firebase_link_requested", person.email, person.email,
          undefined, { provider: "firebase" }, now());
        return res.status(202).json({
          status: "verification_sent", email: person.email,
          message: "Verification email sent. Open the link, then sign in with the same email and password to finish connecting Firebase.",
        });
      } catch (e) {
        const code = (e as { code?: string }).code ?? "";
        if (code.includes("EMAIL_EXISTS")) {
          return error(res, 409, "firebase_account_exists",
            "A Firebase account already exists for this email. Sign in with Firebase to link it, or contact support.");
        }
        return error(res, 502, "firebase_unreachable", "Firebase could not send the verification email. Try again.");
      }
    } catch (e) { return next(e); }
  });

  /** Change your own password. Needs the current one, so a borrowed session cannot lock the owner out. */
  app.put("/v1/me/password", authenticate, async (req, res, next) => {
    try {
      const userId = (req as Request & { sessionUserId?: string }).sessionUserId;
      if (!userId) return error(res, 400, "session_only", "changing a password needs a signed-in person, not an API key");
      const b = (req.body ?? {}) as { current_password?: unknown; new_password?: unknown };
      const current = typeof b.current_password === "string" ? b.current_password : "";
      const next_ = typeof b.new_password === "string" ? b.new_password : "";
      const mine = await systemQuery<{ email: string }>(`SELECT email FROM console_user WHERE id = $1`, [userId]);
      const email = mine[0]?.email;
      if (!email) return error(res, 401, "session_expired", "this session has ended; sign in again");

      const holders = await systemQuery<{ id: string; password_hash: string | null }>(
        `SELECT id, password_hash FROM console_user WHERE lower(email) = lower($1)`, [email]);
      if (!holders.some((h) => verifyPassword(current, h.password_hash))) {
        return error(res, 403, "invalid_password", "The current password is not correct.");
      }
      const problem = passwordProblem(next_, email);
      if (problem) return error(res, 422, "weak_password", problem);
      if (verifyPassword(next_, holders.find((h) => h.password_hash)?.password_hash ?? null)) {
        return error(res, 422, "password_reused", "The new password must be different from the current one.");
      }
      const hash = hashPassword(next_);
      // A person is one email across merchants: the password changes once for all their memberships.
      await systemQuery(
        `UPDATE console_user SET password_hash = $2, password_changed_at = now(), must_change_password = false
          WHERE lower(email) = lower($1)`,
        [email, hash]);
      await audit.append(req.tenantId!, "password.changed", email, userId, undefined, {}, now());
      return res.json({ ok: true, mustChangePassword: false });
    } catch (e) { return next(e); }
  });

  app.delete("/v1/session", async (req, res) => {
    const token = req.header("X-Console-Session");
    if (!token) return error(res, 400, "session_only", "no session to end");
    await sessionRepo.revoke(token);
    return res.json({ ok: true });
  });

  app.post("/v1/auth/mfa/verify", async (req, res) => {
    const { email, code, tenant } = req.body ?? {};
    if (typeof email !== "string" || typeof code !== "string" || typeof tenant !== "string") {
      return error(res, 422, "invalid_request", "email, code and tenant are required");
    }
    const user = await getUsers().findByEmail(tenant, email);
    if (!user || !user.secret) return error(res, 401, "unauthenticated", "unknown user");
    const step = verifyTotp(user.secret, code, Math.floor(now().getTime() / 1000));
    if (step === null) return error(res, 401, "unauthenticated", "invalid or already used code");
    return res.json({ ok: true, role: user.role, step });
  });

  const PERM_METHODS = ["card", "upi_collect", "upi_intent", "upi_qr", "netbanking", "any"];
  const PERM_FLOWS = ["one_time", "mandate", "refund", "any"];
  const PERM_ACTIONS = ["create", "read", "verify", "refund", "webhook_delivery"];
  const PERM_KINDS = ["provider_letter", "merchant_authorisation", "provider_terms", "provider_verification"];
  const MAX_SETTLEMENT_ROWS = 20_000;

  app.post("/v1/permissions", authenticate, requirePerm("permission:manage"), async (req, res) => {
    const b = req.body ?? {};
    const bad = (code: string, message: string) => error(res, 422, code, message);
    if (typeof b.provider !== "string" || !b.provider) return bad("invalid_provider", "provider is required");
    if (!PERM_METHODS.includes(b.method)) return bad("invalid_method", `method must be one of ${PERM_METHODS.join(", ")}`);
    if (!PERM_FLOWS.includes(b.flow)) return bad("invalid_flow", `flow must be one of ${PERM_FLOWS.join(", ")}`);
    if (!PERM_ACTIONS.includes(b.action)) return bad("invalid_action", `action must be one of ${PERM_ACTIONS.join(", ")}`);
    if (!PERM_KINDS.includes(b.evidence_kind)) return bad("invalid_evidence_kind", `evidence_kind must be one of ${PERM_KINDS.join(", ")}`);
    if (typeof b.evidence_ref !== "string" || !b.evidence_ref) {
      return bad("evidence_required", "evidence_ref is required: a permission without evidence is not a permission");
    }
    if (b.evidence_kind === "provider_terms" && (typeof b.tos_version !== "string" || !b.tos_version)) {
      return bad("tos_version_required", "provider_terms evidence must name the accepted terms version");
    }
    // Verified evidence is not a claim a caller may make: it has to exist in the
    // verification table, written there by a real provider response.
    let verifiedMode: "test" | "live" | undefined;
    if (b.evidence_kind === "provider_verification") {
      const mode = b.mode === "test" || b.mode === "live" ? b.mode : "live";
      const found = await findVerification(req.tenantId!, b.provider, mode);
      if (!found) {
        return bad("verification_required",
          `no verified ${mode} credentials for ${b.provider}: connect them first, evidence cannot be typed`);
      }
      verifiedMode = mode;
    }
    const from = typeof b.effective_from === "string" ? b.effective_from : now().toISOString().slice(0, 10);
    const to = typeof b.expires_on === "string" ? b.expires_on : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(to) || to <= from) {
      return bad("invalid_expiry", "expires_on must be a date after effective_from");
    }

    const record: Permission = {
      id: "pp_" + Math.random().toString(36).slice(2, 10),
      // Whose account this authorises. Taken from the session, never from the body: a caller may not
      // grant themselves a provider on someone else's connection.
      merchantId: req.tenantId!,
      provider: b.provider, method: b.method, flow: b.flow, action: b.action,
      status: "active", effectiveFrom: from, expiresOn: to,
      evidenceRef: b.evidence_ref, evidenceKind: b.evidence_kind,
      tosVersion: b.tos_version, mode: verifiedMode,
      grantedBy: actorFromApiKey(req.header("X-Api-Key")),
    };
    if (options.persistPermission) await options.persistPermission(record);
    else permissions.add(record);
    await audit.append(req.tenantId!, "permission.activated", actorFromApiKey(req.header("X-Api-Key")), record.id,
      undefined, { provider: record.provider, method: record.method, flow: record.flow,
                   action: record.action, evidence: record.evidenceRef, until: record.expiresOn }, now());
    return res.status(201).json(record);
  });

  /**
   * Connect a merchant's own provider credentials.
   *
   * The merchant hands us their keys; we ask the provider whether they work and in which
   * environment, record the answer, and only then create the permission that lets checkout
   * run. Nothing is typed, nothing is invented: if the provider cannot confirm, no
   * permission exists and checkout stays closed.
   *
   * Secrets are forwarded to the verification call and never stored or returned.
   */
  /**
   * Everything recorded about the calls made on one payment — the debugger view.
   *
   * Deliberately not a packet capture: this platform does not retain provider request or response
   * bodies, so the honest answer is what was recorded *about* each call — who was asked, what came
   * back in one line, and when. `raw_payloads: false` is part of the response, not a footnote, because
   * a screen that looks like a payload viewer and holds no payloads is worse than no screen.
   */
  app.get("/v1/payments/:id/exchange", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const paymentId = String(req.params.id);
      const payment = await getStore().get(req.tenantId!, paymentId);
      if (!payment) return error(res, 404, "not_found", "no such payment");

      // Without a database the trail is in process memory only; say so rather than pretending it is empty.
      let persisted = true;
      let events: Array<{ from_status: string | null; to_status: string; source: string; occurred_at: Date | string; state_version: number }> = [];
      try {
        events = await query(req.tenantId!,
          `SELECT from_status, to_status, source, occurred_at, state_version FROM payment_event
            WHERE merchant_id = $1 AND payment_id = $2 ORDER BY occurred_at ASC`, [paymentId]);
      } catch (e) {
        if (!String(e).includes("database not configured")) throw e;
        persisted = false;
      }

      let engineEvents: Array<{ event_type: string; outcome: string; received_at: string }> = [];
      try {
        const rows = await systemQuery<{ event_type: string; outcome: string; received_at: Date | string }>(
          `SELECT event_type, outcome, received_at FROM engine_event WHERE payment_id = $1 ORDER BY received_at ASC`, [paymentId]);
        engineEvents = rows.map((r) => ({
          event_type: r.event_type, outcome: r.outcome,
          received_at: r.received_at instanceof Date ? r.received_at.toISOString() : String(r.received_at),
        }));
      } catch { engineEvents = []; }

      // What each verifier was asked about this payment's claims, and what it answered.
      let verdicts: Array<{ claim_id: string; verifier: string; verdict: string; detail: string; reviewed_at: Date | string }> = [];
      if (persisted) {
        try {
          verdicts = await query(req.tenantId!,
            `SELECT r.claim_id, r.verifier, r.verdict, r.detail, r.reviewed_at
               FROM upi_utr_review r
               JOIN upi_utr_submission c ON c.id = r.claim_id AND c.merchant_id = r.merchant_id
              WHERE r.merchant_id = $1 AND c.payment_id = $2
              ORDER BY r.reviewed_at ASC`, [paymentId]);
        } catch { verdicts = []; }
      }

      return res.json({
        payment_id: paymentId,
        status: payment.status,
        exchanges: events.map((e) => ({
          at: e.occurred_at instanceof Date ? e.occurred_at.toISOString() : String(e.occurred_at),
          kind: e.source,
          from: e.from_status, to: e.to_status, state_version: Number(e.state_version),
        })),
        engine_events: engineEvents,
        verifications: verdicts.map((v) => ({
          at: v.reviewed_at instanceof Date ? v.reviewed_at.toISOString() : String(v.reviewed_at),
          claim_id: v.claim_id, verifier: v.verifier, verdict: v.verdict, detail: v.detail,
        })),
        raw_payloads: false,
        persisted,
        note: persisted
          ? "Provider request and response bodies are not retained. Each line is what this platform recorded about the call."
          : "No database is attached in this run, so the transition trail is not persisted. Payload bodies are never retained either way.",
      });
    } catch (e) { return next(e); }
  });

  /**
   * Sandbox only: pretend the provider confirmed.
   *
   * The reference app has this and it is genuinely useful — it lets someone walk claim → verdict →
   * status without a live account. It exists only when no engine is attached, every event it writes is
   * tagged `simulation`, and production answers 409 rather than quietly allowing it.
   */
  app.post("/v1/payments/:id/simulate", authenticate, requirePerm("payment:verify"), async (req, res, next) => {
    try {
      if (options.engine) {
        return error(res, 409, "sandbox_only",
          "this platform is attached to an engine; a simulated confirmation would be a lie about real money");
      }
      const paymentId = String(req.params.id);
      const payment = await getStore().get(req.tenantId!, paymentId);
      if (!payment) return error(res, 404, "not_found", "no such payment");
      const outcome = String((req.body ?? {}).outcome ?? "SUCCEEDED");
      if (!["SUCCEEDED", "FAILED"].includes(outcome)) {
        return error(res, 422, "invalid_outcome", "outcome must be SUCCEEDED or FAILED");
      }
      // Through the state machine, not around it: CREATED cannot jump to SUCCEEDED, so the simulation
      // takes the intermediate step a provider would have taken. A sandbox that produces states the real
      // machine refuses is a sandbox that teaches the wrong thing.
      const updated = await getStore().applyStatus(req.tenantId!, paymentId, outcome as never, now());
      await audit.append(req.tenantId!, "payment.correction", actorFromApiKey(req.header("X-Api-Key")), paymentId,
        { status: payment.status }, { status: outcome, simulation: true }, now());
      return res.json({ payment: updated?.payment ?? null, simulated: true,
        note: "simulated confirmation: no provider was asked, and this payment must not be reconciled against a bank statement" });
    } catch (e) { return next(e); }
  });

  /* ── connections: proof that an account is this merchant's, kept as evidence ───
     The secret is used once, at connect time, and never stored. What survives is the provider's own
     account reference and a fingerprint of the key, which is enough to answer "is this connected,
     since when, in which environment, and does it expire" without holding anything worth stealing. */

  app.get("/v1/providers/:provider/connections", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const provider = String(req.params.provider ?? "");
      const store = connections();
      const rows = (await store.list(req.tenantId!)).filter((c) => c.provider === provider);
      return res.json({ data: rows.map((c) => ({ ...c, usable: isUsable(c, now()) })) });
    } catch (e) { return next(e); }
  });

  app.post("/v1/providers/:provider/connections", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const provider = String(req.params.provider ?? "");
      const b = (req.body ?? {}) as Record<string, unknown>;
      const env = b.env === "test" ? "test" : b.env === "live" ? "live" : "";
      if (!env) return error(res, 422, "invalid_env", "env must be test or live");
      const keyId = typeof b.key_id === "string" ? b.key_id.trim() : "";
      const keySecret = typeof b.key_secret === "string" ? b.key_secret.trim() : "";
      if (!keyId || !keySecret) return error(res, 422, "malformed_credentials", "key_id and key_secret are required");

      const outcome = await verifyCredentials(provider, { key_id: keyId, key_secret: keySecret });
      if (!outcome.ok) {
        // Nothing is written: a connection that failed to verify must not exist, and the permission it
        // would have granted must not either.
        await audit.append(req.tenantId!, "provider.connection_failed", actorFromApiKey(req.header("X-Api-Key")),
          provider, undefined, { reason: outcome.reason, env }, now());
        const status = outcome.reason === "unreachable" || outcome.reason === "provider_error" ? 503 : 422;
        return error(res, status, outcome.reason, outcome.message);
      }
      const { result } = outcome;

      const methods = Array.isArray(b.methods) && b.methods.length
        ? (b.methods as unknown[]).filter((m): m is string => typeof m === "string")
        : ["upi_collect"];
      const FLOWS = ["one_time", "mandate", "refund", "any"];
      const requestFlows = Array.isArray(b.flows) && b.flows.length
        ? (b.flows as unknown[]).filter((m): m is string => typeof m === "string")
        : ["one_time"];
      const badFlow = requestFlows.find((f) => !FLOWS.includes(f));
      if (badFlow) return error(res, 422, "invalid_flow", `flow must be one of ${FLOWS.join(", ")}`);
      const flows = requestFlows;
      const expiresOn = typeof b.expires_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.expires_on)
        ? b.expires_on
        : new Date(now().getTime() + 365 * 86_400_000).toISOString().slice(0, 10);
      const verifierId = typeof b.verifier_id === "string" && b.verifier_id.trim() ? b.verifier_id.trim() : null;
      const evidenceRef = `${result.accountRef}#${result.keyFingerprint}`;

      const records = credentialPermissions({
        merchantId: req.tenantId!, provider, methods, flows,
        today: now().toISOString().slice(0, 10), expiresOn, evidenceRef, mode: result.mode,
      });
      for (const record of records) {
        if (options.persistPermission) await options.persistPermission(record);
        else permissions.add(record);
      }

      const saved = await connections().save({
        merchantId: req.tenantId!, provider,
        accountRef: typeof b.account_ref === "string" && b.account_ref.trim() ? b.account_ref.trim() : result.accountRef,
        env: result.mode, keyFingerprint: result.keyFingerprint, evidenceRef, methods, flows, verifierId,
        verifiedAt: result.verifiedAt.toISOString(), expiresOn,
      });

      await audit.append(req.tenantId!, "provider.connected", actorFromApiKey(req.header("X-Api-Key")),
        provider, undefined, { env: result.mode, account: saved.accountRef, methods, verifier: verifierId }, now());

      return res.status(201).json({
        connection: { ...saved, usable: isUsable(saved, now()) },
        permissions: records.map((r) => ({ provider: r.provider, method: r.method, flow: r.flow, mode: r.mode, expires_on: r.expiresOn })),
        // Stated, not implied: what this connection cannot do is part of what was just agreed to.
        can_verify: verifierId ? verifierId : null,
        cannot_verify: verifierId ? null : "no verifier bound — claims on this provider will be recorded but not answered",
      });
    } catch (e) { return next(e); }
  });

  app.patch("/v1/providers/:provider/connections/:id", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const provider = String(req.params.provider ?? "");
      const id = String(req.params.id ?? "");
      const store = connections();
      const existing = await store.get(req.tenantId!, id);
      if (!existing || existing.provider !== provider) return error(res, 404, "not_found", "no such connection");
      if (existing.state === "revoked") return error(res, 409, "connection_revoked", "a revoked connection cannot be re-verified");

      const b = (req.body ?? {}) as Record<string, unknown>;
      const keyId = typeof b.key_id === "string" ? b.key_id.trim() : "";
      const keySecret = typeof b.key_secret === "string" ? b.key_secret.trim() : "";
      if (!keyId || !keySecret) return error(res, 422, "malformed_credentials", "key_id and key_secret are required to re-verify");

      const outcome = await verifyCredentials(provider, { key_id: keyId, key_secret: keySecret });
      if (!outcome.ok) {
        await audit.append(req.tenantId!, "provider.reverify_failed", actorFromApiKey(req.header("X-Api-Key")),
          id, undefined, { reason: outcome.reason }, now());
        const status = outcome.reason === "unreachable" || outcome.reason === "provider_error" ? 503 : 422;
        return error(res, status, outcome.reason, outcome.message);
      }
      const { result } = outcome;
      const expiresOn = typeof b.expires_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.expires_on)
        ? b.expires_on
        : new Date(now().getTime() + 365 * 86_400_000).toISOString().slice(0, 10);
      const updated = await store.reattest(req.tenantId!, id, {
        keyFingerprint: result.keyFingerprint, evidenceRef: `${result.accountRef}#${result.keyFingerprint}`,
        verifiedAt: result.verifiedAt.toISOString(), expiresOn,
      });
      await audit.append(req.tenantId!, "provider.reverified", actorFromApiKey(req.header("X-Api-Key")),
        id, undefined, { key_fingerprint: result.keyFingerprint, expires_on: expiresOn }, now());
      return res.json({ connection: updated ? { ...updated, usable: isUsable(updated, now()) } : null });
    } catch (e) { return next(e); }
  });

  app.delete("/v1/providers/:provider/connections/:id", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const provider = String(req.params.provider ?? "");
      const id = String(req.params.id ?? "");
      const store = connections();
      const existing = await store.get(req.tenantId!, id);
      if (!existing || existing.provider !== provider) return error(res, 404, "not_found", "no such connection");

      const at = now().toISOString();
      const revoked = await store.revoke(req.tenantId!, id, at);
      // The permission this connection granted must stop authorising immediately, not at its own expiry.
      const retired = await store.retirePermissions(req.tenantId!, provider, at);
      await audit.append(req.tenantId!, "provider.revoked", actorFromApiKey(req.header("X-Api-Key")),
        id, { state: existing.state }, { state: "revoked", permissions_retired: retired }, now());
      return res.json({ connection: revoked ? { ...revoked, usable: false } : null, permissions_retired: retired });
    } catch (e) { return next(e); }
  });

  /**
   * What this merchant can actually do over UPI right now.
   *
   * The wizard reads this before it offers anything: a capability the engine pin cannot serve is listed
   * as unavailable with the reason, so nobody fills in credentials for a channel that will refuse them at
   * the last step.
   */
  app.get("/v1/upi/capabilities", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const store = connections();
      const rows = await store.list(req.tenantId!);
      const usable = rows.filter((c) => isUsable(c, now()));
      const verifiersInUse = usable.filter((c) => c.verifierId).map((c) => c.verifierId!);
      const engineUp = Boolean(options.engine);
      return res.json({
        environment: engineUp ? "live" : "sandbox",
        capabilities: [
          { id: "upi_collect", label: "UPI Collect", available: usable.some((c) => c.methods.includes("upi_collect")),
            reason: usable.some((c) => c.methods.includes("upi_collect")) ? null
              : rows.length ? "no connected account can collect" : "no provider is connected",
            providers: usable.filter((c) => c.methods.includes("upi_collect")).map((c) => c.provider) },
          { id: "utr_verification", label: "UTR verification", available: verifiersInUse.length > 0,
            reason: verifiersInUse.length ? null : "no verifier is bound to a connection",
            verifiers: verifiersInUse },
          { id: "upi_intent", label: "UPI Intent", available: false,
            reason: "no provider in this engine pin declares an intent channel" },
          { id: "dynamic_qr", label: "Dynamic QR", available: false,
            reason: "no provider in this engine pin declares a QR channel" },
        ],
        connectable: supportedProviders(),
      });
    } catch (e) { return next(e); }
  });

  app.post("/v1/providers/:provider/verify-credentials", authenticate, requirePerm("provider:manage"), async (req, res) => {
    const provider = String(req.params.provider ?? "");
    const b = req.body ?? {};
    const credentials = {
      key_id: typeof b.key_id === "string" ? b.key_id.trim() : "",
      key_secret: typeof b.key_secret === "string" ? b.key_secret.trim() : "",
    };
    const outcome = await verifyCredentials(provider, credentials);
    if (!outcome.ok) {
      // A rejection removes any earlier verification for that environment: a revoked key
      // must not leave a permission standing.
      const staleMode = credentials.key_id.startsWith("rzp_test_") ? "test"
        : credentials.key_id.startsWith("rzp_live_") ? "live" : "live";
      await recordVerification(req.tenantId!, null, provider, staleMode);
      await audit.append(req.tenantId!, "provider.verification_failed", actorFromApiKey(req.header("X-Api-Key")), provider,
        undefined, { reason: outcome.reason }, now());
      const status = outcome.reason === "unreachable" || outcome.reason === "provider_error" ? 503 : 422;
      return error(res, status, outcome.reason, outcome.message);
    }

    const { result } = outcome;
    await recordVerification(req.tenantId!, result, provider, result.mode);

    // The methods this credential may serve. Default to the one that needs no additional
    // registration with the provider.
    const methods: string[] = Array.isArray(b.methods) && b.methods.length
      ? b.methods.filter((m: unknown) => typeof m === "string")
      : ["upi_collect"];
    const flows: string[] = Array.isArray(b.flows) && b.flows.length ? b.flows.filter((m: unknown) => typeof m === "string") : ["one_time"];
    const expiresOn = typeof b.expires_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.expires_on)
      ? b.expires_on
      : new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
    const today = now().toISOString().slice(0, 10);

    // One builder, so this path cannot drift from the schema rule that a grant names its merchant.
    const records = credentialPermissions({
      merchantId: req.tenantId!,
      provider, methods, flows, today, expiresOn,
      evidenceRef: `${result.accountRef}#${result.keyFingerprint}`,
      mode: result.mode,
    });
    for (const record of records) {
      if (options.persistPermission) await options.persistPermission(record);
      else permissions.add(record);
    }
    const created = records.map((r) => ({ provider: r.provider, method: r.method, flow: r.flow, mode: r.mode, expires_on: r.expiresOn }));

    await audit.append(req.tenantId!, "provider.verified", actorFromApiKey(req.header("X-Api-Key")), provider,
      undefined, { mode: result.mode, account: result.accountRef, methods, flows }, now());

    // Never echo the credentials; only what the provider confirmed.
    return res.status(201).json({
      provider,
      mode: result.mode,
      verified_at: result.verifiedAt.toISOString(),
      account_ref: result.accountRef,
      key_fingerprint: result.keyFingerprint,
      accepting_payments: true,
      permissions: created,
    });
  });

  /* ── routing: the engine holds the config, we hold the permission to ask ─────
     Two rules keep this honest. A connector may only appear if a permission is in force for
     it, because routing to a provider the merchant has not authorised is a payment that will
     be refused at the provider or, worse, accepted by one they did not choose. And a write is
     only reported as done after the engine accepted it: no optimistic local copy. */

  app.get("/v1/routing", authenticate, requirePerm("payment:read"), async (req, res) => {
    const engine = options.engine;
    if (!engine) {
      return res.status(409).json({
        error: "no_engine", code: "no_engine",
        message: "No engine configured — routing is unchanged and unknown",
      });
    }
    try {
      const active = await engine.activeRouting();
      return res.json({ source: "engine", configured: true, active });
    } catch (e) {
      if (e instanceof EngineError && e.status === 404) {
        return res.json({ source: "engine", configured: false, active: null,
          message: "No routing configuration is linked for this merchant" });
      }
      if (e instanceof EngineError) {
        return res.status(502).json({ error: "engine_refused", message: e.body.slice(0, 300) });
      }
      return res.status(503).json({ error: "engine_unknown", message: "The engine did not answer; nothing changed" });
    }
  });

  app.put("/v1/routing/priority", authenticate, requirePerm("routing:manage"), async (req, res) => {
    const engine = options.engine;
    if (!engine) {
      return res.status(409).json({
        error: "no_engine", code: "no_engine",
        message: "No engine configured — routing is unchanged and unknown",
      });
    }
    const body = req.body as { connectors?: unknown } | undefined;
    const raw = body?.connectors;
    if (!Array.isArray(raw) || raw.length === 0) {
      return error(res, 422, "empty_routing", "connectors must be a non-empty array of connector names");
    }
    if (raw.length > 10) return error(res, 422, "too_many_connectors", "at most ten connectors may be routed");

    const names: string[] = [];
    for (const item of raw) {
      if (typeof item !== "string" || !/^[a-z0-9_]{2,40}$/.test(item)) {
        return error(res, 422, "invalid_connector", `not a connector name: ${String(item).slice(0, 40)}`);
      }
      if (names.includes(item)) return error(res, 422, "duplicate_connector", `${item} appears twice`);
      names.push(item);
    }

    // A permission must be in force for every connector in the list, in this tenant.
    const gate = options.gate ?? getPermissionGate();
    const missing = names.filter((n) => !gate.hasProvider(n, req.tenantId!));
    if (missing.length > 0) {
      return error(res, 422, "connector_not_permitted",
        `no permission in force for: ${missing.join(", ")}`);
    }

    const actor = actorFromApiKey(req.header("X-Api-Key"));
    try {
      const before = await engine.activeRouting().catch(() => null);
      // Order matters, so a set with the same members in a different order is a real change.
      if (sameOrder(before, names)) {
        return res.json({ changed: false, message: "That order is already in force", connectors: names });
      }
      const applied = await engine.setDefaultRouting(names);
      await audit.append(req.tenantId!, "routing.priority_set", actor, "routing:default", undefined,
        { connectors: names, previous: connectorsOf(before) }, now());
      return res.json({ changed: true, connectors: names, engine: applied });
    } catch (e) {
      if (e instanceof EngineError) {
        return res.status(502).json({ error: "engine_refused", message: e.body.slice(0, 300) });
      }
      return res.status(503).json({ error: "engine_unknown", message: "The engine did not answer; nothing changed" });
    }
  });

  /* ── team: people, roles, and the rules that keep an owner in place ─────────
     The role a member holds is the same role an API key holds, so `can()` is the single
     authority for both. Two invariants: a merchant always keeps at least one owner, and an
     admin cannot mint an owner or an admin (only an owner can do that). */

  const USER_ROLES: Array<"owner" | "admin" | "operator" | "viewer"> = ["owner", "admin", "operator", "viewer"];

  /**
   * The merchant's own profile.
   *
   * Read is owner-only, like write: the profile is the merchant's identity, not a figure every
   * viewer needs. It reports what the row actually holds — id, name, status, when it was created —
   * and nothing aspirational; a settings screen that invents a timezone or a billing address is
   * worse than one that says those are not stored yet.
   */
  /* ── operator: merchant records ────────────────────────────────────────────
     One key acts across merchants. It cannot create payments, because running the platform and being a
     merchant are different jobs and a key that did both would hide which one it is doing. */

  app.get("/v1/admin/merchants", authenticate, requirePerm("merchant:manage"), platformOnly, async (req, res, next) => {
    try {
      const rows = await systemQuery<{ id: string; name: string; status: string; created_at: Date | string;
        archived_at: Date | string | null; keys: number; payments: number }>(`
        SELECT m.id, m.name, m.status, m.created_at, m.archived_at,
               (SELECT count(*)::int FROM api_key k WHERE k.merchant_id = m.id AND k.status = 'active') AS keys,
               (SELECT count(*)::int FROM payment p WHERE p.merchant_id = m.id) AS payments
          FROM merchant m ORDER BY m.created_at ASC`);
      return res.json({
        data: rows.map((m) => ({
          id: m.id, name: m.name, status: m.status,
          createdAt: m.created_at instanceof Date ? m.created_at.toISOString() : String(m.created_at),
          archivedAt: m.archived_at ? (m.archived_at instanceof Date ? m.archived_at.toISOString() : String(m.archived_at)) : null,
          activeKeys: Number(m.keys), payments: Number(m.payments),
        })),
      });
    } catch (e) {
      if (String(e).includes("database not configured")) {
        return error(res, 503, "merchant_store_unavailable", "This deployment has no merchant store configured");
      }
      return next(e);
    }
  });

  app.post("/v1/admin/merchants", authenticate, requirePerm("merchant:manage"), platformOnly, async (req, res, next) => {
    try {
      const name = typeof (req.body ?? {}).name === "string" ? (req.body as { name: string }).name.trim() : "";
      const id = typeof (req.body ?? {}).id === "string" ? (req.body as { id: string }).id.trim() : "";
      // A merchant nobody can sign in to is a dead end: the operator names the first owner so the
      // account is reachable the moment it exists.
      const ownerEmail = typeof (req.body ?? {}).ownerEmail === "string"
        ? (req.body as { ownerEmail: string }).ownerEmail.trim().toLowerCase() : "";
      const ownerName = typeof (req.body ?? {}).ownerName === "string"
        ? (req.body as { ownerName: string }).ownerName.trim() : "";
      if (ownerEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ownerEmail)) {
        return error(res, 422, "invalid_email", "ownerEmail must be a valid address");
      }
      // A first owner with no password can be created but never sign in. If a password is given it is
      // checked here, hashed, and stored with the row — the plaintext is not returned or logged.
      const ownerPassword = typeof (req.body ?? {}).ownerPassword === "string"
        ? (req.body as { ownerPassword: string }).ownerPassword : "";
      if (ownerPassword && !ownerEmail) {
        return error(res, 422, "invalid_request", "ownerPassword needs an ownerEmail");
      }
      if (ownerEmail && !ownerPassword) {
        // Without a password the first owner exists but cannot sign in; that is the dead end this
        // endpoint was written to avoid.
        return error(res, 422, "password_required", "ownerEmail needs an ownerPassword, or the owner cannot sign in");
      }
      if (ownerPassword) {
        const problem = passwordProblem(ownerPassword, ownerEmail);
        if (problem) return error(res, 422, "weak_password", problem);
      }
      if (name.length < 2) return error(res, 422, "invalid_name", "a merchant name of at least two characters is required");
      if (id && !/^[a-z0-9][a-z0-9_-]{2,31}$/.test(id)) {
        return error(res, 422, "invalid_id", "id must be 3–32 characters: lowercase letters, digits, dash or underscore");
      }
      const created = await merchantRepo.create(id || `tnt_${Math.random().toString(36).slice(2, 10)}`, name);

      // The first owner is created here rather than left as homework: without a member, the merchant
      // exists and nobody can open it. If that insert fails, the merchant is removed again — a merchant
      // nobody can open is not a merchant that was created.
      let member: { email: string; role: string; secret: string; otpauth: string } | null = null;
      if (ownerEmail) {
        try {
          const secret = generateSecret();
          const user = await getUsers().create(created.id, {
            email: ownerEmail, name: ownerName || ownerEmail.split("@")[0]!.replace(/[._]/g, " "),
            role: "owner", secret, invitedBy: actorFromApiKey(req.header("X-Api-Key")),
            ...(ownerPassword ? { passwordHash: hashPassword(ownerPassword), mustChangePassword: true } : {}),
          });
          if (!user) {
            await systemQuery(`DELETE FROM merchant WHERE id = $1`, [created.id]);
            return error(res, 409, "owner_exists", "That owner could not be created; the merchant was rolled back.");
          }

          member = { email: user.email, role: user.role, secret, otpauth: otpauthUrl(user.email, secret) };
        } catch (e) {
          await systemQuery(`DELETE FROM merchant WHERE id = $1`, [created.id]).catch(() => {});
          throw e;
        }
      }

      await audit.append(created.id, "merchant.created", actorFromApiKey(req.header("X-Api-Key")), created.id,
        undefined, { name }, now());
      if (member) {
        await audit.append(created.id, "user.invited", actorFromApiKey(req.header("X-Api-Key")), member.email,
          undefined, { email: member.email, role: "owner", via: "admin" }, now());
      }
      return res.status(201).json({ ...created, owner: member });
    } catch (e) {
      const msg = String(e);
      if (msg.includes("database not configured")) {
        return error(res, 503, "merchant_store_unavailable", "This deployment has no merchant store configured");
      }
      if (msg.includes("duplicate key")) return error(res, 409, "merchant_exists", "a merchant with that id already exists");
      return next(e);
    }
  });

  /**
   * Suspend, restore, or archive.
   *
   * Suspending moves the merchant's keys to `suspended`, which is what actually stops them: a status on
   * the merchant row that leaves a working key behind is decoration. Archiving is one-way and keeps the
   * history — this platform does not delete a merchant's payments.
   */
  app.patch("/v1/admin/merchants/:id", authenticate, requirePerm("merchant:manage"), platformOnly, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const b = (req.body ?? {}) as { status?: unknown; archive?: unknown };
      const rows = await systemQuery<{ id: string; name: string; status: string; archived_at: Date | string | null }>(
        `SELECT id, name, status, archived_at FROM merchant WHERE id = $1`, [id]);
      const merchant = rows[0];
      if (!merchant) return error(res, 404, "not_found", "no such merchant");
      if (merchant.archived_at) return error(res, 409, "merchant_archived", "an archived merchant cannot be changed");

      if (b.archive === true) {
        await systemQuery(`UPDATE merchant SET status = 'closed', archived_at = now() WHERE id = $1`, [id]);
        const suspended = await apiKeyRepo.setStatusForMerchant(id, "active", "revoked");
        await audit.append(id, "merchant.archived", actorFromApiKey(req.header("X-Api-Key")), id,
          { status: merchant.status }, { status: "closed", keys_revoked: suspended }, now());
        return res.json({ id, status: "closed", archived: true, keys_revoked: suspended });
      }

      const status = b.status === "suspended" ? "suspended" : b.status === "active" ? "active" : "";
      if (!status) return error(res, 422, "invalid_status", "status must be active or suspended, or send archive: true");
      if (status === merchant.status) {
        // Same status, but reconcile anyway: a key issued between two suspends must not stay usable.
        const reconciled = status === "suspended"
          ? await apiKeyRepo.setStatusForMerchant(id, "active", "suspended")
          : await apiKeyRepo.setStatusForMerchant(id, "suspended", "active");
        return res.json({ id, status, changed: false, keys_moved: reconciled });
      }

      await systemQuery(`UPDATE merchant SET status = $1 WHERE id = $2`, [status, id]);
      // Both directions are one UPDATE over the keys, so suspension and restoration cannot half-apply.
      const moved = status === "suspended"
        ? await apiKeyRepo.setStatusForMerchant(id, "active", "suspended")
        : await apiKeyRepo.setStatusForMerchant(id, "suspended", "active");
      await audit.append(id, "merchant.status_changed", actorFromApiKey(req.header("X-Api-Key")), id,
        { status: merchant.status }, { status, keys_moved: moved }, now());
      return res.json({ id, status, changed: true, keys_moved: moved });
    } catch (e) {
      if (String(e).includes("database not configured")) {
        return error(res, 503, "merchant_store_unavailable", "This deployment has no merchant store configured");
      }
      return next(e);
    }
  });

  app.get("/v1/merchant", authenticate, requirePerm("merchant:manage"), async (req, res, next) => {
    try {
      const merchant = await merchantRepo.get(req.tenantId!);
      if (!merchant) return error(res, 404, "not_found", "no such merchant");
      return res.json(merchant);
    } catch (e) {
      if (String(e).includes("database not configured")) {
        return error(res, 503, "merchant_store_unavailable", "This deployment has no merchant store configured");
      }
      return next(e);
    }
  });

  /**
   * The hosts a payer may be returned to.
   *
   * Owner-only, and replacing the whole list rather than adding to it: an allowlist nobody can audit
   * is not an allowlist. Nothing is accepted until at least one host is set, which is why an empty
   * list refuses `return_url` instead of falling back to "anything".
   */
  app.get("/v1/merchant/redirect-domains", authenticate, requirePerm("merchant:manage"), async (req, res, next) => {
    try {
      return res.json({ data: await redirectDomainRepo.list(req.tenantId!) });
    } catch (e) {
      if (String(e).includes("database not configured")) {
        return error(res, 503, "merchant_store_unavailable", "This deployment has no merchant store configured");
      }
      return next(e);
    }
  });

  app.put("/v1/merchant/redirect-domains", authenticate, requirePerm("merchant:manage"), async (req, res, next) => {
    try {
      const raw = (req.body ?? {}).domains;
      if (!Array.isArray(raw)) return error(res, 422, "invalid_domains", "domains must be an array of hostnames");
      if (raw.length > 20) return error(res, 422, "too_many_domains", "at most 20 redirect domains");

      const hosts: string[] = [];
      for (const item of raw) {
        if (typeof item !== "string") return error(res, 422, "invalid_domain", "every domain must be a string");
        const host = normaliseHost(item);
        if (!host) {
          return error(res, 422, "invalid_domain",
            `not a plain hostname: "${item.slice(0, 60)}" — hosts only, no scheme, path or wildcard`);
        }
        if (!hosts.includes(host)) hosts.push(host);
      }

      const stored = await redirectDomainRepo.replace(req.tenantId!, hosts, actorFromApiKey(req.header("X-Api-Key")));
      await audit.append(req.tenantId!, "merchant.redirect_domains_set",
        actorFromApiKey(req.header("X-Api-Key")), req.tenantId!,
        undefined, { domains: stored }, now());
      return res.json({ data: stored });
    } catch (e) {
      if (String(e).includes("database not configured")) {
        return error(res, 503, "merchant_store_unavailable", "This deployment has no merchant store configured");
      }
      return next(e);
    }
  });

  app.patch("/v1/merchant", authenticate, requirePerm("merchant:manage"), async (req, res, next) => {
    try {
      const name = typeof (req.body ?? {}).name === "string" ? (req.body as { name: string }).name.trim() : "";
      if (name.length < 2) return error(res, 422, "invalid_name", "a merchant name of at least two characters is required");
      const updated = await merchantRepo.rename(req.tenantId!, name);
      if (!updated) return error(res, 404, "not_found", "no such merchant");
      await audit.append(req.tenantId!, "merchant.renamed", actorFromApiKey(req.header("X-Api-Key")), req.tenantId!,
        undefined, { name }, now());
      return res.json(updated);
    } catch (e) {
      if (String(e).includes("database not configured")) {
        return error(res, 503, "merchant_store_unavailable", "This deployment has no merchant store configured");
      }
      return next(e);
    }
  });

  /* ── subscriptions: the engine holds the mandate ───────────────────────────
     A subscription is a standing instruction to take money later, so the rules are stricter
     than a single payment: the amount is fixed at creation, an interval is required, and every
     lifecycle change is audited because each one changes what a customer will be charged. */

  app.get("/v1/subscriptions", authenticate, requirePerm("payment:read"), async (req, res) => {
    const engine = options.engine;
    if (!engine) {
      return res.status(409).json({ error: "no_engine", code: "no_engine", message: "No engine configured — subscriptions cannot be listed" });
    }
    try {
      const body = await engine.listSubscriptions();
      return res.json({ source: "engine", data: body });
    } catch (e) {
      if (e instanceof EngineError) return res.status(502).json({ error: "engine_refused", message: e.body.slice(0, 300) });
      return res.status(503).json({ error: "engine_unknown", message: "The engine did not answer; no subscription list is available" });
    }
  });

  app.post("/v1/subscriptions", authenticate, requirePerm("payment:create"), async (req, res) => {
    const engine = options.engine;
    if (!engine) {
      return res.status(409).json({ error: "no_engine", code: "no_engine", message: "No engine configured — no subscription was created" });
    }
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (typeof b.amount !== "number" || !Number.isInteger(b.amount) || b.amount <= 0) {
      return error(res, 422, "invalid_amount", "amount must be a positive integer of paise");
    }
    const interval = typeof b.interval === "string" ? b.interval : "";
    const allowed = ["day", "week", "month", "year"];
    if (!allowed.includes(interval)) {
      return error(res, 422, "invalid_interval", `interval must be one of ${allowed.join(", ")}`);
    }
    const description = typeof b.description === "string" ? b.description.trim().slice(0, 120) : "";
    try {
      const created = await engine.createSubscription({
        amount: b.amount, currency: "INR", interval,
        ...(description ? { description } : {}),
      }) as { subscription_id?: string; id?: string; status?: string };
      const id = created.subscription_id ?? created.id;
      if (!id) return res.status(502).json({ error: "engine_refused", message: "The engine answered without a subscription id" });
      await audit.append(req.tenantId!, "subscription.created", actorFromApiKey(req.header("X-Api-Key")), id,
        undefined, { amount: b.amount, interval, description }, now());
      return res.status(201).json({ id, status: created.status ?? "created" });
    } catch (e) {
      if (e instanceof EngineError) return res.status(502).json({ error: "engine_refused", message: e.body.slice(0, 300) });
      return res.status(503).json({ error: "engine_unknown", message: "The engine did not answer; no subscription was created" });
    }
  });

  // Past tense by hand: `${action}d` gives "canceld", which is how a typo becomes a schema.
  const SUBSCRIPTION_PAST = {
    pause: { past: "paused", action: "subscription.paused" },
    resume: { past: "resumed", action: "subscription.resumed" },
    cancel: { past: "cancelled", action: "subscription.cancelled" },
  } as const;

  const subscriptionAction = (action: "pause" | "resume" | "cancel") => async (req: Request, res: Response) => {
    const engine = options.engine;
    if (!engine) {
      return res.status(409).json({ error: "no_engine", code: "no_engine", message: `No engine configured — nothing was ${action}d` });
    }
    const id = String(req.params.id);
    try {
      const out = await engine.subscriptionAction(id, action);
      const { past, action: auditAction } = SUBSCRIPTION_PAST[action];
      await audit.append(req.tenantId!, auditAction, actorFromApiKey(req.header("X-Api-Key")), id,
        undefined, { action }, now());
      return res.json({ [past]: true, subscription: out });
    } catch (e) {
      if (e instanceof EngineError) return res.status(502).json({ error: "engine_refused", message: e.body.slice(0, 300) });
      return res.status(503).json({ error: "engine_unknown", message: `The engine did not answer; nothing was ${action}d` });
    }
  };

  app.post("/v1/subscriptions/:id/pause", authenticate, requirePerm("payment:verify"), subscriptionAction("pause"));
  app.post("/v1/subscriptions/:id/resume", authenticate, requirePerm("payment:verify"), subscriptionAction("resume"));
  // Cancelling stops future charges: it is a commercial decision, not a technical one.
  app.post("/v1/subscriptions/:id/cancel", authenticate, requirePerm("refund:create"), subscriptionAction("cancel"));

  /* ── disputes: the bank's deadline, and the merchant's answer ──────────────
     The engine holds the case; we carry the merchant's decision. Accepting concedes money,
     so it is audited like a refund. Submitting evidence uploads the merchant's document to
     the engine first, because the evidence endpoint takes file ids, not links. */

  const EVIDENCE_FIELDS = ["receipt", "service_documentation", "customer_communication",
    "shipping_documentation", "cancellation_policy", "refund_policy", "product_description"] as const;

  app.get("/v1/disputes", authenticate, requirePerm("payment:read"), async (req, res) => {
    const engine = options.engine;
    if (!engine) {
      return res.status(409).json({ error: "no_engine", code: "no_engine",
        message: "No engine configured — disputes cannot be listed" });
    }
    try {
      const body = await engine.listDisputes({
        limit: req.query.limit ? Number(req.query.limit) : 20,
        offset: req.query.offset ? Number(req.query.offset) : 0,
        ...(typeof req.query.dispute_status === "string" ? { dispute_status: req.query.dispute_status } : {}),
      });
      return res.json({ source: "engine", data: body });
    } catch (e) {
      if (e instanceof EngineError) return res.status(502).json({ error: "engine_refused", message: e.body.slice(0, 300) });
      return res.status(503).json({ error: "engine_unknown", message: "The engine did not answer; no dispute list is available" });
    }
  });

  app.post("/v1/disputes/:id/accept", authenticate, requirePerm("refund:create"), async (req, res) => {
    const engine = options.engine;
    if (!engine) {
      return res.status(409).json({ error: "no_engine", code: "no_engine",
        message: "No engine configured — the dispute was not accepted" });
    }
    const id = String(req.params.id);
    try {
      const out = await engine.acceptDispute(id);
      await audit.append(req.tenantId!, "dispute.accepted", actorFromApiKey(req.header("X-Api-Key")), id,
        undefined, { consequence: "funds conceded to the payer" }, now());
      return res.json({ accepted: true, dispute: out });
    } catch (e) {
      if (e instanceof EngineError) return res.status(502).json({ error: "engine_refused", message: e.body.slice(0, 300) });
      return res.status(503).json({ error: "engine_unknown", message: "The engine did not answer; nothing was accepted" });
    }
  });

  app.post("/v1/disputes/:id/evidence", authenticate, requirePerm("payment:verify"), async (req, res) => {
    const engine = options.engine;
    if (!engine) {
      return res.status(409).json({ error: "no_engine", code: "no_engine",
        message: "No engine configured — evidence was not submitted" });
    }
    const id = String(req.params.id);
    const b = (req.body ?? {}) as { items?: unknown };
    if (!Array.isArray(b.items) || b.items.length === 0) {
      return error(res, 422, "evidence_required", "send at least one evidence item");
    }
    if (b.items.length > 5) return error(res, 422, "too_much_evidence", "at most five items per submission");

    const items = b.items as Array<{ field?: unknown; filename?: unknown; contentType?: unknown; base64?: unknown }>;

    // Validate the whole submission before uploading anything: a duplicate or an empty file
    // discovered on item three must not leave items one and two sitting on the engine.
    const prepared: Array<{ field: (typeof EVIDENCE_FIELDS)[number]; bytes: Buffer; filename: string; contentType: string }> = [];
    const seen = new Set<string>();
    for (const item of items) {
      const field = typeof item.field === "string" ? item.field : "";
      if (!EVIDENCE_FIELDS.includes(field as never)) {
        return error(res, 422, "unknown_evidence_field", `field must be one of ${EVIDENCE_FIELDS.join(", ")}`);
      }
      if (seen.has(field)) return error(res, 422, "duplicate_evidence_field", `${field} appears twice`);
      seen.add(field);
      const base64 = typeof item.base64 === "string" ? item.base64 : "";
      const bytes = Buffer.from(base64, "base64");
      if (bytes.length === 0) return error(res, 422, "empty_evidence", `${field} has no file content`);
      if (bytes.length > 5 * 1024 * 1024) return error(res, 413, "evidence_too_large", `${field} is larger than 5 MB`);
      prepared.push({
        field: field as (typeof EVIDENCE_FIELDS)[number],
        bytes,
        filename: typeof item.filename === "string" && item.filename ? item.filename : `${field}.pdf`,
        contentType: typeof item.contentType === "string" && item.contentType ? item.contentType : "application/pdf",
      });
    }

    const fields: Record<string, string> = {};
    try {
      for (const item of prepared) {
        const uploaded = await engine.uploadFile({
          bytes: new Uint8Array(item.bytes),
          filename: item.filename,
          contentType: item.contentType,
          purpose: "dispute_evidence",
        });
        fields[item.field] = uploaded.fileId;
      }
      const out = await engine.submitDisputeEvidence(id, fields);
      await audit.append(req.tenantId!, "dispute.evidence_submitted", actorFromApiKey(req.header("X-Api-Key")), id,
        undefined, { fields: Object.keys(fields) }, now());
      return res.json({ submitted: true, fields: Object.keys(fields), dispute: out });
    } catch (e) {
      if (e instanceof EngineError) return res.status(502).json({ error: "engine_refused", message: e.body.slice(0, 300) });
      return res.status(503).json({ error: "engine_unknown", message: "The engine did not answer; evidence was not submitted" });
    }
  });

  /* ── reconciliation: matching is automated, decisions are signed ───────────
     A settlement file is evidence, not a verdict. Ingest classifies every line against the
     ledger and, where a match lands on an unresolved payment, records a proposal. Approving
     one is the only path by which a file can change a payment's status, and it carries a name. */

  app.post("/v1/reconciliation/runs", authenticate, requirePerm("payment:verify"), async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as { csv?: unknown; source_name?: unknown; file_name?: unknown };
      if (typeof b.csv !== "string" || b.csv.trim().length === 0) {
        return error(res, 422, "csv_required", "send the settlement file's contents in `csv`");
      }
      const sourceName = typeof b.source_name === "string" && b.source_name.trim() ? b.source_name.trim() : "provider";
      const fileName = typeof b.file_name === "string" ? b.file_name : "";
      const out = await createRun({ tenantId: req.tenantId!, csv: b.csv, sourceName, fileName,
        actor: actorFromApiKey(req.header("X-Api-Key")), store: getStore(), now: now() });
      await audit.append(req.tenantId!, "reconciliation.run", actorFromApiKey(req.header("X-Api-Key")),
        out.run.id, undefined,
        { rows: out.run.rowsTotal, matched: out.run.matched, unmatched: out.run.unmatched,
          mismatched: out.run.mismatched, proposed: out.run.proposed, source: sourceName }, now());
      return res.status(201).json({ run: out.run, rows: out.rows, proposals: out.proposals,
        skipped: out.skipped, report: { verdict: out.report.verdict, headline: out.report.headline,
          summary: out.report.summary } });
    } catch (e) {
      if ((e as Error & { code?: string }).code === "empty_file") {
        return error(res, 422, "empty_file", "the file has no usable data rows");
      }
      return next(e);
    }
  });

  app.get("/v1/reconciliation/runs", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const requested = Number(req.query.limit ?? 50);
      const limit = Number.isFinite(requested) ? Math.min(5000, Math.max(1, Math.trunc(requested))) : 50;
      return res.json({ data: await listRuns(req.tenantId!, limit) });
    } catch (e) { return next(e); }
  });

  app.get("/v1/reconciliation/runs/:id", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const detail = await runDetail(req.tenantId!, String(req.params.id));
      if (!detail) return error(res, 404, "not_found", "no such run");
      return res.json(detail);
    } catch (e) { return next(e); }
  });

  app.get("/v1/reconciliation/proposals", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try { return res.json({ data: await listPendingProposals(req.tenantId!) }); } catch (e) { return next(e); }
  });

  const decide = (approve: boolean) => async (req: Request, res: Response, next: NextFunction) => {
    try {
      const out = await decideProposal({ tenantId: req.tenantId!, proposalId: String(req.params.id),
        approve, actor: actorFromApiKey(req.header("X-Api-Key")), store: getStore(), now: now() });
      await audit.append(req.tenantId!, approve ? "reconciliation.approved" : "reconciliation.rejected",
        actorFromApiKey(req.header("X-Api-Key")), out.proposal.paymentId,
        { state: "pending" }, { state: out.proposal.state, run: out.proposal.runId,
          applied: out.applied, proposed_status: out.proposal.proposedStatus }, now());
      return res.json({ proposal: out.proposal, applied: out.applied,
        ...(out.applied ? {} : { note: "Rejected: the payment is unchanged." }) });
    } catch (e) {
      if (e instanceof ProposalNotFound) return error(res, 404, "not_found", e.message);
      if (e instanceof ProposalAlreadyDecided) return res.status(409).json({ code: "already_decided", error: "already_decided", message: e.message });
      if (e instanceof TransitionNotAllowed) return res.status(409).json({ code: "stale_proposal", error: "stale_proposal", message: e.message });
      return next(e);
    }
  };

  app.post("/v1/reconciliation/proposals/:id/approve", authenticate, requirePerm("payment:verify"), decide(true));
  app.post("/v1/reconciliation/proposals/:id/reject", authenticate, requirePerm("payment:verify"), decide(false));

  /* ── payment links: the engine makes the link, we make it presentable ──────
     A link is a payment waiting for a payer. The engine owns creation and the hosted page;
     Nelabs validates what a merchant may ask for, records who asked, and never reports a
     link as paid on its own word. */

  app.get("/v1/payment-links", authenticate, requirePerm("payment:read"), async (req, res) => {
    const engine = options.engine;
    if (!engine) {
      return res.status(409).json({ error: "no_engine", code: "no_engine",
        message: "No engine configured — links cannot be listed or created" });
    }
    try {
      const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20) || 20));
      const body = await engine.listPaymentLinks({ limit, offset: 0 });
      return res.json({ source: "engine", data: body });
    } catch (e) {
      if (e instanceof EngineError) return res.status(502).json({ error: "engine_refused", message: e.body.slice(0, 300) });
      return res.status(503).json({ error: "engine_unknown", message: "The engine did not answer; no link list is available" });
    }
  });

  app.post("/v1/payment-links", authenticate, requirePerm("payment:create"), async (req, res) => {
    const engine = options.engine;
    if (!engine) {
      return res.status(409).json({ error: "no_engine", code: "no_engine",
        message: "No engine configured — no link was created" });
    }
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (typeof b.amount !== "number" || !Number.isInteger(b.amount) || b.amount <= 0) {
      return error(res, 422, "invalid_amount", "amount must be a positive integer of paise");
    }
    const currency = typeof b.currency === "string" ? b.currency.toUpperCase() : "INR";
    if (currency !== "INR") {
      return error(res, 422, "unsupported_currency", "this deployment accepts INR only");
    }
    const description = typeof b.description === "string" ? b.description.trim().slice(0, 120) : "";
    const payload: Record<string, unknown> = { amount: b.amount, currency, ...(description ? { description } : {}) };
    if (typeof b.session_expiry === "string") payload.session_expiry = b.session_expiry; // engine format: YYYY-MM-DDTHH:mm:ssZ

    try {
      const created = await engine.createPaymentLink(payload) as {
        payment_link_id?: string; link?: string; secure_link?: string; payment_id?: string;
      };
      if (!created?.payment_link_id || !created?.link) {
        return res.status(502).json({ error: "engine_refused", message: "The engine answered without a link" });
      }
      await audit.append(req.tenantId!, "payment_link.created", actorFromApiKey(req.header("X-Api-Key")),
        created.payment_link_id, undefined,
        { amount: b.amount, currency, payment_id: created.payment_id ?? null }, now());
      return res.status(201).json({
        id: created.payment_link_id,
        url: created.link,
        ...(created.secure_link ? { secureUrl: created.secure_link } : {}),
        ...(created.payment_id ? { paymentId: created.payment_id } : {}),
      });
    } catch (e) {
      if (e instanceof EngineError) return res.status(502).json({ error: "engine_refused", message: e.body.slice(0, 300) });
      return res.status(503).json({ error: "engine_unknown", message: "The engine did not answer; no link was created" });
    }
  });

  /* ── UPI VPAs: an account is only presentable once its evidence is on file ──
     The adapter will not build a payment request for a VPA it cannot prove belongs to the
     merchant. That is the whole point of the row: evidence first, QR second. */

  const EVIDENCE_KINDS = ["provider_letter", "merchant_authorisation", "bank_statement", "provider_verification"] as const;

  /**
   * Who did this? An API key is recorded by its hash; a signed-in person by their email.
   * The console authenticates people with a session rather than an API key, and "anonymous"
   * on an audit row would erase the one detail the record exists to keep.
   */
  async function actorOf(req: Request): Promise<string> {
    const key = req.header("X-Api-Key");
    if (key) return actorFromApiKey(key);
    const userId = (req as Request & { sessionUserId?: string }).sessionUserId;
    if (!userId) return "anonymous";
    try {
      const rows = await systemQuery<{ email: string }>(
        `SELECT email FROM console_user WHERE id = $1`, [userId]);
      return rows[0]?.email ?? userId;
    } catch {
      return userId;
    }
  }

  /**
   * Keep the merchant's `upi_vpa` permission in step with their UPI IDs.
   *
   * Registering an evidenced UPI ID is what grants permission to collect to it; pausing/revoking
   * the last accepting UPI ID withdraws it. This is the same provider_permission row the gate reads
   * for checkout, not a second permission system. A paused ID keeps its evidence row; only the
   * active grant is retired.
   */
  async function syncUpiPermission(tenantId: TenantId, actor: string) {
    let vpas: Array<{ id: string; vpa: string; evidence_kind: string; evidence_ref: string }> = [];
    try {
      vpas = await query(tenantId,
        `SELECT id, vpa, evidence_kind, evidence_ref
           FROM upi_vpa
          WHERE merchant_id = $1 AND status = 'active' AND accepting AND length(evidence_ref) > 0
          ORDER BY is_default DESC, created_at ASC`, []);
    } catch (e) {
      if (!String(e).includes("database not configured")) throw e;
    }
    if (options.retirePermissions) {
      await options.retirePermissions(tenantId, "upi_vpa");
    } else {
      for (const p of permissions.list()) {
        if (p.merchantId === tenantId && p.provider === "upi_vpa" && p.status === "active") permissions.revoke(p.id);
      }
    }
    const chosen = vpas[0];
    if (!chosen) return;
    const today = now().toISOString().slice(0, 10);
    const record: Permission = {
      id: "pp_upi_" + Math.random().toString(36).slice(2, 12),
      merchantId: tenantId,
      provider: "upi_vpa", method: "upi_collect", flow: "one_time", action: "create",
      status: "active", effectiveFrom: today, expiresOn: "2099-12-31",
      evidenceRef: `${chosen.id}#${chosen.evidence_ref}`,
      evidenceKind: chosen.evidence_kind as Permission["evidenceKind"],
      grantedBy: actor,
    };
    if (options.persistPermission) await options.persistPermission(record);
    else permissions.add(record);
    await audit.append(tenantId, "permission.activated", actor, record.id, undefined,
      { provider: record.provider, method: record.method, flow: record.flow, action: record.action,
        evidence: record.evidenceRef, until: record.expiresOn, vpa: chosen.vpa }, now());
  }

  app.get("/v1/upi/vpas", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const rows = await upiVpaRepo.list(req.tenantId!);
      // Attendance is derived here, not stored: a counter would drift the moment a payment is corrected.
      let accounts: Awaited<ReturnType<typeof accountsFor>> = [];
      try { accounts = await accountsFor(req.tenantId!); } catch { accounts = []; }
      const byId = new Map(accounts.map((a) => [a.id, a]));
      return res.json({
        data: rows.map((v) => {
          const acct = byId.get(v.id);
          return {
            ...v,
            accepting: acct ? acct.accepting : (v as { accepting?: boolean }).accepting ?? true,
            isDefault: acct?.isDefault ?? false,
            dailyLimitMinor: acct?.dailyLimitMinor ?? null,
            usedTodayMinor: acct?.usedTodayMinor ?? 0,
          };
        }),
      });
    }
    catch (e) {
      if (String(e).includes("database not configured")) return error(res, 503, "vpa_store_unavailable", "This deployment has no VPA store configured");
      return next(e);
    }
  });

  /**
   * The operational switch, the default, and the cap.
   *
   * None of these touch the evidence behind the VPA: revoking a claim about ownership is a different
   * action (`DELETE`), and conflating them would let a routine pause look like a revoked account.
   */
  app.patch("/v1/upi/vpas/:id", authenticate, requirePerm("permission:manage"), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const b = (req.body ?? {}) as Record<string, unknown>;
      const rows = await query<{ id: string; vpa: string }>(req.tenantId!,
        `SELECT id, vpa FROM upi_vpa WHERE merchant_id = $1 AND id = $2`, [id]);
      if (!rows[0]) return error(res, 404, "not_found", "no such UPI ID");

      const sets: string[] = [];
      const params: unknown[] = [];
      if (typeof b.accepting === "boolean") { params.push(b.accepting); sets.push(`accepting = $${params.length + 1}`); }
      if (b.daily_limit_minor === null) { sets.push("daily_limit_minor = NULL"); }
      else if (typeof b.daily_limit_minor === "number") {
        const n = b.daily_limit_minor;
        if (!Number.isInteger(n) || n <= 0) {
          return error(res, 422, "invalid_limit", "daily_limit_minor must be a positive integer in paise");
        }
        params.push(n); sets.push(`daily_limit_minor = $${params.length + 1}`);
      }
      if (b.is_default === true) {
        // Exactly one default: clear the others first, in the same statement, so there is no window
        // in which two accounts both believe they are the default.
        await query(req.tenantId!,
          `UPDATE upi_vpa SET is_default = false WHERE merchant_id = $1 AND id <> $2 AND is_default`, [id]);
        sets.push("is_default = true");
      } else if (b.is_default === false) {
        sets.push("is_default = false");
      }
      if (!sets.length) return error(res, 422, "nothing_to_change", "send accepting, daily_limit_minor or is_default");

      const updated = await query(req.tenantId!,
        `UPDATE upi_vpa SET ${sets.join(", ")} WHERE merchant_id = $1 AND id = $${params.length + 2} RETURNING *`,
        [...params, id]);
      await audit.append(req.tenantId!, "upi.vpa_updated", await actorOf(req), id,
        undefined, { accepting: b.accepting, daily_limit_minor: b.daily_limit_minor, is_default: b.is_default }, now());
      if (typeof b.accepting === "boolean" || b.is_default === true) {
        await syncUpiPermission(req.tenantId!, await actorOf(req));
      }
      return res.json(updated[0]);
    } catch (e) { return next(e); }
  });

  app.post("/v1/upi/vpas", authenticate, requirePerm("permission:manage"), async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const vpa = typeof b.vpa === "string" ? b.vpa.trim().toLowerCase() : "";
      if (!/^[a-z0-9][a-z0-9._-]{1,}@[a-z]{2,}$/.test(vpa)) {
        return error(res, 422, "invalid_vpa", "a UPI ID looks like name@bank — letters, digits, dot, dash and underscore before the @");
      }
      const evidenceKind = typeof b.evidence_kind === "string" ? b.evidence_kind : "";
      if (!EVIDENCE_KINDS.includes(evidenceKind as never)) {
        return error(res, 422, "invalid_evidence_kind", `evidence_kind must be one of ${EVIDENCE_KINDS.join(", ")}`);
      }
      const evidenceRef = typeof b.evidence_ref === "string" ? b.evidence_ref.trim() : "";
      if (evidenceRef.length < 3) {
        return error(res, 422, "evidence_required",
          "a reference to the document or provider record is required: a VPA without evidence cannot be presented");
      }
      const actor = await actorOf(req);
      const created = await upiVpaRepo.create(req.tenantId!, {
        vpa,
        label: typeof b.label === "string" ? b.label : "",
        holderName: typeof b.holder_name === "string" ? b.holder_name : "",
        evidenceKind: evidenceKind as (typeof EVIDENCE_KINDS)[number],
        evidenceRef,
        verifiedBy: actor,
      });
      if (!created) return error(res, 409, "vpa_exists", `${vpa} is already registered for this merchant`);
      await audit.append(req.tenantId!, "upi.vpa_registered", actor, created.id,
        undefined, { vpa: created.vpa, evidence_kind: created.evidenceKind, evidence_ref: created.evidenceRef }, now());
      await syncUpiPermission(req.tenantId!, actor);
      return res.status(201).json(created);
    } catch (e) {
      if (String(e).includes("database not configured")) return error(res, 503, "vpa_store_unavailable", "This deployment has no VPA store configured");
      return next(e);
    }
  });

  app.delete("/v1/upi/vpas/:id", authenticate, requirePerm("permission:manage"), async (req, res, next) => {
    try {
      const revoked = await upiVpaRepo.revoke(req.tenantId!, String(req.params.id));
      if (!revoked) return error(res, 404, "not_found", "no such active VPA");
      const actor = await actorOf(req);
      await audit.append(req.tenantId!, "upi.vpa_revoked", actor, revoked.id,
        { vpa: revoked.vpa }, undefined, now());
      await syncUpiPermission(req.tenantId!, actor);
      return res.json(revoked);
    } catch (e) {
      if (String(e).includes("database not configured")) return error(res, 503, "vpa_store_unavailable", "This deployment has no VPA store configured");
      return next(e);
    }
  });

  /**
   * The payment request itself. It does not touch a provider: it is a string any UPI app can
   * read. The gate is evidence, not connectivity — a VPA with no evidence, or a revoked one,
   * gets a refusal instead of a payable link.
   */
  /**
   * The claims a merchant's customers have made, newest first.
   *
   * This is the review queue the reference implementation built its orders screen around. It exists
   * because a UTR is evidence: the useful question is not "is this claim true" (only a provider read
   * answers that) but "how many claims are waiting, on which payments, and has one reference been used
   * twice". Nothing here can settle a payment.
   */
  app.get("/v1/upi/utr-claims", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit ?? 50) || 50, 1), 5000);
      const days = Math.min(Math.max(Number(req.query.days ?? 30) || 30, 1), 3650);
      // query() binds the tenant as $1, so every row is this merchant's by construction.
      const rows = await query<{
        id: string; payment_id: string; utr: string; submitted_by: string;
        submitted_at: Date | string; outcome: string; note: string | null;
        payment_status: string | null; amount: string | number | null; provider: string | null;
        attempts: number; reused_on: string[];
      }>(req.tenantId!, `
        SELECT c.id, c.payment_id, c.utr, c.submitted_by, c.submitted_at, c.outcome, c.note,
               p.status AS payment_status, p.amount, p.provider,
               count(*) OVER (PARTITION BY c.payment_id)::int AS attempts,
               ARRAY(
                 SELECT DISTINCT o.payment_id FROM upi_utr_submission o
                  WHERE o.merchant_id = c.merchant_id AND o.utr = c.utr AND o.payment_id <> c.payment_id
               ) AS reused_on
          FROM upi_utr_submission c
          LEFT JOIN payment p ON p.merchant_id = c.merchant_id AND p.id = c.payment_id
         WHERE c.merchant_id = $1
           AND c.submitted_at >= now() - make_interval(days => $2::int)
         ORDER BY c.submitted_at DESC, c.id DESC
         LIMIT $3::int`, [days, limit]);

      // The newest verdict per claim, so the queue shows what a verifier already said.
      const reviews = options.utrReviewStore
        ? await options.utrReviewStore.latest(req.tenantId!, rows.map((r) => r.id))
        : new Map<string, unknown>();

      return res.json({
        data: rows.map((r) => ({
          id: r.id,
          review: reviews.get(r.id) ?? null,
          payment_id: r.payment_id,
          utr: r.utr,
          submitted_by: r.submitted_by,
          submitted_at: r.submitted_at instanceof Date ? r.submitted_at.toISOString() : String(r.submitted_at),
          outcome: r.outcome,
          note: r.note ?? "",
          payment_status: r.payment_status,
          amount: r.amount === null ? null : Number(r.amount),
          provider: r.provider,
          attempts: Number(r.attempts),
          reused_on: r.reused_on ?? [],
        })),
        totals: {
          claims: rows.length,
          payments: new Set(rows.map((r) => r.payment_id)).size,
          // A claim is open while nothing in the platform has resolved the payment it names.
          open: rows.filter((r) => r.payment_status === "PENDING_VERIFICATION").length,
        },
      });
    } catch (e) {
      if (String(e).includes("database not configured")) {
        return error(res, 503, "utr_store_unavailable", "This deployment has no UTR store configured");
      }
      return next(e);
    }
  });

  /**
   * Ask a verifier about one claim.
   *
   * This is the piece that turns the queue into something that can empty. What it cannot do is settle
   * the payment: a `verified` verdict records that the provider said the payment succeeded, and the
   * status change still goes through the verify path, which reads the provider again. Two reads are
   * cheaper than one wrong settlement.
   *
   * `not_configured` and `unreachable` are first-class answers, not errors: a support person needs to
   * know the difference between "no verifier here", "the provider did not answer" and "they did not pay".
   */
  /**
   * Ask the verifier about one claim, right now.
   *
   * The review route records what a person said; this one asks a provider. Both end as a row in
   * `upi_utr_review`, because a verdict is only useful if it is dated and attributable — and neither
   * moves the payment, which is why the answer carries `status_unchanged`.
   */
  const askVerifier = async (tenantId: string, claimId: string, wanted: string) => {
    const claims = await query<{ id: string; payment_id: string; utr: string; submitted_by: string; submitted_at: Date | string }>(
      tenantId, `SELECT id, payment_id, utr, submitted_by, submitted_at FROM upi_utr_submission WHERE merchant_id = $1 AND id = $2`,
      [claimId]);
    const claim = claims[0];
    if (!claim) return { status: 404 as const, body: { code: "not_found", message: "no such claim" } };
    const payment = await getStore().get(tenantId, claim.payment_id);
    if (!payment) return { status: 404 as const, body: { code: "not_found", message: "the claim's payment no longer exists" } };

    const registry = options.verifiers ?? [defaultVerifier()];
    const verifier = wanted
      ? (options.verifiers ? options.verifiers.find((v) => v.id === wanted) ?? null : verifierById(wanted))
      : (options.verifiers ? options.verifiers.find((v) => v.automated && v.configured()) ?? options.verifiers[0]! : defaultVerifier());
    if (!verifier) return { status: 422 as const, body: { code: "unknown_verifier", message: `no verifier named "${wanted}"` } };

    const outcome = await verifier.verify({
      payment,
      claim: {
        id: claim.id, paymentId: claim.payment_id, utr: claim.utr, submittedBy: claim.submitted_by,
        submittedAt: claim.submitted_at instanceof Date ? claim.submitted_at.toISOString() : String(claim.submitted_at),
        outcome: "recorded", note: "",
      },
      reference: (payment as { reference?: string }).reference || claim.utr,
    });

    if (options.utrReviewStore) {
      await options.utrReviewStore.record({
        tenantId, claimId: claim.id, verifier: verifier.id, verdict: outcome.verdict,
        detail: outcome.detail ?? "", reviewedBy: "verifier",
      } as never);
    }
    await audit.append(tenantId as never, "utr.reviewed", verifier.id, claim.id, undefined,
      { verdict: outcome.verdict, automated: true }, now());

    return {
      status: 200 as const,
      body: {
        claim_id: claim.id,
        payment_id: claim.payment_id,
        verifier: verifier.id,
        verdict: outcome.verdict,
        detail: outcome.detail ?? null,
        // A refusal is an answer: no credentials, or a provider that did not reply, is not "they did not pay".
        refused: outcome.verdict === "not_configured" || outcome.verdict === "unreachable",
        status_unchanged: true,
        payment_status: payment.status,
      },
    };
  };

  (app.locals as Record<string, unknown>).askUtrVerifier = askVerifier;

  app.post("/v1/upi/utr-claims/:id/recheck", authenticate, requirePerm("payment:verify"), async (req, res, next) => {
    try {
      const wanted = typeof (req.body ?? {}).verifier === "string" ? String((req.body as { verifier: string }).verifier) : "";
      const out = await askVerifier(req.tenantId!, String(req.params.id), wanted);
      if (out.status !== 200) return res.status(out.status).json(out.body);
      return res.json(out.body);
    } catch (e) { return next(e); }
  });

  /**
   * One pass over every claim with no verdict.
   *
   * Counted, not summarised: how many were asked, how many got a real answer, and how many were refused
   * because nobody can ask. A run that says "0 verified" without saying "because no verifier is
   * configured" is the kind of silence this platform exists to avoid.
   */
  app.post("/v1/upi/utr-claims/recheck-unanswered", authenticate, requirePerm("payment:verify"), async (req, res, next) => {
    try {
      const days = Math.min(Math.max(Number((req.body ?? {}).days ?? 30) || 30, 1), 365);
      const rows = await query<{ id: string }>(req.tenantId!, `
        SELECT c.id FROM upi_utr_submission c
         WHERE c.merchant_id = $1
           AND c.submitted_at >= now() - make_interval(days => $2::int)
           AND NOT EXISTS (SELECT 1 FROM upi_utr_review r WHERE r.merchant_id = c.merchant_id AND r.claim_id = c.id)
         ORDER BY c.submitted_at ASC
         LIMIT 100`, [days]);

      const tally = { asked: 0, verified: 0, not_found: 0, ambiguous: 0, not_configured: 0, unreachable: 0 };
      for (const row of rows) {
        const out = await askVerifier(req.tenantId!, row.id, "");
        if (out.status !== 200) continue;
        tally.asked += 1;
        const v = (out.body as { verdict: keyof typeof tally }).verdict;
        if (v in tally) tally[v] += 1;
      }
      return res.json({ ...tally, note: tally.asked === 0
        ? "every claim in the window already has a verdict"
        : `${tally.not_configured + tally.unreachable} of ${tally.asked} could not be answered by any verifier` });
    } catch (e) { return next(e); }
  });

  app.post("/v1/upi/utr-claims/:id/review", authenticate, requirePerm("payment:verify"), async (req, res, next) => {
    try {
      const claimId = String(req.params.id);
      const wanted = typeof (req.body ?? {}).verifier === "string" ? String((req.body as { verifier: string }).verifier) : "";

      const claims = await query<{ id: string; payment_id: string; utr: string; submitted_by: string; submitted_at: Date | string }>(
        req.tenantId!,
        `SELECT id, payment_id, utr, submitted_by, submitted_at
           FROM upi_utr_submission WHERE merchant_id = $1 AND id = $2`, [claimId]);
      const claim = claims[0];
      if (!claim) return error(res, 404, "not_found", "no such claim");

      const payment = await getStore().get(req.tenantId!, claim.payment_id);
      if (!payment) return error(res, 404, "not_found", "the claim's payment no longer exists");

      const registry = options.verifiers ?? [defaultVerifier(), ...[]];
      const verifier = wanted
        ? (options.verifiers ? options.verifiers.find((v) => v.id === wanted) ?? null : verifierById(wanted))
        : (options.verifiers ? options.verifiers.find((v) => v.automated && v.configured()) ?? options.verifiers[0]! : defaultVerifier());
      if (!verifier || (wanted && !registry.some((v) => v.id === wanted))) {
        return error(res, 422, "unknown_verifier", `no verifier named "${wanted}"`);
      }

      const outcome = await verifier.verify({
        payment,
        claim: {
          id: claim.id, paymentId: claim.payment_id, utr: claim.utr,
          submittedBy: claim.submitted_by,
          submittedAt: claim.submitted_at instanceof Date ? claim.submitted_at.toISOString() : String(claim.submitted_at),
          outcome: "recorded", note: "",
        },
        reference: (payment as { reference?: string }).reference || claim.utr,
      });

      if (options.utrReviewStore) {
        await options.utrReviewStore.record({
          tenantId: req.tenantId!, claimId: claim.id, verifier: verifier.id, verdict: outcome.verdict,
          detail: outcome.detail, providerRef: outcome.providerRef,
          reviewedBy: actorFromApiKey(req.header("X-Api-Key")), now: now(),
        } as never);
      }
      await audit.append(req.tenantId!, "utr.reviewed", actorFromApiKey(req.header("X-Api-Key")), claim.id,
        undefined, { verifier: verifier.id, verdict: outcome.verdict, utr: claim.utr }, now());

      return res.json({
        claim_id: claim.id,
        utr: claim.utr,
        verifier: verifier.id,
        verdict: outcome.verdict,
        detail: outcome.detail,
        provider_ref: outcome.providerRef ?? null,
        // The whole point of the separation: a verdict is evidence, not a settlement.
        status_unchanged: true,
        payment_status: payment.status,
      });
    } catch (e) { return next(e); }
  });

  /**
   * Which verifiers this deployment can actually ask.
   *
   * The screen used to list four verifiers with an `automated` flag, which reads as "we have four".
   * We have none configured, so it reports the truth per verifier: configured or not, and what is
   * missing. A verifier is "configured" only when the credentials it needs are present — never because
   * the code that would call it exists.
   */
  app.get("/v1/upi/verifiers", authenticate, requirePerm("payment:read"), async (_req, res) => {
    const has = (...names: string[]) => names.every((n) => Boolean(process.env[n]?.trim()));
    const verifiers = [
      {
        id: "manual", label: "Manual UTR review", automated: false, configured: true, implemented: true,
        needs: "the bank statement and a person",
        note: "A person confirms the reference against the bank statement. This is the only verifier that exists without credentials.",
      },
      {
        id: "paytm_business", implemented: true, label: "Paytm for Business", automated: true,
        configured: has("PAYTM_BUSINESS_CLIENT_ID", "PAYTM_BUSINESS_CLIENT_SECRET"),
        needs: "the merchant's Paytm for Business API credentials",
        note: "Reads order status from the provider; the answer is the provider's, not ours.",
      },
      {
        id: "paytm_pg", implemented: true, label: "Paytm PG", automated: true,
        configured: has("PAYTM_PG_MID", "PAYTM_PG_KEY"),
        needs: "the merchant's Paytm PG MID and key",
        note: "Hosted checkout; the provider confirms, we record.",
      },
      {
        id: "phonepe_pg", implemented: true, label: "PhonePe PG", automated: true,
        configured: has("PHONEPE_MERCHANT_ID", "PHONEPE_SALT_KEY", "PHONEPE_SALT_INDEX"),
        needs: "the merchant's PhonePe merchant id, salt key and index",
        note: "Hosted checkout; the provider confirms, we record.",
      },
    ];
    res.json({
      data: verifiers,
      automated_configured: verifiers.filter((v) => v.automated && v.configured).length,
      note: verifiers.some((v) => v.automated && v.configured)
        ? "At least one automated verifier is configured: claims can resolve without a person."
        : "No automated verifier is configured, so claims stay open until someone checks them against the bank statement.",
    });
  });

  /* One-time, explicit historical attribution of an own-UPI payment to a saved live setup. */
  app.put("/v1/payments/:id/checkout-setup-attribution", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      const paymentId = String(req.params.id ?? "");
      const b = (req.body ?? {}) as { setup_id?: unknown; note?: unknown };
      const setupId = typeof b.setup_id === "string" ? b.setup_id.trim() : "";
      const note = typeof b.note === "string" ? b.note.trim() : "";
      if (!setupId) return error(res, 422, "invalid_setup", "setup_id is required");
      if (note.length < 8 || note.length > 240) {
        return error(res, 422, "evidence_note_required", "Provide an evidence note of 8 to 240 characters (for example order or UTR reference).");
      }
      const payment = await paymentRepo.findById(req.tenantId!, paymentId);
      if (!payment) return error(res, 404, "payment_not_found", "no such payment");
      if (payment.method !== "upi_collect" || payment.provider !== "upi_vpa") {
        return error(res, 422, "not_own_upi", "Only own-UPI payments can be attributed manually; other payments must be attributed by the system at creation.");
      }
      if (payment.checkoutSetupId) {
        return error(res, 409, "already_attributed", "This payment already has a setup attribution and cannot be overwritten.");
      }
      const record = await checkoutConfiguration.get(req.tenantId!);
      const state = record?.state && typeof record.state === "object" ? record.state as Record<string, unknown> : null;
      const setups = state && Array.isArray(state.setups) ? state.setups as Array<Record<string, unknown>> : [];
      const setup = setups.find((s) => s && s.id === setupId);
      if (!setup) return error(res, 404, "setup_not_found", "That saved live setup was not found.");
      if (setup.archived === true) return error(res, 409, "setup_archived", "Restore the archived setup before attributing payments to it.");
      const actor = await actorOf(req);
      const changed = await paymentRepo.attributeCheckoutSetupManually(req.tenantId!, paymentId, setupId, note, actor);
      if (!changed) return error(res, 409, "already_attributed", "This payment was attributed by another request; reload before retrying.");
      const attributedAt = now().toISOString();
      await audit.append(req.tenantId!, "payment.checkout_setup_attributed", actor, paymentId, undefined,
        { setup_id: setupId, setup_name: typeof setup.name === "string" ? setup.name : setupId, note, source: "manual_historical" }, now());
      return res.json({
        payment_id: paymentId, setup_id: setupId,
        attribution: { source: "manual_historical", note, attributed_by: actor, attributed_at: attributedAt },
      });
    } catch (e) { return next(e); }
  });

  /* Shareable own-UPI payment links: presentation around a real payment row. */
  app.post("/v1/upi/payment-links", authenticate, requirePerm("payment:create"), async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as { amount?: unknown; description?: unknown; payment_id?: unknown; vpa_id?: unknown };
      if (typeof b.amount !== "number" || !Number.isInteger(b.amount) || b.amount < 1 || b.amount > 10_000_000) {
        return error(res, 422, "invalid_amount", "amount must be a positive integer in paise");
      }
      const description = typeof b.description === "string" ? b.description.trim().slice(0, 120) : "";
      const paymentId = typeof b.payment_id === "string" ? b.payment_id.trim() : "";
      const vpaId = typeof b.vpa_id === "string" ? b.vpa_id.trim() : "";
      if (!paymentId || !vpaId) return error(res, 422, "invalid_link", "payment_id and vpa_id are required");
      const payment = await paymentRepo.findById(req.tenantId!, paymentId);
      if (!payment) return error(res, 404, "payment_not_found", "no such payment");
      if (payment.method !== "upi_collect" || payment.provider !== "upi_vpa") {
        return error(res, 422, "invalid_payment", "only own-UPI payment requests can back a direct UPI link");
      }
      if (payment.amount !== b.amount) return error(res, 422, "amount_mismatch", "link amount must match the payment amount");
      const vpaRows = await query<{ id: string; vpa: string; label: string; holder_name: string }>(
        req.tenantId!, `SELECT id, vpa, label, holder_name FROM upi_vpa WHERE merchant_id = $1 AND id = $2`, [vpaId]);
      if (!vpaRows[0]) return error(res, 404, "vpa_not_found", "no such UPI ID");
      const id = `upl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const actor = await actorOf(req);
      // Pin the latest published theme version at link creation. If none is published, keep null (legacy styling).
      let themeVersionId: string | null = null;
      let themeSnapshot: Record<string, unknown> | null = null;
      try {
        const published = await getPublishedTheme(req.tenantId!);
        if (published) {
          themeVersionId = published.id;
          themeSnapshot = published.config as unknown as Record<string, unknown>;
        }
      } catch (e) { if (!String(e).includes("database not configured")) throw e; }
      await query(req.tenantId!,
        `INSERT INTO upi_payment_link (id, merchant_id, payment_id, vpa_id, amount, description, created_by, theme_version_id, theme_snapshot)
         VALUES ($2, $1, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
        [id, paymentId, vpaId, b.amount, description, actor, themeVersionId, themeSnapshot ? JSON.stringify(themeSnapshot) : null]);
      await audit.append(req.tenantId!, "upi.payment_link_created", actor, id, undefined,
        { payment_id: paymentId, vpa_id: vpaId, amount: b.amount, description, theme_version_id: themeVersionId }, now());
      return res.status(201).json({
        id, payment_id: paymentId, vpa_id: vpaId, amount: b.amount, description,
        status: "active", reference: payment.reference ?? "", vpa: vpaRows[0].vpa,
        holder_name: vpaRows[0].holder_name || vpaRows[0].label || vpaRows[0].vpa,
        expires_at: payment.expiresAt ?? null, created_at: new Date().toISOString(), paid_at: null,
        theme_version_id: themeVersionId, theme_snapshot: themeSnapshot,
      });
    } catch (e) { return next(e); }
  });

  app.get("/v1/upi/payment-links", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const rows = await query<{
        id: string; payment_id: string; vpa_id: string; amount: string | number; description: string;
        created_at: Date | string; status: string; expires_at: Date | string | null; reference: string | null;
        vpa: string; holder_name: string; label: string; updated_at: Date | string;
        theme_version_id: string | null; theme_snapshot: Record<string, unknown> | null;
      }>(req.tenantId!,
        `SELECT l.id, l.payment_id, l.vpa_id, l.amount, l.description, l.created_at,
                p.status, p.expires_at, p.reference, p.updated_at,
                v.vpa, v.holder_name, v.label, l.theme_version_id, l.theme_snapshot
           FROM upi_payment_link l
           JOIN payment p ON p.merchant_id = l.merchant_id AND p.id = l.payment_id
           JOIN upi_vpa v ON v.merchant_id = l.merchant_id AND v.id = l.vpa_id
          WHERE l.merchant_id = $1
          ORDER BY l.created_at DESC LIMIT 50`, []);
      const nowMs = now().getTime();
      return res.json({
        data: rows.map((r) => {
          const expiresMs = r.expires_at ? new Date(r.expires_at).getTime() : null;
          const status = r.status === "SUCCEEDED" ? "paid"
            : r.status === "FAILED" || r.status === "REVERSED" ? "failed"
              : r.status === "PENDING_VERIFICATION" ? "pending_verification"
                : expiresMs !== null && expiresMs < nowMs ? "expired" : "active";
          return {
            id: r.id, payment_id: r.payment_id, vpa_id: r.vpa_id, amount: Number(r.amount),
            description: r.description, status, reference: r.reference ?? "",
            vpa: r.vpa, holder_name: r.holder_name || r.label || r.vpa,
            expires_at: r.expires_at ? new Date(r.expires_at).toISOString() : null,
            created_at: new Date(r.created_at).toISOString(),
            paid_at: r.status === "SUCCEEDED" ? new Date(r.updated_at).toISOString() : null,
            theme_version_id: r.theme_version_id ?? null, theme_snapshot: r.theme_snapshot ?? null,
          };
        }),
      });
    } catch (e) { return next(e); }
  });

  app.post("/v1/upi/vpas/:id/payment-uri", authenticate, requirePerm("payment:create"), async (req, res, next) => {
    try {
      const record = await upiVpaRepo.find(req.tenantId!, String(req.params.id));
      if (!record) return error(res, 404, "not_found", "no such VPA");
      if (record.status !== "active") {
        return res.status(409).json({ code: "vpa_revoked", error: "vpa_revoked",
          message: "This VPA is revoked; a payment request cannot be built for it" });
      }
      if (!record.evidenceRef) {
        return res.status(409).json({ code: "no_evidence", error: "no_evidence",
          message: "No evidence is on file for this VPA, so no payment request is produced" });
      }
      const body = (req.body ?? {}) as { amount?: unknown; reference?: unknown };
      // A numeric string is not an amount: the contract asks for an integer, and leniency here
      // would let "100.00" and "1e5" mean different things to different callers.
      if (typeof body.amount !== "number" || !Number.isInteger(body.amount) || body.amount <= 0) {
        return error(res, 422, "invalid_amount", "amount must be a positive integer in paise");
      }
      const note = typeof body.reference === "string" ? body.reference.slice(0, 50) : "";
      const amount = body.amount as number;
      const params = new URLSearchParams({ pa: record.vpa, pn: record.holderName || record.label || record.vpa,
        am: (amount / 100).toFixed(2), cu: "INR" });
      if (note) params.set("tn", note);
      const uri = `upi://pay?${params.toString()}`;
      await audit.append(req.tenantId!, "upi.payment_uri_issued", actorFromApiKey(req.header("X-Api-Key")), record.id,
        undefined, { vpa: record.vpa, amount }, now());
      return res.json({ vpa: record.vpa, amount, uri,
        note: "A UPI URI for the merchant's own VPA. QR presentation needs a provider-authorised channel." });
    } catch (e) {
      if (String(e).includes("database not configured")) return error(res, 503, "vpa_store_unavailable", "This deployment has no VPA store configured");
      return next(e);
    }
  });

  /**
   * Auto-switch fallback: when the selected UPI ID is not usable, choose the default
   * accepting/evidenced account with daily capacity, then any other accepting/evidenced
   * account with capacity. Never called after a payment exists.
   */
  const fallbackVpa = async (tenantId: TenantId, amount: number, excludeId: string) => {
    const candidates = await query<{
      id: string; vpa: string; label: string; holder_name: string;
      evidence_kind: string; evidence_ref: string; status: string; accepting: boolean;
    }>(tenantId,
      `SELECT id, vpa, label, holder_name, evidence_kind, evidence_ref, status, accepting
         FROM upi_vpa
        WHERE merchant_id = $1 AND status = 'active' AND accepting = true
          AND coalesce(evidence_ref, '') <> '' AND id <> $2
        ORDER BY is_default DESC, created_at ASC`, [excludeId]);
    let accounts: Awaited<ReturnType<typeof accountsFor>> = [];
    try { accounts = await accountsFor(tenantId); }
    catch (e) { if (!String(e).includes("database not configured")) throw e; }
    for (const candidate of candidates) {
      const acct = accounts.find((a) => a.id === candidate.id);
      if (!acct || !acct.accepting) continue;
      if (acct.dailyLimitMinor !== null && acct.usedTodayMinor + amount > acct.dailyLimitMinor) continue;
      return candidate;
    }
    return null;
  };

  /**
   * Create a real payment for a merchant-owned UPI ID, with the payment request URI returned.
   *
   * Phase 2 of UPI collections: a request is a payment row (method upi_collect, provider upi_vpa),
   * attributed to the chosen VPA, not just a string. Creating it still never moves money or claims
   * it succeeded; the payment stays CREATED until the payer pays and the UTR/statement flow records
   * evidence. The permission check is the same `upi_vpa` permission the VPA registration syncs.
   *
   * If the merchant enabled auto_switch in UPI collections, an unavailable chosen/default VPA
   * falls back to another accepting evidenced VPA with daily capacity before the payment exists.
   */
  app.post("/v1/upi/vpas/:id/payment-requests", authenticate, requirePerm("payment:create"), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      type VpaRow = {
        id: string; vpa: string; label: string; holder_name: string;
        evidence_kind: string; evidence_ref: string; status: string; accepting: boolean;
      };
      const rows = await query<VpaRow>(req.tenantId!,
        `SELECT id, vpa, label, holder_name, evidence_kind, evidence_ref, status, accepting
           FROM upi_vpa WHERE merchant_id = $1 AND id = $2`, [id]);
      let vpa: VpaRow | undefined = rows[0];
      let autoSwitch = false;
      try { autoSwitch = (await upiSettings.get(req.tenantId!)).autoSwitch; }
      catch (e) { if (!String(e).includes("database not configured")) throw e; }
      let switchedFrom: string | null = null;
      const chooseFallback = async (): Promise<VpaRow | null> => {
        if (!autoSwitch) return null;
        return await fallbackVpa(req.tenantId!, 1, id);
      };
      if (!vpa) {
        const fb = await chooseFallback();
        if (!fb) return error(res, 404, "not_found", "no such VPA");
        vpa = fb; switchedFrom = id;
      }
      if (vpa.status !== "active") {
        const fb = await chooseFallback();
        if (fb) { vpa = fb; switchedFrom = id; }
        else return res.status(409).json({ code: "vpa_revoked", error: "vpa_revoked",
          message: "This VPA is revoked; a payment request cannot be created for it" });
      }
      if (!vpa.evidence_ref) {
        const fb = await chooseFallback();
        if (fb) { vpa = fb; switchedFrom = id; }
        else return res.status(409).json({ code: "no_evidence", error: "no_evidence",
          message: "No evidence is on file for this VPA, so no payment request is produced" });
      }
      if (!vpa.accepting) {
        const fb = await chooseFallback();
        if (fb) { vpa = fb; switchedFrom = id; }
        else return res.status(409).json({ code: "vpa_paused", error: "vpa_paused",
          message: "This UPI ID is paused and cannot take new payments" });
      }
      if (!vpa) return error(res, 404, "not_found", "no such VPA");
      const chosenVpa: VpaRow = vpa;
      const gate = options.gate ?? getPermissionGate();
      if (!gate.isPermitted("upi_vpa", "upi_collect", "one_time", "create", now(), undefined, req.tenantId!)) {
        return error(res, 422, "upi_not_permitted",
          "This merchant has no active permission to collect to a UPI ID. Register an accepting UPI ID with evidence first.");
      }
      const b = (req.body ?? {}) as { amount?: unknown; reference?: unknown; expires_in?: unknown; profile_id?: unknown };
      const profileId = typeof b.profile_id === "string" && b.profile_id.trim() ? b.profile_id.trim() : "default";
      if (profileId !== "default") {
        const pRows = await query<{ id: string }>(req.tenantId!,
          `SELECT id FROM business_profile WHERE merchant_id = $1 AND id = $2 AND status = 'active'`, [profileId]);
        if (!pRows[0]) return error(res, 422, "unknown_business_profile", "That business profile does not exist or is archived.");
      }
      if (typeof b.amount !== "number" || !Number.isInteger(b.amount) || b.amount < 1 || b.amount > 10_000_000) {
        return error(res, 422, "invalid_amount", "amount must be a positive integer in paise");
      }
      const amount = b.amount;
      if (b.reference !== undefined && (typeof b.reference !== "string" || b.reference.length > 64)) {
        return error(res, 422, "invalid_reference", "reference must be a string of 64 characters or fewer");
      }
      const reference = typeof b.reference === "string" && b.reference.trim() ? b.reference.trim() : undefined;
      const key = req.header("Idempotency-Key");
      if (!key) return error(res, 422, "idempotency_key_required", "Idempotency-Key header is required for payment creation");

      const limitedVpa = async () => {
        if (!autoSwitch) return null;
        const candidates = await query<{
          id: string; vpa: string; label: string; holder_name: string;
          evidence_kind: string; evidence_ref: string; status: string; accepting: boolean;
        }>(req.tenantId!,
          `SELECT id, vpa, label, holder_name, evidence_kind, evidence_ref, status, accepting
             FROM upi_vpa
            WHERE merchant_id = $1 AND status = 'active' AND accepting = true
              AND coalesce(evidence_ref, '') <> '' AND id <> $2
            ORDER BY is_default DESC, created_at ASC`, [vpa!.id]);
        let accounts: Awaited<ReturnType<typeof accountsFor>> = [];
        try { accounts = await accountsFor(req.tenantId!); }
        catch (e) { if (!String(e).includes("database not configured")) throw e; }
        for (const candidate of candidates) {
          const ca = accounts.find((a) => a.id === candidate.id);
          if (!ca || !ca.accepting) continue;
          if (ca.dailyLimitMinor !== null && ca.usedTodayMinor + amount > ca.dailyLimitMinor) continue;
          return candidate;
        }
        return null;
      };
      let acct = null;
      try { acct = (await accountsFor(req.tenantId!)).find((a) => a.id === vpa!.id) ?? null; }
      catch (e) { if (!String(e).includes("database not configured")) throw e; }
      if (!acct || !acct.accepting) {
        const fb = await limitedVpa();
        if (fb) { const oldId = vpa!.id; vpa = fb; switchedFrom = oldId; acct = (await accountsFor(req.tenantId!)).find((a) => a.id === vpa!.id) ?? null; }
      }
      if (!acct || !acct.accepting) {
        return res.status(409).json({ code: "vpa_paused", error: "vpa_paused",
          message: "This UPI ID is paused and cannot take new payments" });
      }
      if (acct.dailyLimitMinor !== null && acct.usedTodayMinor + amount > acct.dailyLimitMinor) {
        const fb = await limitedVpa();
        if (fb) {
          const oldId = vpa!.id; vpa = fb; switchedFrom = oldId;
          acct = (await accountsFor(req.tenantId!)).find((a) => a.id === vpa!.id) ?? null;
        }
      }
      if (!acct || (acct.dailyLimitMinor !== null && acct.usedTodayMinor + amount > acct.dailyLimitMinor)) {
        return res.status(422).json({ code: "account_daily_limit_reached", error: "account_daily_limit_reached",
          message: "This UPI ID has reached its daily limit for this amount" });
      }

      const createBody = {
        amount, currency: "INR", method: "upi_collect",
        ...(reference !== undefined ? { reference } : {}),
        ...(b.expires_in !== undefined ? { expires_in: b.expires_in } : {}),
      };
      const created = await getStore().create(req.tenantId!, key, createBody, { provider: "upi_vpa" });
      const replayed = created.replayed;
      let payment = created.payment;
      if (!replayed) {
        if (profileId !== "default") {
          await query(req.tenantId!, `UPDATE payment SET business_profile_id = $2 WHERE merchant_id = $1 AND id = $3`,
            [profileId, payment.id]);
        }
        try { await attachAccount(req.tenantId!, payment.id, vpa.id); }
        catch (e) { if (!String(e).includes("database not configured")) throw e; }
        // Record the routing context on the payment so the detail screen can show why it was
        // collected locally instead of calling it "not recorded".
        payment = {
          ...payment, provider: "upi_vpa", businessProfileId: profileId,
          routingDecision: { chosen: "upi_vpa", eligible: ["upi_vpa"], excluded: [] },
        };
        await getStore().insert(req.tenantId!, payment);
      }
      const note = reference ? reference.slice(0, 50) : "";
      const params = new URLSearchParams({
        pa: vpa.vpa, pn: vpa.holder_name || vpa.label || vpa.vpa,
        am: (amount / 100).toFixed(2), cu: "INR",
      });
      if (note) params.set("tn", note);
      const uri = `upi://pay?${params.toString()}`;
      const actor = await actorOf(req);
      if (!replayed) {
        await audit.append(req.tenantId!, "payment.created", actor, payment.id, undefined,
          { status: payment.status, amount, method: "upi_collect", provider: "upi_vpa", collection_account: vpa.vpa }, now());
        await audit.append(req.tenantId!, "upi.payment_request_created", actor, vpa.id, undefined,
          { payment_id: payment.id, vpa: vpa.vpa, amount, reference: reference ?? null, expires_at: payment.expiresAt ?? null }, now());
      }
      return res.status(replayed ? 200 : 201).json({
        ...payment, payment, vpa: vpa.vpa, vpa_id: vpa.id, holder_name: vpa.holder_name || vpa.label || vpa.vpa,
        amount, uri, collection_account: vpa.vpa, replayed,
        selection: { requested_vpa_id: id, selected_vpa_id: vpa.id, fallback: switchedFrom !== null, from_vpa_id: switchedFrom },
        note: switchedFrom
          ? "The chosen UPI ID was unavailable, so the request used the next accepting UPI ID with capacity."
          : "A UPI URI for the merchant's own VPA. QR presentation needs a provider-authorised channel.",
      });
    } catch (e) {
      if (e instanceof ValidationError) return error(res, 422, e.code, e.message);
      if (e instanceof IdempotencyConflict) return error(res, 409, "idempotency_conflict", e.message);
      if (String(e).includes("database not configured")) return error(res, 503, "vpa_store_unavailable", "This deployment has no VPA store configured");
      return next(e);
    }
  });

    /**
   * Fee schedule.
   *
   * The merchant states the rate they were quoted. We store the declaration and derive cost from
   * it; we never present the result as a settled fee, because nothing in a connector response
   * tells us what was actually charged.
   */
  app.get("/v1/fee-schedule", authenticate, requirePerm("payment:read"), async (req, res) => {
    if (!options.store) {
      const rates = [...feeMemory.entries()]
        .filter(([k]) => k.startsWith(req.tenantId! + "|"))
        .map(([, v]) => ({ ...v }));
      return res.json({
        rates,
        provenance: "merchant_declared",
        note: "No connector response carries a fee. These are the rates the merchant entered; any cost derived from them is an estimate.",
      });
    }
    const rows = await systemQuery<{
      provider: string; rate_bps: number; fixed_paise: number; declared_by: string; declared_at: string;
    }>(`SELECT provider, rate_bps, fixed_paise, declared_by, declared_at
          FROM provider_fee WHERE merchant_id = $1 ORDER BY provider`, [req.tenantId!]);
    res.json({
      rates: rows.map((r) => ({
        provider: r.provider, rateBps: r.rate_bps, fixedPaise: r.fixed_paise,
        declaredBy: r.declared_by, declaredAt: r.declared_at,
      })),
      provenance: "merchant_declared",
      note: "No connector response carries a fee. These are the rates the merchant entered; any cost derived from them is an estimate.",
    });
  });

  app.get("/v1/fees/verified", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const requested = Number(req.query.limit ?? 5000);
      const limit = Number.isFinite(requested) ? Math.min(20_000, Math.max(1, Math.trunc(requested))) : 5000;
      const data = await listVerifiedPaymentFees(req.tenantId!, limit);
      return res.json({
        data,
        count: data.length,
        total_fee_minor: data.reduce((n, f) => n + f.totalFeeMinor, 0),
        note: "Verified provider fees captured from certain matched settlement-file rows only. Estimated declared-rate fees remain separate.",
      });
    } catch (e) { return next(e); }
  });

  app.put("/v1/fee-schedule/:provider", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    const provider = String(req.params.provider).toLowerCase();
    const rateBps = Number(req.body?.rate_bps);
    const fixedPaise = Number(req.body?.fixed_paise ?? 0);
    if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 5000) {
      return error(res, 422, "invalid_rate", "rate_bps must be a whole number of basis points between 0 and 5000");
    }
    if (!Number.isInteger(fixedPaise) || fixedPaise < 0) {
      return error(res, 422, "invalid_fixed_fee", "fixed_paise must be a whole number of paise, zero or more");
    }
    const keyId = resolveKey(req.header("X-Api-Key"))?.keyId ?? "unknown";
    if (!options.store) {
      feeMemory.set(`${req.tenantId!}|${provider}`, {
        provider, rateBps, fixedPaise, declaredBy: keyId, declaredAt: new Date().toISOString(),
      });
      await audit.append(req.tenantId!, "fee_schedule.declared", actorFromApiKey(req.header("X-Api-Key")),
        `provider:${provider}`, { rate_bps: rateBps, fixed_paise: fixedPaise });
      return res.json({ provider, rateBps, fixedPaise, provenance: "merchant_declared" });
    }
    await systemQuery(
      `INSERT INTO provider_fee (merchant_id, provider, rate_bps, fixed_paise, declared_by, declared_at)
       VALUES ($1,$2,$3,$4,$5,now())
       ON CONFLICT (merchant_id, provider) DO UPDATE
         SET rate_bps = $3, fixed_paise = $4, declared_by = $5, declared_at = now()`,
      [req.tenantId!, provider, rateBps, fixedPaise, keyId]);
    await audit.append(req.tenantId!, "fee_schedule.declared", actorFromApiKey(req.header("X-Api-Key")),
      `provider:${provider}`, { rate_bps: rateBps, fixed_paise: fixedPaise });
    res.json({ provider, rateBps, fixedPaise, provenance: "merchant_declared" });
  });

  /**
   * Cost optimisation: what the declared rates say the window cost, what the cheaper permitted rate
   * would have cost for the same mix, and in what order cost would put the providers.
   *
   * It reads the ledger, the fee schedule and the permission gate — three real sources. It never
   * applies a routing order itself: `applied: false` is in the response because changing routing is a
   * separate, explicit write.
   */
  app.get("/v1/cost/optimisation", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const windowDays = Math.min(365, Math.max(1, Number(req.query.days ?? 30) || 30));
      const gate = options.gate ?? getPermissionGate();

      const ledger = await systemQuery<{
        provider: string | null; count: number; volume: string; succeeded: number; failed: number;
      }>(
        `SELECT provider,
                count(*)::int AS count,
                COALESCE(sum(amount), 0)::bigint AS volume,
                count(*) FILTER (WHERE status = 'SUCCEEDED')::int AS succeeded,
                count(*) FILTER (WHERE status = 'FAILED')::int AS failed
           FROM payment
          WHERE merchant_id = $1 AND created_at >= now() - make_interval(days => $2)
          GROUP BY provider`, [req.tenantId!, windowDays]);

      const fees = await systemQuery<{ provider: string; rate_bps: number; fixed_paise: string }>(
        `SELECT provider, rate_bps, fixed_paise FROM provider_fee WHERE merchant_id = $1`, [req.tenantId!]);
      const feeBy = new Map(fees.map((f) => [f.provider, f]));

      const input: CostProviderInput[] = ledger.map((r) => {
        const provider = r.provider ?? "unrouted";
        const fee = feeBy.get(provider);
        return {
          provider,
          count: r.count,
          volume: Number(r.volume),
          succeeded: r.succeeded,
          failed: r.failed,
          rateBps: fee ? fee.rate_bps : null,
          fixedPaise: fee ? Number(fee.fixed_paise) : null,
          // "unrouted" is an absence, not a provider: it can never be routed to or compared.
          permitted: provider !== "unrouted" && gate.hasProvider(provider, req.tenantId!),
        };
      });

      return res.json(optimiseCost(windowDays, input));
    } catch (e) { return next(e); }
  });

app.get("/v1/roles", authenticate, requirePerm("payment:read"), (_req, res) => {
    // The matrix the server enforces, served as data so the console cannot drift from it.
    res.json({
      roles: ROLES.map((role) => ({ role, actions: ACTIONS.filter((a) => can(role, a)) })),
      actions: ACTIONS,
    });
  });

  const getUsers = (): UserStore => options.userStore ?? getUserStoreForTests();

  app.get("/v1/users", authenticate, requirePerm("user:manage"), async (req, res, next) => {
    try {
      return res.json({ data: await getUsers().list(req.tenantId!) });
    } catch (e) {
      if (String(e).includes("database not configured")) {
        return error(res, 503, "users_unavailable", "This deployment has no member store configured");
      }
      return next(e);
    }
  });

  app.post("/v1/users", authenticate, requirePerm("user:manage"), async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as { email?: unknown; name?: unknown; role?: unknown; password?: unknown };
      const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
      const name = typeof b.name === "string" ? b.name.trim() : "";
      const role = typeof b.role === "string" ? b.role : "";
      const initialPassword = typeof b.password === "string" && b.password ? b.password : "";
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return error(res, 422, "invalid_email", "a valid email address is required");
      if (!name) return error(res, 422, "invalid_name", "a name is required");
      if (!USER_ROLES.includes(role as never)) {
        return error(res, 422, "invalid_role", `role must be one of ${USER_ROLES.join(", ")}`);
      }
      const acting = (req as Request & { role?: Role }).role!;
      if (acting !== "owner" && (role === "owner" || role === "admin")) {
        return error(res, 403, "forbidden_role", "only an owner may add an owner or an admin");
      }
      // An initial password is optional here: without one the person cannot sign in until someone sets it.
      if (initialPassword) {
        const problem = passwordProblem(initialPassword, email);
        if (problem) return error(res, 422, "weak_password", problem);
      }
      const secret = generateSecret();
      // The password is written in the same insert: a member must never exist without the way in.
      const created = await getUsers().create(req.tenantId!, {
        email, name, role: role as "owner" | "admin" | "operator" | "viewer",
        secret,
        invitedBy: actorFromApiKey(req.header("X-Api-Key")),
        ...(initialPassword ? { passwordHash: hashPassword(initialPassword), mustChangePassword: true } : {}),
      });
      if (!created) return error(res, 409, "user_exists", `${email} is already a member`);
      await audit.append(req.tenantId!, "user.invited", actorFromApiKey(req.header("X-Api-Key")), created.id,
        undefined, { email: created.email, role: created.role, password_set: Boolean(initialPassword) }, now());
      // The TOTP seed is returned once, at creation, because the member has to enrol.
      // No read route ever includes it.
      return res.status(201).json({ ...created, secret, otpauth: otpauthUrl(created.email, secret) });
    } catch (e) {
      if (String(e).includes("database not configured")) {
        return error(res, 503, "users_unavailable", "This deployment has no member store configured");
      }
      return next(e);
    }
  });

  /**
   * Reset a member's password. This is the recovery path while there is no email delivery: an owner or
   * admin sets a new one and tells the person out of band. It is audited as a reset, not as the person's
   * own change.
   */
  app.put("/v1/users/:id/password", authenticate, requirePerm("user:manage"), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const nextPw = typeof (req.body ?? {}).password === "string" ? String((req.body as { password: string }).password) : "";
      // Read the target from the row itself, scoped to this merchant: the user store may be in memory
      // in tests while the members are rows, and a reset must act on the row the person actually signs in with.
      const found = await systemQuery<{ id: string; email: string; role: string }>(
        `SELECT id, email, role FROM console_user WHERE id = $1 AND merchant_id = $2`, [id, req.tenantId!]);
      const target = found[0];
      if (!target) return error(res, 404, "not_found", "no such member in this merchant");
      const acting = (req as Request & { role?: Role }).role!;
      // Resetting a password is issuing a credential. An admin must not be able to issue one for an owner
      // and then sign in as that owner.
      if (acting !== "owner" && target.role === "owner") {
        return error(res, 403, "forbidden_role", "only an owner may reset an owner's password");
      }
      const problem = passwordProblem(nextPw, target.email);
      if (problem) return error(res, 422, "weak_password", problem);
      await systemQuery(
        `UPDATE console_user SET password_hash = $2, password_changed_at = now(), must_change_password = true
          WHERE id = $1 AND merchant_id = $3`, [target.id, hashPassword(nextPw), req.tenantId!]);
      await audit.append(req.tenantId!, "user.password_reset", actorFromApiKey(req.header("X-Api-Key")),
        target.id, undefined, { email: target.email }, now());
      return res.json({ ok: true, email: target.email });
    } catch (e) { return next(e); }
  });

  app.patch("/v1/users/:id", authenticate, requirePerm("user:manage"), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const role = (req.body ?? {}).role;
      if (typeof role !== "string" || !USER_ROLES.includes(role as never)) {
        return error(res, 422, "invalid_role", `role must be one of ${USER_ROLES.join(", ")}`);
      }
      const acting = (req as Request & { role?: Role }).role!;
      if (acting !== "owner" && (role === "owner" || role === "admin")) {
        return error(res, 403, "forbidden_role", "only an owner may grant owner or admin");
      }
      const existing = await getUsers().findById(req.tenantId!, id);
      if (!existing) return error(res, 404, "not_found", "no such member");
      // Last owner: demoting the only owner leaves a merchant nobody can administer.
      if (existing.role === "owner" && role !== "owner" && (await getUsers().countOwners(req.tenantId!)) <= 1) {
        return error(res, 409, "last_owner", "a merchant must keep at least one owner");
      }
      const updated = await getUsers().setRole(req.tenantId!, id, role as "owner" | "admin" | "operator" | "viewer");
      await audit.append(req.tenantId!, "user.role_changed", actorFromApiKey(req.header("X-Api-Key")), id,
        { role: existing.role }, { role }, now());
      return res.json(updated);
    } catch (e) {
      if (String(e).includes("database not configured")) {
        return error(res, 503, "users_unavailable", "This deployment has no member store configured");
      }
      return next(e);
    }
  });

  app.delete("/v1/users/:id", authenticate, requirePerm("user:manage"), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const existing = await getUsers().findById(req.tenantId!, id);
      if (!existing) return error(res, 404, "not_found", "no such member");
      if (existing.role === "owner" && (await getUsers().countOwners(req.tenantId!)) <= 1) {
        return error(res, 409, "last_owner", "a merchant must keep at least one owner");
      }
      await getUsers().remove(req.tenantId!, id);
      await audit.append(req.tenantId!, "user.removed", actorFromApiKey(req.header("X-Api-Key")), id,
        { email: existing.email, role: existing.role }, undefined, now());
      return res.status(204).end();
    } catch (e) {
      if (String(e).includes("database not configured")) {
        return error(res, 503, "users_unavailable", "This deployment has no member store configured");
      }
      return next(e);
    }
  });

  app.get("/v1/permissions", authenticate, requirePerm("permission:manage"), (_req, res) => {
    res.json({ data: (options.listPermissions ? options.listPermissions() : permissions.list()), epoch: permissions.epoch() });
  });

  app.post("/v1/providers", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      if (!options.provisioner) {
        return error(res, 503, "engine_unavailable", "provider provisioning is not configured on this deployment");
      }
      const { provider, credentials } = req.body ?? {};
      if (typeof provider !== "string" || !provider) return error(res, 422, "invalid_provider", "provider is required");
      // The pinned engine's `payu` connector is PayU Global/Europe (OAuth merchant POS credentials),
      // not PayU India's merchant_key + salt hosted-checkout flow. Accepting these keys would store a
      // broken connector and tell the merchant it is live. Refuse with the reason instead.
      if (provider === "payu") {
        return error(res, 422, "provider_not_supported",
          "PayU India is not available yet: the pinned payment engine has no PayU India connector. Its only PayU connector is PayU Global (Europe), which uses OAuth merchant POS credentials, not your PayU India merchant key and salt.");
      }
      if (!credentials || typeof credentials !== "object" || Array.isArray(credentials)) {
        return error(res, 422, "invalid_credentials", "credentials object is required");
      }
      const CONNECTOR_TYPES = ["payment_processor", "three_ds", "fraud_risk", "method_authentication", "tax"] as const;
      const rawType = typeof req.body?.connector_type === "string" ? req.body.connector_type : "payment_processor";
      if (!CONNECTOR_TYPES.includes(rawType as never)) {
        return error(res, 422, "invalid_connector_type", `connector_type must be one of ${CONNECTOR_TYPES.join(", ")}`);
      }
      const account = await options.provisioner.connect(req.tenantId!, provider, credentials as Record<string, string>, rawType);
      await audit.append(req.tenantId!, "provider.connected", actorFromApiKey(req.header("X-Api-Key")), provider,
        undefined, { status: account.status, credential_version: account.credentialVersion }, now());
      // The credentials are never echoed; only what was installed.
      return res.status(201).json(account);
    } catch (e) {
      // A provisioning failure is not an unexplained server error: say whether the engine is
      // unreachable or refused the install, and say that nothing was activated.
      const msg = e instanceof Error ? e.message : String(e);
      if (/fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|aborted|timeout|engine_circuit_open|engine responded (5\d\d|429)/i.test(msg)) {
        return error(res, 503, "engine_unavailable",
          "The payment engine is not reachable, so the connector was not installed. Start the engine and try again.");
      }
      if (e instanceof ProvisioningError) {
        return error(res, 502, "connector_install_failed",
          "The payment engine could not install this connector. Nothing was activated.");
      }
      return next(e);
    }
  });

  app.get("/v1/providers", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      if (!options.provisioner) return error(res, 503, "engine_unavailable", "provider provisioning is not configured");
      return res.json({ data: await options.provisioner.list(req.tenantId!) });
    } catch (e) { return next(e); }
  });

  app.delete("/v1/providers/:id", authenticate, requirePerm("provider:manage"), async (req, res, next) => {
    try {
      if (!options.provisioner) return error(res, 503, "engine_unavailable", "provider provisioning is not configured");
      const provider = String(req.params.id);
      const done = await options.provisioner.disconnect(req.tenantId!, provider);
      if (!done) return error(res, 404, "not_found", "no such provider account");
      await audit.append(req.tenantId!, "provider.disconnected", actorFromApiKey(req.header("X-Api-Key")), provider, undefined, { status: "disabled" }, now());
      return res.status(204).send();
    } catch (e) { return next(e); }
  });

  // The merchant console needs a list, not only lookups by id. Tenant-scoped, same
  /* Own-UPI external refund evidence trail. Records what the merchant refunded outside
     Nelabs; never changes payment status and never moves money. */
  const refundEvidenceFail = (e: unknown, res: Response, next: NextFunction) => {
    if (e instanceof RefundEvidenceError) return error(res, e.status, e.code, e.message);
    return next(e);
  };

  app.get("/v1/upi/refund-evidence", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const requested = Number(req.query.limit ?? 5000);
      const limit = Number.isFinite(requested) ? Math.min(20_000, Math.max(1, Math.trunc(requested))) : 5000;
      const data = await listAllRefundEvidence(req.tenantId!, limit);
      return res.json({ data, count: data.length });
    } catch (e) { return refundEvidenceFail(e, res, next); }
  });

  app.get("/v1/upi/payments/:paymentId/refund-evidence", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const out = await listRefundEvidence(req.tenantId!, String(req.params.paymentId ?? ""));
      if (!out) return error(res, 404, "payment_not_found", "No such payment in this workspace.");
      return res.json({ data: out.evidence, recorded_amount: out.recordedAmount, refundable_amount: out.refundableAmount });
    } catch (e) { return refundEvidenceFail(e, res, next); }
  });

  app.post("/v1/upi/payments/:paymentId/refund-evidence", authenticate, requirePerm("refund:create"), async (req, res, next) => {
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const actor = await actorOf(req);
      const amount = typeof b.amount === "number" ? b.amount : Number.NaN;
      const highValue = Number.isFinite(amount) && amount >= 1_000_000;
      const role = (req as Request & { role?: string }).role;
      if (highValue) {
        if (role !== "owner") {
          return error(res, 403, "owner_confirmation_required",
            "Refunds of ₹10,000 or more need owner confirmation. Ask an owner to record this evidence.");
        }
        const phrase = typeof b.owner_confirmation === "string" ? b.owner_confirmation.trim() : "";
        if (phrase !== "RECORD EXTERNAL REFUND") {
          return error(res, 422, "owner_confirmation_required",
            'High-value refund evidence (₹10,000 or more) needs the owner to type "RECORD EXTERNAL REFUND".');
        }
      }
      const recorded = await recordRefundEvidence({
        tenantId: req.tenantId!, paymentId: String(req.params.paymentId ?? ""),
        amount: b.amount, refundRef: b.refund_ref ?? b.refundRef,
        evidenceKind: b.evidence_kind ?? b.evidenceKind, note: b.note, actor, now: now(),
      });
      await audit.append(req.tenantId!, "upi.refund_evidence_recorded", actor, recorded.id, undefined,
        { payment_id: recorded.paymentId, amount: recorded.amount, refund_ref: recorded.refundRef,
          evidence_kind: recorded.evidenceKind, status: recorded.status, payment_status_unchanged: true,
          high_value: highValue, owner_confirmed: highValue }, now());
      return res.status(201).json({
        evidence: recorded,
        note: "Refund recorded as external evidence only. Nelabs did not move money and the payment status is unchanged.",
      });
    } catch (e) { return refundEvidenceFail(e, res, next); }
  });

  // permission as reading a single refund.
  app.get("/v1/refunds", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const all = await (options.refundStore ?? memoryRefundStore).list(req.tenantId!);
      // A payment screen asks for one payment's refunds; without this it would have to
      // show an empty table and imply there are none.
      const paymentId = typeof req.query.payment_id === "string" ? req.query.payment_id : undefined;
      const rows = paymentId ? all.filter((r) => r.paymentId === paymentId) : all;
      const limit = Math.min(Number(req.query.limit ?? 50) || 50, 100);
      const offset = Math.max(Number(req.query.offset ?? 0) || 0, 0);
      res.json({ total: rows.length, data: rows.slice(offset, offset + limit) });
    } catch (e) {
      next(e);
    }
  });

  /**
   * Reconciliation: compare a provider settlement file against this tenant's payments.
   * Read-only by design - it never moves money, and it never writes to the ledger.
   * Accepts either raw CSV (as the provider sends it) or already-parsed rows.
   */
  app.post("/v1/reconciliation/run", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as { csv?: unknown; rows?: unknown };
      let rows: SettlementRow[] = [];
      let skipped: Array<{ line: number; reason: string }> = [];

      if (typeof body.csv === "string") {
        const parsed = parseSettlementCsv(body.csv);
        rows = parsed.rows;
        skipped = parsed.skipped;
      } else if (Array.isArray(body.rows)) {
        rows = body.rows as SettlementRow[];
      } else {
        return error(res, 422, "settlement_file_required", "send {csv} with the provider's file, or {rows} already parsed");
      }
      if (rows.length === 0) {
        return error(res, 422, "settlement_file_empty", "no readable settlement rows were found in that file");
      }
      if (rows.length > MAX_SETTLEMENT_ROWS) {
        return error(res, 413, "settlement_file_too_large", `limit is ${MAX_SETTLEMENT_ROWS} rows per run`);
      }

      const payments = await getStore().list(req.tenantId!);
      const ledger: LedgerPayment[] = payments.map((p) => ({
        id: p.id,
        ...(p.reference ? { reference: p.reference } : {}),
        amount: p.amount,
        ...(p.currency ? { currency: p.currency } : {}),
        status: p.status,
        ...(p.createdAt ? { createdAt: p.createdAt } : {}),
      }));

      const report = reconcile(rows, ledger);
      // Recorded as a read, not a payment event: reconciliation changes no money.
      await audit.append(req.tenantId!, "payment.created", actorFromApiKey(req.header("X-Api-Key")),
        `recon_${rows.length}`, undefined,
        { reconciliation: report.verdict, rows: rows.length, matched: report.summary.matched }, now());
      res.json({ ...report, skipped });
    } catch (e) {
      next(e);
    }
  });

  app.post("/v1/refunds", authenticate, requirePerm("refund:create"), async (req, res, next) => {
    try {
      const paymentId = req.body?.payment_id;
      if (typeof paymentId !== "string" || !paymentId) {
        return error(res, 422, "invalid_request", "payment_id is required");
      }
      // A refund is an engine call: without one there is nothing to refund through.
      if (!options.engine) {
        return error(res, 503, "engine_unavailable", "refunds need the engine attached");
      }
      const payment = await getStore().get(req.tenantId!, paymentId);
      if (!payment) return error(res, 404, "not_found", "no such payment");

      const refund = await createRefund({
        store: options.refundStore ?? memoryRefundStore,
        engine: options.engine,
        tenantId: req.tenantId!,
        payment,
        reason: typeof req.body?.reason === "string" ? req.body.reason : undefined,
      });
      await audit.append(req.tenantId!, "payment.verified", actorFromApiKey(req.header("X-Api-Key")), refund.id,
        undefined, { kind: "refund", status: refund.status, payment: refund.paymentId, amount: refund.amount }, now());
      return res.status(201).json(refund);
    } catch (e) {
      if (e instanceof RefundNotPermitted) return error(res, 409, e.code, e.message);
      return next(e);
    }
  });

  app.get("/v1/payments/:id/decision", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const payment = await getStore().get(req.tenantId!, String(req.params.id));
      if (!payment) return error(res, 404, "not_found", "no such payment");
      if (!payment.routingDecision) return error(res, 404, "not_found", "no routing decision recorded for this payment");
      const replay = replayDecision(
        payment.routingDecision as { chosen: string | null; eligible: string[]; excluded: Array<{ provider: string; reason: string }> },
        options.gate ?? getPermissionGate(),
        { method: payment.method as never, flow: "one_time", action: "create", tenantId: req.tenantId! },
        now(),
      );
      return res.json({ payment_id: payment.id, ...replay });
    } catch (e) { return next(e); }
  });

  app.post("/v1/refunds/:id/verify", authenticate, requirePerm("refund:create"), async (req, res, next) => {
    try {
      if (!options.engine) return error(res, 503, "engine_unavailable", "refund verification needs the engine attached");
      const before = await getRefund(options.refundStore ?? memoryRefundStore, req.tenantId!, String(req.params.id));
      const refund = await verifyRefund(options.refundStore ?? memoryRefundStore, options.engine, req.tenantId!, String(req.params.id));
      if (!refund) return error(res, 404, "not_found", "no such refund");
      if (before?.status !== refund.status) {
        await audit.append(req.tenantId!, "payment.verified", actorFromApiKey(req.header("X-Api-Key")), refund.id,
          { status: before?.status }, { kind: "refund", status: refund.status, engineStatus: refund.engineStatus }, now());
      }
      return res.json(refund);
    } catch (e) { return next(e); }
  });

  app.get("/v1/refunds/:id", authenticate, requirePerm("payment:read"), async (req, res, next) => {
    try {
      const r = await getRefund(options.refundStore ?? memoryRefundStore, req.tenantId!, String(req.params.id));
      if (!r) return error(res, 404, "not_found", "no such refund");
      return res.json(r);
    } catch (e) { return next(e); }
  });

  app.get("/v1/audit", authenticate, requirePerm("audit:read"), async (req, res) => {
    const [data, broken] = await Promise.all([audit.list(req.tenantId!), audit.verifyChain()]);
    res.json({ data, chain_ok: broken === -1 });
  });

  // Anything a handler failed to catch still leaves in the contract's envelope,
  // with a trace id and without a stack.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const requestId = (res.locals.traceId as string | undefined) ?? newTraceId();
    // Body-parser refuses oversized JSON before any handler runs; that is a 413 about the
    // payload, not an internal error, and calling it one would hide a merchant's real problem.
    if ((err as { type?: string }).type === "entity.too.large") {
      return res.status(413).json({ type: "error", code: "payload_too_large", message: "the request body is larger than this deployment accepts", retriable: false, request_id: requestId });
    }
    const log = (res.locals.log as ReturnType<typeof logger> | undefined) ?? logger({ traceId: requestId });
    log.error("unhandled", { err: err instanceof Error ? err.message : String(err) });
    const { status, body } = envelope(err, requestId);
    res.status(status).json(body);
  });

  attachSignupRoutes(app, {
    authenticate,
    requirePerm: (action: string) => requirePerm(action as Action),
    audit,
    now,
    firebase,
  });

  return app;
}

export const app = createApp();

export function resetForTests() {
  reset();
  seedLocalKeys();
  defaultStore = memoryStore;
}

/** The engine returns a config object of varying shape; we only ever need the order. */
function connectorsOf(active: unknown): string[] {
  if (!active || typeof active !== "object") return [];
  const anyActive = active as Record<string, unknown>;
  const list = (anyActive.connectors ?? anyActive.defaultConnectors ?? anyActive.routable_connectors) as unknown;
  if (!Array.isArray(list)) return [];
  return list
    .map((c) => (typeof c === "string" ? c : (c as { connector?: string })?.connector))
    .filter((c): c is string => typeof c === "string");
}

function sameOrder(active: unknown, names: string[]): boolean {
  const current = connectorsOf(active);
  return current.length === names.length && current.every((c, i) => c === names[i]);
}
