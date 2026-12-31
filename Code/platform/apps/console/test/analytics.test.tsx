import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Analytics } from "../src/screens/Analytics.js";

/**
 * Analytics is computed from the ledger, so the only thing worth pinning is that the page
 * renders what the endpoint says — including the empty and unrouted cases — and never
 * invents a rate when nothing was decided.
 */

const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });

const payload = {
  source: "demo", generatedAt: new Date().toISOString(), days: 30,
  totals: { count: 4, volume: 100000, succeeded: 2, failed: 1, decided: 3, successRate: 2 / 3, averageTicket: 25000 },
  byDay: [
    { date: "2026-12-09", count: 0, volume: 0, succeeded: 0, failed: 0 },
    { date: "2026-12-10", count: 4, volume: 100000, succeeded: 2, failed: 1 },
  ],
  byProvider: [
    { name: "razorpay", count: 3, volume: 75000, succeeded: 2, failed: 1, decided: 3, successRate: 2 / 3 },
    { name: "unrouted", count: 1, volume: 25000, succeeded: 0, failed: 0, decided: 0, successRate: null },
  ],
  byMethod: [{ name: "upi_collect", count: 4, volume: 100000, succeeded: 2, failed: 1, decided: 3, successRate: 2 / 3 }],
  statusMix: [{ status: "SUCCEEDED", count: 2, share: 0.5 }, { status: "FAILED", count: 1, share: 0.25 }],
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/analytics")) return json(payload);
    if (url.includes("/api/meta")) return json({ source: "demo", tenant: "tnt_a", providers: [], rows: 4, generatedAt: new Date().toISOString(), note: "" });
    return json({ data: [] });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("analytics", () => {
  it("shows the ledger's own totals, and no success rate", async () => {
    render(<MemoryRouter><Analytics meta={{ source: "demo", tenant: "tnt_a", providers: [], rows: 4, generatedAt: "", note: "" } as never} /></MemoryRouter>);
    expect(await screen.findByText("Processed volume")).toBeInTheDocument();
    expect(screen.getByText("Payments")).toBeInTheDocument();
    // The rate was removed on request; the counts it came from stay.
    expect(screen.queryByText(/success rate/i)).not.toBeInTheDocument();
    expect(screen.queryByText("66.7%")).not.toBeInTheDocument();
  });

  it("names unrouted as an absence, not a provider", async () => {
    render(<MemoryRouter><Analytics meta={{ source: "demo", tenant: "tnt_a", providers: [], rows: 4, generatedAt: "", note: "" } as never} /></MemoryRouter>);
    await screen.findByRole("tab", { name: /Providers/i });
    screen.getByRole("tab", { name: /Providers/i }).click();
    const rows = await screen.findAllByText("unrouted");
    const row = rows.map((el) => el.closest("tr")).find(Boolean)!;
    expect(within(row).getAllByText("0").length).toBeGreaterThan(0);   // counts, not a rate
    expect(screen.getByText(/never reached one/i)).toBeInTheDocument();
  });
});
