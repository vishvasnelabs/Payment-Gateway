import { describe, it, expect } from "vitest";
import { crumbsFor } from "../src/Breadcrumbs.js";

/**
 * Breadcrumbs are derived from the navigation tree, so these tests are about the two mistakes that
 * derivation makes: treating a page as a detail of its own prefix, and picking a filtered sibling as
 * the parent.
 */
const groups = [
  { id: "payments", label: "Payments", items: [
    { to: "/payments", label: "All transactions" },
    { to: "/payments?status=PENDING_VERIFICATION", label: "Pending payments" },
  ] },
  { id: "connectors", label: "Connectors", items: [
    { to: "/connectors", label: "All connectors" },
    { to: "/connectors/upi-adapter", label: "UPI adapter" },
  ] },
  { id: "team", label: "Team", items: [{ to: "/team", label: "Team" }] },
];

describe("crumbsFor", () => {
  it("gives Home alone on the home page", () => {
    expect(crumbsFor("/", groups)).toEqual([{ label: "Home", to: "/" }]);
  });

  it("matches an exact page, not its prefix", () => {
    expect(crumbsFor("/connectors/upi-adapter", groups).map((c) => c.label))
      .toEqual(["Home", "Connectors", "UPI adapter"]);
  });

  it("puts a detail page under the unfiltered list, not under a filtered sibling", () => {
    expect(crumbsFor("/payments/pay_123", groups).map((c) => c.label))
      .toEqual(["Home", "Payments", "All transactions", "Payment detail"]);
  });

  it("names the connect screen rather than calling it a detail", () => {
    expect(crumbsFor("/connectors/upi-adapter/connect", groups).map((c) => c.label))
      .toEqual(["Home", "Connectors", "UPI adapter", "Connect a provider"]);
  });

  it("does not repeat a page whose label matches its group label", () => {
    expect(crumbsFor("/team", groups)).toEqual([{ label: "Home", to: "/" }, { label: "Team" }]);
  });

  it("falls back to Home for a path nobody declared", () => {
    expect(crumbsFor("/nowhere/at/all", groups)).toEqual([{ label: "Home", to: "/" }]);
  });
});
