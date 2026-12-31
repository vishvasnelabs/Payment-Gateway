import crypto from "node:crypto";
import { systemQuery } from "./db.js";
import { generateSecret, otpauthUrl, totp } from "./auth.js";

/**
 * MFA (TOTP + one-time recovery codes) and short-lived login challenges.
 *
 * Secrets and recovery codes are never stored in plaintext. The raw challenge token exists only
 * in the HttpOnly challenge cookie; the database stores its SHA-256 hash.
 */

const RECOVERY_COUNT = 10;
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CHALLENGE_TTL_MS = 5 * 60_000;
const ENROLL_TTL_MS = 15 * 60_000;
const MAX_CHALLENGE_ATTEMPTS = 5;
const MAX_FACTOR_FAILURES = 8;
const FACTOR_LOCK_MS = 15 * 60_000;
const STEP_WINDOW = 1;

const hash = (value: string): string => crypto.createHash("sha256").update(value).digest("hex");

function encryptionKey(): Buffer {
  const material = (process.env.MFA_ENCRYPTION_KEY || "").trim()
    || `nelabs-mfa:${process.env.PLATFORM_ADMIN_KEY || process.env.ENGINE_API_KEY || "local-dev"}`;
  return crypto.createHash("sha256").update(material).digest();
}

export function encryptSecret(secret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${enc.toString("base64url")}`;
}

export function decryptSecret(payload: string): string {
  const [version, ivRaw, tagRaw, dataRaw] = payload.split(".");
  if (version !== "v1" || !ivRaw || !tagRaw || !dataRaw) throw new Error("invalid mfa secret payload");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivRaw, "base64url"));
  decipher.setAuthTag(Buffer.from(tagRaw, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataRaw, "base64url")), decipher.final()]).toString("utf8");
}

export function verifyTotpCode(secret: string, code: string, atSeconds: number, lastUsedStep: number | null): number | null {
  const clean = code.trim();
  if (!/^\d{6}$/.test(clean)) return null;
  const current = Math.floor(atSeconds / 30);
  for (let d = -STEP_WINDOW; d <= STEP_WINDOW; d++) {
    const step = current + d;
    if (lastUsedStep !== null && step <= lastUsedStep) continue;
    if (totp(secret, step * 30) === clean) return step;
  }
  return null;
}

export function normalizeRecoveryCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function recoveryCode(): string {
  let out = "";
  for (let i = 0; i < 8; i++) out += RECOVERY_ALPHABET[crypto.randomInt(RECOVERY_ALPHABET.length)];
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

interface MfaRow {
  email: string; secret_ciphertext: string; confirmed_at: string | null;
  pending_expires_at: string | null; last_used_step: string | number | null;
  failed_attempts: number; locked_until: string | null;
}

async function rowFor(email: string): Promise<MfaRow | undefined> {
  const rows = await systemQuery<MfaRow>(
    `SELECT email, secret_ciphertext, confirmed_at, pending_expires_at, last_used_step, failed_attempts, locked_until
       FROM user_mfa WHERE lower(email) = lower($1) LIMIT 1`, [email]);
  return rows[0];
}

export async function mfaStatus(email: string): Promise<{
  enabled: boolean; pending: boolean; recoveryCodesRemaining: number; lockedUntil: string | null;
}> {
  const row = await rowFor(email);
  if (!row) return { enabled: false, pending: false, recoveryCodesRemaining: 0, lockedUntil: null };
  let remaining = 0;
  if (row.confirmed_at) {
    const count = await systemQuery<{ n: string }>(
      `SELECT count(*)::text AS n FROM mfa_recovery_code WHERE lower(email) = lower($1) AND used_at IS NULL`, [email]);
    remaining = Number(count[0]?.n ?? 0);
  }
  return {
    enabled: Boolean(row.confirmed_at),
    pending: Boolean(!row.confirmed_at && row.pending_expires_at && new Date(row.pending_expires_at).getTime() > Date.now()),
    recoveryCodesRemaining: remaining,
    lockedUntil: row.locked_until,
  };
}

export async function startMfaEnrollment(email: string, issuer = "Nelabs"): Promise<{ secret: string; otpauthUrl: string; expiresAt: string }> {
  const existing = await rowFor(email);
  if (existing?.confirmed_at) throw Object.assign(new Error("Two-factor authentication is already enabled."), { code: "already_enabled", status: 409 });
  const secret = generateSecret(20);
  const expires = new Date(Date.now() + ENROLL_TTL_MS);
  await systemQuery(
    `INSERT INTO user_mfa (email, secret_ciphertext, confirmed_at, pending_expires_at, last_used_step, failed_attempts, locked_until, updated_at)
     VALUES (lower($1), $2, NULL, $3, NULL, 0, NULL, now())
     ON CONFLICT (email) DO UPDATE SET
       secret_ciphertext = EXCLUDED.secret_ciphertext,
       confirmed_at = NULL,
       pending_expires_at = EXCLUDED.pending_expires_at,
       last_used_step = NULL,
       failed_attempts = 0,
       locked_until = NULL,
       updated_at = now()`,
    [email, encryptSecret(secret), expires.toISOString()]);
  return { secret, otpauthUrl: otpauthUrl(email, secret, issuer), expiresAt: expires.toISOString() };
}

async function issueRecoveryCodes(email: string): Promise<string[]> {
  await systemQuery(`DELETE FROM mfa_recovery_code WHERE lower(email) = lower($1)`, [email]);
  const codes: string[] = [];
  const seen = new Set<string>();
  while (codes.length < RECOVERY_COUNT) {
    const code = recoveryCode();
    if (seen.has(code)) continue;
    seen.add(code);
    codes.push(code);
  }
  for (const code of codes) {
    await systemQuery(
      `INSERT INTO mfa_recovery_code (id, email, code_hash) VALUES ($1, lower($2), $3)`,
      ["mrc_" + crypto.randomBytes(8).toString("hex"), email, hash(normalizeRecoveryCode(code))]);
  }
  return codes;
}

export async function confirmMfaEnrollment(email: string, code: string): Promise<{ recoveryCodes: string[] }> {
  const row = await rowFor(email);
  if (!row || row.confirmed_at) throw Object.assign(new Error("No pending two-factor enrolment."), { code: "no_pending", status: 409 });
  if (!row.pending_expires_at || new Date(row.pending_expires_at).getTime() <= Date.now()) {
    throw Object.assign(new Error("This enrolment expired. Start again."), { code: "enrollment_expired", status: 410 });
  }
  const secret = decryptSecret(row.secret_ciphertext);
  const step = verifyTotpCode(secret, code, Math.floor(Date.now() / 1000), null);
  if (step === null) throw Object.assign(new Error("That code is not correct. Check your authenticator app and try again."), { code: "invalid_code", status: 422 });
  await systemQuery(
    `UPDATE user_mfa SET confirmed_at = now(), pending_expires_at = NULL, last_used_step = $2,
            failed_attempts = 0, locked_until = NULL, updated_at = now()
      WHERE lower(email) = lower($1)`, [email, step]);
  const recoveryCodes = await issueRecoveryCodes(email);
  return { recoveryCodes };
}

export async function verifySecondFactor(email: string, code: string): Promise<{ ok: boolean; method: "totp" | "recovery" | null; reason?: "not_enabled" | "locked" | "invalid" }> {
  const row = await rowFor(email);
  if (!row?.confirmed_at) return { ok: false, method: null, reason: "not_enabled" };
  if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) return { ok: false, method: null, reason: "locked" };

  const clean = code.trim();
  const secret = decryptSecret(row.secret_ciphertext);
  const lastStep = row.last_used_step === null ? null : Number(row.last_used_step);
  const step = verifyTotpCode(secret, clean, Math.floor(Date.now() / 1000), lastStep);
  if (step !== null) {
    await systemQuery(
      `UPDATE user_mfa SET last_used_step = $2, failed_attempts = 0, locked_until = NULL, updated_at = now()
        WHERE lower(email) = lower($1)`, [email, step]);
    return { ok: true, method: "totp" };
  }

  if (clean.length >= 8) {
    const normalized = normalizeRecoveryCode(clean);
    const found = await systemQuery<{ id: string }>(
      `SELECT id FROM mfa_recovery_code
        WHERE lower(email) = lower($1) AND code_hash = $2 AND used_at IS NULL LIMIT 1`,
      [email, hash(normalized)]);
    if (found[0]) {
      await systemQuery(`UPDATE mfa_recovery_code SET used_at = now() WHERE id = $1`, [found[0].id]);
      await systemQuery(`UPDATE user_mfa SET failed_attempts = 0, locked_until = NULL, updated_at = now() WHERE lower(email) = lower($1)`, [email]);
      return { ok: true, method: "recovery" };
    }
  }

  const failures = row.failed_attempts + 1;
  const lockedUntil = failures >= MAX_FACTOR_FAILURES ? new Date(Date.now() + FACTOR_LOCK_MS) : null;
  await systemQuery(
    `UPDATE user_mfa SET failed_attempts = $2, locked_until = $3, updated_at = now() WHERE lower(email) = lower($1)`,
    [email, failures, lockedUntil ? lockedUntil.toISOString() : null]);
  return { ok: false, method: null, reason: lockedUntil ? "locked" : "invalid" };
}

export async function disableMfa(email: string, code: string): Promise<void> {
  const check = await verifySecondFactor(email, code);
  if (!check.ok) {
    if (check.reason === "not_enabled") throw Object.assign(new Error("Two-factor authentication is not enabled."), { code: "not_enabled", status: 409 });
    throw Object.assign(new Error(check.reason === "locked" ? "Too many incorrect codes. Try again later." : "That code is not correct."), { code: check.reason === "locked" ? "mfa_locked" : "invalid_code", status: check.reason === "locked" ? 429 : 403 });
  }
  await systemQuery(`DELETE FROM user_mfa WHERE lower(email) = lower($1)`, [email]);
}

export async function regenerateRecoveryCodes(email: string, code: string): Promise<string[]> {
  const check = await verifySecondFactor(email, code);
  if (!check.ok) {
    if (check.reason === "not_enabled") throw Object.assign(new Error("Two-factor authentication is not enabled."), { code: "not_enabled", status: 409 });
    throw Object.assign(new Error(check.reason === "locked" ? "Too many incorrect codes. Try again later." : "That code is not correct."), { code: check.reason === "locked" ? "mfa_locked" : "invalid_code", status: check.reason === "locked" ? 429 : 403 });
  }
  return issueRecoveryCodes(email);
}

export interface MfaChallengeRow {
  id: string; user_id: string; merchant_id: string; email: string; via: string;
  must_change_password: boolean; expires_at: string; attempts: number; used_at: string | null;
}

export async function createMfaChallenge(input: {
  userId: string; merchantId: string; email: string; via: string; mustChangePassword: boolean;
}): Promise<{ token: string; expiresAt: string }> {
  const token = "mfa_" + crypto.randomBytes(24).toString("base64url");
  const expires = new Date(Date.now() + CHALLENGE_TTL_MS);
  await systemQuery(
    `INSERT INTO mfa_challenge (id, token_hash, user_id, merchant_id, email, via, must_change_password, expires_at)
     VALUES ($1, $2, $3, $4, lower($5), $6, $7, $8)`,
    ["mch_" + crypto.randomBytes(8).toString("hex"), hash(token), input.userId, input.merchantId,
      input.email, input.via, input.mustChangePassword, expires.toISOString()]);
  return { token, expiresAt: expires.toISOString() };
}

export async function getMfaChallenge(token: string): Promise<MfaChallengeRow | null> {
  if (!token.startsWith("mfa_")) return null;
  const rows = await systemQuery<MfaChallengeRow>(
    `SELECT id, user_id, merchant_id, email, via, must_change_password, expires_at, attempts, used_at
       FROM mfa_challenge WHERE token_hash = $1 LIMIT 1`, [hash(token)]);
  const row = rows[0];
  if (!row) return null;
  if (row.used_at || new Date(row.expires_at).getTime() <= Date.now()) return null;
  if (row.attempts >= MAX_CHALLENGE_ATTEMPTS) return null;
  return row;
}

export async function failMfaChallenge(id: string): Promise<number> {
  const rows = await systemQuery<{ attempts: number }>(
    `UPDATE mfa_challenge SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts`, [id]);
  return rows[0]?.attempts ?? 0;
}

export async function useMfaChallenge(id: string): Promise<void> {
  await systemQuery(`UPDATE mfa_challenge SET used_at = now() WHERE id = $1`, [id]);
}
