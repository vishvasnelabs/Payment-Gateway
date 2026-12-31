import { describe, it, expect } from "vitest";
import { classifyUpiOutcome, countsTowardVerifiedOutcome } from "../src/upi_outcome.js";

/**
 * Outcome evidence: only bank-statement reconciliation matches and provider-confirmed outcomes
 * count toward verified success/failure. UTR claims and human confirmations are labelled and
 * excluded from the routing denominator.
 */

describe("UPI outcome evidence classification", () => {
  it("counts a reconciled bank-statement credit match as verified success", () => {
    const out = classifyUpiOutcome({
      source: "bank_statement",
      statementRef: "stmt-2026-12-22",
      rowRef: "row-184",
      outcome: "credit_matched",
      reconciledBy: "ops@nelabs.test",
      reconciledAt: "2026-12-22T10:00:00.000Z",
    });
    expect(out.outcome).toBe("success");
    expect(out.verified).toBe(true);
    expect(out.humanConfirmation).toBe(false);
    expect(out.label).toBe("Verified bank-statement match");
    expect(countsTowardVerifiedOutcome(out)).toBe(true);
  });

  it("does not treat a missing statement credit as a verified failure", () => {
    const out = classifyUpiOutcome({
      source: "bank_statement",
      statementRef: "stmt-2026-12-22",
      rowRef: "row-abs",
      outcome: "no_matching_credit",
      reconciledBy: "ops@nelabs.test",
      reconciledAt: "2026-12-22T10:00:00.000Z",
    });
    expect(out.outcome).toBe("pending");
    expect(out.verified).toBe(false);
    expect(countsTowardVerifiedOutcome(out)).toBe(false);
    expect(out.reason).toMatch(/not proof of failure/i);
  });

  it("requires audit/statement identifiers for bank-statement and human evidence", () => {
    expect(() => classifyUpiOutcome({
      source: "bank_statement",
      statementRef: "",
      rowRef: "r",
      outcome: "credit_matched",
      reconciledBy: "ops",
      reconciledAt: "2026-12-22T10:00:00.000Z",
    })).toThrow(/statementRef/i);
    expect(() => classifyUpiOutcome({
      source: "human_confirmation",
      outcome: "paid",
      confirmedBy: "ops",
      confirmedAt: "2026-12-22T10:00:00.000Z",
      auditRef: "",
    })).toThrow(/auditRef/i);
  });

  it("classifies provider SUCCEEDED/FAILED/EXPIRED as verified and PENDING as unverified", () => {
    const base = {
      source: "provider" as const,
      provider: "razorpay",
      providerPaymentId: "pay_1",
      observedAt: "2026-12-22T10:00:00.000Z",
    };
    expect(classifyUpiOutcome({ ...base, status: "SUCCEEDED" })).toMatchObject({ outcome: "success", verified: true });
    expect(classifyUpiOutcome({ ...base, status: "FAILED" })).toMatchObject({ outcome: "failure", verified: true });
    expect(classifyUpiOutcome({ ...base, status: "EXPIRED" })).toMatchObject({ outcome: "failure", verified: true });
    const pending = classifyUpiOutcome({ ...base, status: "PENDING" });
    expect(pending).toMatchObject({ outcome: "pending", verified: false });
    expect(countsTowardVerifiedOutcome(pending)).toBe(false);
  });

  it("labels human confirmation clearly, keeps it unverified and never counts it as success", () => {
    const out = classifyUpiOutcome({
      source: "human_confirmation",
      outcome: "paid",
      confirmedBy: "ops@nelabs.test",
      confirmedAt: "2026-12-22T10:00:00.000Z",
      auditRef: "audit-77",
    });
    expect(out.verified).toBe(false);
    expect(out.humanConfirmation).toBe(true);
    expect(out.outcome).toBe("unverified");
    expect(out.label).toMatch(/Human confirmation/i);
    expect(out.reason).toMatch(/audit-77/);
    expect(countsTowardVerifiedOutcome(out)).toBe(false);
  });

  it("treats a UTR claim as evidence only, never confirmation", () => {
    const out = classifyUpiOutcome({
      source: "utr_claim",
      utr: "401234567890",
      submittedAt: "2026-12-22T10:00:00.000Z",
    });
    expect(out.outcome).toBe("pending");
    expect(out.verified).toBe(false);
    expect(out.label).toMatch(/evidence only/i);
    expect(countsTowardVerifiedOutcome(out)).toBe(false);
    expect(() => classifyUpiOutcome({
      source: "utr_claim",
      utr: "123",
      submittedAt: "2026-12-22T10:00:00.000Z",
    })).toThrow(/12-digit/i);
  });

  it("rejects an unknown evidence source", () => {
    expect(() => classifyUpiOutcome({ source: "other" } as never)).toThrow(/unsupported/i);
  });
});
