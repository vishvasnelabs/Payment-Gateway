import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { ConnectorCategory } from "../src/screens/Connectors.js";

/**
 * Connector actions: connecting and disconnecting must change what the card says, and the
 * demo must never present itself as a live connection.
 */

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const providers = [
  { id: "razorpay", name: "Razorpay", category: "payment_processors", region: "India", methods: "cards", note: "", connected: true },
  { id: "paytm", name: "Paytm", category: "payment_processors", region: "India", methods: "upi", note: "", connected: false },
];

let connections = { providers: [{ provider: "razorpay", status: "active", methods: ["upi_collect"], evidenceRef: "MA-1", connectedAt: new Date().toISOString(), successRate: 0.9, count: 10 }] };
let calls: Array<{ url: string; method: string; body?: string }> = [];

beforeEach(() => {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (method !== "GET") calls.push({ url, method, body: init?.body ? String(init.body) : undefined });
    if (method === "POST" && url.endsWith("/api/providers")) {
      connections = { providers: [...connections.providers, { provider: "paytm", status: "active", methods: ["upi_collect"], successRate: null } as never] };
      return json({ source: "demo", note: "Recorded in this console only." }, 201);
    }
    if (method === "DELETE") {
      connections = { providers: connections.providers.filter((p) => p.provider !== "razorpay") };
      return json({ disconnected: "razorpay" });
    }
    if (url.includes("/api/providers/health")) return json({ providers: [], note: "No latency or uptime telemetry is collected." });
    if (url.includes("/api/providers")) return json({ source: "demo", ...connections });
    if (url.includes("/api/connectors/catalogue")) return json({ source: "demo", providers });
    return json({});
  }));
});
afterEach(() => vi.unstubAllGlobals());

const meta = { source: "demo", tenant: "t", providers: [], rows: 1, generatedAt: "", note: "" } as never;
const renderPage = () => render(
  <MemoryRouter initialEntries={["/connectors/payment-processors"]}>
    <Routes><Route path="/connectors/:category" element={<ConnectorCategory meta={meta} />} /></Routes>
  </MemoryRouter>,
);

const renderCategory = (path: string, cat: string) => {
  vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (method !== "GET") calls.push({ url, method, body: init?.body ? String(init.body) : undefined });
    if (method === "POST" && url.endsWith("/api/providers")) return json({ source: "demo", note: "Recorded in this console only." }, 201);
    if (url.includes("/api/providers/health")) return json({ providers: [], note: "" });
    if (url.includes("/api/providers")) return json({ source: "demo", providers: [] });
    if (url.includes("/api/connectors/catalogue")) return json({ source: "demo", providers: cat === "tax"
      ? [{ id: "taxjar", name: "TaxJar", category: "tax", region: "Global", methods: "Tax calculation", note: "", connected: false }]
      : providers });
    return json({});
  });
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="/connectors/:category" element={<ConnectorCategory meta={meta} />} /></Routes>
    </MemoryRouter>,
  );
};

function cardFor(name: string): HTMLElement {
  const card = Array.from(document.querySelectorAll(".prov-card"))
    .find((el) => el.textContent?.includes(name));
  if (!card) throw new Error(`No provider card for ${name}`);
  return card as HTMLElement;
}

describe("connector actions", () => {
  it("shows connection state from the connection list, not from the catalogue", async () => {
    renderPage();
    await screen.findByRole("heading", { name: /connected processors/i });
    await screen.findByRole("table");
    const razorpay = cardFor("Razorpay");
    expect(razorpay.textContent).toContain("Connected");
    const paytm = cardFor("Paytm");
    expect(paytm.textContent).toContain("Not connected");
  });

  it("sends the merchant to the guided connect page rather than a form in the list", async () => {
    renderPage();
    await screen.findByRole("heading", { name: /connected processors/i });
    const paytm = cardFor("Paytm");
    const connect = within(paytm).getByRole("link", { name: /^Connect$/ });
    expect(connect.getAttribute("href")).toBe("/connectors/payment-processors/connect/paytm");
    // No key field on the catalogue page: the form lives on its own step-by-step screen.
    expect(document.querySelector("input[type=password]")).toBeNull();
  });

  it("keeps the category in the connect link, so the wizard knows which connector type it is", async () => {
    renderCategory("/connectors/tax", "tax");
    expect(await screen.findByText("TaxJar")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /^Connect$/ });
    expect(link.getAttribute("href")).toBe("/connectors/tax/connect/taxjar");
  });

  it("opens the manage panel under the card that was clicked, not at the page bottom", async () => {
    renderPage();
    await screen.findByRole("heading", { name: /connected processors/i });
    const card = cardFor("Razorpay");
    await userEvent.click(within(card).getByRole("button", { name: /^Manage$/ }));
    const panel = document.querySelector(".prov-manage")!;
    expect(panel).not.toBeNull();
    // It lives inside the provider grid, as the next sibling of its own card.
    expect(panel.closest(".prov-grid")).not.toBeNull();
    expect(panel.previousElementSibling).toBe(card);
    expect(within(card).getByRole("button", { name: /^Close$/ })).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(within(panel as HTMLElement).getByRole("button", { name: /^Close$/ }));
    expect(document.querySelector(".prov-manage")).toBeNull();
  });

  it("disconnects, and says existing payments are untouched", async () => {
    renderPage();
    await screen.findByRole("heading", { name: /connected processors/i });
    await userEvent.click(screen.getAllByRole("button", { name: /^Manage$/ })[0]!);
    expect(screen.getByText(/Evidence/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^Disconnect$/ }));
    expect(await screen.findByText(/existing payments are untouched/i)).toBeInTheDocument();
    expect(calls.some((c) => c.method === "DELETE" && c.url.includes("/api/providers/razorpay"))).toBe(true);
  });
});
