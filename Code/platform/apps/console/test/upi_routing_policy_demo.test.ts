import { describe, it, expect } from "vitest";
import {
  defaultDemoUpiRoutingPolicy,
  parseDemoUpiRoutingPolicy,
} from "../server/upi_routing_policy_demo.js";

const ALLOWED = ["provider:razorpay", "upi_vpa:vpa_demo_1"];

describe("console demo UPI routing policy validation", () => {
  it("defaults to Auto Balanced, 30-sample, zero degraded allowance", () => {
    expect(parseDemoUpiRoutingPolicy({ mode: "auto_balanced" })).toEqual({
      ok: true, policy: defaultDemoUpiRoutingPolicy(),
    });
  });

  it("accepts priority/manual policies when route keys are available", () => {
    expect(parseDemoUpiRoutingPolicy({ mode: "priority", priority: ["provider:razorpay"], minimumSample: 30 }, ALLOWED))
      .toMatchObject({ ok: true, policy: { mode: "priority", priority: ["provider:razorpay"] } });
    expect(parseDemoUpiRoutingPolicy({ mode: "manual", manualRouteKey: "upi_vpa:vpa_demo_1" }, ALLOWED))
      .toMatchObject({ ok: true, policy: { mode: "manual", manualRouteKey: "upi_vpa:vpa_demo_1" } });
  });

  it("rejects missing priority/manual route, unknown routes and duplicates", () => {
    expect(parseDemoUpiRoutingPolicy({ mode: "priority", priority: [] }, ALLOWED))
      .toMatchObject({ ok: false, error: "priority_required" });
    expect(parseDemoUpiRoutingPolicy({ mode: "manual" }, ALLOWED))
      .toMatchObject({ ok: false, error: "manual_route_required" });
    expect(parseDemoUpiRoutingPolicy({ mode: "priority", priority: ["provider:unknown"] }, ALLOWED))
      .toMatchObject({ ok: false, error: "unknown_route" });
    expect(parseDemoUpiRoutingPolicy({ mode: "priority", priority: ["provider:razorpay", "provider:razorpay"] }, ALLOWED))
      .toMatchObject({ ok: false, error: "duplicate_route" });
    expect(parseDemoUpiRoutingPolicy({ mode: "auto_balanced", minimumSample: 0 }, ALLOWED))
      .toMatchObject({ ok: false, error: "invalid_minimum_sample" });
  });
});
