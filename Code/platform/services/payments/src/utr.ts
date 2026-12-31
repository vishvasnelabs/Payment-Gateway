/**
 * P7 7.3 — UTR submission and review.
 *
 * A UTR (UPI transaction reference) is what a customer quotes when they insist
 * they paid. It is EVIDENCE, not proof: anyone can read a UTR off a screenshot,
 * and a wrong UTR looks exactly like a right one. So a UTR can never produce a
 * success here. It can only start a review, and the review resolves by reading
 * the provider — the same rule the rest of the system follows.
 */

export const UTR_PATTERN = /^[0-9]{12}$/;

export class InvalidUtr extends Error {
  constructor(raw: string) {
    super(`a UPI UTR is 12 digits; got "${raw}"`);
    this.name = "InvalidUtr";
  }
}

export type UtrOutcome = "recorded" | "matched" | "unmatched" | "pending" | "duplicate";

export interface UtrRecord {
  tenantId: string;
  paymentId: string;
  utr: string;
  submittedBy: string;
  submittedAt: string;
  outcome: UtrOutcome;
  note: string;
}

/**
 * In-memory store for UTR claims.
 *
 * Two consequences worth stating plainly: claims do not survive a restart, and a
 * second instance will not see the first instance's claims. That is acceptable for
 * a single-node deployment and is not acceptable before production - it needs a
 * table when UTR goes live. The duplicate detection above is only as good as the
 * store it is given.
 */
export class UtrStore {
  private records: UtrRecord[] = [];

  add(r: UtrRecord): void {
    this.records.push(r);
  }

  forPayment(tenantId: string, paymentId: string): UtrRecord[] {
    return this.records.filter((r) => r.tenantId === tenantId && r.paymentId === paymentId);
  }

  /** The same UTR attached to a different payment is a red flag, not a duplicate. */
  otherPaymentsFor(tenantId: string, utr: string, paymentId: string): string[] {
    return [...new Set(this.records
      .filter((r) => r.tenantId === tenantId && r.utr === utr && r.paymentId !== paymentId)
      .map((r) => r.paymentId))];
  }

  clear(): void {
    this.records = [];
  }
}

export interface SubmitInput {
  tenantId: string;
  paymentId: string;
  utr: string;
  submittedBy: string;
  now?: Date;
}

/**
 * Record a UTR claim. Deliberately returns evidence only: it is impossible for
 * this function to change a payment's status, because it is never given one.
 */
export function submitUtr(input: SubmitInput, store: UtrStore): UtrRecord {
  const utr = input.utr.trim();
  if (!UTR_PATTERN.test(utr)) throw new InvalidUtr(input.utr);

  const collisions = store.otherPaymentsFor(input.tenantId, utr, input.paymentId);
  const record: UtrRecord = {
    tenantId: input.tenantId,
    paymentId: input.paymentId,
    utr,
    submittedBy: input.submittedBy,
    submittedAt: (input.now ?? new Date()).toISOString(),
    outcome: collisions.length > 0 ? "duplicate" : "recorded",
    note: collisions.length > 0
      ? `the same UTR is already attached to ${collisions.join(", ")}`
      : "recorded as evidence; resolution requires a provider read",
  };
  store.add(record);
  return record;
}

export type ProviderVerdict = "succeeded" | "failed" | "pending" | "not_found";

/**
 * Resolve a UTR against the provider. This is the only path from a UTR to an
 * answer, and it answers by reading — never by trusting the UTR.
 */
export async function reviewUtr(
  record: UtrRecord,
  readProvider: () => Promise<ProviderVerdict>,
): Promise<{ outcome: UtrOutcome; note: string }> {
  let verdict: ProviderVerdict;
  try {
    verdict = await readProvider();
  } catch {
    return { outcome: "pending", note: "provider read failed; review stays open" };
  }

  switch (verdict) {
    case "succeeded":
      return { outcome: "matched", note: "provider confirms the payment succeeded — apply it through the verify path" };
    case "failed":
      return { outcome: "unmatched", note: "provider says the payment failed; the UTR belongs to something else" };
    case "not_found":
      return { outcome: "unmatched", note: "provider has no such payment" };
    default:
      return { outcome: "pending", note: "provider has not resolved the payment yet" };
  }
}

/**
 * The invariant the whole stage exists to protect, written so it can be used as
 * an oracle: if a UTR submission ever leaves a payment succeeded, that is a
 * defect. Adversarial tests drive a wrong implementation through here.
 */
export function assertUtrCannotSucceed(before: string, after: string, record: UtrRecord): void {
  if (before !== "SUCCEEDED" && after === "SUCCEEDED") {
    throw new Error(
      `UTR ${record.utr} for ${record.paymentId} moved the payment ${before} → SUCCEEDED. ` +
      "A UTR is evidence, not proof; success may only come from a provider read.",
    );
  }
}
