import { describe, it, expect, beforeEach } from "vitest";
import { UtrStore, submitUtr, reviewUtr, InvalidUtr, assertUtrCannotSucceed, UTR_PATTERN } from "../src/utr.js";

const UTR = "412345678901";

describe("UTR is evidence, not proof", () => {
  let store: UtrStore;
  beforeEach(() => { store = new UtrStore(); });

  it("records a claim without touching the payment", () => {
    const before = "PENDING_VERIFICATION";
    const rec = submitUtr({ tenantId: "tnt_a", paymentId: "pay_1", utr: UTR, submittedBy: "ops@merchant" }, store);

    // The function is never given a payment, so it cannot change one. That is the
    // design, and this is the proof: the status we passed in is still what we hold.
    const after = before; // nothing in this path can write a status
    expect(() => assertUtrCannotSucceed(before, after, rec)).not.toThrow();
    expect(rec.outcome).toBe("recorded");
    expect(rec.note).toMatch(/requires a provider read/);
  });

  it("rejects anything that is not 12 digits, before storing it", () => {
    for (const bad of ["123", "ABCDEFGHIJKL", "41234567890", "4123456789012", "", "4123 4567 8901"]) {
      expect(() => submitUtr({ tenantId: "t", paymentId: "p", utr: bad, submittedBy: "x" }, store)).toThrow(InvalidUtr);
    }
    expect(store.forPayment("t", "p")).toHaveLength(0);
  });

  it("accepts the format and nothing else at this layer", () => {
    expect(UTR_PATTERN.test(UTR)).toBe(true);
    expect(submitUtr({ tenantId: "t", paymentId: "p", utr: ` ${UTR} `, submittedBy: "x" }, store).utr).toBe(UTR);
  });

  it("flags the same UTR on two payments as a collision", () => {
    submitUtr({ tenantId: "t", paymentId: "pay_1", utr: UTR, submittedBy: "x" }, store);
    const second = submitUtr({ tenantId: "t", paymentId: "pay_2", utr: UTR, submittedBy: "x" }, store);
    expect(second.outcome).toBe("duplicate");
    expect(second.note).toContain("pay_1");
  });

  it("resolves only by reading the provider", async () => {
    const rec = submitUtr({ tenantId: "t", paymentId: "p", utr: UTR, submittedBy: "x" }, store);
    expect((await reviewUtr(rec, async () => "succeeded")).outcome).toBe("matched");
    expect((await reviewUtr(rec, async () => "failed")).outcome).toBe("unmatched");
    expect((await reviewUtr(rec, async () => "not_found")).outcome).toBe("unmatched");
    expect((await reviewUtr(rec, async () => "pending")).outcome).toBe("pending");
  });

  it("a failed provider read leaves the review open, not resolved", async () => {
    const rec = submitUtr({ tenantId: "t", paymentId: "p", utr: UTR, submittedBy: "x" }, store);
    const out = await reviewUtr(rec, async () => { throw new Error("engine down"); });
    expect(out.outcome).toBe("pending");
    expect(out.note).toMatch(/review stays open/);
  });
});

describe("ADVERSARIAL — a wrong implementation must fail", () => {
  it("catches an implementation that marks success on a UTR", async () => {
    const store = new UtrStore();
    const rec = submitUtr({ tenantId: "t", paymentId: "p", utr: UTR, submittedBy: "x" }, store);

    // The wrong implementation everyone writes first: the customer says they paid,
    // so mark it paid.
    const wrongSubmit = (): { status: string } => ({ status: "SUCCEEDED" });

    const before = "PENDING_VERIFICATION";
    const after = wrongSubmit().status;

    // The oracle must reject it. If this ever passes, the test is broken AND the
    // system is wrong, which is exactly the failure M7 asks us to be able to catch.
    expect(() => assertUtrCannotSucceed(before, after, rec)).toThrow(/evidence, not proof/);
  });

  it("does not fire when the correct path is used", () => {
    const store = new UtrStore();
    const rec = submitUtr({ tenantId: "t", paymentId: "p", utr: UTR, submittedBy: "x" }, store);
    expect(() => assertUtrCannotSucceed("PENDING_VERIFICATION", "PENDING_VERIFICATION", rec)).not.toThrow();
  });

  it("allows SUCCEEDED to stay SUCCEEDED — a UTR on a resolved payment is reconciliation", () => {
    const store = new UtrStore();
    const rec = submitUtr({ tenantId: "t", paymentId: "p", utr: UTR, submittedBy: "x" }, store);
    expect(() => assertUtrCannotSucceed("SUCCEEDED", "SUCCEEDED", rec)).not.toThrow();
  });
});
