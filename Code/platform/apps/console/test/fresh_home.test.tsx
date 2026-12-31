import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { App } from "../src/App.js";

/**
 * A fresh workspace has no payments. Home must lead with what is left to do — not with six zero
 * figures and an empty table that says "go to payments".
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const owner = {
  authenticated: true, email: "fresh@example.com", name: "Fresh Owner", role: "owner",
  tenant: "tnt_fresh", source: "live",
  actions: ["payment:create", "payment:read", "payment:verify", "refund:create", "webhook:manage", "key:manage",
    "user:manage", "permission:manage", "provider:manage", "routing:manage", "merchant:manage", "audit:read"],
  mustChangePassword: false, authProvider: "password", firebaseLinked: false,
};

const meta = {
  source: "live", tenant: "tnt_fresh", providers: [], rows: null,
  generatedAt: new Date().toISOString(), note: "", acceptingPayments: false, readinessChecked: true,
};

const overviewEmpty = {
  source: "live", generatedAt: new Date().toISOString(), days: 30, truncated: false, ledgerTotal: 0, undated: 0,
  kpis: {
    volume: 0, count: 0,
    succeeded: { count: 0, amount: 0 }, failed: { count: 0, amount: 0 },
    pending: { count: 0, amount: 0 }, reversed: { count: 0, amount: 0 },
    decided: 0, successRate: null,
  },
  refunds: { count: 0, amount: 0, ratio: null },
  trend: [], providers: [], recent: [],
};

const status = {
  merchantId: "tnt_fresh", businessProfileComplete: true, teamMembers: 1, verifiedProviders: 0,
  activation: { state: "not_requested", requested_at: null, decided_at: null, reason: null },
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/auth/me")) return json(owner);
    if (url.includes("/api/meta")) return json(meta);
    if (url.includes("/api/overview")) return json(overviewEmpty);
    if (url.includes("/api/onboarding/status")) return json(status);
    if (url.includes("/api/workspaces")) return json({ source: "live", current: "tnt_fresh",
      data: [{ merchantId: "tnt_fresh", name: "Fresh Co", role: "owner", active: true }] });
    if (url.includes("/api/verification")) return json({ report: { total: 0 } });
    if (url.includes("/api/refunds")) return json({ total: 0, summary: { count: 0, amount: 0, ambiguous: 0 } });
    if (url.includes("/api/payments")) return json({ total: 0 });
    if (url.includes("/api/onboarding/profile")) return json({ profile: null });
    return json({ data: [] });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("fresh workspace Home", () => {
  it("leads with the remaining setup steps and a clear next action", async () => {
    render(<App />);
    const guide = await screen.findByTestId("setup-guide");

    expect(within(guide).getByText(/Finish setting up your workspace/i)).toBeInTheDocument();
    expect(within(guide).getByText(/1 of 2 required steps done/i)).toBeInTheDocument();
    expect(within(guide).getByText("1 · Business profile")).toBeInTheDocument();
    expect(within(guide).getByText("2 · Connect a provider")).toBeInTheDocument();
    expect(within(guide).getByText("3 · Invite your team")).toBeInTheDocument();

    const connect = within(guide).getByRole("link", { name: /Connect a provider/i });
    expect(connect).toHaveAttribute("href", "/connectors/payment-processors");
    expect(within(guide).getByRole("link", { name: /Invite your team/i })).toHaveAttribute("href", "/team");
    // Go-live activation is a later Nelabs step; it is not a demand on a fresh workspace.
    expect(within(guide).queryByRole("button", { name: /Request payment activation/i })).not.toBeInTheDocument();
    expect(within(guide).getByText(/go-live approval is handled by Nelabs later/i)).toBeInTheDocument();
    expect(within(guide).getByRole("link", { name: /Take the quick tour/i }))
      .toHaveAttribute("href", "/get-started?welcome=1");
    expect(within(guide).getByRole("link", { name: /Create an API key/i })).toHaveAttribute("href", "/keys");

    // The generic empty table and competing banner are not the first thing a new owner sees.
    expect(screen.queryByText(/No payments in the last 30 days/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId("sandbox-banner")).not.toBeInTheDocument();
  });

  it("shows a done count that matches the checklist instead of inventing progress", async () => {
    render(<App />);
    const guide = await screen.findByTestId("setup-guide");
    // 2 required steps: profile done, provider next; team is optional and does not inflate progress.
    expect(within(guide).getByText("1/2 required")).toBeInTheDocument();
    expect(within(guide).getByText("Done")).toBeInTheDocument();
    expect(within(guide).getByText(/Next step/i)).toBeInTheDocument();
    expect(within(guide).getByText("Optional")).toBeInTheDocument();
  });
});
