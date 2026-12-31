/**
 * A signed marker the interface can read.
 *
 * The interface stores its "signed in" state as a JWT in a script-readable cookie
 * and decodes it client-side. Our authority is the HttpOnly session cookie; this
 * marker exists so the interface stops redirecting to its own login screen.
 *
 * It is signed (HS256) rather than unsigned, because an unsigned token invites the
 * next person to add a check that trusts it. Nothing in the BFF trusts this token:
 * authorisation reads the session store.
 */

import { createHmac } from "node:crypto";

const b64url = (input: Buffer | string): string =>
  Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export interface MarkerClaims {
  sub: string;
  merchant_id: string;
  roles: string[];
  iat: number;
  exp: number;
}

export function signMarker(claims: MarkerClaims, secret: string): string {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify(claims));
  const signature = b64url(
    createHmac("sha256", secret).update(`${header}.${payload}`).digest(),
  );
  return `${header}.${payload}.${signature}`;
}

/** Verifies a marker. Used by tests and by anything that wants to read the claims. */
export function verifyMarker(token: string, secret: string): MarkerClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts as [string, string, string];
  const expected = b64url(createHmac("sha256", secret).update(`${header}.${payload}`).digest());
  if (signature !== expected) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64").toString("utf8")) as MarkerClaims;
    if (typeof claims.exp === "number" && claims.exp * 1000 < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}
