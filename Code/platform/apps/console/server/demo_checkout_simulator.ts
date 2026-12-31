/**
 * DEMO-ONLY simulated checkout payment flows.
 *
 * Everything in this module is in-memory demonstration state for the Checkout Studio simulator.
 * It never calls the platform API, Hyperswitch, a real provider or any payment network, and it
 * never touches live payment records. Every record carries simulated: true and DEMO labels.
 * Routes exposing this module must reject live-environment requests and reset calls reset it.
 */

export type DemoSimulatedStatus = "SUCCEEDED" | "FAILED" | "PENDING";
export type DemoSimOutcome = "auto" | "success" | "failure" | "pending";

export interface DemoSimulatedEvent {
  at: string;
  status: DemoSimulatedStatus;
  note: string;
}

export interface DemoSimulatedPayment {
  id: string;
  simulated: true;
  environment: "demo";
  demoLabel: "DEMO";
  optionKey: string;
  optionLabel: string;
  optionKind: "method" | "provider_hosted";
  flowKey: string;
  adapterType: "method_routing" | "provider_hosted";
  adapterLabel: string;
  amountMinor: number;
  currency: "INR";
  status: DemoSimulatedStatus;
  statusLabel: string;
  failureReason: string | null;
  idempotencyKey: string | null;
  createdAt: string;
  updatedAt: string;
  events: DemoSimulatedEvent[];
}

export interface DemoSimulatableOption {
  optionKey: string;
  label: string;
  kind: "method" | "provider_hosted";
  flowKey: string;
  binding: { adapter: "method_routing" | "provider_hosted"; provider?: string; method?: string };
}

export interface DemoSimResult {
  ok: true;
  payment: DemoSimulatedPayment;
}
export interface DemoSimError {
  ok: false;
  errors: Array<{ field: string; code: string; message: string }>;
}

export const DEMO_SAMPLE_AMOUNT_MINOR = 149_900;

const STATUS_LABEL: Record<DemoSimulatedStatus, string> = {
  SUCCEEDED: "Succeeded (DEMO)",
  FAILED: "Failed (DEMO)",
  PENDING: "Pending (DEMO)",
};

function adapterLabelFor(option: Pick<DemoSimulatableOption, "kind" | "label">): string {
  return option.kind === "provider_hosted"
    ? `DEMO simulated ${option.label} hosted-checkout adapter`
    : "DEMO simulated method routing adapter";
}

function seedPayment(
  id: string, optionKey: string, optionLabel: string, optionKind: "method" | "provider_hosted",
  flowKey: string, status: DemoSimulatedStatus, createdAt: string, failureReason: string | null = null,
): DemoSimulatedPayment {
  const adapterLabel = adapterLabelFor({ kind: optionKind, label: optionLabel });
  const startAt = createdAt;
  const endAt = new Date(new Date(createdAt).getTime() + 4000).toISOString();
  const events: DemoSimulatedEvent[] = [
    { at: startAt, status: "PENDING", note: "Simulated checkout started — DEMO; no real provider request was sent." },
  ];
  if (status !== "PENDING") {
    events.push({ at: endAt, status, note: finalNote(status, adapterLabel, failureReason) });
  } else {
    events[0] = { at: startAt, status: "PENDING", note: "Simulated checkout awaiting customer completion — DEMO; no real provider request was sent." };
  }
  return {
    id,
    simulated: true,
    environment: "demo",
    demoLabel: "DEMO",
    optionKey,
    optionLabel,
    optionKind,
    flowKey,
    adapterType: optionKind === "provider_hosted" ? "provider_hosted" : "method_routing",
    adapterLabel,
    amountMinor: DEMO_SAMPLE_AMOUNT_MINOR,
    currency: "INR",
    status,
    statusLabel: STATUS_LABEL[status],
    failureReason,
    idempotencyKey: null,
    createdAt,
    updatedAt: status === "PENDING" ? startAt : endAt,
    events,
  };
}

function finalNote(status: DemoSimulatedStatus, adapterLabel: string, failureReason: string | null): string {
  if (status === "SUCCEEDED") return `Simulated approval via ${adapterLabel} — DEMO; no real payment was captured.`;
  if (status === "FAILED") return failureReason ?? "Simulated payment declined — DEMO failure path; no real payment was attempted.";
  return `Simulated payment pending via ${adapterLabel} — DEMO; resolve it in the demo simulator to complete the flow.`;
}

function seedPayments(): DemoSimulatedPayment[] {
  return [
    seedPayment(
      "demopay_demo_2004", "provider_hosted:paypal", "PayPal", "provider_hosted",
      "provider_hosted:paypal:hosted_checkout", "SUCCEEDED", "2026-12-18T09:42:00.000Z",
    ),
    seedPayment(
      "demopay_demo_2003", "provider_hosted:razorpay", "Razorpay", "provider_hosted",
      "provider_hosted:razorpay:hosted_checkout", "PENDING", "2026-12-18T09:31:00.000Z",
    ),
    seedPayment(
      "demopay_demo_2002", "method:card", "Card", "method",
      "method_routing:card", "FAILED", "2026-12-18T09:18:00.000Z",
      "Simulated card declined by issuer — DEMO failure path; no real payment was attempted.",
    ),
    seedPayment(
      "demopay_demo_2001", "method:upi", "UPI", "method",
      "method_routing:upi_collect", "SUCCEEDED", "2026-12-18T09:05:00.000Z",
    ),
  ];
}

let payments: DemoSimulatedPayment[] = seedPayments();
let autoCounter = 0;
const idempotency = new Map<string, string>();

function clone(p: DemoSimulatedPayment): DemoSimulatedPayment {
  return { ...p, events: p.events.map((e) => ({ ...e })) };
}

export function listDemoSimulatedPayments(): DemoSimulatedPayment[] {
  return payments.map(clone);
}

export function resetDemoCheckoutSimulator(): void {
  payments = seedPayments();
  autoCounter = 0;
  idempotency.clear();
}

function nextAutoStatus(): DemoSimulatedStatus {
  const cycle: DemoSimulatedStatus[] = ["SUCCEEDED", "SUCCEEDED", "PENDING", "SUCCEEDED", "FAILED"];
  const status = cycle[autoCounter % cycle.length]!;
  autoCounter += 1;
  return status;
}

function newId(): string {
  return `demopay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function simulateDemoPayment(input: unknown, activeOptions: DemoSimulatableOption[]): DemoSimResult | DemoSimError {
  const b = (input ?? {}) as Record<string, unknown>;
  const errors: DemoSimError["errors"] = [];
  const optionKey = b.option_key;
  if (typeof optionKey !== "string" || optionKey.trim() === "") {
    errors.push({ field: "option_key", code: "option_key_required", message: "Choose an enabled demo payment option to simulate." });
  }
  const option = typeof optionKey === "string"
    ? activeOptions.find((o) => o.optionKey === optionKey)
    : undefined;
  if (typeof optionKey === "string" && optionKey.trim() !== "" && !option) {
    errors.push({
      field: "option_key", code: "option_not_active",
      message: "That payment option is not enabled in the current demo checkout configuration.",
    });
  }
  const rawOutcome = b.outcome === undefined || b.outcome === null || b.outcome === "" ? "auto" : b.outcome;
  const validOutcomes: DemoSimOutcome[] = ["auto", "success", "failure", "pending"];
  if (typeof rawOutcome !== "string" || !validOutcomes.includes(rawOutcome as DemoSimOutcome)) {
    errors.push({
      field: "outcome", code: "invalid_outcome",
      message: "Outcome must be auto, success, failure or pending.",
    });
  }
  if (errors.length > 0 || !option) return { ok: false, errors };

  const idempotencyKey = typeof b.idempotency_key === "string" && b.idempotency_key.trim() !== ""
    ? b.idempotency_key.trim() : null;
  if (idempotencyKey) {
    const existingId = idempotency.get(idempotencyKey);
    const existing = existingId ? payments.find((p) => p.id === existingId) : undefined;
    if (existing) return { ok: true, payment: clone(existing) };
  }

  const outcome = rawOutcome as DemoSimOutcome;
  const requestedAmount = Number(b.amount_minor);
  const amountMinor = Number.isInteger(requestedAmount) && requestedAmount >= 100 && requestedAmount <= 100_000_000
    ? requestedAmount : DEMO_SAMPLE_AMOUNT_MINOR;
  const status: DemoSimulatedStatus = outcome === "auto"
    ? nextAutoStatus()
    : outcome === "success" ? "SUCCEEDED" : outcome === "failure" ? "FAILED" : "PENDING";
  const adapterLabel = adapterLabelFor(option);
  const now = new Date().toISOString();
  const failureReason = status === "FAILED"
    ? `Simulated payment declined — DEMO failure path via ${adapterLabel}; no real payment was attempted.`
    : null;
  const events: DemoSimulatedEvent[] = [
    { at: now, status: "PENDING", note: "Simulated checkout started — DEMO; no real provider request was sent." },
  ];
  if (status === "PENDING") {
    events[0] = { at: now, status: "PENDING", note: "Simulated payment pending — DEMO; resolve it in the demo simulator to complete the flow." };
  } else {
    events.push({ at: now, status, note: finalNote(status, adapterLabel, failureReason) });
  }
  const payment: DemoSimulatedPayment = {
    id: newId(),
    simulated: true,
    environment: "demo",
    demoLabel: "DEMO",
    optionKey: option.optionKey,
    optionLabel: option.label,
    optionKind: option.kind,
    flowKey: option.flowKey,
    adapterType: option.kind === "provider_hosted" ? "provider_hosted" : "method_routing",
    adapterLabel,
    amountMinor,
    currency: "INR",
    status,
    statusLabel: STATUS_LABEL[status],
    failureReason,
    idempotencyKey,
    createdAt: now,
    updatedAt: now,
    events,
  };
  payments.unshift(payment);
  if (idempotencyKey) idempotency.set(idempotencyKey, payment.id);
  return { ok: true, payment: clone(payment) };
}

export function resolveDemoPendingPayment(id: string, input: unknown): DemoSimResult | DemoSimError {
  const payment = payments.find((p) => p.id === id);
  if (!payment) {
    return { ok: false, errors: [{ field: "id", code: "not_found", message: "Demo simulated payment was not found." }] };
  }
  if (payment.status !== "PENDING") {
    return { ok: false, errors: [{ field: "id", code: "not_pending", message: "Only a pending simulated payment can be resolved." }] };
  }
  const b = (input ?? {}) as Record<string, unknown>;
  const outcome = b.outcome;
  if (outcome !== "success" && outcome !== "failure") {
    return { ok: false, errors: [{ field: "outcome", code: "invalid_outcome", message: "Outcome must be success or failure." }] };
  }
  const status: DemoSimulatedStatus = outcome === "success" ? "SUCCEEDED" : "FAILED";
  const now = new Date().toISOString();
  const failureReason = status === "FAILED"
    ? `Simulated payment declined — DEMO failure path via ${payment.adapterLabel}; no real payment was attempted.`
    : null;
  payment.status = status;
  payment.statusLabel = STATUS_LABEL[status];
  payment.failureReason = failureReason;
  payment.updatedAt = now;
  payment.events.push({
    at: now,
    status,
    note: status === "SUCCEEDED"
      ? `Resolved to succeeded in the demo simulator via ${payment.adapterLabel} — DEMO; no real payment was captured.`
      : failureReason!,
  });
  return { ok: true, payment: clone(payment) };
}
