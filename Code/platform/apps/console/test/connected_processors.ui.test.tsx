import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { ConnectorCategory } from "../src/screens/Connectors.js";

/**
 * Payment processors page — the Connected processors table at the top mirrors the
 * operator-tool layout: searchable table with Processor, Merchant Connector Id,
 * Connector Label, Integration status, Disabled and Payment methods.
 *
 * Pins:
 *  - the connected table comes before "Connect a new processor";
 *  - loading and errors never render as an empty connected list;
 *  - empty state is designed and explains connection vs permission;
 *  - search matches provider name, connector id and connector label;
 *  - disabled/pending states are shown honestly; missing data is "—", not invented.
 */

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const catalogue = {
  source: "demo",
  providers: [
    { id: "razorpay", name: "Razorpay", category: "payment_processors", region: "India", methods: "UPI collect, cards, netbanking", note: "", connected: true, logo: "/logos/razorpay.png" },
    { id: "paytm", name: "Paytm", category: "payment_processors", region: "India", methods: "UPI collect, cards, wallets", note: "", connected: true },
    { id: "taxjar", name: "TaxJar", category: "tax", region: "Global", methods: "Tax calculation", note: "", connected: false },
  ],
};

const connections = {
  source: "demo",
  providers: [
    { provider: "razorpay", status: "active", methods: ["upi_collect", "card", "netbanking"],
      connectorAccountId: "mca_MJGQbgPTAjM7demo", connectorLabel: "razorpay_default",
      integrationStatus: "ACTIVE", disabled: false, successRate: 0.91, count: 10 },
    { provider: "paytm", status: "disabled", methods: ["upi_collect"],
      connectorAccountId: "mca_PAYTM_9X2C", connectorLabel: "paytm_backup",
      integrationStatus: "DISABLED", disabled: true, successRate: null },
  ],
};

const meta = { source: "demo", tenant: "t", providers: ["razorpay", "paytm"], rows: 2, generatedAt: "", note: "" } as never;

function mockApi(opts: {
  connections?: unknown; connectionsStatus?: number; connectionsError?: string;
  providers?: unknown; category?: string;
} = {}) {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/connectors/catalogue")) {
      const q = new URL(url, "http://localhost").searchParams.get("category");
      const providers = q === "tax"
        ? catalogue.providers.filter((p) => p.category === "tax")
        : (opts.providers ?? catalogue.providers.filter((p) => p.category === "payment_processors"));
      return json({ source: "demo", providers });
    }
    if (url.includes("/api/providers/health")) {
      return json({ source: "demo", note: "No latency or uptime telemetry is collected.", providers: [] });
    }
    if (url.includes("/api/providers")) {
      if (opts.connectionsError) return json({ error: "providers_unavailable", message: opts.connectionsError }, opts.connectionsStatus ?? 502);
      return json(opts.connections ?? connections);
    }
    return json({});
  }));
}

beforeEach(() => {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const mount = (path = "/connectors/payment-processors") => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/connectors/:category" element={<ConnectorCategory meta={meta} />} /></Routes>
  </MemoryRouter>,
);

describe("Connected processors on the Payment processors page", () => {
  it("shows connected providers in a table above Connect a new processor, with real mapped fields", async () => {
    mockApi();
    mount();
    const heading = await screen.findByRole("heading", { name: /connected processors/i });
    expect(heading).toBeInTheDocument();
    const table = await screen.findByRole("table");
    for (const col of ["Processor", "Merchant Connector Id", "Connector Label", "Integration status", "Disabled", "Payment methods"]) {
      expect(within(table).getByRole("columnheader", { name: col })).toBeInTheDocument();
    }
    const razorpayRow = within(table).getByText("Razorpay").closest("tr")!;
    expect(razorpayRow.textContent).toContain("mca_MJGQbgPTAjM7demo");
    expect(razorpayRow.textContent).toContain("razorpay_default");
    expect(razorpayRow.textContent).toContain("ACTIVE");
    expect(razorpayRow.textContent).toContain("ENABLED");
    expect(razorpayRow.textContent).toContain("UPI collect, Card, Netbanking");

    const paytmRow = within(table).getByText("Paytm").closest("tr")!;
    expect(paytmRow.textContent).toContain("paytm_backup");
    expect(paytmRow.textContent).toContain("DISABLED");
    expect(paytmRow.textContent).toContain("UPI collect");

    const search = screen.getByLabelText(/search connected processors/i);
    expect(search).toHaveAttribute("placeholder", "Search Processor or Merchant Connector Id or Connector Label");

    const connectNew = screen.getByRole("heading", { name: /connect a new processor/i });
    expect(heading.compareDocumentPosition(connectNew) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("filters connected processors by processor name, connector id or connector label", async () => {
    mockApi();
    mount();
    const table = await screen.findByRole("table");
    const search = screen.getByLabelText(/search connected processors/i);

    await userEvent.type(search, "mca_PAYTM");
    await waitFor(() => expect(within(table).queryByText("Razorpay")).toBeNull());
    expect(within(table).getByText("Paytm")).toBeInTheDocument();

    await userEvent.clear(search);
    await userEvent.type(search, "razorpay_default");
    await waitFor(() => expect(within(table).queryByText("Paytm")).toBeNull());
    expect(within(table).getByText("Razorpay")).toBeInTheDocument();

    await userEvent.clear(search);
    await userEvent.type(search, "does-not-exist");
    expect(await screen.findByText(/No connected processor matches/i)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("copies the Merchant Connector Id from the row action", async () => {
    mockApi();
    mount();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: /copy merchant connector id for razorpay/i }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("mca_MJGQbgPTAjM7demo");
    expect(await screen.findByText(/Merchant Connector ID copied for Razorpay/i)).toBeInTheDocument();
  });

  it("shows a loading state instead of an empty connected list while the connection list is in flight", async () => {
    mockApi();
    let resolveConnections: (v: Response) => void = () => {};
    const original = fetch;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/providers") && !url.includes("/health")) {
        return new Promise<Response>((resolve) => { resolveConnections = resolve; });
      }
      return (original as typeof fetch)(input);
    }));
    mount();
    expect(await screen.findByText(/Loading connected processors/i)).toBeInTheDocument();
    expect(screen.queryByText(/No processors connected yet/i)).toBeNull();
    resolveConnections(json(connections));
    await waitFor(() => expect(screen.getByRole("table")).toBeInTheDocument());
  });

  it("shows an error with retry and doesn't pretend there are no connected processors", async () => {
    mockApi({ connectionsError: "The provider list could not be read.", connectionsStatus: 502 });
    mount();
    expect(await screen.findByText(/We could not load your connected processors/i)).toBeInTheDocument();
    expect(screen.queryByText(/No processors connected yet/i)).toBeNull();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("shows a designed empty state when nothing is connected", async () => {
    mockApi({ connections: { source: "demo", providers: [] } });
    mount();
    expect(await screen.findByText(/No processors connected yet/i)).toBeInTheDocument();
    expect(screen.getByText(/A connection and its provider permission are separate/i)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("keeps the connected table on the Payment processors page only", async () => {
    mockApi();
    mount("/connectors/tax");
    expect(await screen.findByText("TaxJar")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /connected processors/i })).toBeNull();
  });
});
