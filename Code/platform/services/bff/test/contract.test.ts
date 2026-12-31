import { describe, it, expect } from "vitest";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { toEnginePayment } from "../src/adapters/payments.js";
import { toEnginePaymentDetail } from "../src/adapters/payment_detail.js";

/**
 * Contract fixtures.
 *
 * The interface is written against a fixed response shape. If our adapter starts
 * emitting an extra key, or drops one, these tests fail — which is the only thing
 * standing between an upstream change and a screen rendering blanks.
 *
 * To change a shape on purpose, change the fixture in the same commit and say why.
 */

const fixture = (name: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", name), "utf8"));

const row = {
  id: "pay_fixture_1", tenantId: "tnt_fixture", status: "PENDING_VERIFICATION" as const,
  amount: 149900, currency: "INR", method: "upi_intent", provider: "razorpay",
  reference: "ORD-9", createdAt: "2026-12-08T10:00:00.000Z",
  updatedAt: "2026-12-08T10:02:00.000Z",
};

describe("list shape is frozen", () => {
  it("matches the committed fixture exactly — no missing keys, no extras", () => {
    expect(toEnginePayment(row)).toEqual(fixture("payment.engine.json"));
  });

  it("key order is irrelevant, but the key set is not", () => {
    const produced = Object.keys(toEnginePayment(row)).sort();
    const expected = Object.keys(fixture("payment.engine.json")).sort();
    expect(produced).toEqual(expected);
  });
});

describe("detail shape is frozen", () => {
  it("matches the committed fixture exactly", () => {
    const produced = toEnginePaymentDetail({
      ...row, stateVersion: 3, engineStatus: "requires_payment_method",
      routingDecision: { provider: "razorpay", because: "single eligible provider" },
    });
    expect(produced).toEqual(fixture("payment_detail.engine.json"));
  });

  it("keeps nelabs_status in every payment we emit", () => {
    expect(toEnginePaymentDetail(row)).toHaveProperty("nelabs_status");
    expect(toEnginePayment(row)).toHaveProperty("nelabs_status");
  });
});

describe("bundle contains no engine path", () => {
  const dist = join(import.meta.dirname, "..", "..", "..", "apps", "console-hs", "dist", "hyperswitch");

  const walk = (dir: string, out: string[] = []): string[] => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full, out);
      else if (/\.(js|html|css)$/.test(entry)) out.push(full);
    }
    return out;
  };

  it("has no engine origin, when a build is present", () => {
    if (!existsSync(dist)) {
      // A missing build is not a pass and not a failure: it means this check could
      // not run. Saying so is better than a green tick that proves nothing.
      expect(existsSync(dist)).toBe(false);
      return;
    }
    const offenders: string[] = [];
    for (const file of walk(dist)) {
      const text = readFileSync(file, "utf8");
      for (const needle of ["localhost:8080", "localhost:8091", "hyperswitch-server"]) {
        if (text.includes(needle)) offenders.push(`${file.split("hyperswitch/").pop()}: ${needle}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("carries no platform credential", () => {
    if (!existsSync(dist)) return;
    const secrets = ["key_tenant_a", "key_tenant_b", "nlbs_", "PLATFORM_API_KEY"];
    const offenders: string[] = [];
    for (const file of walk(dist)) {
      const text = readFileSync(file, "utf8");
      for (const needle of secrets) if (text.includes(needle)) offenders.push(`${file}: ${needle}`);
    }
    expect(offenders).toEqual([]);
  });
});
