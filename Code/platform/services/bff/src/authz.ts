/**
 * Authorisation.
 *
 * One registry decides who may call what. A route that is not in the registry is
 * refused — the default has to be deny, because the failure mode of the opposite
 * is a merchant reaching an endpoint nobody remembered to protect.
 *
 * These rules implement the four tests agreed in Decision 2:
 *   1. every route declares a role; undeclared routes are refused
 *   2. tenant comes from the session, never from the request
 *   3. admin paths are refused for merchants here, not only hidden in the interface
 *   4. nothing here is reachable without a session
 */

import type { Role, Session } from "./session.js";

export interface RouteRule {
  method: "GET" | "POST" | "DELETE";
  /** Exact path or a prefix ending in `*`. */
  path: string;
  roles: Role[];
  /** Administrative surface: never reachable by a merchant, whatever the role. */
  adminOnly?: boolean;
  /** Development-only scaffolding, refused in production. */
  devOnly?: boolean;
}

const ALL: Role[] = ["admin", "operator", "viewer"];
const WRITERS: Role[] = ["admin", "operator"];

export const ROUTES: RouteRule[] = [
  { method: "POST", path: "/api/_dev/session", roles: ALL, devOnly: true },
  { method: "POST", path: "/api/session/logout", roles: ALL },
  { method: "GET", path: "/api/session/me", roles: ALL },
  { method: "GET", path: "/api/user", roles: ALL },

  { method: "GET", path: "/api/payments/list", roles: ALL },
  { method: "GET", path: "/api/payments/*", roles: ALL },
  { method: "GET", path: "/api/payments/pending", roles: ALL },
  { method: "POST", path: "/api/payments/*", roles: WRITERS },
  { method: "GET", path: "/api/refunds", roles: ALL },
  { method: "GET", path: "/api/refunds/*", roles: ALL },
  { method: "POST", path: "/api/refunds", roles: WRITERS },
  { method: "GET", path: "/api/permissions/list", roles: ALL },
  { method: "GET", path: "/api/providers/list", roles: ALL },
  { method: "GET", path: "/api/api_keys/list", roles: ["admin"] },
  { method: "GET", path: "/api/webhooks/list", roles: ["admin", "operator"] },

  // Administrative surface. Present so the refusal is explicit and testable, even
  // though no merchant build links to it.
  { method: "GET", path: "/api/admin/*", roles: [], adminOnly: true },
  { method: "POST", path: "/api/admin/*", roles: [], adminOnly: true },

  // Never exposed by the interface; declared so they cannot be added silently.
  { method: "POST", path: "/api/refunds/*", roles: WRITERS },
  { method: "GET", path: "/api/refunds/*", roles: ALL },
];

export type Decision =
  | { allowed: true }
  | { allowed: false; status: 401 | 403 | 404; code: "unauthenticated" | "forbidden" | "route_undeclared" };

const matches = (rule: RouteRule, method: string, path: string): boolean => {
  if (rule.method !== method) return false;
  if (rule.path.endsWith("*")) return path.startsWith(rule.path.slice(0, -1));
  return rule.path === path;
};

export interface AuthzContext {
  method: string;
  path: string;
  session: Session | null;
  isProduction: boolean;
}

export function decide({ method, path, session, isProduction }: AuthzContext): Decision {
  if (!session) return { allowed: false, status: 401, code: "unauthenticated" };

  const rule = ROUTES.find((r) => matches(r, method, path));
  if (!rule) return { allowed: false, status: 403, code: "route_undeclared" };

  if (rule.devOnly && isProduction) return { allowed: false, status: 404, code: "route_undeclared" };

  if (rule.adminOnly) {
    // Even an admin session is refused here: this is the operator build's surface,
    // served by a different process, and a merchant session must never reach it.
    return { allowed: false, status: 403, code: "forbidden" };
  }

  if (!rule.roles.some((r) => session.roles.includes(r))) {
    return { allowed: false, status: 403, code: "forbidden" };
  }

  return { allowed: true };
}

/** Roles a route requires, for the audit line and for reviewing the matrix. */
export function roleFor(method: string, path: string): RouteRule | undefined {
  return ROUTES.find((r) => matches(r, method, path));
}
