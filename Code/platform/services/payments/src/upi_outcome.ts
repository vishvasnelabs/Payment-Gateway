/**
 * UPI outcome evidence classification — pure core for verified outcome accounting.
 *
 * Routing must never count a QR scan, a customer UTR claim or a human assertion as a verified
 * payment outcome. Only:
 *  - a reconciled bank-statement credit match, or
 *  - a provider-confirmed success/failure/expiry
 * count as verified outcomes.
 *
 * Direct-UPI confirmation uses bank-statement import + reconciliation with an audit reference
 * (confirmedBy/reconciledBy and statementRef/rowRef). Human confirmation is always explicitly
 * unverified and labelled, even when an operator has recorded it. This module is pure and is not
 * wired into live status updates yet.
 */

export type UpiEvidenceSource = "bank_statement" | "provider" | "human_confirmation" | "utr_claim";
export type UpiOutcomeClass = "success" | "failure" | "pending" | "unverified";

export interface BankStatementEvidence {
  source: "bank_statement";
  /** Statement/import batch reference and matched row reference, retained for audit. */
  statementRef: string;
  rowRef: string;
  outcome: "credit_matched" | "no_matching_credit";
  reconciledBy: string;
  reconciledAt: string;
}

export interface ProviderOutcomeEvidence {
  source: "provider";
  provider: string;
  providerPaymentId: string;
  status: "SUCCEEDED" | "FAILED" | "PENDING" | "EXPIRED";
  observedAt: string;
}

export interface HumanConfirmationEvidence {
  source: "human_confirmation";
  outcome: "paid" | "not_received";
  confirmedBy: string;
  confirmedAt: string;
  /** Required audit reference so a human assertion is traceable and clearly labelled. */
  auditRef: string;
  statementRef?: string;
}

export interface UtrClaimEvidence {
  source: "utr_claim";
  utr: string;
  submittedAt: string;
}

export type UpiOutcomeEvidence =
  | BankStatementEvidence
  | ProviderOutcomeEvidence
  | HumanConfirmationEvidence
  | UtrClaimEvidence;

export interface ClassifiedUpiOutcome {
  source: UpiEvidenceSource;
  outcome: UpiOutcomeClass;
  /** True only for verified success/failure from bank statement or provider evidence. */
  verified: boolean;
  /** True whenever the evidence is a human assertion; always unverified and labelled. */
  humanConfirmation: boolean;
  /** Explicit label suitable for UI/audit/evidence display. */
  label: string;
  reason: string;
}

function required(value: unknown, name: string): string {
  if (typeof value !== "string" || !value.trim()) throw new RangeError(`${name} is required`);
  return value.trim();
}

/**
 * Classify evidence. The caller decides how to accumulate it; this function never writes state.
 */
export function classifyUpiOutcome(evidence: UpiOutcomeEvidence): ClassifiedUpiOutcome {
  if (!evidence || typeof evidence !== "object") throw new RangeError("evidence is required");
  if (evidence.source === "bank_statement") {
    const statementRef = required(evidence.statementRef, "statementRef");
    const rowRef = required(evidence.rowRef, "rowRef");
    const reconciledBy = required(evidence.reconciledBy, "reconciledBy");
    required(evidence.reconciledAt, "reconciledAt");
    if (evidence.outcome === "credit_matched") {
      return {
        source: "bank_statement",
        outcome: "success",
        verified: true,
        humanConfirmation: false,
        label: "Verified bank-statement match",
        reason: `Reconciled credit matched (${statementRef} / ${rowRef}) by ${reconciledBy}.`,
      };
    }
    if (evidence.outcome === "no_matching_credit") {
      return {
        source: "bank_statement",
        outcome: "pending",
        verified: false,
        humanConfirmation: false,
        label: "No matching bank credit — not confirmed",
        reason: `Statement ${statementRef} row ${rowRef} had no matching credit; absence of a credit is not proof of failure.`,
      };
    }
    throw new RangeError(`unknown bank statement outcome: ${String((evidence as { outcome?: unknown }).outcome)}`);
  }

  if (evidence.source === "provider") {
    const provider = required(evidence.provider, "provider");
    required(evidence.providerPaymentId, "providerPaymentId");
    required(evidence.observedAt, "observedAt");
    if (evidence.status === "SUCCEEDED") {
      return {
        source: "provider",
        outcome: "success",
        verified: true,
        humanConfirmation: false,
        label: "Verified provider success",
        reason: `${provider} confirmed payment success.`,
      };
    }
    if (evidence.status === "FAILED" || evidence.status === "EXPIRED") {
      return {
        source: "provider",
        outcome: "failure",
        verified: true,
        humanConfirmation: false,
        label: `Verified provider ${evidence.status.toLowerCase()}`,
        reason: `${provider} confirmed ${evidence.status.toLowerCase()}.`,
      };
    }
    if (evidence.status === "PENDING") {
      return {
        source: "provider",
        outcome: "pending",
        verified: false,
        humanConfirmation: false,
        label: "Provider pending",
        reason: `${provider} reports pending; it is excluded from verified success-rate denominators.`,
      };
    }
    throw new RangeError(`unknown provider status: ${String((evidence as { status?: unknown }).status)}`);
  }

  if (evidence.source === "human_confirmation") {
    const confirmedBy = required(evidence.confirmedBy, "confirmedBy");
    required(evidence.confirmedAt, "confirmedAt");
    const auditRef = required(evidence.auditRef, "auditRef");
    if (evidence.outcome !== "paid" && evidence.outcome !== "not_received") {
      throw new RangeError("human confirmation outcome must be paid or not_received");
    }
    return {
      source: "human_confirmation",
      outcome: "unverified",
      verified: false,
      humanConfirmation: true,
      label: "Human confirmation — not verified bank/provider evidence",
      reason: `Recorded by ${confirmedBy} (audit ${auditRef}). Human assertions are labelled and do not count as verified success.`,
    };
  }

  if (evidence.source === "utr_claim") {
    const utr = required(evidence.utr, "utr");
    if (!/^[0-9]{12}$/.test(utr)) throw new RangeError("UTR claim must contain a 12-digit UTR");
    required(evidence.submittedAt, "submittedAt");
    return {
      source: "utr_claim",
      outcome: "pending",
      verified: false,
      humanConfirmation: false,
      label: "UTR claim — evidence only, not confirmation",
      reason: "A customer-submitted UTR is evidence for review; it does not confirm payment.",
    };
  }

  throw new RangeError(`unsupported UPI outcome evidence source: ${String((evidence as { source?: unknown }).source)}`);
}

/** Only verified outcomes are allowed into the routing success denominator. */
export function countsTowardVerifiedOutcome(classified: ClassifiedUpiOutcome): boolean {
  return classified.verified && (classified.outcome === "success" || classified.outcome === "failure");
}
