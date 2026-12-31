import { ValidationError, expiryFrom, validateCreate, type Payment, type CreateRequest } from "./payments.js";
import { publicId } from "./tenancy.js";
import type { TenantId } from "./tenancy.js";
import { routeOrThrow, NoEligibleProvider, type Candidate, type Decision } from "./routing.js";
import type { PermissionGate } from "./permissions.js";
import { mapStatus, stateVersionOf } from "./engine_map.js";
import { UnknownOutcome } from "./engine.js";
import { EngineError, type EngineClient, type EnginePayment } from "./engine_client.js";
import type { PaymentStore } from "./store.js";

/**
 * The create path with a provider attached.
 *
 * Order matters and is the whole design: validate, route, call the engine,
 * record what happened. Nothing reaches a provider until the gate has said yes,
 * and nothing is persisted as FAILED because the engine did not answer.
 */
export interface CreateRoutedInput {
  store: PaymentStore;
  gate: PermissionGate;
  candidates: Candidate[];
  engine: EngineClient;
  tenantId: TenantId;
  engineMerchantId: string;
  idempotencyKey: string;
  body: CreateRequest;
  now?: Date;
}

export interface RoutedResult {
  payment: Payment;
  decision: Decision;
  engineCalled: boolean;
  replayed: boolean;
}

export async function createRoutedPayment(input: CreateRoutedInput): Promise<RoutedResult> {
  const at = input.now ?? new Date();

  // 1 · validate before anything leaves the process
  const parsed = validateCreate(input.body);

  // 2 · route — throws if the registry is unreadable, and if nobody is eligible
  const decision = routeOrThrow(
    input.candidates,
    { method: parsed.method, flow: "one_time", action: "create", tenantId: input.tenantId },
    input.gate,
    at,
  );
  const provider = decision.chosen!;

  // 3 · claim the idempotency key BEFORE the provider is contacted.
  //     Routing is pure, so a refusal here burns no key. But a conflict detected
  //     after the charge would be a double charge with a tidy error message, and
  //     a key that is never recorded cannot detect a replay at all.
  const claimed = await input.store.create(input.tenantId, input.idempotencyKey, input.body);
  if (claimed.replayed) {
    const stored = claimed.payment.routingDecision;
    const prior: Decision = stored
      ? { ...stored, evaluatedAt: at.toISOString() }
      : { chosen: claimed.payment.provider ?? null, eligible: [], excluded: [], evaluatedAt: at.toISOString() };
    return { payment: claimed.payment, decision: prior, engineCalled: false, replayed: true };
  }

  // 4 · call the engine. A create is never retried: a retried create is a
  //     payment that may be taken twice.
  let enginePayment: EnginePayment | null = null;
  let failure: UnknownOutcome | null = null;
  let rejected: string | null = null;
  try {
    enginePayment = await input.engine.createPayment({
      amount: parsed.amount,
      currency: "INR",
      merchantId: input.engineMerchantId,
      connector: provider,
      reference: parsed.reference,
      returnUrl: input.body.return_url as string | undefined,
      idempotencyKey: input.idempotencyKey,
    });
  } catch (e) {
    if (e instanceof UnknownOutcome) {
      failure = e;
    } else if (e instanceof EngineError && e.status >= 400 && e.status < 500) {
      // A 4xx is a definite rejection: the engine refused the request, so no
      // money moved. That is a failure, not an unknown — and it is safe to say so.
      rejected = `rejected_${e.status}`;
    } else {
      throw e; // 5xx and everything else arrive as UnknownOutcome already
    }
  }

  // 5 · persist. Status comes from the engine when it answered; when it did not,
  //     the payment waits in PENDING_VERIFICATION rather than pretending to fail.
  const status = enginePayment
    ? safeMapStatus(enginePayment.status)
    : rejected ? "FAILED" : "PENDING_VERIFICATION";
  const expiry = expiryFrom(input.body as never, at);
  if (expiry.problem) throw new ValidationError("invalid_expiry", expiry.problem);

  const record: Payment = {
    tenantId: input.tenantId,
    id: claimed.payment.id,
    status,
    amount: parsed.amount,
    currency: "INR",
    method: parsed.method,
    reference: parsed.reference,
    createdAt: at.toISOString(),
    // The invitation's deadline, not the record's: a payment that settles late is still a payment.
    expiresAt: expiry.expiresAt,
    stateVersion: enginePayment ? stateVersionOf(enginePayment) : 0,
    provider,
    enginePaymentId: enginePayment?.payment_id,
    engineStatus: enginePayment?.status ?? rejected ?? (failure ? "unanswered" : undefined),
    routingDecision: { chosen: decision.chosen, eligible: decision.eligible, excluded: decision.excluded },
  };

  await input.store.insert(input.tenantId, record);
  return { payment: record, decision, engineCalled: enginePayment !== null, replayed: false };
}

/** An engine status we cannot map is not a failure — it is an unknown outcome. */
function safeMapStatus(raw: string): Payment["status"] {
  try {
    return mapStatus(raw);
  } catch {
    return "PENDING_VERIFICATION";
  }
}

export { NoEligibleProvider };
