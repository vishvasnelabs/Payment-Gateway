import fs from "node:fs";

/**
 * Firebase Authentication — configuration and ID-token verification.
 *
 * Nelabs stays the source of truth for people, merchants, roles and sessions. Firebase is the identity
 * provider: it owns the credential and the verification email. A Firebase ID token is only ever accepted
 * after this module has verified its signature with the Admin SDK; nothing the browser says about itself
 * (email, role, merchant) is trusted.
 *
 * Server-mediated on purpose:
 *   - the browser never receives or stores a Firebase token; the console keeps its own HttpOnly session;
 *   - the Web API key and the service-account key stay on the server.
 */

export type AuthMode = "legacy" | "hybrid" | "firebase";

export function authMode(): AuthMode {
  const v = (process.env.FIREBASE_AUTH_MODE ?? "legacy").trim().toLowerCase();
  return v === "hybrid" || v === "firebase" ? v : "legacy";
}

export interface FirebaseSettings {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  serviceAccountFile: string;
  webApiKey: string;
}

function readServiceAccountFile(): { projectId: string; clientEmail: string; privateKey: string } | null {
  const file = (process.env.FIREBASE_SERVICE_ACCOUNT_FILE ?? "").trim();
  if (!file) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { project_id?: string; client_email?: string; private_key?: string };
    return {
      projectId: raw.project_id ?? "",
      clientEmail: raw.client_email ?? "",
      privateKey: raw.private_key ?? "",
    };
  } catch {
    return null;
  }
}

export function firebaseSettings(): FirebaseSettings {
  const inline = {
    projectId: (process.env.FIREBASE_PROJECT_ID ?? "").trim(),
    clientEmail: (process.env.FIREBASE_CLIENT_EMAIL ?? "").trim(),
    privateKey: (process.env.FIREBASE_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim(),
  };
  const fromFile = readServiceAccountFile();
  const projectId = fromFile?.projectId || inline.projectId;
  const clientEmail = fromFile?.clientEmail || inline.clientEmail;
  const privateKey = fromFile?.privateKey || inline.privateKey;
  return {
    projectId,
    clientEmail,
    privateKey,
    serviceAccountFile: (process.env.FIREBASE_SERVICE_ACCOUNT_FILE ?? "").trim(),
    webApiKey: (process.env.FIREBASE_WEB_API_KEY ?? "").trim(),
  };
}

export interface FirebaseStatus {
  mode: AuthMode;
  /** Admin SDK can verify ID tokens (service account present and readable). */
  adminConfigured: boolean;
  /** Identity Toolkit calls (sign up / sign in / send email) can be made. */
  restConfigured: boolean;
  /** Both halves present: the integration can actually run. */
  ready: boolean;
  projectId: string | null;
  /** A named reason when not ready; never contains key material. */
  problem: string | null;
}

export function firebaseStatus(): FirebaseStatus {
  const s = firebaseSettings();
  const admin = Boolean(s.projectId && s.clientEmail && s.privateKey);
  const rest = Boolean(s.webApiKey);
  const mode = authMode();
  let problem: string | null = null;
  if (!admin) problem = "service account is not configured (FIREBASE_SERVICE_ACCOUNT_FILE or FIREBASE_PROJECT_ID/CLIENT_EMAIL/PRIVATE_KEY)";
  else if (!rest) problem = "FIREBASE_WEB_API_KEY is missing, so sign-up/sign-in/reset cannot call Identity Toolkit";
  else if (mode === "legacy") problem = "FIREBASE_AUTH_MODE is legacy; Firebase is configured but not used";
  return {
    mode,
    adminConfigured: admin,
    restConfigured: rest,
    ready: admin && rest,
    projectId: s.projectId || null,
    problem,
  };
}

export class FirebaseNotConfigured extends Error {
  constructor(message = "Firebase is not configured on this deployment") {
    super(message);
  }
}

let adminAuth: import("firebase-admin/auth").Auth | null = null;

/** Lazily initialise the Admin SDK; only ever called for a token that must be verified. */
async function admin(): Promise<import("firebase-admin/auth").Auth> {
  if (adminAuth) return adminAuth;
  const s = firebaseSettings();
  if (!s.projectId || !s.clientEmail || !s.privateKey) throw new FirebaseNotConfigured(firebaseStatus().problem ?? undefined);
  const { initializeApp, getApps, cert } = await import("firebase-admin/app");
  const { getAuth } = await import("firebase-admin/auth");
  const app = getApps().length ? getApps()[0]! : initializeApp({
    credential: cert({ projectId: s.projectId, clientEmail: s.clientEmail, privateKey: s.privateKey }),
    projectId: s.projectId,
  });
  adminAuth = getAuth(app);
  return adminAuth;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  disabled: boolean;
  signInProvider: string | null;
}

/**
 * Verify an ID token. `checkRevoked` is on, so a token for a user whose sessions were revoked (password
 * reset, disabled account) stops working before its natural expiry.
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  if (!idToken || idToken.split(".").length !== 3) throw new FirebaseNotConfigured("that is not a Firebase ID token");
  const auth = await admin();
  let decoded: import("firebase-admin/auth").DecodedIdToken;
  try {
    decoded = await auth.verifyIdToken(idToken, true);
  } catch (e) {
    const err = new Error(`Firebase rejected the ID token: ${e instanceof Error ? e.message : String(e)}`) as Error & { code?: string };
    err.code = "firebase_token_invalid";
    throw err;
  }
  const user = await auth.getUser(decoded.uid);
  return {
    uid: decoded.uid,
    email: user.email ?? decoded.email ?? null,
    emailVerified: Boolean(decoded.email_verified ?? user.emailVerified),
    disabled: Boolean(user.disabled),
    signInProvider: typeof decoded.firebase?.sign_in_provider === "string" ? decoded.firebase.sign_in_provider : null,
  };
}

/** Used by `npm run firebase:check` to prove the service account really reaches the project. */
export async function checkFirebaseProject(): Promise<{ projectId: string; reachable: boolean; userCountSample: number }> {
  const auth = await admin();
  const page = await auth.listUsers(1);
  return { projectId: firebaseSettings().projectId, reachable: true, userCountSample: page.users.length };
}

/* ── Identity Toolkit (server-side only; the browser never sees these requests) ───────────────── */

const IDENTITY = "https://identitytoolkit.googleapis.com/v1";

export class FirebaseRestError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message);
  }
}

async function rest(path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const key = firebaseSettings().webApiKey;
  if (!key) throw new FirebaseNotConfigured("FIREBASE_WEB_API_KEY is missing");
  const res = await fetch(`${IDENTITY}/${path}?key=${encodeURIComponent(key)}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string }; [k: string]: unknown };
  if (!res.ok || json.error) {
    const raw = json.error?.message ?? `identity toolkit answered ${res.status}`;
    const code = raw.split(" ")[0] ?? "firebase_error";
    throw new FirebaseRestError(raw, code, res.status);
  }
  return json;
}

export interface FirebaseSignIn {
  uid: string;
  idToken: string;
  email: string | null;
  emailVerified: boolean;
}

export async function firebaseSignUp(email: string, password: string, displayName?: string): Promise<FirebaseSignIn> {
  const out = await rest("accounts:signUp", { email, password, returnSecureToken: true });
  if (displayName) {
    // Best effort; the name is also stored in Nelabs, which is the display source of truth.
    await rest("accounts:update", { idToken: out.idToken, displayName }).catch(() => {});
  }
  return { uid: String(out.localId), idToken: String(out.idToken), email: String(out.email ?? email),
    emailVerified: Boolean(out.emailVerified ?? false) };
}

export async function firebaseSignIn(email: string, password: string): Promise<FirebaseSignIn> {
  const out = await rest("accounts:signInWithPassword", { email, password, returnSecureToken: true });
  return { uid: String(out.localId), idToken: String(out.idToken), email: String(out.email ?? email),
    emailVerified: Boolean(out.emailVerified ?? false) };
}

export async function firebaseSignInWithIdp(idToken: string, requestUri: string, providerId = "google.com"): Promise<FirebaseSignIn> {
  const out = await rest("accounts:signInWithIdp", {
    postBody: `id_token=${encodeURIComponent(idToken)}&providerId=${encodeURIComponent(providerId)}`,
    requestUri, returnSecureToken: true,
  });
  return { uid: String(out.localId), idToken: String(out.idToken),
    email: out.email ? String(out.email) : null, emailVerified: Boolean(out.emailVerified ?? true) };
}

export async function sendFirebaseVerificationEmail(idToken: string, continueUrl?: string): Promise<void> {
  await rest("accounts:sendOobCode", { requestType: "VERIFY_EMAIL", idToken, ...(continueUrl ? { continueUrl } : {}) });
}

export async function sendFirebasePasswordReset(email: string, continueUrl?: string): Promise<void> {
  await rest("accounts:sendOobCode", { requestType: "PASSWORD_RESET", email, ...(continueUrl ? { continueUrl } : {}) });
}

/**
 * A local-password account that asks for a reset needs a Firebase identity for Firebase to email it.
 * If the address has no Firebase user yet, create a passwordless one; the reset link the user opens
 * sets the password and marks the email verified, after which the ordinary verified-Firebase login
 * links the existing Nelabs identity. An existing Firebase user is left untouched (including its
 * password and verification state) — requesting a reset never changes credentials by itself.
 */
export async function ensureFirebaseResetAccount(email: string): Promise<void> {
  const auth = await admin();
  const key = email.trim().toLowerCase();
  try {
    await auth.getUserByEmail(key);
    return;
  } catch (e) {
    if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
  }
  try {
    await auth.createUser({ email: key });
  } catch (e) {
    if ((e as { code?: string }).code !== "auth/email-already-exists") throw e;
  }
}

/** A fresh verification link, for support/resend paths that cannot trigger Firebase's own mailer. */
export async function generateFirebaseVerificationLink(email: string, continueUrl?: string): Promise<string> {
  const auth = await admin();
  return auth.generateEmailVerificationLink(email, continueUrl
    ? { url: continueUrl, handleCodeInApp: false } : undefined);
}

export async function setFirebasePassword(oobCode: string, newPassword: string): Promise<string> {
  const out = await rest("accounts:resetPassword", { oobCode, newPassword });
  return String(out.email ?? "");
}


export interface FirebaseUserRecord {
  uid: string; email: string | null; emailVerified: boolean; disabled: boolean;
  /** Firebase's tokensValidAfterTime as an ISO timestamp; moves on password reset / explicit revoke. */
  tokensValidAfter?: string | null;
}

export async function getFirebaseUser(uid: string): Promise<FirebaseUserRecord> {
  const auth = await admin();
  const user = await auth.getUser(uid);
  const rawValidAfter = user.tokensValidAfterTime;
  // Admin returns tokensValidAfterTime as an HTTP/date string; accept milliseconds too so a future
  // SDK shape change cannot quietly turn every real value into null.
  const parsedValidAfter = rawValidAfter
    ? new Date(Number.isFinite(Number(rawValidAfter)) ? Number(rawValidAfter) : rawValidAfter)
    : null;
  const tokensValidAfter = parsedValidAfter && Number.isFinite(parsedValidAfter.getTime())
    ? parsedValidAfter.toISOString() : null;
  return { uid: user.uid, email: user.email ?? null, emailVerified: user.emailVerified, disabled: user.disabled,
    tokensValidAfter };
}

/**
 * The surface the platform depends on. Injectable so tests can drive signup/verification without a
 * network, and so a deployment without Firebase keeps the legacy flow untouched.
 */
export interface FirebasePort {
  status(): FirebaseStatus;
  signUp(email: string, password: string, displayName?: string): Promise<FirebaseSignIn>;
  signIn(email: string, password: string): Promise<FirebaseSignIn>;
  sendVerification(idToken: string, continueUrl?: string): Promise<void>;
  sendPasswordReset(email: string, continueUrl?: string): Promise<void>;
  /** Make sure a Firebase identity exists for this registered email before Firebase sends its reset email. */
  ensureResetAccount(email: string): Promise<void>;
  generateVerificationLink(email: string, continueUrl?: string): Promise<string>;
  /** Exchange a verified Google ID token for a Firebase identity (accounts:signInWithIdp). */
  signInWithIdp?(idToken: string, requestUri: string, providerId?: string): Promise<FirebaseSignIn>;
  verifyIdToken(idToken: string): Promise<VerifiedFirebaseUser>;
  getUser(uid: string): Promise<FirebaseUserRecord>;
}

export const realFirebasePort: FirebasePort = {
  status: firebaseStatus,
  signUp: firebaseSignUp,
  signIn: firebaseSignIn,
  sendVerification: sendFirebaseVerificationEmail,
  sendPasswordReset: sendFirebasePasswordReset,
  ensureResetAccount: ensureFirebaseResetAccount,
  generateVerificationLink: generateFirebaseVerificationLink,
  signInWithIdp: firebaseSignInWithIdp,
  verifyIdToken: verifyFirebaseIdToken,
  getUser: getFirebaseUser,
};
