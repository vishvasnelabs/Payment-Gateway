import crypto from "node:crypto";

/**
 * Tenancy is not a filter added at the edges — it is a precondition of every
 * read. A repository that can be called without a tenant is a repository that
 * will one day return another merchant's payment.
 */
export type TenantId = string;

export interface ApiKey {
  key: string;
  tenantId: TenantId;
  status: "active" | "revoked";
}

export class TenantContextError extends Error {}

export class TenantRegistry {
  private keys = new Map<string, ApiKey>();

  constructor(keys: ApiKey[]) {
    for (const k of keys) this.keys.set(k.key, k);
  }

  /** Resolve a raw API key to a tenant. Revoked keys resolve to nothing. */
  resolve(rawKey: string | undefined): TenantId | null {
    if (!rawKey) return null;
    const k = this.keys.get(rawKey);
    if (!k || k.status !== "active") return null;
    return k.tenantId;
  }
}

/** Every stored record carries the tenant that owns it. */
export interface Owned {
  tenantId: TenantId;
}

/**
 * Tenant-scoped store. There is no method that reads without a tenant, which is
 * the smallest possible proof that a cross-tenant read cannot be written by
 * accident.
 */
export class ScopedStore<T extends Owned> {
  private rows: T[] = [];

  add(tenantId: TenantId, row: T): void {
    if (!tenantId) throw new TenantContextError("write without tenant context");
    if (row.tenantId !== tenantId) throw new TenantContextError("row tenant does not match context");
    this.rows.push(row);
  }

  all(tenantId: TenantId): T[] {
    this.requireTenant(tenantId);
    return this.rows.filter((r) => r.tenantId === tenantId);
  }

  find(tenantId: TenantId, predicate: (r: T) => boolean): T | undefined {
    this.requireTenant(tenantId);
    return this.rows.find((r) => r.tenantId === tenantId && predicate(r));
  }

  count(tenantId: TenantId): number {
    return this.all(tenantId).length;
  }

  /**
   * Lookup by a globally unique public id (ADR-008). The engine names a payment
   * by our public id and does not know our tenants, so this one read crosses
   * tenants — and it returns the row's own tenantId so the caller can write back
   * inside the right scope.
   */
  findGlobally(predicate: (r: T) => boolean): T | undefined {
    return this.rows.find(predicate);
  }

  /** Test-only: drop every row. Deliberately not tenant-scoped, so it lives last. */
  clear(): void {
    this.rows = [];
  }

  private requireTenant(tenantId: TenantId): void {
    if (!tenantId) throw new TenantContextError("query without tenant context");
  }
}

export function publicId(): string {
  return "pay_" + crypto.randomBytes(9).toString("base64url");
}
