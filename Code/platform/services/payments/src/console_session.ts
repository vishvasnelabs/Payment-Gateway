import crypto from "node:crypto";
import { query, systemQuery } from "./db.js";
import type { TenantId } from "./tenancy.js";
import type { Role } from "./auth.js";

/**
 * Console sessions.
 *
 * A session is "this person, in this workspace". One person can hold several — that is what makes a
 * workspace switcher possible without inventing a second login — and each is a separate row from the
 * console_user they belong to.
 *
 * The raw token exists exactly once, in the response that creates it. What is stored is its hash, so a
 * database read cannot be turned into a sign-in.
 */

const TTL_HOURS = 12;

export interface SessionWorkspace { merchantId: string; name: string; role: Role; active: boolean }

export interface IssuedSession { token: string; expiresAt: string; merchantId: string; role: Role }

export interface ResolvedSession {
  mustChangePassword?: boolean; userId: string; merchantId: string; role: Role; email: string }

const hash = (token: string): string => crypto.createHash("sha256").update(token).digest("hex");
const newToken = (): string => "cs_" + crypto.randomBytes(24).toString("base64url");

export const sessionRepo = {
  /** Issue for a membership the caller has already verified. */
  async issue(userId: string, merchantId: TenantId, role: Role, now: Date = new Date()): Promise<IssuedSession> {
    const token = newToken();
    const expires = new Date(now.getTime() + TTL_HOURS * 3_600_000);
    await query(merchantId,
      `INSERT INTO console_session (id, merchant_id, user_id, token_hash, expires_at)
       VALUES ($2, $1, $3, $4, $5)`,
      [`cs_${crypto.randomBytes(8).toString("hex")}`, userId, hash(token), expires.toISOString()]);
    return { token, expiresAt: expires.toISOString(), merchantId, role };
  },

  /** Resolve a raw token to who and where. Suspended merchants and expired rows resolve to nothing. */
  async resolve(token: string): Promise<ResolvedSession | null> {
    const { poolFor } = await import("./db.js");
    const { databaseUrl } = await import("./config.js");
    const url = databaseUrl();
    if (!url || !token.startsWith("cs_")) return null;
    const res = await poolFor(url).query(
      `SELECT s.user_id, s.merchant_id, s.expires_at, s.revoked_at, u.role, u.email, u.status AS user_status, u.must_change_password, m.status AS merchant_status
         FROM console_session s
         JOIN console_user u ON u.id = s.user_id
         JOIN merchant m ON m.id = s.merchant_id
        WHERE s.token_hash = $1 LIMIT 1`, [hash(token)]);
    const r = res.rows[0];
    if (!r) return null;
    if (r.revoked_at) return null;
    if (new Date(r.expires_at).getTime() <= Date.now()) return null;
    if (r.merchant_status !== "active") return null;
    if (r.user_status !== "active") return null;
    // The token is the lookup key here, not the tenant: a session read happens before a workspace is known.
    await systemQuery(`UPDATE console_session SET last_seen_at = now() WHERE token_hash = $1`, [hash(token)]);
    return { userId: r.user_id, merchantId: r.merchant_id, role: r.role as Role, email: r.email,
      mustChangePassword: Boolean(r.must_change_password) };
  },

  async revoke(token: string): Promise<void> {
    const { poolFor } = await import("./db.js");
    const { databaseUrl } = await import("./config.js");
    const url = databaseUrl();
    if (!url) return;
    await poolFor(url).query(`UPDATE console_session SET revoked_at = now() WHERE token_hash = $1`, [hash(token)]);
  },

  /**
   * Every workspace this person can open.
   *
   * Membership is an email with a console_user row in that merchant: the same address may appear in
   * several, which is exactly how one person works across two businesses.
   */
  async workspaces(email: string): Promise<SessionWorkspace[]> {
    const rows = await systemQuery<{ merchant_id: string; name: string; role: Role; status: string }>(
      `SELECT u.merchant_id, m.name, u.role, m.status
         FROM console_user u JOIN merchant m ON m.id = u.merchant_id
        WHERE lower(u.email) = lower($1) AND u.status = 'active'
        ORDER BY m.created_at ASC`, [email]);
    return rows.map((r) => ({ merchantId: r.merchant_id, name: r.name, role: r.role, active: r.status === "active" }));
  },

  /**
   * The sessions this person currently holds in this workspace, for the security page. A session that is
   * expired or revoked is not listed: "active sessions" that includes dead ones is a worse lie than none.
   */
  /** The row a raw token belongs to, so a list can say "this one". */
  async idForToken(token: string): Promise<string | null> {
    if (!token.startsWith("cs_")) return null;
    const rows = await systemQuery<{ id: string }>(`SELECT id FROM console_session WHERE token_hash = $1`, [hash(token)]);
    return rows[0]?.id ?? null;
  },

  async listForUser(userId: string, merchantId: TenantId, currentId: string | null = null): Promise<Array<{
    id: string; issuedAt: string; lastSeenAt: string | null; expiresAt: string; current: boolean;
  }>> {
    const rows = await query<{ id: string; issued_at: string; last_seen_at: string | null; expires_at: string }>(merchantId,
      `SELECT id, issued_at, last_seen_at, expires_at FROM console_session
        WHERE user_id = $2 AND merchant_id = $1 AND revoked_at IS NULL AND expires_at > now()
        ORDER BY COALESCE(last_seen_at, issued_at) DESC`, [userId]);
    return rows.map((r) => ({
      id: r.id, issuedAt: r.issued_at, lastSeenAt: r.last_seen_at, expiresAt: r.expires_at,
      current: currentId !== null && r.id === currentId,
    }));
  },

  /** End one of this person's own sessions. Someone else's session is not addressable. */
  async revokeOwn(userId: string, merchantId: TenantId, sessionId: string): Promise<boolean> {
    const rows = await query<{ id: string }>(merchantId,
      `UPDATE console_session SET revoked_at = now()
        WHERE id = $2 AND user_id = $3 AND merchant_id = $1 AND revoked_at IS NULL
        RETURNING id`, [sessionId, userId]);
    return rows.length > 0;
  },

  async hasMembership(email: string, merchantId: string): Promise<Role | null> {
    const rows = await systemQuery<{ role: Role }>(
      `SELECT role FROM console_user WHERE lower(email) = lower($1) AND merchant_id = $2 AND status = 'active'`,
      [email, merchantId]);
    return rows[0]?.role ?? null;
  },
};
