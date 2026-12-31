/**
 * DEMO shadow preview for Intelligent UPI Routing.
 *
 * This is the first controlled caller of the platform routing core. It is explicitly DEMO-only:
 * route outcomes, fees and health below are simulated fixture snapshots, returned with
 * `simulated: true` and never used by checkout, payment creation or engine routing. Live shadow
 * decisions will need a read-only reader over real permissions/fees/ledger data in a later phase.
 */
import {
  evaluateUpiRouting,
  type UpiProviderRoute,
  type UpiRouteCandidate,
  type UpiRoutingDecision,
  type UpiVpaRoute,
} from "../../../services/payments/src/upi_routing.js";
import type { DemoUpiRoutingPolicy } from "./upi_routing_policy_demo.js";

export const DEMO_SHADOW_AMOUNT_MINOR = 149_900; // sample ₹1,499 order used in Checkout Studio

function demoRoutes(): UpiRouteCandidate[] {
  const vpa1: UpiVpaRoute = {
    kind: "upi_vpa",
    routeKey: "upi_vpa:vpa_demo_1",
    vpaId: "vpa_demo_1",
    permissionActive: true,
    active: true,
    accepting: true,
    evidenceRef: "DEMO-EVIDENCE-VPA-1",
    dailyLimitMinor: 1_000_000,
    usedTodayMinor: 150_000,
    outcome: { succeeded: 94, failed: 6, pending: 2 },
  };
  const vpa2: UpiVpaRoute = {
    kind: "upi_vpa",
    routeKey: "upi_vpa:vpa_demo_2",
    vpaId: "vpa_demo_2",
    permissionActive: true,
    active: true,
    accepting: true,
    evidenceRef: "DEMO-EVIDENCE-VPA-2",
    dailyLimitMinor: 1_000_000,
    usedTodayMinor: 100_000,
    outcome: { succeeded: 18, failed: 2 },
  };
  const razorpay: UpiProviderRoute = {
    kind: "provider",
    routeKey: "provider:razorpay",
    provider: "razorpay",
    connected: true,
    permissionActive: true,
    capabilitySupported: true,
    health: "healthy",
    fee: { rateBps: 200, fixedPaise: 0 },
    outcome: { succeeded: 88, failed: 12, pending: 5 },
  };
  const iatapay: UpiProviderRoute = {
    kind: "provider",
    routeKey: "provider:iatapay",
    provider: "iatapay",
    connected: true,
    permissionActive: true,
    capabilitySupported: true,
    health: "healthy",
    fee: { rateBps: 150, fixedPaise: 200 },
    outcome: { succeeded: 96, failed: 4 },
  };
  return [vpa1, vpa2, razorpay, iatapay];
}

export interface DemoShadowPreview {
  simulated: true;
  shadow: true;
  label: string;
  amountMinor: number;
  decision: UpiRoutingDecision;
}

export function previewDemoUpiRouting(policy: DemoUpiRoutingPolicy, amountMinor: number = DEMO_SHADOW_AMOUNT_MINOR): DemoShadowPreview {
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) throw new RangeError("amountMinor must be a positive integer");
  const decision = evaluateUpiRouting({
    amountMinor,
    routes: demoRoutes(),
    policy: {
      mode: policy.mode,
      priority: policy.priority,
      minimumSample: policy.minimumSample,
      allowDegraded: policy.allowDegraded,
      ...(policy.manualRouteKey ? { manualRouteKey: policy.manualRouteKey } : {}),
    },
  });
  return {
    simulated: true,
    shadow: true,
    label: "DEMO shadow preview — simulated route outcomes, fees and health; live routing is unchanged.",
    amountMinor,
    decision,
  };
}
