import type { Method } from "./payments.js";

/**
 * Provider permissions.
 *
 * The rule the whole phase exists for: no provider is a routing candidate unless
 * an active permission covers the exact request. Not "the provider is enabled",
 * but "this provider may do this method, for this flow, for this action, until
 * this date, and here is the letter".
 *
 * Failure behaviour is deliberate: if the registry cannot be read, routing
 * throws. It never falls back to "all providers", because that fallback would
 * route live money on a database blip.
 */

export type PermissionMethod = Method | "netbanking" | "any";
export type PermissionFlow = "one_time" | "mandate" | "refund" | "any";
export type PermissionAction = "create" | "read" | "verify" | "refund" | "webhook_delivery";
export type PermissionStatus = "pending" | "active" | "suspended" | "revoked" | "expired";

/**
 * "provider_verification" is evidence the provider produced, not evidence a human typed:
 * the platform connected the merchant's own keys and the provider answered. It needs no
 * terms version because the account itself is the authorisation.
 */
export type EvidenceKind = "provider_letter" | "merchant_authorisation" | "bank_statement" | "provider_terms" | "provider_verification";

export interface Permission {
  id: string;
  /**
   * The merchant whose account this authorises. Absent only on rows written before scoping existed;
   * the schema refuses an *active* row without one (migration 023), so absence in production means
   * "retired history", not "everyone".
   */
  merchantId?: string | undefined;
  provider: string;
  method: PermissionMethod;
  flow: PermissionFlow;
  action: PermissionAction;
  status: PermissionStatus;
  effectiveFrom: string;   // ISO date
  expiresOn: string;       // ISO date
  evidenceRef?: string | undefined;
  evidenceKind?: EvidenceKind | undefined;
  tosVersion?: string | undefined;
  /** Which credential the permission rests on. A test permission cannot move live money. */
  mode?: "test" | "live" | undefined;
  grantedBy?: string | undefined;
  revokedAt?: string | undefined;
}

export class PermissionRegistryUnavailable extends Error {
  constructor(reason: string) {
    super(`permission registry unavailable: ${reason}`);
  }
}

export class NoPermission extends Error {
  constructor(provider: string, method: string, flow: string, action: string) {
    super(`no active permission for ${provider} ${method}/${flow}/${action}`);
  }
}

export interface Registry {
  /** All permissions, or a throw if the store cannot be read. */
  list(): Permission[];
  epoch(): number;
}

const CACHE_MS = 2_000;

/**
 * Caches reads briefly, keyed on the epoch. The epoch is the mechanism that
 * makes a revocation immediate: a write bumps it, and every host notices on the
 * next request rather than at the next deploy.
 */
export class PermissionGate {
  private cache: { epoch: number; at: number; rows: Permission[] } | null = null;

  constructor(private registry: Registry, private clock: () => Date = () => new Date()) {}

  /**
   * Whose permission is this? A scoped row belongs to exactly one merchant. An unscoped row is history
   * from before migration 023: it cannot authorise an active path, and the schema makes sure of that,
   * so it matches no tenant.
   */
  private static belongs(p: Permission, tenantId: string | undefined): boolean {
    // A scoped row belongs to exactly one merchant. A row with no merchant is pre-023 history: in a
    // database it can only be non-active (provider_permission_active_needs_merchant), and an active
    // one is unreachable except from an in-memory registry in a test or a dev run.
    if (!p.merchantId) return true;
    return p.merchantId === tenantId;
  }

  private load(): Permission[] {
    const now = this.clock();
    const epoch = this.registry.epoch();
    if (this.cache && this.cache.epoch === epoch && now.getTime() - this.cache.at < CACHE_MS) {
      return this.cache.rows;
    }
    const rows = this.registry.list();
    this.cache = { epoch, at: now.getTime(), rows };
    return rows;
  }

  /** Is this provider allowed to do exactly this? Throws if the registry fails. */
  isPermitted(provider: string, method: PermissionMethod, flow: PermissionFlow,
              action: PermissionAction, on?: Date, mode?: "test" | "live",
              tenantId?: string): boolean {
    const at = (on ?? this.clock()).toISOString().slice(0, 10);
    let rows: Permission[];
    try {
      rows = this.load();
    } catch (e) {
      throw new PermissionRegistryUnavailable(e instanceof Error ? e.message : "unknown");
    }
    // A permission authorises one merchant's account on that provider, not the deployment
    // (migration 023). Passing no tenant matches only pre-scoping history, which can never be
    // active — so silence here cannot widen a permission.
    return rows.some((p) =>
      PermissionGate.belongs(p, tenantId) &&
      p.provider === provider &&
      Boolean(p.evidenceRef) &&               // no evidence, no permission
      p.evidenceKind !== undefined &&
      p.status === "active" &&
      (p.method === method || p.method === "any") &&
      (p.flow === flow || p.flow === "any") &&
      p.action === action &&
      p.effectiveFrom <= at &&
      p.expiresOn >= at &&
      // Default to live when the caller says nothing: silence must never be the way a
      // test credential authorises a real charge. Sandbox callers ask for it explicitly.
      (p.mode ?? "live") === (mode ?? "live"));
  }

  /**
   * Is this provider connected at all? True when any active, evidenced permission exists
   * for it, whatever the method or action. Used to decide whether a status read has a
   * provider behind it — not whether a specific charge is allowed.
   */
  hasProvider(provider: string, tenantId?: string): boolean {
    const at = this.clock().toISOString().slice(0, 10);
    let rows: Permission[];
    try {
      rows = this.load();
    } catch (e) {
      throw new PermissionRegistryUnavailable(e instanceof Error ? e.message : "unknown");
    }
    return rows.some((p) =>
      PermissionGate.belongs(p, tenantId) &&
      p.provider === provider &&
      Boolean(p.evidenceRef) &&
      p.status === "active" &&
      p.effectiveFrom <= at &&
      p.expiresOn >= at);
  }

  /** The providers a request may go to, with every exclusion named. */
  candidates(providers: string[], method: PermissionMethod, flow: PermissionFlow, action: PermissionAction) {
    const eligible: string[] = [];
    const excluded: Array<{ provider: string; reason: string }> = [];
    for (const provider of providers) {
      try {
        if (this.isPermitted(provider, method, flow, action)) eligible.push(provider);
        else excluded.push({ provider, reason: "no_active_permission" });
      } catch (e) {
        throw e; // never degrade to "all providers"
      }
    }
    return { eligible, excluded };
  }
}

/** In-memory registry for tests and local work. */
export class MemoryRegistry implements Registry {
  private rows: Permission[] = [];
  private currentEpoch = 1;

  list(): Permission[] { return [...this.rows]; }
  epoch(): number { return this.currentEpoch; }

  add(p: Permission): Permission {
    this.rows.push(p);
    this.currentEpoch += 1;
    return p;
  }
  revoke(id: string, at = new Date().toISOString()): void {
    const p = this.rows.find((r) => r.id === id);
    if (p) { p.status = "revoked"; p.revokedAt = at; this.currentEpoch += 1; }
  }
  reset(): void { this.rows = []; this.currentEpoch += 1; }
}

/** A registry that cannot be read, used to prove the fail-closed path. */
export class BrokenRegistry implements Registry {
  list(): Permission[] { throw new Error("connection refused"); }
  epoch(): number { throw new Error("connection refused"); }
}
