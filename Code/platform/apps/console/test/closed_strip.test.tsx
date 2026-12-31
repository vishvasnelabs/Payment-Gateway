import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { App } from "../src/App.js";

/**
 * The environment banner replaced the closed-payments strip in the redesign. Its job is
 * unchanged: say truthfully whether money can move, and offer the way out of that state.
 *
 * Two truths must not merge - a demo feed is simulated; a live feed with no provider is
 * real data that cannot be charged.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const meta = (over: Record<string, unknown> = {}) => ({
  source: "live", tenant: "tnt_a", providers: [], rows: null,
  generatedAt: new Date().toISOString(), note: "", acceptingPayments: false, readinessChecked: true, ...over,
});

const overview = {
  source: "live", generatedAt: new Date().toISOString(), days: 30, truncated: false, ledgerTotal: 2, undated: 0,
  kpis: {
    volume: 4000, count: 2,
    succeeded: { count: 0, amount: 0 }, failed: { count: 1, amount: 1500 },
    pending: { count: 0, amount: 0 }, reversed: { count: 0, amount: 0 },
    decided: 1, successRate: 0,
  },
  refunds: { count: 0, amount: 0, ratio: null },
  trend: [
    { date: "2026-12-07", volume: 0, count: 0, succeeded: 0, refunded: 0 },
    { date: "2026-12-08", volume: 4000, count: 2, succeeded: 0, refunded: 0 },
    { date: "2026-12-09", volume: 0, count: 0, succeeded: 0, refunded: 0 },
  ],
  providers: [{ provider: "razorpay", count: 1, volume: 1500, succeeded: 0, failed: 1, successRate: 0 }],
  recent: [],
};

let current: Record<string, unknown>;

beforeEach(() => {
  current = meta();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/auth/me")) return json({ authenticated: true, email: "owner@nelabs.example", name: "Nelabs Owner", role: "owner", tenant: "tnt_demo", source: "demo", actions: ["payment:create", "payment:read", "payment:verify", "refund:create", "webhook:manage", "key:manage", "user:manage", "permission:manage", "provider:manage", "routing:manage", "merchant:manage", "audit:read"] });
    if (url.includes("/api/meta")) return json(current);
    if (url.includes("/api/overview")) return json(overview);
    if (url.includes("/api/verification")) return json({ report: { total: 0 } });
    if (url.includes("/api/refunds")) return json({ total: 0, summary: { count: 0, amount: 0, ambiguous: 0 } });
    return json({ data: [] });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("environment labels without the removed sandbox banner", () => {
  it("live feed with no provider stays honest without an instruction banner", async () => {
    render(<App />);
    await screen.findByTestId("kpi-volume");
    expect(screen.queryByTestId("sandbox-banner")).not.toBeInTheDocument();
    expect(screen.queryByText(/Sandbox environment/i)).not.toBeInTheDocument();
    expect(screen.getByText(/in test mode/i)).toBeInTheDocument();
    expect(screen.getByTestId("account-footer")).toHaveTextContent(/Test environment/i);
  });

  it("demo feed is labelled in the greeting and signed-in footer, not a banner", async () => {
    current = meta({ source: "demo", rows: 10 });
    render(<App />);
    await screen.findByTestId("kpi-volume");
    expect(screen.queryByTestId("sandbox-banner")).not.toBeInTheDocument();
    expect(screen.queryByText(/Sandbox environment/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/in test mode/i).length).toBeGreaterThan(0);
    expect(screen.getByTestId("account-footer")).toHaveTextContent(/Test environment/i);
  });

  it("switches the footer label once live credentials are verified", async () => {
    current = meta({ acceptingPayments: true });
    render(<App />);
    await screen.findByTestId("kpi-volume");
    expect(screen.queryByTestId("sandbox-banner")).not.toBeInTheDocument();
    const footer = screen.getByTestId("account-footer");
    expect(footer).toHaveTextContent(/live credentials/i);
  });
});
