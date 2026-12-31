import { describe, it, expect } from "vitest";
import { STATES, STATE_SPEC, SCREENS, assertScreenComplete, IncompleteScreen, CHECKOUT_SUCCESS_RULE } from "../src/states.js";

describe("the five-state contract", () => {
  it("is exactly five states, and they are the ones the plan names", () => {
    expect(STATES).toEqual(["empty", "loading", "error", "partial", "full"]);
  });

  it("describes every state with a trigger, what to show, what not to show and how to test it", () => {
    for (const s of STATES) {
      const spec = STATE_SPEC[s];
      expect(spec.when.length, s).toBeGreaterThan(15);
      expect(spec.mustShow.length, s).toBeGreaterThanOrEqual(2);
      expect(spec.mustNotShow.length, s).toBeGreaterThanOrEqual(1);
      expect(spec.testHint.length, s).toBeGreaterThan(20);
    }
  });

  it("forbids the lie each state is tempted by", () => {
    // Loading state showing zeroes is the single most common dashboard defect:
    // a merchant reads ₹0 as fact.
    expect(STATE_SPEC.loading.mustNotShow.join(" ")).toMatch(/zero/i);
    // Error state rendered as an empty table tells them "no payments".
    expect(STATE_SPEC.error.mustNotShow.join(" ")).toMatch(/empty table/i);
    // Partial state showing complete-looking totals hides missing rows.
    expect(STATE_SPEC.partial.mustNotShow.join(" ")).toMatch(/totals/i);
  });
});

describe("every screen owes all five states", () => {
  it("no screen is missing one", () => {
    for (const screen of SCREENS) {
      expect(() => assertScreenComplete(screen)).not.toThrow();
    }
  });

  it("there are screens on both surfaces", () => {
    expect(SCREENS.some((s) => s.surface === "merchant")).toBe(true);
    expect(SCREENS.some((s) => s.surface === "checkout")).toBe(true);
  });

  it("screen ids are unique and namespaced by surface", () => {
    const ids = SCREENS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SCREENS) expect(s.id.startsWith(`${s.surface}.`), s.id).toBe(true);
  });

  it("a screen with a missing state is rejected, not tolerated", () => {
    const broken = { id: "merchant.half", surface: "merchant" as const, states: ["full"] as never[], purpose: "x" };
    expect(() => assertScreenComplete(broken)).toThrow(IncompleteScreen);
    expect(() => assertScreenComplete(broken)).toThrow(/empty, loading, error, partial/);
  });

  it("covers the surfaces P8 promised: overview, list, detail, refunds, providers, keys, webhooks, team, checkout", () => {
    const ids = SCREENS.map((s) => s.id);
    for (const expected of [
      "merchant.overview", "merchant.payments.list", "merchant.payments.detail",
      "merchant.refunds", "merchant.providers", "merchant.keys",
      "merchant.webhooks", "merchant.team", "checkout.payment",
    ]) expect(ids).toContain(expected);
  });
});

describe("checkout success is a server fact", () => {
  it("the rule is written down where the checkout will read it", () => {
    expect(CHECKOUT_SUCCESS_RULE).toMatch(/SUCCEEDED/);
    expect(CHECKOUT_SUCCESS_RULE).toMatch(/never produces success/i);
  });
});
