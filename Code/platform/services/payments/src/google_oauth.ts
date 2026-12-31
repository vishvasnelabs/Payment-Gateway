import crypto from "node:crypto";
import { systemQuery } from "./db.js";
import { firebaseStatus, type FirebaseStatus } from "./firebase.js";

/**
 * Server-side Google OAuth 2.0 (authorization-code) for Nelabs sign-in.
 * The browser is redirected to Google and back to the console callback; tokens are exchanged and
 * verified entirely on the server. The browser receives only the existing Nelabs session cookie.
 */

export interface GoogleOAuthStatus {
  enabled: boolean;
  clientConfigured: boolean;
  redirectUri: string | null;
  problem: string | null;
}

function config(): { clientId: string; clientSecret: string; redirectUri: string } {
  const clientId = (process.env.GOOGLE_OAUTH_CLIENT_ID ?? "").trim();
  const clientSecret = (process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? "").trim();
  const base = (process.env.PUBLIC_BASE_URL || "http://localhost:8787").replace(/\/+$/, "");
  const redirectUri = (process.env.GOOGLE_OAUTH_REDIRECT_URI ?? "").trim() || `${base}/api/auth/google/callback`;
  return { clientId, clientSecret, redirectUri };
}

export function googleOAuthStatus(fb: FirebaseStatus = firebaseStatus()): GoogleOAuthStatus {
  const { clientId, clientSecret, redirectUri } = config();
  const clientConfigured = Boolean(clientId && clientSecret);
  let problem: string | null = null;
  if (!clientConfigured) problem = "Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET to enable Google sign-in.";
  else if (fb.mode === "legacy") problem = "Google sign-in needs Firebase Auth mode hybrid or firebase.";
  else if (!fb.ready) problem = fb.problem || "Firebase is not configured.";
  return { enabled: problem === null, clientConfigured, redirectUri: clientConfigured ? redirectUri : null, problem };
}

export async function createGoogleAuthUrl(fb: FirebaseStatus = firebaseStatus()): Promise<{ url: string; state: string }> {
  const status = googleOAuthStatus(fb);
  if (!status.enabled) throw Object.assign(new Error(status.problem ?? "Google sign-in is not configured."), { code: "google_unavailable", status: 409 });
  const { clientId, redirectUri } = config();
  const state = crypto.randomBytes(24).toString("base64url");
  const expires = new Date(Date.now() + 10 * 60_000);
  await systemQuery(
    `INSERT INTO google_oauth_state (state, expires_at) VALUES ($1, $2)`, [state, expires.toISOString()]);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "online",
    prompt: "select_account",
  });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, state };
}

export async function consumeGoogleState(state: string): Promise<boolean> {
  if (!state) return false;
  const rows = await systemQuery<{ state: string }>(
    `UPDATE google_oauth_state SET used_at = now()
      WHERE state = $1 AND used_at IS NULL AND expires_at > now() RETURNING state`, [state]);
  return rows.length > 0;
}

export async function exchangeGoogleCode(code: string): Promise<string> {
  const status = googleOAuthStatus();
  if (!status.enabled) throw Object.assign(new Error(status.problem ?? "Google sign-in is not configured."), { code: "google_unavailable", status: 409 });
  const { clientId, clientSecret, redirectUri } = config();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code, client_id: clientId, client_secret: clientSecret,
      redirect_uri: redirectUri, grant_type: "authorization_code",
    }).toString(),
  });
  const body = await res.json().catch(() => ({})) as { id_token?: string; error?: string; error_description?: string };
  if (!res.ok || !body.id_token) {
    throw Object.assign(new Error("Google did not return a verified identity token."), { code: "google_exchange_failed", status: 502 });
  }
  return body.id_token;
}
