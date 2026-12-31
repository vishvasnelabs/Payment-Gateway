import crypto from "node:crypto";

/**
 * Console passwords.
 *
 * scrypt from Node's own crypto — no dependency to audit. Parameters are stored in the string so a
 * stronger cost can be adopted later without invalidating existing hashes.
 *
 * Verification is constant-time. A wrong password and an unknown email must cost the same time and give
 * the same answer, or the login page becomes a way to enumerate who works here.
 */

const N = 16_384;
const R = 8;
const P = 1;
const KEYLEN = 32;
export const MIN_PASSWORD_LENGTH = 10;

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(plain.normalize("NFKC"), salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

/** True only when the plaintext reproduces the stored hash. Malformed hashes verify as false. */
export function verifyPassword(plain: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  try {
    const salt = Buffer.from(saltB64!, "base64");
    const expected = Buffer.from(hashB64!, "base64");
    const actual = crypto.scryptSync(plain.normalize("NFKC"), salt, expected.length,
      { N: Number(n), r: Number(r), p: Number(p) });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** A fixed hash used to spend the same time on an unknown email as on a wrong password. */
export const DUMMY_HASH = hashPassword("not-a-real-password-0000");

/** What is wrong with a proposed password, or null when it is acceptable. */
export function passwordProblem(plain: string, email?: string): string | null {
  if (typeof plain !== "string" || plain.length < MIN_PASSWORD_LENGTH) {
    return `A password needs at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (plain.length > 200) return "A password may be at most 200 characters.";
  if (email && plain.toLowerCase().includes(email.toLowerCase().split("@")[0] ?? "\u0000")) {
    return "A password must not contain the email address.";
  }
  if (/^(.)\1+$/.test(plain)) return "A password must not be a single repeated character.";
  return null;
}
