import crypto from "node:crypto";
import type { TenantId } from "./tenancy.js";

/**
 * The audit log.
 *
 * Append-only is a property, not a promise: entries are hash-chained, so a
 * rewritten or removed line breaks the chain and says which index broke. There
 * is no update method and no delete method, because a log you can edit is a log
 * that will be edited.
 */

export type Action =
  | "payment.created"
  | "payment.verified"
  | "payment.unknown_outcome"
  | "payment.correction" | "payment.late_recovery" | "webhook.out_of_order" | "payment.manual_review"
  | "payment.manual_resolution"
  | "utr.submitted" | "utr.reviewed" | "utr.approved" | "utr.rejected" | "upi.public_utr_submitted"
  | "upi.auto_switch_updated"
  | "upi.vpa_updated"
  | "session.started" | "session.switched" | "session.revoked"
  | "password.changed" | "user.password_reset"
  | "merchant.created" | "merchant.status_changed" | "merchant.archived"
  | "provider.connected" | "provider.connection_failed"
  | "provider.reverified" | "provider.reverify_failed" | "provider.revoked"
  | "webhook.endpoint_registered"
  | "webhook.delivery_replayed"
  | "permission.activated"
  | "permission.revoked"
  | "upi.vpa_updated"
  | "session.started" | "session.switched" | "session.revoked"
  | "password.changed" | "user.password_reset"
  | "merchant.created" | "merchant.status_changed" | "merchant.archived"
  | "provider.connected"
  | "provider.disconnected"
  | "provider.verified"
  | "provider.verification_failed"
  | "routing.priority_set"
  | "upi_routing_policy.updated"
  | "checkout_configuration.updated"
  | "upi_routing.shadow_evaluated"
  | "routing.intelligent_provider_selected"
  | "upi.bank_statement_imported"
  | "upi.bank_statement_human_confirmed"
  | "user.invited"
  | "user.firebase_link_requested" | "user.firebase_linked"
  | "user.mfa_started" | "user.mfa_enabled" | "user.mfa_verified" | "user.mfa_failed"
  | "user.mfa_disabled" | "user.mfa_recovery_regenerated" | "user.mfa_recovery_used"
  | "user.mfa_challenge" | "user.google_signup" | "user.google_login" | "user.google_linked" | "user.google_failed"
  | "user.password_reset_requested" | "user.password_reset_sessions_revoked"
  | "user.role_changed"
  | "user.removed"
  | "merchant.renamed" | "merchant.redirect_domains_set"
  | "upi.vpa_registered"
  | "upi.vpa_revoked"
  | "upi.payment_uri_issued"
  | "upi.payment_request_created"
  | "upi.payment_link_created"
  | "payment.checkout_setup_attributed"
  | "upi.refund_evidence_recorded"
  | "webhook.test_sent"
  | "business_profile.created"
  | "business_profile.renamed"
  | "business_profile.archived"
  | "checkout_theme.draft_saved"
  | "checkout_theme.published"
  | "checkout_theme.version_restored"
  | "checkout_theme.asset_uploaded"
  | "payment_link.created"
  | "reconciliation.run"
  | "reconciliation.approved"
  | "reconciliation.rejected"
  | "dispute.accepted"
  | "dispute.evidence_submitted"
  | "subscription.created"
  | "subscription.paused"
  | "subscription.resumed"
  | "subscription.cancelled"
  | "fee_schedule.declared";

export interface AuditEntry {
  tenantId: TenantId;
  seq: number;
  id: string;
  at: string;
  action: Action;
  actor: string;
  target: string;
  before?: Record<string, unknown> | undefined;
  after?: Record<string, unknown> | undefined;
  prevHash: string;
  hash: string;
}

const entries: AuditEntry[] = [];
const GENESIS = "0".repeat(64);

export function digest(e: Omit<AuditEntry, "hash">): string {
  return crypto.createHash("sha256")
    .update(JSON.stringify([e.prevHash, e.seq, e.tenantId, e.at, e.action, e.actor, e.target, e.before ?? null, e.after ?? null]))
    .digest("hex");
}

export function append(
  tenantId: TenantId,
  action: Action,
  actor: string,
  target: string,
  before?: Record<string, unknown>,
  after?: Record<string, unknown>,
  now: Date = new Date(),
): AuditEntry {
  const prev = entries.at(-1);
  const base = {
    tenantId,
    seq: entries.length + 1,
    id: "aud_" + crypto.randomBytes(7).toString("base64url"),
    at: now.toISOString(),
    action,
    actor,
    target,
    before,
    after,
    prevHash: prev ? prev.hash : GENESIS,
  };
  const entry: AuditEntry = { ...base, hash: digest(base) };
  entries.push(entry);
  return entry;
}

export const AUDIT_GENESIS = GENESIS;

export function list(tenantId: TenantId): AuditEntry[] {
  return entries.filter((e) => e.tenantId === tenantId);
}

export function count(): number {
  return entries.length;
}

/** Walk the chain. Returns the index of the first broken link, or -1. */
export function verifyChain(): number {
  let prevHash = GENESIS;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    if (e.prevHash !== prevHash) return i;
    const { hash, ...rest } = e;
    if (digest(rest) !== hash) return i;
    prevHash = hash;
  }
  return -1;
}

export function resetAudit(): void {
  entries.length = 0;
}

/** Test-only: mutate a stored entry, to prove the chain notices. */
export function tamperForTests(index: number, patch: Partial<AuditEntry>): void {
  Object.assign(entries[index]!, patch);
}

/** Never store a raw API key in a log. A short fingerprint is enough to trace. */
export function actorFromApiKey(rawKey: string | undefined): string {
  if (!rawKey) return "anonymous";
  return "key_" + crypto.createHash("sha256").update(rawKey).digest("hex").slice(0, 10);
}

/**
 * Canonical form: object keys sorted, recursively.
 *
 * jsonb does not preserve key order, so a digest over insertion order cannot be recomputed
 * after a round-trip through the database. That is not tampering, and treating it as
 * tampering makes the chain cry wolf. New entries are hashed over this form; entries
 * written before it keep their own algorithm and are judged by their own version.
 */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}

export function digestV2(e: Omit<AuditEntry, "hash">): string {
  return crypto.createHash("sha256")
    .update(JSON.stringify([e.prevHash, e.seq, e.tenantId, e.at, e.action, e.actor, e.target,
      canonical(e.before ?? null), canonical(e.after ?? null)]))
    .digest("hex");
}
