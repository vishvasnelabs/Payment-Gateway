import {
  createPayment, getPayment, verifyPayment, payments as memoryPayments,
  ValidationError, IdempotencyConflict, type Payment, type CreateRequest, type VerifyOutcome,
} from "./payments.js";
import { commit, isTerminal, IllegalTransition, type Status } from "./machine.js";
import { UnknownOutcome, type StatusReader } from "./engine.js";
import type { TenantId } from "./tenancy.js";
import { paymentRepo, idempotencyRepo } from "./repo.js";
import { systemQuery } from "./db.js";

/**
 * The seam between behaviour and storage.
 *
 * Two implementations, one contract. The in-memory store serves unit tests and
 * local work; the Postgres store serves anything that has to survive a restart.
 * The handlers do not know which one they were given, which is the only reason
 * the swap can be trusted.
 */
export interface PaymentStore {
  /** `defaults.provider` is for local flows (merchant-owned UPI VPA) that have no engine call. */
  create(tenantId: TenantId, idempotencyKey: string | undefined, body: CreateRequest,
    defaults?: { provider?: string }):
    Promise<{ payment: Payment; replayed: boolean }>;
  get(tenantId: TenantId, id: string): Promise<Payment | null>;
  list(tenantId: TenantId): Promise<Payment[]>;
  verify(tenantId: TenantId, id: string, reader: StatusReader, now: Date): Promise<VerifyOutcome | null>;
  /** Persist a payment the caller constructed (routed creates carry provider fields). */
  insert(tenantId: TenantId, payment: Payment): Promise<void>;
  /** Engine webhooks name a payment, not a tenant: look it up by public id. */
  findByPublicId(id: string): Promise<Payment | null>;
  /**
   * Move a payment through the machine without asking anyone.
   *
   * Only the sandbox simulation uses this, and it is declared here rather than reached for through
   * `verify` with a fake reader so the intent is visible in the type: something is asserting a status,
   * which is exactly what the product otherwise never does.
   */
  applyStatus(tenantId: TenantId, id: string, status: Status, now: Date): Promise<VerifyOutcome | null>;
}

export const memoryStore: PaymentStore = {
  async create(tenantId, key, body, defaults) {
    const out = createPayment(tenantId, key, body);
    if (defaults?.provider) out.payment.provider = defaults.provider;
    return out;
  },
  async get(tenantId, id) { return getPayment(tenantId, id) ?? null; },
  async list(tenantId) { return memoryPayments.all(tenantId); },
  async verify(tenantId, id, reader, now) { return verifyPayment(tenantId, id, reader, now); },
  async applyStatus(tenantId, id, status, now) {
    const payment = getPayment(tenantId, id);
    if (!payment) return null;
    const before = payment.status;
    let outcome;
    try {
      outcome = commit(payment, { status, stateVersion: payment.stateVersion + 1 });
    } catch (e) {
      if (!(e instanceof IllegalTransition)) throw e;
      // The machine refused the jump: take the intermediate step a provider would have taken, then land.
      commit(payment, { status: "PROCESSING", stateVersion: payment.stateVersion + 1 });
      outcome = commit(payment, { status, stateVersion: payment.stateVersion + 1 });
    }
    // Memory runs have no database; the row itself is the record there.
    try {
      await paymentRepo.appendEvent(tenantId, payment.id, before, payment.status, payment.stateVersion, "correction");
    } catch (e) {
      if (!String(e).includes("database not configured")) throw e;
    }
    return { payment, result: outcome.kind === "correction" ? "correction" : outcome.kind };
  },
  async insert(tenantId, payment) {
    const existing = memoryPayments.findGlobally((p) => p.id === payment.id);
    if (existing) Object.assign(existing, payment);   // apply in place, keep identity
    else memoryPayments.add(tenantId, payment);
  },
  async findByPublicId(id) { return memoryPayments.findGlobally((p) => p.id === id) ?? null; },
};

const VERIFY_MIN_INTERVAL_MS = 10_000;

/** `fingerprint` must match the in-memory definition, or a replay across a
 *  restart would be treated as a new payment. */
function fingerprint(body: CreateRequest): string {
  return JSON.stringify([body.amount, body.currency, body.method, body.reference ?? null, body.return_url ?? null]);
}

export class PgPaymentStore implements PaymentStore {
  async create(tenantId: TenantId, idempotencyKey: string | undefined, body: CreateRequest,
    defaults?: { provider?: string }) {
    if (idempotencyKey) {
      const prior = await idempotencyRepo.get(tenantId, idempotencyKey);
      if (prior) {
        if (prior.fingerprint !== fingerprint(body)) {
          throw new IdempotencyConflict("idempotency key reused with a different body");
        }
        const existing = await paymentRepo.findById(tenantId, prior.paymentId);
        if (existing) return { payment: existing, replayed: true };
        // The key survived but the payment did not: treat as a conflict rather
        // than mint a second payment behind a key the merchant thinks is spent.
        throw new IdempotencyConflict("idempotency key references a payment that no longer exists");
      }
    }

    const { payment } = createPayment("__transient__" as TenantId, undefined, body);
    const record: Payment = { ...payment, tenantId, ...(defaults?.provider ? { provider: defaults.provider } : {}) };
    await paymentRepo.insert(record);
    await paymentRepo.appendEvent(tenantId, record.id, null, record.status, record.stateVersion, "api");
    if (idempotencyKey) {
      const won = await idempotencyRepo.putIfAbsent(tenantId, idempotencyKey, fingerprint(body), record.id);
      if (!won) {
        // Lost the race: another request inserted first. Return theirs.
        const prior = await idempotencyRepo.get(tenantId, idempotencyKey);
        if (prior) {
          if (prior.fingerprint !== fingerprint(body)) throw new IdempotencyConflict("idempotency key reused with a different body");
          const existing = await paymentRepo.findById(tenantId, prior.paymentId);
          if (existing) return { payment: existing, replayed: true };
        }
      }
    }
    return { payment: record, replayed: false };
  }

  async insert(tenantId: TenantId, payment: Payment): Promise<void> {
    const existing = await paymentRepo.findById(tenantId, payment.id);
    if (existing) {
      // A routed/local create claims the idempotency key first, then inserts the row with its
      // provider, routing decision and engine fields. Persist all of those, not only the status.
      await paymentRepo.updateRouted(tenantId, payment);
      if (existing.status !== payment.status) {
        await paymentRepo.appendEvent(tenantId, payment.id, existing.status, payment.status, payment.stateVersion, "engine");
      }
      return;
    }
    await paymentRepo.insert({ ...payment, tenantId });
    await paymentRepo.appendEvent(tenantId, payment.id, null, payment.status, payment.stateVersion, "api");
  }

  async findByPublicId(id: string): Promise<Payment | null> {
    const rows = await systemQuery<{ merchant_id: string }>(
      "SELECT merchant_id FROM payment WHERE id = $1", [id]);
    const tenant = rows[0]?.merchant_id;
    return tenant ? paymentRepo.findById(tenant, id) : null;
  }

  async get(tenantId: TenantId, id: string) { return paymentRepo.findById(tenantId, id); }

  async list(tenantId: TenantId) { return paymentRepo.list(tenantId); }

  async verify(tenantId: TenantId, id: string, reader: StatusReader, now: Date): Promise<VerifyOutcome | null> {
    const payment = await paymentRepo.findById(tenantId, id);
    if (!payment) return null;
    if (isTerminal(payment.status)) return { payment, result: "terminal" };

    if (payment.lastVerifiedAt) {
      const since = now.getTime() - new Date(payment.lastVerifiedAt).getTime();
      if (since < VERIFY_MIN_INTERVAL_MS) return { payment, result: "rate_limited" };
    }
    const before = payment.status;
    payment.lastVerifiedAt = now.toISOString();

    try {
      const reading = await reader.read(payment.id);
      let outcome;
      try {
        outcome = commit(payment, reading);
      } catch (e) {
        if (e instanceof IllegalTransition) {
          commit(payment, { status: "PENDING_VERIFICATION", stateVersion: payment.stateVersion + 1 });
          await this.persist(tenantId, payment, before, "verification");
          return { payment, result: "unknown" };
        }
        throw e;
      }
      await this.persist(tenantId, payment, before, outcome.kind === "correction" ? "correction" : "engine");
      const result = outcome.kind === "correction" ? "correction" : (outcome.kind as VerifyOutcome["result"]);
      return { payment, result };
    } catch (e) {
      if (e instanceof UnknownOutcome || e instanceof Error) {
        commit(payment, { status: "PENDING_VERIFICATION", stateVersion: payment.stateVersion + 1 });
        await this.persist(tenantId, payment, before, "verification");
        return { payment, result: "unknown" };
      }
      throw e;
    }
  }

  async applyStatus(tenantId: TenantId, id: string, status: Status, now: Date): Promise<VerifyOutcome | null> {
    const payment = await paymentRepo.findById(tenantId, id);
    if (!payment) return null;
    const before = payment.status;
    let outcome;
    try {
      outcome = commit(payment, { status, stateVersion: payment.stateVersion + 1 });
    } catch (e) {
      if (!(e instanceof IllegalTransition)) throw e;
      commit(payment, { status: "PROCESSING", stateVersion: payment.stateVersion + 1 });
      outcome = commit(payment, { status, stateVersion: payment.stateVersion + 1 });
    }
    await this.persist(tenantId, payment, before, "correction");
    return { payment, result: outcome.kind === "correction" ? "correction" : outcome.kind };
  }

  private async persist(tenantId: TenantId, p: Payment, from: Payment["status"], source: "api" | "engine" | "verification" | "correction") {
    await paymentRepo.updateState(tenantId, p);
    if (p.status !== from) await paymentRepo.appendEvent(tenantId, p.id, from, p.status, p.stateVersion, source);
  }
}

export { ValidationError, IdempotencyConflict };
