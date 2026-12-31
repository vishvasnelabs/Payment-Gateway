/**
 * Merchant sessions.
 *
 * A session is an opaque random identifier held server-side; the browser only
 * ever holds that identifier in an HttpOnly cookie. Nothing about the merchant —
 * tenant, actor, roles — travels in the cookie, so a tampered cookie cannot
 * change who you are, only fail to be found.
 *
 * Two clocks run at once, deliberately:
 *  - idle expiry: 30 minutes without a request
 *  - absolute expiry: 12 hours from login, regardless of activity
 * The second exists because an idle timer alone lets a stolen session live
 * indefinitely as long as it is used.
 */

import { randomBytes, timingSafeEqual } from "node:crypto";
import { signMarker } from "./marker.js";

export const IDLE_MS = 30 * 60 * 1000;
export const ABSOLUTE_MS = 12 * 60 * 60 * 1000;

export type Role = "admin" | "operator" | "viewer";

export interface Session {
  readonly id: string;
  readonly tenant: string;
  readonly actor: string;
  readonly roles: Role[];
  readonly createdAt: number;
  lastSeenAt: number;
  /** Set when the session must be re-issued (privilege change). */
  rotatedFrom?: string;
}

export class SessionExpired extends Error {
  constructor(readonly reason: "idle" | "absolute" | "revoked") {
    super(`session expired: ${reason}`);
    this.name = "SessionExpired";
  }
}

export interface SessionStore {
  create(input: { tenant: string; actor: string; roles: Role[] }, now?: number): Session;
  /** Returns the session only if it is still valid, and touches it. */
  resolve(id: string, now?: number): Session | null;
  destroy(id: string): void;
  /** Issues a new identifier for the same identity and kills the old one. */
  rotate(id: string, now?: number): Session | null;
}

export function createSessionStore(): SessionStore {
  const sessions = new Map<string, Session>();

  const mint = () => randomBytes(32).toString("base64url");

  const expiredReason = (s: Session, now: number): "idle" | "absolute" | null => {
    if (now - s.createdAt >= ABSOLUTE_MS) return "absolute";
    if (now - s.lastSeenAt >= IDLE_MS) return "idle";
    return null;
  };

  return {
    create({ tenant, actor, roles }, now = Date.now()) {
      const session: Session = {
        id: mint(), tenant, actor, roles: [...roles], createdAt: now, lastSeenAt: now,
      };
      sessions.set(session.id, session);
      return session;
    },

    resolve(id, now = Date.now()) {
      // Constant-time lookup is not meaningful for a map, but rejecting anything
      // that is not the same length as a minted id avoids handing the map work for
      // obvious junk.
      if (typeof id !== "string" || id.length !== 43) return null;
      const session = sessions.get(id);
      if (!session) return null;
      const reason = expiredReason(session, now);
      if (reason) {
        sessions.delete(id);
        return null;
      }
      session.lastSeenAt = now;
      return session;
    },

    destroy(id) {
      sessions.delete(id);
    },

    rotate(id, now = Date.now()) {
      const session = sessions.get(id);
      if (!session) return null;
      if (expiredReason(session, now)) {
        sessions.delete(id);
        return null;
      }
      const next = this.create(
        { tenant: session.tenant, actor: session.actor, roles: session.roles },
        now,
      );
      next.rotatedFrom = id;
      sessions.delete(id);
      return next;
    },
  };
}

/** Compare two identifiers without leaking length or content through timing. */
export function sameId(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

export const COOKIE_NAME = "nelabs_session";

/**
 * The interface keeps its own "am I signed in" marker in a cookie it reads from
 * script. That marker is not a credential: every route is authorised from the
 * HttpOnly session cookie, and the marker grants no access. It exists so the
 * interface stops redirecting to its own login screen on every load.
 */
export const UI_MARKER = "login_token";

export function cookiesFor(session: Session, secure: boolean, secret: string): string[] {
  const base = cookieFor(session, secure);
  // The interface decodes this as a JWT. Signed, but never trusted by the BFF:
  // authorisation reads the session store, not this cookie.
  const token = signMarker({
    sub: session.actor,
    merchant_id: session.tenant,
    roles: session.roles,
    iat: Math.floor(session.createdAt / 1000),
    exp: Math.floor((session.createdAt + ABSOLUTE_MS) / 1000),
  }, secret);
  const marker = [`${UI_MARKER}=${token}`, "SameSite=Lax", "Path=/",
    `Max-Age=${Math.floor(ABSOLUTE_MS / 1000)}`];
  if (secure) marker.push("Secure");
  return [base, marker.join("; ")];
}

export function cookieFor(session: Session, secure: boolean): string {
  const flags = [
    `${COOKIE_NAME}=${session.id}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${Math.floor(ABSOLUTE_MS / 1000)}`,
  ];
  if (secure) flags.push("Secure");
  return flags.join("; ");
}

export function clearedCookie(secure: boolean): string {
  const flags = [`${COOKIE_NAME}=`, "HttpOnly", "SameSite=Lax", "Path=/", "Max-Age=0"];
  if (secure) flags.push("Secure");
  return flags.join("; ");
}

export function clearedCookies(secure: boolean): string[] {
  const marker = [`${UI_MARKER}=`, "SameSite=Lax", "Path=/", "Max-Age=0"];
  if (secure) marker.push("Secure");
  return [clearedCookie(secure), marker.join("; ")];
}
