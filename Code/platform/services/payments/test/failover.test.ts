import { describe, it, expect, beforeEach } from "vitest";
import { planFailover, classify, nextCandidate } from "../src/failover.js";
import type { Decision } from "../src/routing.js";
import { MemoryRegistry, PermissionGate, type Permission } from "../src/permissions.js";
import { route, type Candidate } from "../src/routing.js";

const at = new Date("2026-12-08T10:00:00Z");

const decision: Decision = {
  chosen: "razorpay",
  eligible: ["razorpay", "cashfree"],
  excluded: [],
  evaluatedAt: at.toISOString(),
};

describe("failover only on a confirmed failure", () => {
  it("moves to the next provider after a refusal", () => {
    const plan = planFailover(decision, ["razorpay"],
      { provider: "razorpay", status: "FAILED", engineStatus: "rejected_400" });
    expect(plan).toMatchObject({ action: "retry_elsewhere", provider: "cashfree" });
  });

  it("NEVER reroutes a payment whose outcome is unknown", () => {
    const plan = planFailover(decision, ["razorpay"],
      { provider: "razorpay", status: "PENDING_VERIFICATION", engineStatus: "unanswered" });
    expect(plan.action).toBe("resolve_unknown");
    expect(plan.provider).toBeUndefined();
  });

  it("treats a timeout and a 5xx the same way: resolve, do not reroute", () => {
    for (const engineStatus of ["unanswered", "engine responded 503", "awaiting_nodal_reconciliation"]) {
      const plan = planFailover(decision, ["razorpay"],
        { provider: "razorpay", status: "PENDING_VERIFICATION", engineStatus });
      expect(plan.action).toBe("resolve_unknown");
    }
  });

  it("stops when a payment already succeeded", () => {
    const plan = planFailover(decision, ["razorpay"], { provider: "razorpay", status: "SUCCEEDED" });
    expect(plan.action).toBe("stop");
  });

  it("stops when every provider has been tried", () => {
    const plan = planFailover(decision, ["razorpay", "cashfree"],
      { provider: "cashfree", status: "FAILED" });
    expect(plan.action).toBe("stop");
    expect(plan.reason).toMatch(/no untried provider/);
  });

  it("never revisits a provider that already refused", () => {
    expect(nextCandidate(decision, ["razorpay"])).toBe("cashfree");
    expect(nextCandidate(decision, ["razorpay", "cashfree"])).toBeNull();
  });

  it("classifies the three verdicts distinctly", () => {
    expect(classify({ provider: "x", status: "FAILED" })).toBe("confirmed");
    expect(classify({ provider: "x", status: "PENDING_VERIFICATION" })).toBe("unknown");
    expect(classify({ provider: "x", status: "PROCESSING" })).toBe("success");
  });
});

describe("revocation drill — the epoch is what makes it immediate", () => {
  const candidates: Candidate[] = [
    { provider: "razorpay", priority: 1, capabilities: ["upi_collect"] },
    { provider: "cashfree", priority: 2, capabilities: ["upi_collect"] },
  ];
  const permission = (over: Partial<Permission> = {}): Permission => ({
    id: "pp_" + Math.random().toString(36).slice(2, 7),
    provider: "razorpay", method: "upi_collect", flow: "one_time", action: "create",
    status: "active", effectiveFrom: "2026-12-01", expiresOn: "2027-12-01",
    evidenceRef: "MA-1", evidenceKind: "merchant_authorisation", ...over,
  });

  let reg: MemoryRegistry;
  let gate: PermissionGate;

  beforeEach(() => {
    reg = new MemoryRegistry();
    gate = new PermissionGate(reg, () => at);
  });

  it("stops routing to a provider the moment its permission is revoked", () => {
    const p = reg.add(permission());
    reg.add(permission({ id: "cf", provider: "cashfree" }));

    // Warm every cache that exists.
    const before = route(candidates, { method: "upi_collect", flow: "one_time", action: "create" }, gate, at);
    expect(before.chosen).toBe("razorpay");

    reg.revoke(p.id, at.toISOString());

    const after = route(candidates, { method: "upi_collect", flow: "one_time", action: "create" }, gate, at);
    expect(after.chosen).toBe("cashfree");
    expect(after.excluded).toContainEqual({ provider: "razorpay", reason: "no_active_permission" });
  });

  it("a hundred routes after a revocation produce zero hits on the revoked provider", () => {
    const p = reg.add(permission());
    reg.add(permission({ id: "cf", provider: "cashfree" }));
    route(candidates, { method: "upi_collect", flow: "one_time", action: "create" }, gate, at); // cache warm
    reg.revoke(p.id, at.toISOString());

    let hits = 0;
    for (let i = 0; i < 100; i++) {
      const d = route(candidates, { method: "upi_collect", flow: "one_time", action: "create" }, gate, at);
      if (d.chosen === "razorpay") hits++;
    }
    expect(hits).toBe(0);
  });

  it("with every permission revoked, routing refuses rather than degrades", () => {
    const a = reg.add(permission());
    const b = reg.add(permission({ id: "cf", provider: "cashfree" }));
    reg.revoke(a.id, at.toISOString());
    reg.revoke(b.id, at.toISOString());
    const d = route(candidates, { method: "upi_collect", flow: "one_time", action: "create" }, gate, at);
    expect(d.chosen).toBeNull();
    expect(d.excluded).toHaveLength(2);
  });
});
