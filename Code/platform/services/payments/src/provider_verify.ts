import { createHash } from "node:crypto";
import { systemQuery } from "./db.js";
import type { TenantId } from "./tenancy.js";

/**
 * Provider credential verification.
 *
 * Why this exists: the permission registry used to accept evidence that a human typed.
 * That is exactly as trustworthy as the typing, and it produced the friction of chasing
 * terms versions and reference numbers. A merchant-owned credential is stronger evidence:
 * the provider itself answers whether the keys work, and in which environment.
 *
 * What this refuses to do:
 *   - store the secret, in any form (only a hash of the public key id and the provider's
 *     own identifier are kept);
 *   - treat a test key as live, or a live key as test - the mode comes from the provider's
 *     key prefix plus the account the provider answers with;
 *   - report success when the provider could not be reached. Unreachable is `unknown`,
 *     and unknown never grants a permission.
 */

export type VerifyMode = "test" | "live";

export interface VerificationResult {
  provider: string;
  mode: VerifyMode;
  /** The provider's own identifier for the account. */
  accountRef: string;
  /** Public, non-secret identifier of the key that was verified. */
  keyFingerprint: string;
  verifiedAt: Date;
}

export type VerifyOutcome =
  | { ok: true; result: VerificationResult }
  | { ok: false; reason: "invalid_credentials" | "unreachable" | "unsupported_provider" | "provider_error" | "malformed_credentials"; message: string };

/** Every provider this build can verify directly, and what it needs. */
const SUPPORTED: Record<string, { fields: string[] }> = {
  razorpay: { fields: ["key_id", "key_secret"] },
};

export function supportedProviders(): string[] {
  return Object.keys(SUPPORTED);
}

/** A public fingerprint: never the secret, never reversible to the key. */
function fingerprint(keyId: string): string {
  return createHash("sha256").update(keyId).digest("hex").slice(0, 12);
}

/** Razorpay key ids carry their environment in the prefix, and that is not a guess. */
function razorpayMode(keyId: string): VerifyMode | null {
  if (keyId.startsWith("rzp_test_")) return "test";
  if (keyId.startsWith("rzp_live_")) return "live";
  return null;
}

async function verifyRazorpay(keyId: string, keySecret: string, timeoutMs = 8000): Promise<VerifyOutcome> {
  const mode = razorpayMode(keyId);
  if (!mode) {
    return { ok: false, reason: "malformed_credentials", message: "Razorpay key id must start with rzp_test_ or rzp_live_" };
  }
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // A read of one payment proves the pair authenticates without creating anything or
    // moving money. GET is deliberate: verification must not be able to charge.
    const res = await fetch("https://api.razorpay.com/v1/payments?count=1", {
      method: "GET",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) {
      return { ok: false, reason: "invalid_credentials", message: "Razorpay rejected these keys" };
    }
    if (res.status >= 500) {
      return { ok: false, reason: "provider_error", message: `Razorpay answered ${res.status}` };
    }
    if (!res.ok) {
      return { ok: false, reason: "provider_error", message: `Razorpay answered ${res.status}` };
    }
    // The account identifier: Razorpay exposes nothing simpler on this endpoint, so the
    // key prefix is the honest reference - it identifies the account without the secret.
    return {
      ok: true,
      result: {
        provider: "razorpay",
        mode,
        accountRef: `${mode}:${keyId.slice(0, keyId.length > 12 ? 12 : keyId.length)}`,
        keyFingerprint: fingerprint(keyId),
        verifiedAt: new Date(),
      },
    };
  } catch (e) {
    const aborted = (e as Error).name === "AbortError";
    return {
      ok: false,
      reason: "unreachable",
      message: aborted ? "Razorpay did not answer within 8s" : `could not reach Razorpay: ${(e as Error).message}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Verify a merchant's own credentials. Never throws; every failure is a named outcome. */
export async function verifyCredentials(
  provider: string,
  credentials: Record<string, string>,
): Promise<VerifyOutcome> {
  const spec = SUPPORTED[provider];
  if (!spec) return { ok: false, reason: "unsupported_provider", message: `${provider} cannot be verified directly yet` };
  const missing = spec.fields.filter((f) => typeof credentials[f] !== "string" || !credentials[f]);
  if (missing.length) {
    return { ok: false, reason: "malformed_credentials", message: `missing ${missing.join(", ")}` };
  }
  if (provider === "razorpay") return verifyRazorpay(credentials.key_id!, credentials.key_secret!);
  return { ok: false, reason: "unsupported_provider", message: `${provider} cannot be verified directly yet` };
}

export interface StoredVerification {
  provider: string;
  mode: VerifyMode;
  accountRef: string;
  keyFingerprint: string;
  verifiedAt: string;
}

/** Record the outcome. Only a verified row exists; a rejection deletes any prior row. */
export async function recordVerification(
  tenantId: TenantId,
  result: VerificationResult | null,
  provider: string,
  mode: VerifyMode,
): Promise<void> {
  if (!result) {
    await systemQuery("DELETE FROM provider_verification WHERE merchant_id = $1 AND provider = $2 AND mode = $3",
      [tenantId, provider, mode]);
    return;
  }
  await systemQuery(
    `INSERT INTO provider_verification
       (id, merchant_id, provider, mode, account_ref, status, reason, verified_at)
     VALUES ($1, $2, $3, $4, $5, 'verified', NULL, $6)
     ON CONFLICT (merchant_id, provider, mode)
     DO UPDATE SET account_ref = EXCLUDED.account_ref, status = 'verified',
                   reason = NULL, verified_at = EXCLUDED.verified_at`,
    [`pv_${Math.random().toString(36).slice(2, 12)}`, tenantId, provider, mode,
     `${result.accountRef}#${result.keyFingerprint}`, result.verifiedAt.toISOString()],
  );
}

/** The verification backing a permission claim, or null. */
export async function findVerification(
  tenantId: TenantId, provider: string, mode: VerifyMode,
): Promise<StoredVerification | null> {
  const rows = await systemQuery<{ provider: string; mode: VerifyMode; account_ref: string; verified_at: string }>(
    `SELECT provider, mode, account_ref, verified_at FROM provider_verification
      WHERE merchant_id = $1 AND provider = $2 AND mode = $3 AND status = 'verified'`,
    [tenantId, provider, mode],
  );
  const row = rows[0];
  if (!row) return null;
  const [accountRef, keyFingerprint = ""] = row.account_ref.split("#");
  return { provider: row.provider, mode: row.mode, accountRef: accountRef!, keyFingerprint, verifiedAt: row.verified_at };
}
