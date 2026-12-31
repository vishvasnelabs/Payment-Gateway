import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Overview } from "../src/screens/Overview.js";
import { Payments } from "../src/screens/Payments.js";
import { PaymentDetail } from "../src/screens/PaymentDetail.js";

/* ── a fetch stub that never touches the network ─────────────────────────── */

type Handler = (url: string, init?: RequestInit) => Promise<Response> | Response;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let routes: Record<string, Handler>;

beforeEach(() => {
  routes = {};
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) throw new Error(`no stub for ${url}`);
    return routes[key]!(url, init);
  }));
});

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const meta = { source: "demo" as const, tenant: "tnt_demo", providers: ["razorpay"], rows: 10, generatedAt: new Date().toISOString(), note: "Demo data generated locally. Not real payments." };

const row = (over: Partial<Record<string, unknown>> = {}) => ({
  id: "pay_abc123", status: "SUCCEEDED", amount: 124000, currency: "INR",
  method: "upi_collect", provider: "razorpay", reference: "ORD-1",
  createdAt: "2026-12-08T09:00:00Z", refunded: 0, ...over,
});

function overview(over: Record<string, unknown> = {}) {
  return {
    source: "demo", generatedAt: new Date().toISOString(), days: 30,
    kpis: {
      volume: 29_15_43_065, count: 1000,
      succeeded: { count: 875, amount: 25_00_00_000 },
      failed: { count: 90, amount: 2_00_00_000 },
      pending: { count: 35, amount: 90_00_000 },
      reversed: { count: 10, amount: 20_00_000 },
      decided: 975,
      successRate: 0.8754,
    },
    refunds: { count: 30, amount: 5_00_000, ratio: 0.02 },
    trend: [{ date: "2026-12-07", volume: 1000, count: 2 }, { date: "2026-12-08", volume: 2000, count: 3 }],
    providers: [{ provider: "razorpay", count: 900, volume: 1_000_000, succeeded: 800, failed: 80, successRate: 0.909 }],
    recent: [row()],
    ...over,
  };
}

/* ── Overview ─────────────────────────────────────────────────────────────── */

describe("Overview — five states", () => {
  const renderOverview = () =>
    render(<MemoryRouter><Overview meta={meta} /></MemoryRouter>);

  it("loading shows skeletons and no invented figures", async () => {
    routes["/api/overview"] = () => new Promise<Response>(() => {});   // never settles
    renderOverview();
    expect(screen.getByText(/Loading your payment activity/i)).toBeInTheDocument();
    expect(screen.queryByTestId("kpi-volume")).not.toBeInTheDocument();
    // The critical one: a zero while loading is read as fact.
    expect(screen.queryByText(/₹0/)).not.toBeInTheDocument();
  });

  it("error says so, offers a retry, and never renders an empty dashboard", async () => {
    routes["/api/overview"] = () => json({ message: "platform unreachable" }, 502);
    renderOverview();
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/We could not load your overview/i)).toBeInTheDocument();
    expect(within(alert).getByText(/platform unreachable/)).toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: /try again/i })).toBeInTheDocument();
    expect(screen.queryByTestId("kpi-volume")).not.toBeInTheDocument();
  });

  it("empty says there were no payments, and links somewhere useful", async () => {
    routes["/api/overview"] = () => json(overview({
      kpis: { volume: 0, count: 0, succeeded: { count: 0, amount: 0 }, failed: { count: 0, amount: 0 }, pending: { count: 0, amount: 0 }, successRate: null },
      trend: [], providers: [], recent: [],
    }));
    renderOverview();
    expect(await screen.findByText(/No payments in the last 30 days/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Go to payments/i })).toBeInTheDocument();
  });

  it("full renders the figures and every KPI drills into a filtered list", async () => {
    routes["/api/overview"] = () => json(overview());
    renderOverview();

    // Figures count up from zero, so wait for them to settle rather than sampling mid-animation.
    await waitFor(() => expect(screen.getByTestId("kpi-volume")).toHaveTextContent("₹29.15 L"));
    await waitFor(() => expect(screen.getByTestId("kpi-count")).toHaveTextContent("1,000"));
    await waitFor(() => expect(screen.getByTestId("kpi-rate")).toHaveTextContent("87.5%"));
    // Counts deliberately appear once. The payments card states the period; the split
    // (875 succeeded / 90 failed) belongs to the attention list, not to two more cards.
    expect(screen.getByTestId("kpi-count")).toHaveTextContent(/last 30 days/i);

    expect(screen.getByTestId("kpi-rate").closest("a")).toHaveAttribute("href", expect.stringContaining("status=DECIDED"));
    // Refunds card opens the refund list it counts.
    expect(screen.getByTestId("kpi-refunds").closest("a")).toHaveAttribute("href", "/refunds");
    expect(screen.getByTestId("kpi-volume").closest("a")).toHaveAttribute("href", expect.stringContaining("days="));
  });

  it("partial keeps the totals and names what is missing", async () => {
    routes["/api/overview"] = () => json(overview({ providers: [] }));
    renderOverview();
    expect(await screen.findByText(/Partially loaded/i)).toBeInTheDocument();
    expect(screen.getByText(/Provider breakdown could not be loaded/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("kpi-volume")).toHaveTextContent("₹29.15 L"));   // totals still shown
  });

  it("marks demo data in the greeting without the removed sandbox banner", async () => {
    routes["/api/overview"] = () => json(overview());
    renderOverview();
    // The greeting states the mode on the page itself, so a screenshot is still honest.
    expect(await screen.findByText(/in test mode/i)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("Sandbox environment");
    expect(document.querySelector('[data-testid="sandbox-banner"]')).toBeNull();
  });
});

/* ── Payments list ────────────────────────────────────────────────────────── */

describe("Payments — five states", () => {
  const renderList = (path = "/payments") =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="/payments" element={<Payments meta={meta} />} /></Routes>
      </MemoryRouter>,
    );

  it("loading shows a skeleton, not an empty table", async () => {
    routes["/api/payments"] = () => new Promise<Response>(() => {});
    renderList();
    expect(screen.getByText(/Loading payments/i)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("error is an error, never 'no payments'", async () => {
    routes["/api/payments"] = () => json({ message: "upstream refused" }, 502);
    renderList();
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/We could not load your payments/i)).toBeInTheDocument();
    expect(screen.queryByText(/No payments yet/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("empty without filters invites the first payment", async () => {
    routes["/api/payments"] = () => json({ source: "demo", total: 0, page: 1, pageSize: 25, pages: 1, rows: [], generatedAt: "" });
    renderList();
    expect(await screen.findByText(/No payments yet/i)).toBeInTheDocument();
  });

  it("empty with filters says the filters are the reason", async () => {
    routes["/api/payments"] = () => json({ source: "demo", total: 0, page: 1, pageSize: 25, pages: 1, rows: [], generatedAt: "" });
    renderList("/payments?status=FAILED");
    expect(await screen.findByText(/No payments match these filters/i)).toBeInTheDocument();
    // The filter bar and the empty state both offer a way out; either is fine.
    expect(screen.getAllByRole("button", { name: /clear filters/i }).length).toBeGreaterThan(0);
  });

  it("full renders rows, totals and paging", async () => {
    routes["/api/payments"] = () => json({
      source: "demo", generatedAt: "", total: 1200, page: 1, pageSize: 25, pages: 48,
      rows: [row(), row({ id: "pay_def456", status: "FAILED", amount: 5000 })],
    });
    renderList();
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.getByText("1,200")).toBeInTheDocument();
    expect(screen.getByText(/Page 1 of 48/)).toBeInTheDocument();
    expect(screen.getAllByTestId("status-pill")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "pay_abc123" })).toHaveAttribute("href", "/payments/pay_abc123");
  });

  it("typing in search pushes the query into the URL, not just the DOM", async () => {
    const calls: string[] = [];
    routes["/api/payments"] = (url) => { calls.push(url); return json({ source: "demo", generatedAt: "", total: 0, page: 1, pageSize: 25, pages: 1, rows: [] }); };
    renderList();
    await screen.findByText(/No payments yet/i);

    await act(async () => {
      await userEvent.type(screen.getByLabelText(/search payments/i), "pay_abc");
    });

    await waitFor(() => expect(calls.some((u) => u.includes("q=pay_abc"))).toBe(true), { timeout: 2000 });
  });
});

/* ── Payment detail ───────────────────────────────────────────────────────── */

describe("Payment detail — five states", () => {
  const renderDetail = (id = "pay_abc123") =>
    render(
      <MemoryRouter initialEntries={[`/payments/${id}`]}>
        <Routes><Route path="/payments/:id" element={<PaymentDetail meta={meta} />} /></Routes>
      </MemoryRouter>,
    );

  const detail = (over: Record<string, unknown> = {}) => ({
    source: "demo", generatedAt: "",
    payment: row({ refunded: 40000 }),
    decision: { chosen: "razorpay", eligible: ["razorpay"], excluded: [], drift: false, because: "unchanged" },
    refunds: [{ id: "ref_1", amount: 40000, status: "SUCCEEDED", createdAt: "2026-12-08T09:30:00Z" }],
    timeline: [{ at: "2026-12-08T09:00:00Z", label: "Payment created", detail: "upi_collect via razorpay" }],
    verification: [],
    ...over,
  });

  it("loading shows a skeleton", async () => {
    routes["/api/payments/"] = () => new Promise<Response>(() => {});
    renderDetail();
    expect(screen.getByText(/Loading payment/i)).toBeInTheDocument();
  });

  it("a missing payment says not found rather than failing vaguely", async () => {
    routes["/api/payments/"] = () => json({ message: "no such payment" }, 404);
    renderDetail();
    expect(await screen.findByText(/We could not find that payment/i)).toBeInTheDocument();
  });

  it("full shows status, amount, routing, timeline and refunds", async () => {
    routes["/api/payments/"] = () => json(detail());
    renderDetail();

    expect(await screen.findByText("pay_abc123")).toBeInTheDocument();
    expect(screen.getAllByTestId("status-pill")[0]).toHaveTextContent("Succeeded");
    expect(screen.getByText("₹1,240.00")).toBeInTheDocument();
    expect(screen.getByText("Payment created")).toBeInTheDocument();
    expect(screen.getByText("ref_1")).toBeInTheDocument();
    expect(screen.getAllByText("razorpay").length).toBeGreaterThan(0);
  });

  it("returns to the filtered list it was opened from", async () => {
    routes["/api/payments/"] = () => json(detail());
    render(
      <MemoryRouter initialEntries={[{ pathname: "/payments/pay_abc123", state: { from: "/payments?status=FAILED&days=30&page=2" } }]}>
        <Routes><Route path="/payments/:id" element={<PaymentDetail meta={meta} />} /></Routes>
      </MemoryRouter>,
    );
    const back = await screen.findByRole("link", { name: /← Payments/i });
    expect(back).toHaveAttribute("href", "/payments?status=FAILED&days=30&page=2");
  });

  it("falls back to the full payments list for a direct detail URL", async () => {
    routes["/api/payments/"] = () => json(detail());
    renderDetail();
    expect(await screen.findByRole("link", { name: /← Payments/i })).toHaveAttribute("href", "/payments");
  });

  it("partial tells the truth when the routing decision is missing", async () => {
    routes["/api/payments/"] = () => json(detail({ decision: null }));
    renderDetail();
    expect(await screen.findByText(/Partially loaded/i)).toBeInTheDocument();
    expect(screen.getByText(/No routing decision recorded/i)).toBeInTheDocument();
    expect(screen.getByText("pay_abc123")).toBeInTheDocument();   // what did load still renders
  });

  it("no refunds is an empty state, not a broken table", async () => {
    routes["/api/payments/"] = () => json(detail({ refunds: [] }));
    renderDetail();
    expect(await screen.findByText(/No refunds on this payment/i)).toBeInTheDocument();
  });

  it("verify reports the platform's refusal instead of pretending to succeed", async () => {
    routes["/api/payments/"] = (url, init) => {
      if (init?.method === "POST") return json({ error: "demo_mode", message: "Verification calls the provider. In demo mode there is no provider to ask." }, 409);
      return json(detail());
    };
    renderDetail();
    await screen.findByText("pay_abc123");
    await act(async () => { await userEvent.click(screen.getByRole("button", { name: /verify with provider/i })); });
    expect(await screen.findByText(/there is no provider to ask/i)).toBeInTheDocument();
  });
});
