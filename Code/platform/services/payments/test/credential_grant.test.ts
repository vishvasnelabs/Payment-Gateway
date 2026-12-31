import { describe, it, expect } from "vitest";
import { credentialPermissions } from "../src/credential_grant.js";

/**
 * A verified credential produces permissions the schema accepts.
 *
 * This exists because the route that calls it cannot be tested: it verifies keys against the provider
 * over the network, so its grant shape was never exercised — and after permissions became
 * merchant-scoped that gap would have surfaced as a 500 the first time a merchant connected a
 * provider. The builder is the part that can be wrong on its own, so it is the part under test.
 */

const base = {
  merchantId: "tnt_a",
  provider: "razorpay",
  methods: ["upi_collect", "card"],
  flows: ["one_time"],
  today: "2026-12-12",
  expiresOn: "2027-12-12",
  evidenceRef: "acct_123#fp_456",
  mode: "test" as const,
};

describe("credential grant", () => {
  it("names the merchant on every permission", () => {
    const perms = credentialPermissions(base);
    expect(perms).toHaveLength(2);
    for (const p of perms) expect(p.merchantId).toBe("tnt_a");
  });

  it("carries the evidence the provider produced, and its mode", () => {
    const [p] = credentialPermissions(base);
    expect(p).toMatchObject({
      provider: "razorpay",
      evidenceKind: "provider_verification",
      evidenceRef: "acct_123#fp_456",
      mode: "test",
      status: "active",
      effectiveFrom: "2026-12-12",
      expiresOn: "2027-12-12",
      action: "create",
    });
  });

  it("makes one permission per method × flow, each with its own id", () => {
    const perms = credentialPermissions({ ...base, methods: ["upi_collect", "card"], flows: ["one_time", "refund"] });
    expect(perms).toHaveLength(4);
    expect(new Set(perms.map((p) => p.id)).size).toBe(4);
    expect(perms.map((p) => `${p.method}/${p.flow}`).sort()).toEqual([
      "card/one_time", "card/refund", "upi_collect/one_time", "upi_collect/refund",
    ]);
  });

  it("never produces a live grant from a test credential", () => {
    const perms = credentialPermissions({ ...base, mode: "live" });
    expect(perms.every((p) => p.mode === "live")).toBe(true);
    const test = credentialPermissions({ ...base, mode: "test" });
    expect(test.every((p) => p.mode === "test")).toBe(true);
  });
});
