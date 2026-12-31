import type { TenantId } from "./tenancy.js";
import type { Role } from "./auth.js";
import { query } from "./db.js";

/**
 * The team store.
 *
 * auth.ts kept users in a Map; a restart emptied the team and two instances disagreed about
 * who existed. A member is a row now. Two interfaces, one behaviour: the memory store is for
 * tests and for a deployment without a database, the Postgres store is what production uses.
 *
 * The TOTP seed never leaves the store except on creation, where it is shown once.
 */

export interface Member {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: "invited" | "active" | "suspended";
  invitedBy: string | null;
  createdAt: string;
  lastActiveAt: string | null;
}

export interface MemberWithSecret extends Member { secret: string }

type StoredMember = MemberWithSecret & { tenantId: TenantId; passwordHash?: string; mustChangePassword?: boolean };

export interface UserStore {
  list(tenantId: TenantId): Promise<Member[]>;
  findByEmail(tenantId: TenantId, email: string): Promise<MemberWithSecret | null>;
  findById(tenantId: TenantId, id: string): Promise<Member | null>;
  create(tenantId: TenantId, input: { email: string; name: string; role: Role; secret: string; invitedBy: string; passwordHash?: string; mustChangePassword?: boolean }): Promise<Member | null>;
  setRole(tenantId: TenantId, id: string, role: Role): Promise<Member | null>;
  remove(tenantId: TenantId, id: string): Promise<boolean>;
  countOwners(tenantId: TenantId): Promise<number>;
  markActive(tenantId: TenantId, id: string): Promise<void>;
}

const strip = ({ secret: _secret, ...m }: MemberWithSecret): Member => m;

export class MemoryUserStore implements UserStore {
  private rows: StoredMember[] = [];

  async list(tenantId: TenantId) {
    return this.rows.filter((r) => r.tenantId === tenantId).map(strip);
  }
  async findByEmail(tenantId: TenantId, email: string) {
    return this.rows.find((r) => r.tenantId === tenantId && r.email === email.trim().toLowerCase()) ?? null;
  }
  async findById(tenantId: TenantId, id: string) {
    const hit = this.rows.find((r) => r.tenantId === tenantId && r.id === id);
    return hit ? strip(hit) : null;
  }
  async create(tenantId: TenantId, input: { email: string; name: string; role: Role; secret: string; invitedBy: string; passwordHash?: string; mustChangePassword?: boolean }) {
    const email = input.email.trim().toLowerCase();
    if (this.rows.some((r) => r.tenantId === tenantId && r.email === email)) return null;
    const member: StoredMember = {
      id: "usr_" + Math.random().toString(36).slice(2, 10),
      email, name: input.name, role: input.role, status: "invited",
      invitedBy: input.invitedBy, createdAt: new Date().toISOString(), lastActiveAt: null,
      secret: input.secret, tenantId,
      ...(input.passwordHash ? { passwordHash: input.passwordHash } : {}),
      ...(input.mustChangePassword ? { mustChangePassword: true } : {}),
    };
    this.rows.push(member);
    return strip(member);
  }
  async setRole(tenantId: TenantId, id: string, role: Role) {
    const hit = this.rows.find((r) => r.tenantId === tenantId && r.id === id);
    if (!hit) return null;
    hit.role = role;
    return strip(hit);
  }
  async remove(tenantId: TenantId, id: string) {
    const i = this.rows.findIndex((r) => r.tenantId === tenantId && r.id === id);
    if (i < 0) return false;
    this.rows.splice(i, 1);
    return true;
  }
  async countOwners(tenantId: TenantId) {
    return this.rows.filter((r) => r.tenantId === tenantId && r.role === "owner").length;
  }
  async markActive() { /* the memory store has no sessions to record */ }
  reset() { this.rows = []; }
}

type Row = Record<string, unknown>;

const toMember = (r: Row): MemberWithSecret => ({
  id: String(r.id),
  email: String(r.email),
  name: String(r.name ?? ""),
  role: String(r.role) as Role,
  status: String(r.status) as Member["status"],
  invitedBy: (r.invited_by as string | null) ?? null,
  createdAt: new Date(String(r.created_at)).toISOString(),
  lastActiveAt: r.last_active_at ? new Date(String(r.last_active_at)).toISOString() : null,
  secret: String(r.totp_secret),
});

export class PgUserStore implements UserStore {
  async list(tenantId: TenantId): Promise<Member[]> {
    const rows = await query(tenantId,
      `SELECT id, email, name, role, status, invited_by, created_at, last_active_at, totp_secret
         FROM console_user WHERE merchant_id = $1 ORDER BY created_at ASC`);
    return rows.map((r) => strip(toMember(r)));
  }

  async findByEmail(tenantId: TenantId, email: string): Promise<MemberWithSecret | null> {
    const rows = await query(tenantId,
      `SELECT id, email, name, role, status, invited_by, created_at, last_active_at, totp_secret
         FROM console_user WHERE merchant_id = $1 AND email = $2`,
      [email.trim().toLowerCase()]);
    return rows[0] ? toMember(rows[0]) : null;
  }

  async findById(tenantId: TenantId, id: string): Promise<Member | null> {
    const rows = await query(tenantId,
      `SELECT id, email, name, role, status, invited_by, created_at, last_active_at, totp_secret
         FROM console_user WHERE merchant_id = $1 AND id = $2`, [id]);
    return rows[0] ? strip(toMember(rows[0])) : null;
  }

  async create(
    tenantId: TenantId,
    input: { email: string; name: string; role: Role; secret: string; invitedBy: string; passwordHash?: string; mustChangePassword?: boolean },
  ): Promise<Member | null> {
    const rows = await query(tenantId,
      `INSERT INTO console_user (id, merchant_id, email, name, role, status, totp_secret, invited_by, password_hash, must_change_password)
       VALUES ($2, $1, $3, $4, $5, 'invited', $6, $7, $8, $9)
       ON CONFLICT (merchant_id, email) DO NOTHING
       RETURNING id, email, name, role, status, invited_by, created_at, last_active_at, totp_secret`,
      ["usr_" + Math.random().toString(36).slice(2, 10), input.email.trim().toLowerCase(),
       input.name.trim(), input.role, input.secret, input.invitedBy, input.passwordHash ?? null,
       input.mustChangePassword ?? false]);
    return rows[0] ? strip(toMember(rows[0])) : null;
  }

  async setRole(tenantId: TenantId, id: string, role: Role): Promise<Member | null> {
    const rows = await query(tenantId,
      `UPDATE console_user SET role = $3 WHERE merchant_id = $1 AND id = $2
       RETURNING id, email, name, role, status, invited_by, created_at, last_active_at, totp_secret`, [id, role]);
    return rows[0] ? strip(toMember(rows[0])) : null;
  }

  async remove(tenantId: TenantId, id: string): Promise<boolean> {
    const rows = await query(tenantId,
      `DELETE FROM console_user WHERE merchant_id = $1 AND id = $2 RETURNING id`, [id]);
    return rows.length > 0;
  }

  async countOwners(tenantId: TenantId): Promise<number> {
    const rows = await query<{ n: string }>(tenantId,
      `SELECT count(*)::text AS n FROM console_user WHERE merchant_id = $1 AND role = 'owner'`, []);
    return Number(rows[0]?.n ?? 0);
  }

  async markActive(tenantId: TenantId, id: string): Promise<void> {
    await query(tenantId, `UPDATE console_user SET status = 'active', last_active_at = now() WHERE merchant_id = $1 AND id = $2`, [id]);
  }
}
