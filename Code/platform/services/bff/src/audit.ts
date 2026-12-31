/**
 * Audit trail.
 *
 * Append-only, and enforced rather than promised: entries are frozen objects and
 * the log exposes no way to change or remove one. A test asserts both.
 *
 * What it records is who did what, to which payment, and what changed — never the
 * content of a credential.
 */

export type AuditAction =
  | "session.created" | "session.ended" | "session.refused"
  | "payment.read" | "payment.verify.requested"
  | "refund.requested" | "refund.list" | "refund.create" | "utr.submitted"
  | "authz.refused";

export interface AuditEntry {
  readonly at: string;
  readonly action: AuditAction;
  readonly tenant: string;
  readonly actor: string;
  readonly role: string;
  /** The resource acted on, e.g. a payment id. Never a credential. */
  readonly subject: string | null;
  readonly outcome: "allowed" | "refused";
  readonly detail: Readonly<Record<string, string | number | boolean>>;
}

export interface AuditLog {
  record(entry: Omit<AuditEntry, "at"> & { at?: string }): AuditEntry;
  all(): readonly AuditEntry[];
  forTenant(tenant: string): readonly AuditEntry[];
}

export function createAuditLog(now: () => string = () => new Date().toISOString()): AuditLog {
  const entries: AuditEntry[] = [];

  return {
    record(input) {
      const entry: AuditEntry = Object.freeze({
        at: input.at ?? now(),
        action: input.action,
        tenant: input.tenant,
        actor: input.actor,
        role: input.role,
        subject: input.subject,
        outcome: input.outcome,
        detail: Object.freeze({ ...input.detail }),
      });
      entries.push(entry);
      return entry;
    },

    all() {
      // A copy: callers cannot splice the log by mutating what they are handed.
      return Object.freeze([...entries]);
    },

    forTenant(tenant) {
      return Object.freeze(entries.filter((e) => e.tenant === tenant));
    },
  };
}
