import { describe, it, expect } from "vitest";
import { groupSearchResults, matchesSearch, type SearchSource } from "../server/global_search.js";

const sources: SearchSource[] = [
  {
    key: "payments", label: "Payments",
    results: [
      { id: "pay_abc123", title: "pay_abc123", subtitle: "SUCCEEDED · razorpay · ORDER-1042", href: "/payments/pay_abc123" },
      { id: "pay_def456", title: "pay_def456", subtitle: "PENDING_VERIFICATION · upi_vpa · ORDER-2001", href: "/payments/pay_def456" },
      { id: "pay_ghi789", title: "pay_ghi789", subtitle: "FAILED · razorpay · ORDER-3003", href: "/payments/pay_ghi789" },
    ],
  },
  {
    key: "links", label: "Payment links",
    results: [
      { id: "upl_xyz", title: "Invoice 2048", subtitle: "Payment link · active", href: "/checkout" },
      { id: "plink_1", title: "Diwali offer", subtitle: "Payment link · paid", href: "/checkout" },
    ],
  },
];

describe("global search matching", () => {
  it("matches identifiers, references and multi-term queries case-insensitively", () => {
    expect(matchesSearch("PAY_ABC", sources[0]!.results[0]!)).toBe(true);
    expect(matchesSearch("order-2001 upi_vpa", sources[0]!.results[1]!)).toBe(true);
    expect(matchesSearch("invoice active", sources[1]!.results[0]!)).toBe(true);
    expect(matchesSearch("invoice failed", sources[1]!.results[0]!)).toBe(false);
    expect(matchesSearch("   ", sources[0]!.results[0]!)).toBe(false);
  });

  it("groups hits, counts all matches and caps each group", () => {
    const out = groupSearchResults("link", sources, 1);
    expect(out.total).toBe(2);
    expect(out.groups).toHaveLength(1);
    expect(out.groups[0]!.key).toBe("links");
    expect(out.groups[0]!.results).toHaveLength(1);
  });

  it("returns every matching group and respects the per-group cap", () => {
    const out = groupSearchResults("razorpay", sources, 1);
    expect(out.total).toBe(2);
    expect(out.groups[0]!.results).toHaveLength(1);
    expect(out.groups[0]!.key).toBe("payments");
  });
});
