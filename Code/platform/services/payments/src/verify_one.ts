import type { PaymentStore } from "./store.js";
import type { StatusReader } from "./engine.js";
import type { AuditStore } from "./audit_store.js";
import type { PendingService } from "./pending_service.js";
import type { TenantId } from "./tenancy.js";
import type { Payment } from "./payments.js";

/**
 * One verification, in one place.
 *
 * The route and the retry worker both resolve an unknown-outcome payment, and they must not do it
 * two slightly different ways: a worker with its own copy of the rules is how a payment ends up
 * "verified" by one path and "unknown" by the other, and the audit trail grows two vocabularies for
 * the same event. So the whole step lives here — the permission check, the provider read, the queue
 * bookkeeping, the audit row — and both callers only shape a response around it.
 *
 * The rules this encodes, each of which was learned the hard way:
 *   - No connection means nothing may be read or written. "The engine object exists" is not a
 *     connection; a permission for that payment's provider is.
 *   - A 4xx-shaped refusal from us is not a provider verdict, so the stored status is left alone and
 *     `status_unchanged` is true.
 *   - Unknown enters the queue, terminal leaves it. Nothing else touches it.
 *   - `provider_read` says whether we actually asked: "terminal" and "unknown" did not get an answer.
 */

export type VerifyOneOutcome =
  | { kind: "not_found" }
  | { kind: "no_provider"; payment: Payment }
  | { kind: "rate_limited"; payment: Payment }
  | { kind: "done"; payment: Payment; result: string; providerRead: boolean; lateRecovery: boolean };

export interface VerifyOneDeps {
  store: PaymentStore;
  pending: PendingService;
  audit: AuditStore;
  /** Resolved per call: the engine reader can be attached after boot. */
  reader: () => StatusReader;
  /** The same gate production uses, so a database-backed registry answers too. */
  hasProvider?: ((provider: string) => boolean) | undefined;
  /** Production turns this on; tests of the state machine leave it off. */
  requiresPermission: boolean;
  now: () => Date;
  /** Who to record: the API key that asked, or "scheduler" for the retry loop. */
  actor: string;
}

/** Outcomes that came from an actual provider reply, as opposed to our own silence. */
const READ = ["applied", "correction", "duplicate", "stale"];

export async function verifyOne(
  deps: VerifyOneDeps,
  tenantId: TenantId,
  paymentId: string,
): Promise<VerifyOneOutcome> {
  const current = await deps.store.get(tenantId, paymentId);
  if (!current) return { kind: "not_found" };

  const provider = current.provider;
  const connected = !deps.requiresPermission
    || Boolean(provider && deps.hasProvider?.(provider));
  if (!connected) return { kind: "no_provider", payment: current };

  const before = current.status;
  const out = await deps.store.verify(tenantId, paymentId, deps.reader(), deps.now());
  if (!out) return { kind: "not_found" };
  if (out.result === "rate_limited") return { kind: "rate_limited", payment: out.payment };

  // The queue is what makes "we do not know" temporary: unknown enters, anything confirmed leaves.
  if (out.result === "unknown" || out.payment.status === "PENDING_VERIFICATION") {
    await deps.pending.enqueue({
      tenantId,
      paymentId: out.payment.id,
      since: (await deps.store.get(tenantId, paymentId))?.createdAt,
    });
  } else if (out.payment.status === "SUCCEEDED" || out.payment.status === "FAILED" || out.payment.status === "REVERSED") {
    await deps.pending.resolve(tenantId, out.payment.id);
  }

  if (out.result !== "terminal") {
    const action = out.result === "unknown" ? "payment.unknown_outcome"
      : out.result === "correction" ? "payment.correction"
      : "payment.verified";
    await deps.audit.append(tenantId, action, deps.actor, out.payment.id,
      { status: before }, { status: out.payment.status, result: out.result }, deps.now());
  }

  // Late recovery: the request had lapsed and a settlement arrived anyway. The money is real, so the
  // status applies — but it is recorded as a recovery, because "paid after we said the link expired" is
  // exactly the case a support person gets asked about. Nothing here refuses money.
  const settledLate = Boolean(
    before !== "SUCCEEDED" && out.payment.status === "SUCCEEDED"
    && current.expiresAt && Date.parse(current.expiresAt) < deps.now().getTime(),
  );
  if (settledLate) {
    await deps.audit.append(tenantId, "payment.late_recovery", deps.actor, out.payment.id,
      { expiresAt: current.expiresAt, status: before },
      { status: out.payment.status, result: out.result, lateBySeconds: Math.round((deps.now().getTime() - Date.parse(current.expiresAt!)) / 1000) },
      deps.now());
  }

  return { kind: "done", payment: out.payment, result: out.result,
    providerRead: READ.includes(out.result as string), lateRecovery: settledLate };
}

/**
 * What the retry worker should do with that outcome.
 *
 * Kept beside the outcome type so the mapping cannot drift from it: "resolved" means the ledger is
 * final, "deferred" means we never got to ask (our own throttle), and everything else is a real
 * attempt that the backoff should count.
 */
export type WorkerVerdict = "resolved" | "still_pending" | "unknown" | "no_provider" | "deferred";

export function verdictOf(out: VerifyOneOutcome): WorkerVerdict {
  if (out.kind === "no_provider") return "no_provider";
  if (out.kind === "rate_limited") return "deferred";
  if (out.kind === "not_found") return "resolved";
  if (out.result === "unknown") return "unknown";
  return ["SUCCEEDED", "FAILED", "REVERSED"].includes(out.payment.status) ? "resolved" : "still_pending";
}
