import crypto from "node:crypto";
import type { Express, Request, Response, NextFunction } from "express";
import { systemQuery, withTransaction } from "./db.js";
import { hashPassword, passwordProblem } from "./password.js";
import { generateSecret, type Role } from "./auth.js";
import { sessionRepo } from "./console_session.js";
import {
  alreadyRegisteredContent, hashToken, newToken, queueMail, verifyEmailContent, verifyLink,
} from "./mailer.js";
import type { AuditStore } from "./audit_store.js";
import type { FirebasePort } from "./firebase.js";

/**
 * Self-service registration and business onboarding (Phase 1).
 *
 * A signup is a staged identity: it exists in its own table until the business form is complete, then the
 * merchant and its first owner are created together in one transaction. Nothing here grants a payment
 * permission — a self-registered merchant can sign in and set up, and live payments remain behind the
 * separate activation approval in `payment_activation`.
 *
 * Off unless REGISTRATION_ENABLED=true.
 */

const TERMS_VERSION = "2026-12-15";
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const BUSINESS_TYPES = ["sole_proprietorship", "partnership", "llp", "private_limited", "public_limited", "trust", "society", "other"];
const RESEND_COOLDOWN_MS = 60_000;
const VERIFY_TTL_MS = 24 * 3_600_000;
const ONBOARD_TTL_MS = 24 * 3_600_000;

const enabled = (): boolean => process.env.REGISTRATION_ENABLED === "true";

/** Where Firebase sends the browser after confirming the address. Carries the one-time signup
 *  capability so a link opened on another device/browser can still resume onboarding without the
 *  original pending cookie. */
function firebaseContinueUrl(pending?: string): string {
  const base = process.env.FIREBASE_CONTINUE_URL
    || `${(process.env.PUBLIC_BASE_URL || "http://localhost:8787").replace(/\/+$/, "")}/verify?source=firebase`;
  if (!pending) return base;
  try {
    const url = new URL(base);
    url.searchParams.set("signup", pending);
    return url.toString();
  } catch {
    return `${base}${base.includes("?") ? "&" : "?"}signup=${encodeURIComponent(pending)}`;
  }
}

function fail(res: Response, status: number, code: string, message: string) {
  return res.status(status).json({ type: "error", code, message, retriable: false });
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

interface Business {
  legalName: string; displayName: string; businessType: string; country: string;
  businessEmail: string; phone: string; website: string;
  addressLine1: string; addressLine2: string; city: string; state: string; pincode: string;
  gstin: string; pan: string; category: string; expectedVolume: string;
}

function readBusiness(body: Record<string, unknown>): Business {
  const rawWebsite = str(body.website);
  const website = rawWebsite && !/^https?:\/\//i.test(rawWebsite) ? `https://${rawWebsite}` : rawWebsite;
  return {
    legalName: str(body.legalName), displayName: str(body.displayName), businessType: str(body.businessType),
    country: (str(body.country) || "IN").toUpperCase(), businessEmail: str(body.businessEmail).toLowerCase(),
    phone: str(body.phone), website,
    addressLine1: str(body.addressLine1), addressLine2: str(body.addressLine2), city: str(body.city),
    state: str(body.state), pincode: str(body.pincode), gstin: str(body.gstin).toUpperCase(),
    pan: str(body.pan).toUpperCase(), category: str(body.category), expectedVolume: str(body.expectedVolume),
  };
}

/** Returns the list of human problems; empty means valid and complete. */
function businessProblems(b: Business): string[] {
  const p: string[] = [];
  if (b.legalName.length < 2) p.push("Legal business name is required.");
  if (!b.displayName) p.push("Display name is required.");
  if (!BUSINESS_TYPES.includes(b.businessType)) p.push("Choose a business type.");
  if (!/^[A-Z]{2}$/.test(b.country)) p.push("Country must be a two-letter code.");
  if (!EMAIL_RE.test(b.businessEmail)) p.push("Business email is not a valid address.");
  if (!/^\+?[0-9][0-9 -]{7,17}$/.test(b.phone)) p.push("Business phone is required.");
  if (b.website && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(b.website)) p.push("Website must start with http:// or https://.");
  if (!b.addressLine1) p.push("Registered address line 1 is required.");
  if (!b.city) p.push("City is required.");
  if (!b.state) p.push("State is required.");
  if (b.country === "IN" && !/^\d{6}$/.test(b.pincode)) p.push("PIN code must be six digits.");
  if (b.gstin && !/^[0-9A-Z]{15}$/.test(b.gstin)) p.push("GSTIN must be 15 characters.");
  if (b.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(b.pan)) p.push("PAN must look like ABCDE1234F.");
  return p;
}

async function sendVerification(signupId: string, email: string, name: string): Promise<void> {
  const token = newToken();
  await systemQuery(
    `INSERT INTO email_token (id, purpose, email, signup_id, token_hash, expires_at)
     VALUES ($1, 'verify_email', $2, $3, $4, $5)`,
    ["etk_" + crypto.randomBytes(8).toString("hex"), email, signupId, hashToken(token),
      new Date(Date.now() + VERIFY_TTL_MS)]);
  const content = verifyEmailContent(name, verifyLink(token));
  await queueMail({ to: email, subject: content.subject, body: content.body, template: "verify_email",
    vars: { signupId } });
}

interface SignupRow {
  id: string; email: string; name: string; password_hash: string; status: string;
  business: Business; onboarding_token_hash: string | null; onboarding_token_expires_at: string | null;
  completed_merchant_id: string | null; firebase_uid: string | null;
}

async function bySignupToken(req: Request): Promise<SignupRow | null> {
  const token = req.header("X-Signup-Token");
  if (!token) return null;
  const rows = await systemQuery<SignupRow>(
    `SELECT id, email, name, password_hash, status, business, onboarding_token_hash,
            onboarding_token_expires_at, completed_merchant_id, firebase_uid
       FROM signup WHERE onboarding_token_hash = $1 LIMIT 1`, [hashToken(token)]);
  const row = rows[0];
  if (!row || row.status !== "email_verified") return null;
  if (!row.onboarding_token_expires_at || new Date(row.onboarding_token_expires_at).getTime() <= Date.now()) return null;
  return row;
}

export function attachSignupRoutes(app: Express, deps: {
  authenticate: (req: Request, res: Response, next: NextFunction) => Promise<unknown> | void;
  requirePerm: (action: string) => (req: Request, res: Response, next: NextFunction) => void;
  audit: AuditStore;
  now: () => Date;
  firebase: FirebasePort;
}): void {
  const { authenticate, requirePerm, audit, now, firebase } = deps;

  app.get("/v1/signup/config", (_req, res) => {
    res.json({ enabled: enabled(), termsVersion: TERMS_VERSION });
  });

  /** Register. Always answers 202: whether an address exists is never disclosed by this endpoint. */
  app.post("/v1/signup", async (req, res, next) => {
    try {
      if (!enabled()) return fail(res, 404, "registration_disabled", "Self-service registration is not enabled on this deployment.");
      const b = (req.body ?? {}) as Record<string, unknown>;
      const name = str(b.name);
      const email = str(b.email).toLowerCase();
      const pw = typeof b.password === "string" ? b.password : "";
      if (!EMAIL_RE.test(email)) return fail(res, 422, "invalid_email", "Enter a valid email address.");
      if (name.length < 2) return fail(res, 422, "invalid_name", "Enter your full name.");
      if (b.termsAccepted !== true) return fail(res, 422, "terms_required", "Accept the Terms and Privacy Policy to continue.");
      const weak = passwordProblem(pw, email);
      if (weak) return fail(res, 422, "weak_password", weak);

      const fb = firebase.status();
      const useFirebase = fb.ready && fb.mode !== "legacy";
      if (useFirebase) {
        // Firebase owns the credential and the verification email from here.
        const existing = await systemQuery<{ id: string }>(
          `SELECT id FROM console_user WHERE lower(email) = $1 LIMIT 1`, [email]);
        if (existing[0]) {
          const content = alreadyRegisteredContent(`${process.env.PUBLIC_BASE_URL || "http://localhost:8787"}/login`);
          await queueMail({ to: email, subject: content.subject, body: content.body, template: "already_registered" });
          return res.status(202).json({ status: "check_email", message: "Check your inbox for the next step." });
        }
        const live = await systemQuery<{ id: string }>(
          `SELECT id FROM signup WHERE lower(email) = $1 AND status IN ('verification_pending','email_verified') LIMIT 1`,
          [email]);
        if (live[0]) {
          return res.status(202).json({ status: "check_email", message: "Check your inbox for the next step." });
        }
        try {
          const created = await firebase.signUp(email, pw, name);
          const pending = newToken();
          await firebase.sendVerification(created.idToken, firebaseContinueUrl(pending));
          const id = "sgn_" + crypto.randomBytes(8).toString("hex");
          await systemQuery(
            `INSERT INTO signup (id, email, name, password_hash, terms_version, terms_ip, firebase_uid,
                                 pending_token_hash, pending_token_expires_at, firebase_verification_requested_at)
             VALUES ($1,$2,$3,NULL,$4,$5,$6,$7,$8, now())`,
            [id, email, name, TERMS_VERSION, str(req.ip), created.uid, hashToken(pending),
              new Date(Date.now() + ONBOARD_TTL_MS)]);
          return res.status(202).json({ status: "check_email", pendingToken: pending,
            message: "Check your inbox for the verification link." });
        } catch (e) {
          const code = (e as { code?: string }).code ?? "";
          if (code.includes("EMAIL_EXISTS")) {
            return res.status(202).json({ status: "check_email", message: "Check your inbox for the next step." });
          }
          throw e;
        }
      }

      // Existing account: send a "you already have an account" note instead of a verification link.
      const existing = await systemQuery<{ id: string }>(
        `SELECT id FROM console_user WHERE lower(email) = $1 AND password_hash IS NOT NULL LIMIT 1`, [email]);
      if (existing[0]) {
        const content = alreadyRegisteredContent(`${process.env.PUBLIC_BASE_URL || "http://localhost:8787"}/login`);
        await queueMail({ to: email, subject: content.subject, body: content.body, template: "already_registered" });
        return res.status(202).json({ status: "check_email", message: "Check your inbox for the next step." });
      }

      const live = await systemQuery<{ id: string; name: string; status: string; created_at: string }>(
        `SELECT id, name, status, created_at FROM signup WHERE lower(email) = $1 AND status IN ('verification_pending','email_verified') LIMIT 1`,
        [email]);
      if (live[0]) {
        const recent = await systemQuery<{ at: string | null }>(
          `SELECT max(created_at) AS at FROM email_token WHERE signup_id = $1 AND purpose = 'verify_email'`, [live[0].id]);
        const at = recent[0]?.at ? new Date(recent[0].at).getTime() : 0;
        if (Date.now() - at >= RESEND_COOLDOWN_MS) await sendVerification(live[0].id, email, live[0].name);
        return res.status(202).json({ status: "check_email", message: "Check your inbox for the next step." });
      }

      const id = "sgn_" + crypto.randomBytes(8).toString("hex");
      await systemQuery(
        `INSERT INTO signup (id, email, name, password_hash, terms_version, terms_ip) VALUES ($1,$2,$3,$4,$5,$6)`,
        [id, email, name, hashPassword(pw), TERMS_VERSION, str(req.ip)]);
      await sendVerification(id, email, name);
      return res.status(202).json({ status: "check_email", message: "Check your inbox for the next step." });
    } catch (e) { return next(e); }
  });

  app.post("/v1/signup/resend", async (req, res, next) => {
    try {
      if (!enabled()) return fail(res, 404, "registration_disabled", "Self-service registration is not enabled on this deployment.");
      const email = str((req.body ?? {}).email).toLowerCase();
      if (!EMAIL_RE.test(email)) return fail(res, 422, "invalid_email", "Enter a valid email address.");
      const fb = firebase.status();
      if (fb.ready && fb.mode !== "legacy") {
        const pending = await systemQuery<{ id: string; requested_at: string | null }>(
          `SELECT id, firebase_verification_requested_at AS requested_at FROM signup
            WHERE lower(email) = $1 AND status = 'verification_pending' LIMIT 1`, [email]);
        if (pending[0]) {
          // Firebase throttles verification mail (TOO_MANY_ATTEMPTS_TRY_LATER). Respect it here too instead of
          // firing a second request seconds after signup and reporting success we cannot back up.
          const last = pending[0].requested_at ? new Date(pending[0].requested_at).getTime() : 0;
          const waitSeconds = Math.ceil((60_000 - (Date.now() - last)) / 1000);
          if (waitSeconds > 60) {
            return res.status(202).json({ status: "check_email",
              message: "If that address is waiting for verification, a new link is on its way. Check spam and promotions too." });
          }
          if (waitSeconds > 0) {
            return res.status(202).json({ status: "check_email",
              message: `A verification email was requested moments ago. Please wait ${waitSeconds}s before asking for another one.` });
          }
          try {
            const refreshedPending = newToken();
            const link = await firebase.generateVerificationLink(email, firebaseContinueUrl(refreshedPending));
            await systemQuery(
              `UPDATE signup SET pending_token_hash = $2, pending_token_expires_at = $3,
                      firebase_verification_requested_at = now() WHERE id = $1`,
              [pending[0].id, hashToken(refreshedPending), new Date(Date.now() + ONBOARD_TTL_MS)]);
            // Our mailer sends it when an SMTP transport exists; Firebase's own mail may still arrive separately.
            await queueMail({ to: email, subject: "Verify your email for Nelabs",
              body: `Open this link to verify your email for Nelabs:\n${link}\n\nIf you did not sign up, ignore this message.`,
              template: "verify_email", vars: { source: "firebase" } });
          } catch (e) {
            // Name the Firebase throttle in the server log (no address), keep the reply neutral.
            const code = (e as { code?: string }).code ?? (e as Error).message;
            console.warn("firebase verification resend failed", { code: code.slice(0, 80) });
            return res.status(202).json({ status: "check_email",
              message: "The verification email could not be requested just now. Wait a minute and try again." });
          }
        }
        return res.status(202).json({ status: "check_email",
          message: "If that address is waiting for verification, a new link is on its way. Check spam and promotions too." });
      }
      const live = await systemQuery<{ id: string; name: string; status: string }>(
        `SELECT id, name, status FROM signup WHERE lower(email) = $1 AND status = 'verification_pending' LIMIT 1`, [email]);
      if (live[0]) {
        const recent = await systemQuery<{ at: string | null }>(
          `SELECT max(created_at) AS at FROM email_token WHERE signup_id = $1 AND purpose = 'verify_email'`, [live[0].id]);
        const at = recent[0]?.at ? new Date(recent[0].at).getTime() : 0;
        if (Date.now() - at >= RESEND_COOLDOWN_MS) await sendVerification(live[0].id, email, live[0].name);
      }
      return res.status(202).json({ status: "check_email", message: "If that address is waiting for verification, a new link is on its way." });
    } catch (e) { return next(e); }
  });

  app.post("/v1/signup/verify", async (req, res, next) => {
    try {
      if (!enabled()) return fail(res, 404, "registration_disabled", "Self-service registration is not enabled on this deployment.");
      const token = str((req.body ?? {}).token);
      if (!token) return fail(res, 400, "invalid_request", "Verification token is required.");
      const rows = await systemQuery<{
        t_id: string; expires_at: string; used_at: string | null;
        s_id: string; email: string; name: string; status: string; business: Business;
      }>(
        `SELECT t.id AS t_id, t.expires_at, t.used_at,
                s.id AS s_id, s.email, s.name, s.status, s.business
           FROM email_token t JOIN signup s ON s.id = t.signup_id
          WHERE t.token_hash = $1 AND t.purpose = 'verify_email' LIMIT 1`, [hashToken(token)]);
      const row = rows[0];
      if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
        return fail(res, 410, "token_invalid", "This verification link has expired or was already used. Request a new one.");
      }
      if (row.status === "completed") return fail(res, 410, "token_invalid", "This registration is already complete. Sign in instead.");

      const onboarding = newToken();
      await withTransaction(async (c) => {
        await c.query(`UPDATE email_token SET used_at = now() WHERE id = $1`, [row.t_id]);
        await c.query(
          `UPDATE signup SET status = 'email_verified', onboarding_token_hash = $2,
                  onboarding_token_expires_at = $3, updated_at = now() WHERE id = $1`,
          [row.s_id, hashToken(onboarding), new Date(Date.now() + ONBOARD_TTL_MS)]);
      });
      return res.json({ status: "verified", signupToken: onboarding, email: row.email, name: row.name,
        business: row.business ?? {}, termsVersion: TERMS_VERSION });
    } catch (e) { return next(e); }
  });

  /**
   * After Firebase's verification link, the browser has no Firebase token (server-mediated). The pending
   * token in the HttpOnly cookie says which signup to check; the Admin SDK asks Firebase whether that UID
   * is verified. Unverified stays unverified — onboarding is refused.
   */
  app.post("/v1/signup/firebase/confirm", async (req, res, next) => {
    try {
      if (!enabled()) return fail(res, 404, "registration_disabled", "Self-service registration is not enabled on this deployment.");
      const pending = (typeof req.header("X-Pending-Token") === "string" ? req.header("X-Pending-Token") : "")
        || str((req.body ?? {}).pendingToken);
      if (!pending) return fail(res, 400, "invalid_request", "A pending registration token is required.");
      const rows = await systemQuery<{ id: string; email: string; name: string; firebase_uid: string | null; status: string; business: Business }>(
        `SELECT id, email, name, firebase_uid, status, business FROM signup
          WHERE pending_token_hash = $1 AND pending_token_expires_at > now() LIMIT 1`, [hashToken(pending)]);
      const s = rows[0];
      if (!s || !s.firebase_uid) return fail(res, 401, "onboarding_expired", "This registration link has expired. Start again.");
      if (s.status === "completed") return fail(res, 410, "token_invalid", "This registration is already complete. Sign in instead.");
      let user;
      try {
        user = await firebase.getUser(s.firebase_uid);
      } catch {
        return fail(res, 502, "firebase_unreachable", "Firebase could not be asked about this account. Try again.");
      }
      if (user.disabled) return fail(res, 403, "account_disabled", "This Firebase account is disabled.");
      if (!user.emailVerified) {
        return fail(res, 409, "email_unverified", "Open the verification link Firebase sent you first. It can take a minute to arrive.");
      }
      const onboarding = newToken();
      await withTransaction(async (c) => {
        await c.query(
          `UPDATE signup SET status = 'email_verified', pending_token_hash = NULL, pending_token_expires_at = NULL,
                  onboarding_token_hash = $2, onboarding_token_expires_at = $3, updated_at = now()
            WHERE id = $1`, [s.id, hashToken(onboarding), new Date(Date.now() + ONBOARD_TTL_MS)]);
      });
      return res.json({ status: "verified", signupToken: onboarding, email: s.email, name: s.name,
        business: s.business ?? {} });
    } catch (e) { return next(e); }
  });

  app.get("/v1/signup/business", async (req, res, next) => {
    try {
      const s = await bySignupToken(req);
      if (!s) return fail(res, 401, "onboarding_expired", "Verify your email again to continue.");
      return res.json({ email: s.email, name: s.name, business: s.business ?? {},
        termsVersion: TERMS_VERSION });
    } catch (e) { return next(e); }
  });

  app.put("/v1/signup/business", async (req, res, next) => {
    try {
      const s = await bySignupToken(req);
      if (!s) return fail(res, 401, "onboarding_expired", "Verify your email again to continue.");
      const b = readBusiness((req.body ?? {}) as Record<string, unknown>);
      const problems = businessProblems(b);
      if (problems.length) return res.status(422).json({ type: "error", code: "invalid_business",
        message: problems[0], problems, retriable: false });
      await systemQuery(`UPDATE signup SET business = $2::jsonb, updated_at = now() WHERE id = $1`,
        [s.id, JSON.stringify(b)]);
      return res.json({ status: "saved", business: b });
    } catch (e) { return next(e); }
  });

  app.post("/v1/signup/complete", async (req, res, next) => {
    try {
      const s = await bySignupToken(req);
      if (!s) {
        // Already completed with this token is an idempotent retry, not an error the user should decode.
        const raw = req.header("X-Signup-Token");
        if (raw) {
          const done = await systemQuery<{ completed_merchant_id: string | null; email: string }>(
            `SELECT completed_merchant_id, email FROM signup WHERE onboarding_token_hash = $1 AND status = 'completed' LIMIT 1`,
            [hashToken(raw)]);
          if (done[0]?.completed_merchant_id) {
            return res.json({ status: "completed", already: true, merchantId: done[0].completed_merchant_id,
              email: done[0].email });
          }
        }
        return fail(res, 401, "onboarding_expired", "Verify your email again to continue.");
      }
      const b = readBusiness((s.business ?? {}) as unknown as Record<string, unknown>);
      const problems = businessProblems(b);
      if (problems.length) return res.status(422).json({ type: "error", code: "business_incomplete",
        message: "Complete the business details before creating the workspace.", problems, retriable: false });

      const merchantId = "tnt_" + crypto.randomBytes(5).toString("hex");
      const at = now();
      const result = await withTransaction(async (c) => {
        // Lock the signup row so a double submit cannot create two merchants.
        const locked = await c.query(
          `SELECT id, status, email, name, password_hash, business, completed_merchant_id, firebase_uid
             FROM signup WHERE id = $1 FOR UPDATE`, [s.id]);
        const row = locked.rows[0] as SignupRow | undefined;
        if (!row) throw new Error("signup disappeared");
        if (row.status === "completed" && row.completed_merchant_id) {
          return { merchantId: row.completed_merchant_id, already: true, userId: null as string | null };
        }
        const merchantName = (b.displayName || b.legalName).slice(0, 80);
        await c.query(
          `INSERT INTO merchant (id, name, status) VALUES ($1, $2, 'active')`, [merchantId, merchantName]);
        await c.query(
          `INSERT INTO merchant_profile (merchant_id, legal_name, display_name, business_type, country,
             business_email, phone, website, address_line1, address_line2, city, state, pincode, gstin, pan,
             category, expected_volume)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
          [merchantId, b.legalName, merchantName, b.businessType, b.country, b.businessEmail, b.phone,
            b.website || null, b.addressLine1, b.addressLine2 || null, b.city, b.state, b.pincode,
            b.gstin || null, b.pan || null, b.category || null, b.expectedVolume || null]);
        await c.query(`INSERT INTO payment_activation (merchant_id, state) VALUES ($1, 'not_requested')`, [merchantId]);
        const userId = "usr_" + crypto.randomBytes(6).toString("hex");
        await c.query(
          `INSERT INTO console_user (id, merchant_id, email, name, role, status, totp_secret, invited_by,
                                    password_hash, password_changed_at, must_change_password, auth_provider)
           VALUES ($1,$2,$3,$4,'owner','active',$5,'self_signup',$6, now(), false, $7)`,
          [userId, merchantId, row.email, row.name, generateSecret(), row.password_hash,
            row.firebase_uid ? "firebase" : "password"]);
        if (row.firebase_uid) {
          await c.query(
            `INSERT INTO firebase_identity (firebase_uid, email, linked_by) VALUES ($1,$2,'self_signup')
             ON CONFLICT DO NOTHING`, [row.firebase_uid, row.email]);
        }
        await c.query(
          `UPDATE signup SET status = 'completed', completed_merchant_id = $2, updated_at = now() WHERE id = $1`,
          [row.id, merchantId]);
        return { merchantId, already: false, userId };
      });

      if (!result.already) {
        await audit.append(result.merchantId, "merchant.created", "self_signup", result.merchantId, undefined,
          { name: b.displayName || b.legalName, via: "self_signup" }, at);
        await audit.append(result.merchantId, "user.invited", "self_signup", result.userId ?? s.id, undefined,
          { email: s.email, role: "owner", via: "self_signup" }, at);
      }
      const session = await sessionRepo.issue(result.userId ?? "", result.merchantId, "owner" as Role, at);
      await audit.append(result.merchantId, "session.started", s.email, result.merchantId, undefined,
        { role: "owner", via: "signup" }, at);
      return res.status(201).json({
        status: "completed", already: result.already, merchantId: result.merchantId,
        merchantName: b.displayName || b.legalName, email: s.email, role: "owner",
        session: { token: session.token, expiresAt: session.expiresAt },
      });
    } catch (e) { return next(e); }
  });

  // ── onboarding state, activation request and operator approval ────────────────────────────────

  app.get("/v1/onboarding/status", authenticate, async (req, res, next) => {
    try {
      const tenant = req.tenantId!;
      const profile = await systemQuery<{ n: string }>(
        `SELECT count(*)::text AS n FROM merchant_profile WHERE merchant_id = $1`, [tenant]);
      const team = await systemQuery<{ n: string }>(
        `SELECT count(*)::text AS n FROM console_user WHERE merchant_id = $1`, [tenant]);
      const conns = await systemQuery<{ n: string }>(
        `SELECT count(*)::text AS n FROM provider_connection WHERE merchant_id = $1 AND state = 'active'`, [tenant])
        .catch(() => [{ n: "0" }]);
      const act = await systemQuery<{ state: string; requested_at: string | null; decided_at: string | null; reason: string | null }>(
        `SELECT state, requested_at, decided_at, reason FROM payment_activation WHERE merchant_id = $1`, [tenant]);
      const activation = act[0] ?? { state: "not_requested", requested_at: null, decided_at: null, reason: null };
      return res.json({
        merchantId: tenant,
        businessProfileComplete: Number(profile[0]?.n ?? 0) > 0,
        teamMembers: Number(team[0]?.n ?? 0),
        verifiedProviders: Number(conns[0]?.n ?? 0),
        activation,
      });
    } catch (e) { return next(e); }
  });

  app.get("/v1/onboarding/profile", authenticate, async (req, res, next) => {
    try {
      const rows = await systemQuery<Record<string, unknown>>(
        `SELECT legal_name, display_name, business_type, country, business_email, phone, website,
                address_line1, address_line2, city, state, pincode, gstin, pan, category, expected_volume
           FROM merchant_profile WHERE merchant_id = $1`, [req.tenantId!]);
      const r = rows[0];
      if (!r) return res.json({ profile: null });
      return res.json({ profile: {
        legalName: r.legal_name, displayName: r.display_name, businessType: r.business_type, country: r.country,
        businessEmail: r.business_email, phone: r.phone, website: r.website, addressLine1: r.address_line1,
        addressLine2: r.address_line2, city: r.city, state: r.state, pincode: r.pincode, gstin: r.gstin,
        pan: r.pan, category: r.category, expectedVolume: r.expected_volume,
      } });
    } catch (e) { return next(e); }
  });

  app.post("/v1/activation/request", authenticate, async (req, res, next) => {
    try {
      const role = (req as Request & { role?: Role }).role;
      if (role !== "owner" && role !== "admin") {
        return fail(res, 403, "forbidden_role", "Only an owner or admin can request payment activation.");
      }
      const existing = await systemQuery<{ state: string }>(
        `SELECT state FROM payment_activation WHERE merchant_id = $1`, [req.tenantId!]);
      if (!existing[0]) {
        await systemQuery(`INSERT INTO payment_activation (merchant_id, state) VALUES ($1, 'not_requested')`, [req.tenantId!]);
      }
      const state = existing[0]?.state ?? "not_requested";
      if (state === "approved") return res.json({ state });
      if (state === "requested") return res.json({ state, already: true });
      await systemQuery(
        `UPDATE payment_activation SET state = 'requested', requested_by = $2, requested_at = now(), reason = NULL
          WHERE merchant_id = $1`, [req.tenantId!, req.header("X-Console-Session") ? "session" : "api_key"]);
      await audit.append(req.tenantId!, "permission.activated", req.header("X-Console-Session") ? "session" : "api_key",
        req.tenantId!, undefined, { stage: "payment_activation_requested" }, now());
      return res.json({ state: "requested" });
    } catch (e) { return next(e); }
  });

  app.post("/v1/admin/merchants/:id/activation", authenticate, requirePerm("merchant:manage"), async (req, res, next) => {
    try {
      // Approval is a Nelabs operator decision; a merchant owner holding merchant:manage for their own
      // workspace must not be able to approve themselves.
      if ((req as Request & { role?: Role }).role !== "platform_admin") {
        return fail(res, 403, "forbidden", "only the platform operator can decide payment activation");
      }
      const id = String(req.params.id);
      const b = (req.body ?? {}) as { decision?: unknown; reason?: unknown };
      const decision = str(b.decision);
      const reason = str(b.reason);
      if (decision !== "approve" && decision !== "reject") return fail(res, 422, "invalid_decision", "decision must be approve or reject.");
      if (decision === "reject" && !reason) return fail(res, 422, "reason_required", "Give a reason when rejecting.");
      const rows = await systemQuery<{ state: string }>(`SELECT state FROM payment_activation WHERE merchant_id = $1`, [id]);
      if (!rows[0]) return fail(res, 404, "not_found", "no activation request for that merchant");
      if (rows[0].state !== "requested") return fail(res, 409, "not_requested", "there is no pending activation request");
      const next = decision === "approve" ? "approved" : "rejected";
      await systemQuery(
        `UPDATE payment_activation SET state = $2, decided_by = $3, decided_at = now(), reason = $4 WHERE merchant_id = $1`,
        [id, next, "platform_admin", reason || null]);
      await audit.append(id, "permission.activated", "platform_admin", id, undefined,
        { stage: `payment_activation_${next}`, reason: reason || null }, now());
      return res.json({ state: next, reason: reason || null });
    } catch (e) { return next(e); }
  });
}
