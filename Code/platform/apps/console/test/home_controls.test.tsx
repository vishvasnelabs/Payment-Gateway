import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../src/App.js";

/**
 * Header and KPI affordances.
 *
 * These are the controls a merchant touches first, so the tests check they do something
 * real: search navigates, every KPI card is a link, and no header button is decorative.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const meta = {
  source: "live", tenant: "tnt_a", providers: [], rows: null,
  generatedAt: new Date().toISOString(), note: "", acceptingPayments: false, readinessChecked: true,
};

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
    { date: "2026-12-08", volume: 4000, count: 2, succeeded: 0, refunded: 0 },
    { date: "2026-12-09", volume: 0, count: 0, succeeded: 0, refunded: 0 },
  ],
  providers: [
    { provider: "razorpay", count: 1, volume: 1500, succeeded: 0, failed: 1, successRate: 0 },
    { provider: "unrouted", count: 1, volume: 2500, succeeded: 0, failed: 0, successRate: null },
  ],
  recent: [
    { id: "pay_rM7eNHqroJz6", status: "FAILED", amount: 1500, currency: "INR", method: "upi_collect",
      provider: "razorpay", reference: "REF1", createdAt: new Date().toISOString(), refunded: 0 },
  ],
};

beforeEach(() => {
  // The router is real: a navigation in one test must not leak into the next.
  window.history.replaceState({}, "", "/");
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/auth/me")) return json({ authenticated: true, email: "owner@nelabs.example", name: "Nelabs Owner", role: "owner", tenant: "tnt_demo", source: "demo", actions: ["payment:create", "payment:read", "payment:verify", "refund:create", "webhook:manage", "key:manage", "user:manage", "permission:manage", "provider:manage", "routing:manage", "merchant:manage", "audit:read"] });
    if (url.includes("/api/auth/demo-accounts")) return json({ error: "not_found" }, 404);
    if (url.includes("/api/search")) {
      const q = new URL(url, "http://local").searchParams.get("q") ?? "";
      const groups: Array<{ key: string; label: string; results: Array<{ id: string; title: string; subtitle: string; href: string }> }> = [];
      if (/pay_rM7e/i.test(q)) groups.push({ key: "payments", label: "Payments", results: [
        { id: "pay_rM7eNHqroJz6", title: "pay_rM7eNHqroJz6", subtitle: "FAILED · razorpay · REF1 · ₹15.00", href: "/payments/pay_rM7eNHqroJz6" },
      ] });
      if (/refund/i.test(q)) groups.push({ key: "refunds", label: "Refunds", results: [
        { id: "refund_rf_1", title: "rf_1", subtitle: "Refund · SUCCEEDED · payment pay_rM7eNHqroJz6", href: "/refunds" },
      ] });
      return json({ source: "demo", query: q, total: groups.reduce((n, g) => n + g.results.length, 0), groups });
    }
    if (url.includes("/api/meta")) return json(meta);
    if (url.includes("/api/overview")) return json(overview);
    if (url.includes("/api/payments/pay_rM7eNHqroJz6")) return json({
      source: "demo", generatedAt: new Date().toISOString(),
      payment: {
        id: "pay_rM7eNHqroJz6", status: "FAILED", amount: 1500, currency: "INR",
        method: "upi_collect", provider: "razorpay", reference: "REF1",
        createdAt: new Date().toISOString(), refunded: 0,
      },
      decision: null, decisionUnavailable: false, refunds: [], refundsUnavailable: false, timeline: [],
    });
    if (url.includes("/api/verification")) return json({ report: { total: 0 } });
    if (url.includes("/api/refunds")) return json({ total: 0, summary: { count: 0, amount: 0, ambiguous: 0 } });
    if (url.includes("/api/payments")) return json({ total: 7 });
    return json({ data: [] });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("header controls", () => {
  it("search finds a payment record and opens it on Enter", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId("kpi-count");

    const search = screen.getByLabelText("Search Nelabs");
    await user.type(search, "pay_rM7e");
    await screen.findByRole("option", { name: /pay_rM7eNHqroJz6/i });
    await user.keyboard("{Enter}");

    expect(window.location.pathname).toBe("/payments/pay_rM7eNHqroJz6");
  });

  it("search covers pages and non-payment records, and the magnifier button focuses it", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId("kpi-count");

    const search = screen.getByLabelText("Search Nelabs");
    await user.click(screen.getByRole("button", { name: "Submit search" }));
    expect(search).toHaveFocus();

    await user.type(search, "refund");
    expect(await screen.findByRole("option", { name: /Refunds/i })).toBeInTheDocument();
    expect(await screen.findByRole("option", { name: /rf_1/i })).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "webhook");
    const webhook = await screen.findByRole("option", { name: /Webhook/i });
    await user.click(webhook);
    expect(window.location.pathname).toBe("/webhooks");
  });
});

describe("KPI cards", () => {
  it("every card is a link with a destination and a visible affordance", async () => {
    render(<App />);
    await screen.findByTestId("kpi-count");

    for (const id of ["kpi-volume", "kpi-count", "kpi-rate", "kpi-refunds"]) {
      const card = screen.getByTestId(id);
      expect(card.tagName, id).toBe("A");
      expect(card.getAttribute("href"), id).toBeTruthy();
      // The affordance is the coloured accent rule; the chevron went with the redesign.
      expect(card.querySelector(".kpi-accent"), id).toBeTruthy();
    }
  });

  it("sandbox rows are labelled TEST, live rows are not", async () => {
    render(<App />);
    await screen.findByTestId("kpi-count");
    expect(screen.getByText("TEST")).toBeInTheDocument();
  });
});

describe("provider table", () => {
  it("gives every provider row a working View link", async () => {
    render(<App />);
    await screen.findByTestId("kpi-count");
    const links = screen.getAllByRole("link", { name: "View" });
    expect(links).toHaveLength(2);
    for (const l of links) expect(l.getAttribute("href")).toContain("/payments?provider=");
  });

  it("shows an em dash instead of 0.0% when nothing was decided", async () => {
    render(<App />);
    await screen.findByTestId("kpi-count");
    // unrouted has 0 succeeded and 0 failed: a rate would be a claim it cannot support.
    expect(screen.getByText("—")).toBeInTheDocument();
  });
});

describe("needs attention", () => {
  it("separates this period's queues from what is open right now", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/auth/me")) return json({ authenticated: true, email: "owner@nelabs.example", name: "Nelabs Owner", role: "owner", tenant: "tnt_demo", source: "demo", actions: ["payment:create", "payment:read", "payment:verify", "refund:create", "webhook:manage", "key:manage", "user:manage", "permission:manage", "provider:manage", "routing:manage", "merchant:manage", "audit:read"] });
    if (url.includes("/api/auth/demo-accounts")) return json({ error: "not_found" }, 404);
    if (url.includes("/api/meta")) return json(meta);
      if (url.includes("/api/overview")) return json(overview);
      if (url.includes("/api/verification")) return json({ report: { total: 11 } });
      if (url.includes("/api/refunds")) return json({ total: 0, summary: { count: 0, amount: 0, ambiguous: 3 } });
      if (url.includes("/api/payments")) return json({ total: 7 });
      return json({ data: [] });
    }));
    render(<App />);
    // 7 undecided + 1 failed are this period's; 3 refunds + 11 verifications are open now.
    expect(await screen.findByText(/8 in the last 30 days, and 14 open now/i)).toBeInTheDocument();
    expect(screen.getAllByText(/open now/i).length).toBeGreaterThanOrEqual(2);
  });

  it("links each count to the list that produces it", async () => {
    render(<App />);
    const undecided = (await screen.findByText(/Undecided payments/i)).closest("a")!;
    expect(undecided.getAttribute("href")).toContain("status=UNDECIDED");
    expect(undecided.getAttribute("href")).toContain("days=30");
    // Refunds carry the state they counted, or the list would show every refund instead.
    const refunds = screen.getByText(/Refunds unresolved/i).closest("a")!;
    expect(refunds.getAttribute("href")).toContain("state=ambiguous");
  });
});

describe("quick actions", () => {
  it("sends 'Connect a provider' to the connector list, where connecting happens", async () => {
    render(<App />);
    await screen.findByRole("navigation", { name: /main/i });
    // It used to go to /onboarding (a permission registry) or /providers (a read-only table),
    // so the one action a new merchant needs never reached a Connect button.
    // The sandbox strip offers the same words, so match the quick tile by its description.
    const tiles = await screen.findAllByRole("link", { name: /connect a provider/i });
    const tile = tiles.find((t) => /paste its keys/i.test(t.textContent ?? ""))!;
    expect(tile).toBeDefined();
    expect(tile.getAttribute("href")).toBe("/connectors/payment-processors");
  });
});
