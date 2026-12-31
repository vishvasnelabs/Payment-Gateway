import { describe, it, expect } from "vitest";
import { verdictOf } from "../src/verify_one.js";
import type { Payment } from "../src/payments.js";

/**
 * The mapping from a verification outcome to what the retry loop should do.
 *
 * It lives in code rather than in the worker's head because the two ways it can be wrong are both
 * expensive: counting our own throttle as an attempt escalates a healthy payment, and calling an
 * unknown answer "resolved" removes the only thing that owes the merchant an answer.
 */

const payment = (status: string) => ({ id: "pay_1", status } as unknown as Payment);

describe("verdict for the retry loop", () => {
  it("resolves a final status", () => {
    expect(verdictOf({ kind: "done", payment: payment("SUCCEEDED"), result: "applied", providerRead: true, lateRecovery: false })).toBe("resolved");
    expect(verdictOf({ kind: "done", payment: payment("FAILED"), result: "applied", providerRead: true, lateRecovery: false })).toBe("resolved");
  });

  it("keeps a payment that is still open", () => {
    expect(verdictOf({ kind: "done", payment: payment("PENDING_VERIFICATION"), result: "applied", providerRead: true, lateRecovery: false }))
      .toBe("still_pending");
    expect(verdictOf({ kind: "done", payment: payment("PROCESSING"), result: "stale", providerRead: false, lateRecovery: false }))
      .toBe("still_pending");
  });

  it("an unanswered read is unknown, whatever the stored status says", () => {
    expect(verdictOf({ kind: "done", payment: payment("PENDING_VERIFICATION"), result: "unknown", providerRead: false, lateRecovery: false }))
      .toBe("unknown");
  });

  it("a payment that no longer exists owes nothing", () => {
    expect(verdictOf({ kind: "not_found" })).toBe("resolved");
  });

  it("never spends an attempt on our own refusal or throttle", () => {
    expect(verdictOf({ kind: "no_provider", payment: payment("PENDING_VERIFICATION") })).toBe("no_provider");
    expect(verdictOf({ kind: "rate_limited", payment: payment("PENDING_VERIFICATION") })).toBe("deferred");
  });
});
