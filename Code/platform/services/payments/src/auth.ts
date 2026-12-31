import crypto from "node:crypto";
import type { TenantId } from "./tenancy.js";

/**
 * Authentication, authorisation and the second factor.
 *
 * Three rules:
 *   - a key is shown once and stored as a hash, so a leak of the database does
 *     not leak credentials;
 *   - the role matrix is checked on the server for every action, and an unknown
 *     action is denied rather than allowed;
 *   - MFA codes are single-use, because a code that can be replayed is a password
 *     with extra steps.
 */

export type Role = "owner" | "admin" | "operator" | "viewer" | "platform_admin";

export type Action =
  | "payment:create"
  | "payment:read"
  | "payment:verify"
  | "payment:override"
  | "refund:create"
  | "webhook:manage"
  | "key:manage"
  | "user:manage"
  | "permission:manage"
  | "provider:manage"
  | "routing:manage"
  | "merchant:manage"
  | "audit:read";

/** The matrix. Anything not listed here is denied. */
export const MATRIX: Record<Role, Action[]> = {
  owner: ["payment:create", "payment:read", "payment:verify", "payment:override", "refund:create",
          "webhook:manage", "key:manage", "user:manage", "permission:manage", "provider:manage",
          "routing:manage", "merchant:manage", "audit:read"],
  // An admin can run the merchant's day-to-day work, including its people. The escalation
  // guard lives in the route: an admin may not grant owner or admin.
  admin: ["payment:create", "payment:read", "payment:verify", "refund:create",
          "webhook:manage", "key:manage", "user:manage", "permission:manage", "provider:manage",
          "routing:manage", "audit:read"],
  operator: ["payment:create", "payment:read", "payment:verify", "refund:create"],
  viewer: ["payment:read"],
  // An operator key acts across merchants. It cannot create payments: running the platform is not the
  // same as being a merchant, and a key that does both would hide which hat is on.
  platform_admin: ["merchant:manage", "audit:read", "payment:read"],
};

export const ROLES: Role[] = ["owner", "admin", "operator", "viewer", "platform_admin"];
export const ACTIONS: Action[] = [
  "payment:create", "payment:read", "payment:verify", "payment:override", "refund:create",
  "webhook:manage", "key:manage", "user:manage", "permission:manage", "provider:manage",
  "routing:manage", "merchant:manage", "audit:read",
];

export function can(role: Role, action: Action): boolean {
  return MATRIX[role]?.includes(action) ?? false;
}

export interface ApiKeyRecord {
  id: string;
  tenantId: TenantId;
  label: string;
  role: Role;
  hash: string;
  prefix: string;
  status: "active" | "revoked";
  createdAt: string;
  revokedAt?: string | undefined;
}

const keys = new Map<string, ApiKeyRecord>();

export function hashKey(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

/** Returns the raw key exactly once. Only the hash and a prefix are kept. */
export function createApiKey(tenantId: TenantId, label: string, role: Role = "operator"): { record: ApiKeyRecord; key: string } {
  const raw = "nlbs_" + crypto.randomBytes(24).toString("base64url");
  const record: ApiKeyRecord = {
    id: "key_" + crypto.randomBytes(6).toString("base64url"),
    tenantId,
    label,
    role,
    hash: hashKey(raw),
    prefix: raw.slice(0, 12),
    status: "active",
    createdAt: new Date().toISOString(),
  };
  keys.set(record.id, record);
  return { record, key: raw };
}

export function listApiKeys(tenantId: TenantId): Omit<ApiKeyRecord, "hash">[] {
  return [...keys.values()]
    .filter((k) => k.tenantId === tenantId)
    .map(({ hash: _h, ...rest }) => rest);
}

export function revokeApiKey(tenantId: TenantId, id: string): boolean {
  const k = keys.get(id);
  if (!k || k.tenantId !== tenantId) return false;
  k.status = "revoked";
  k.revokedAt = new Date().toISOString();
  return true;
}

export function resolveKey(raw: string | undefined): { tenantId: TenantId; role: Role; keyId: string } | null {
  if (!raw) return null;
  const h = hashKey(raw);
  for (const k of keys.values()) {
    if (k.hash === h && k.status === "active") {
      return { tenantId: k.tenantId, role: k.role, keyId: k.id };
    }
  }
  return null;
}

/** Seed a literal key for local development and tests. Still stored as a hash. */
export function seedKey(raw: string, tenantId: TenantId, role: Role, label = "seeded"): ApiKeyRecord {
  const record: ApiKeyRecord = {
    id: "key_" + crypto.createHash("sha256").update(raw).digest("hex").slice(0, 8),
    tenantId, label, role, hash: hashKey(raw), prefix: raw.slice(0, 12),
    status: "active", createdAt: new Date().toISOString(),
  };
  keys.set(record.id, record);
  return record;
}

export function resetAuth(): void {
  keys.clear();
  users.clear();
  usedSteps.clear();
}

/* ------------------------------------------------------------------ MFA --- */

export interface ConsoleUser {
  id: string;
  tenantId: TenantId;
  email: string;
  role: Role;
  secret?: string | undefined;
  mfaEnabled: boolean;
}

const users = new Map<string, ConsoleUser>();
const usedSteps = new Set<string>();

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateSecret(bytes = 20): string {
  const buf = crypto.randomBytes(bytes);
  let bits = "";
  for (const b of buf) bits += b.toString(2).padStart(8, "0");
  let out = "";
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

function base32Decode(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/=+$/, "").replace(/\s/g, "");
  let bits = "";
  for (const c of clean) {
    const idx = B32.indexOf(c);
    if (idx === -1) continue;
    bits += idx.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function totp(secret: string, atSeconds: number): string {
  const counter = Math.floor(atSeconds / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", base32Decode(secret)).update(buf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const code = ((hmac[offset]! & 0x7f) << 24) | (hmac[offset + 1]! << 16) | (hmac[offset + 2]! << 8) | hmac[offset + 3]!;
  return String(code % 1_000_000).padStart(6, "0");
}

export const TOTP_WINDOW = 1; // ±30 s

/**
 * Verify a code. Returns the step that matched, or null. A step that has already
 * been used is refused, so an attacker who observes a code cannot replay it.
 */
export function verifyTotp(secret: string, code: string, atSeconds: number): number | null {
  const current = Math.floor(atSeconds / 30);
  for (let d = -TOTP_WINDOW; d <= TOTP_WINDOW; d++) {
    const step = current + d;
    if (totp(secret, step * 30) === code) {
      const key = `${secret}:${step}`;
      if (usedSteps.has(key)) return null; // replay
      usedSteps.add(key);
      return step;
    }
  }
  return null;
}

export function createUser(tenantId: TenantId, email: string, role: Role): { user: ConsoleUser; secret: string } {
  const secret = generateSecret();
  const user: ConsoleUser = {
    id: "usr_" + crypto.randomBytes(6).toString("base64url"),
    tenantId,
    email,
    role,
    secret,
    mfaEnabled: true,
  };
  users.set(user.id, user);
  return { user, secret };
}

export function findUserByEmail(tenantId: TenantId, email: string): ConsoleUser | null {
  for (const u of users.values()) if (u.tenantId === tenantId && u.email === email) return u;
  return null;
}

export function otpauthUrl(email: string, secret: string, issuer = "Nelabs"): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&period=30&digits=6`;
}
