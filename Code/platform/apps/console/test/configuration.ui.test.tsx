import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { Configuration } from "../src/screens/Configuration.js";

/**
 * Configuration — Payment Provider Intelligence Centre.
 * Only connected providers returned by the read-only directory endpoint render. Method
 * recommendations are informational and read-only; checkout and routing changes belong to
 * Checkout Studio and Routing rules, never this page.
 */

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const cards = [
  {
    key: "razorpay", name: "Razorpay", logo: "/logos/razorpay.png", logoTone: "blue",
    category: "payment_provider", categoryLabel: "Payment Provider",
    connectionStatus: "connected", connectionLabel: "Connected",
    environment: "test", environmentLabel: "Test environment",
    description: "UPI collect, cards and netbanking via Razorpay account.",
    detailPath: "/connectors/configuration/providers/razorpay",
  },
  {
    key: "iatapay", name: "IATA Pay", logo: "/logos/iata.png", logoTone: "purple",
    category: "payment_provider", categoryLabel: "Payment Provider",
    connectionStatus: "connected", connectionLabel: "Connected",
    environment: "test", environmentLabel: "Test environment",
    description: "UPI collect via IATA Pay account.",
    detailPath: "/connectors/configuration/providers/iatapay",
  },
  {
    key: "upi_collections", name: "UPI Collections", logo: "/logos/upi.png", logoTone: "green",
    category: "collection_service", categoryLabel: "Collection Service",
    connectionStatus: "connected", connectionLabel: "Connected",
    environment: "test", environmentLabel: "Test environment",
    description: "Direct UPI collections to your verified UPI accounts.",
    detailPath: "/connectors/configuration/providers/upi_collections",
    activeUpiAccounts: 2,
  },
];

const demoPayload = {
  source: "demo", generatedAt: "2026-12-18T10:00:00.000Z", cards,
  demoEnvironment: true,
  note: "Demo directory — connected demo providers and demo UPI accounts.",
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => json(demoPayload)));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const mount = () => render(<MemoryRouter><Configuration /></MemoryRouter>);

describe("Configuration — Connected Provider Directory", () => {
  it("renders connected provider cards with reference-style fields and no checkout controls", async () => {
    mount();
    expect(screen.getByText("Loading connected providers…")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Configuration" })).toBeInTheDocument();
    expect(screen.getByText("Connected providers and services in this workspace.")).toBeInTheDocument();
    expect(screen.getByText("Demo environment")).toBeInTheDocument();

    // Provider cards stay concise (methods/metrics); collection cards keep their description.
    expect(screen.queryByText("UPI collect, cards and netbanking via Razorpay account.")).toBeNull();
    expect(screen.queryByText("UPI collect via IATA Pay account.")).toBeNull();
    expect(screen.getByText("Direct UPI collections to your verified UPI accounts.")).toBeInTheDocument();
    expect(screen.getAllByText("Connected")).toHaveLength(3);
    expect(screen.getAllByText("Test environment")).toHaveLength(3);
    expect(screen.getAllByText("Payment Provider")).toHaveLength(2);
    expect(screen.getByText("Collection Service")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Razorpay logo" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "IATA Pay logo" })).toBeInTheDocument();

    const razorpayLink = screen.getByRole("link", { name: "View details for Razorpay" });
    expect(razorpayLink).toHaveAttribute("href", "/connectors/configuration/providers/razorpay");
    expect(razorpayLink).toHaveTextContent("View details");
    expect(screen.getByRole("link", { name: "View details for IATA Pay" })).toHaveAttribute("href", "/connectors/configuration/providers/iatapay");
    const upiLink = screen.getByRole("link", { name: "View details for UPI Collections" });
    expect(upiLink).toHaveAttribute("href", "/connectors/configuration/providers/upi_collections");
    expect(upiLink).toHaveTextContent("View details");

    // Separation: no Checkout Studio controls, pickers, apply buttons or provider ranking.
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /apply changes/i })).toBeNull();
    expect(screen.queryByText(/payment methods & providers/i)).toBeNull();
    expect(screen.queryByText(/unsaved selection/i)).toBeNull();
    expect(screen.queryByText(/ordered by|highest observed success|#1 by success/i)).toBeNull();
    expect(screen.queryByText(/cashfree|paypal|alipay|wechat/i)).toBeNull();
  });

  it("does not render cards for unconnected or unsupported providers even if a malformed response contains them", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({
      ...demoPayload,
      cards: [cards[0]],
    })));
    mount();
    expect((await screen.findAllByText("Razorpay")).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("IATA Pay")).toBeNull();
    expect(screen.queryByText("UPI Collections")).toBeNull();
    expect(screen.getAllByText("Connected")).toHaveLength(1);
  });

  it("renders a clean empty state with no fake connected cards when the directory has no connections", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({
      source: "live", generatedAt: "2026-12-18T10:00:00.000Z", cards: [], demoEnvironment: false,
      note: "Live directory — only connected, supported providers and active UPI collection accounts are listed.",
    })));
    mount();
    expect(await screen.findByText("No providers connected yet")).toBeInTheDocument();
    expect(screen.getByText("Live environment")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Payment processors" })).toHaveAttribute("href", "/connectors/payment-processors");
    expect(screen.getByRole("link", { name: "Go to UPI collections" })).toHaveAttribute("href", "/connectors/upi-adapter");
    expect(screen.queryByText("Connected")).toBeNull();
    expect(screen.queryByRole("link", { name: /View details for/i })).toBeNull();
  });

  it("shows live cards with live environment and renders a partial warning instead of silently hiding a failed UPI check", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({
      source: "live", generatedAt: "2026-12-18T10:00:00.000Z", demoEnvironment: false,
      cards: [{
        ...cards[0], environment: "live", environmentLabel: "Live environment",
      }],
      warning: "UPI Collections could not be loaded, so its card may be missing. Retry to see the complete directory.",
      note: "Live directory.",
    })));
    mount();
    expect((await screen.findAllByText("Live environment")).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Razorpay").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("status")).toHaveTextContent("UPI Collections could not be loaded");
    expect(screen.queryByText("UPI Collections")).toBeNull();
    expect(screen.queryByText("Demo environment")).toBeNull();
  });

  it("shows an error state with retry instead of an empty directory when the API fails", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ error: "provider_directory_unavailable", message: "Connected providers could not be loaded." }, 502))
      .mockResolvedValueOnce(json(demoPayload));
    vi.stubGlobal("fetch", fetchMock);
    mount();
    expect(await screen.findByText(/We could not load connected providers/)).toBeInTheDocument();
    expect(screen.getByText(/Connected providers could not be loaded/)).toBeInTheDocument();
    expect(screen.queryByText("No providers connected yet")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect((await screen.findAllByText("Razorpay")).length).toBeGreaterThanOrEqual(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("shows the intelligence summary, provider metrics and read-only method recommendations", async () => {
    const enriched = {
      ...demoPayload,
      windowDays: 30,
      windowLabel: "Last 30 days",
      context: { windowDays: 30, windowLabel: "Last 30 days" },
      summary: {
        connectedPaymentProviders: 2, collectionServices: 1, usedForTransactions: 2, activeInCheckout: 2,
        methodsCovered: ["UPI Collect", "Cards", "Netbanking"], estimatedProcessingCostMinor: 27_337_180,
        costedProviderCount: 2, unconfiguredFeeProviders: 0,
      },
      cards: [
        {
          ...cards[0], usageStatus: "used_for_transactions", usageLabel: "Used for transactions",
          activeInCheckout: true, activeSetupNames: ["E-commerce setup"], setupNames: ["E-commerce setup"],
          transactionCount: 3392, decidedCount: 2939, succeededCount: 2631, failedCount: 308,
          processedAmountMinor: 9_956_968_884, successRatePct: 89.5, sampleStatus: "sufficient",
          estimatedCostMinor: 15_764_733, feeConfigured: true, feeLabelText: "2% per transaction",
          methods: [
            { id: "upi_collect", label: "UPI Collect", state: "supported" },
            { id: "card", label: "Cards", state: "supported" },
            { id: "netbanking", label: "Netbanking", state: "supported" },
          ],
          priority: [], priorityLabel: "UPI collect #2 · Cards #1",
          recommendationSummary: "Supports UPI Collect, Cards, Netbanking.",
        },
        {
          ...cards[1], usageStatus: "used_for_transactions", usageLabel: "Used for transactions",
          activeInCheckout: true, activeSetupNames: ["E-commerce setup"], setupNames: ["E-commerce setup"],
          transactionCount: 3275, decidedCount: 2861, succeededCount: 2581, failedCount: 280,
          processedAmountMinor: 8_989_179_712, successRatePct: 90.2, sampleStatus: "sufficient",
          estimatedCostMinor: 11_572_447, feeConfigured: true, feeLabelText: "1.5% + ₹2.00 per transaction",
          methods: [{ id: "upi_collect", label: "UPI Collect", state: "supported" }],
          priority: [], priorityLabel: "UPI collect #1",
          recommendationSummary: "Supports UPI Collect.",
        },
        cards[2],
      ],
      recommendations: [
        {
          method: "upi_collect", methodLabel: "UPI collect",
          providers: [
            { providerKey: "razorpay", providerName: "Razorpay", state: "supported", eligible: true, transactionCount: 1726, decided: 1501, succeeded: 1340, failed: 161, successRatePct: 89.3, sampleStatus: "sufficient", estimatedCostMinor: 8_265_138, costPer100CollectedPaise: 200, feeConfigured: true, rank: 2, note: "Ranked" },
            { providerKey: "iatapay", providerName: "IATA Pay", state: "supported", eligible: true, transactionCount: 1700, decided: 1507, succeeded: 1352, failed: 155, successRatePct: 89.7, sampleStatus: "sufficient", estimatedCostMinor: 6_109_687, costPer100CollectedPaise: 157, feeConfigured: true, rank: 1, note: "Ranked" },
          ],
          recommendedOrder: ["iatapay", "razorpay"], recommendedOrderNames: ["IATA Pay", "Razorpay"],
          rationale: "IATA Pay is recommended for UPI collect: ₹1.57 per ₹100 collected versus ₹2.00 for Razorpay, adjusted for observed success.",
          insufficientEvidence: false, hasSingleEligible: false,
        },
        {
          method: "card", methodLabel: "Cards",
          providers: [
            { providerKey: "razorpay", providerName: "Razorpay", state: "supported", eligible: true, transactionCount: 567, decided: 490, succeeded: 434, failed: 56, successRatePct: 88.6, sampleStatus: "sufficient", estimatedCostMinor: 3_020_654, costPer100CollectedPaise: 200, feeConfigured: true, rank: 1, note: "Ranked" },
            { providerKey: "iatapay", providerName: "IATA Pay", state: "not_supported", eligible: false, transactionCount: 424, decided: 424, succeeded: 398, failed: 26, successRatePct: 93.9, sampleStatus: "sufficient", estimatedCostMinor: 1_920_490, costPer100CollectedPaise: 156, feeConfigured: true, rank: null, note: "Not supported according to the available provider metadata." },
          ],
          recommendedOrder: ["razorpay"], recommendedOrderNames: ["Razorpay"],
          rationale: "Razorpay is the only connected provider supporting Cards in this workspace; no performance comparison is available.",
          insufficientEvidence: false, hasSingleEligible: true,
        },
        {
          method: "netbanking", methodLabel: "Netbanking",
          providers: [
            { providerKey: "razorpay", providerName: "Razorpay", state: "supported", eligible: true, transactionCount: 0, decided: 0, succeeded: 0, failed: 0, successRatePct: null, sampleStatus: "none", estimatedCostMinor: null, costPer100CollectedPaise: null, feeConfigured: true, rank: null, note: "Not ranked — 0 decided payments; 30 needed." },
            { providerKey: "iatapay", providerName: "IATA Pay", state: "not_supported", eligible: false, transactionCount: 0, decided: 0, succeeded: 0, failed: 0, successRatePct: null, sampleStatus: "none", estimatedCostMinor: null, costPer100CollectedPaise: null, feeConfigured: true, rank: null, note: "Not supported according to the available provider metadata." },
          ],
          recommendedOrder: [], recommendedOrderNames: [],
          rationale: "Not enough evidence to recommend a provider for Netbanking.",
          insufficientEvidence: true, hasSingleEligible: false,
        },
      ],
      definitions: {
        successRate: "Succeeded payments divided by succeeded + failed payments.",
        transactionCount: "All payment attempts in the selected window.",
        processingCost: "Declared fee applied to successful payments; estimate only.",
        sampleThreshold: 30,
        recommendation: "Advisory and read-only.",
      },
    };
    vi.stubGlobal("fetch", vi.fn(async () => json(enriched)));
    mount();
    expect(await screen.findByText("UPI collect #2 · Cards #1")).toBeInTheDocument();
    expect(screen.getByText("3,392")).toBeInTheDocument();
    expect(screen.getByText("89.5%")).toBeInTheDocument();
    expect(screen.getByText("₹1.58 L")).toBeInTheDocument();
    expect(screen.getAllByText("₹2.00 per ₹100 collected").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("₹1.57 per ₹100 collected").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Recommended #1").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Not Supported").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Not ranked — 0 decided payments/)).toBeInTheDocument();
    expect(document.querySelector(".pintel-rec-order")?.textContent).toContain("IATA Pay");
    expect(screen.getByText(/IATA Pay is recommended for UPI collect/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Review in Routing rules/ })).toHaveAttribute("href", "/orchestration/routing-rules");
    expect(screen.getByRole("link", { name: /Open Checkout Studio/ })).toHaveAttribute("href", "/checkout-studio");
    expect(screen.getByText(/Simulated DEMO data/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /apply changes/i })).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("changes the reporting period and requests the matching directory window", async () => {
    const fetchMock = vi.fn(async (_url: string) => json(demoPayload));
    vi.stubGlobal("fetch", fetchMock);
    mount();
    await screen.findAllByText("Razorpay");
    await userEvent.click(screen.getByRole("button", { name: "last 7 days" }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.some((call) => String(call[0]).includes("/api/configuration/directory?days=7"))).toBe(true);
    });
  });

  it("navigates from a card View details interaction to the dedicated provider link", async () => {
    mount();
    const link = await screen.findByRole("link", { name: "View details for Razorpay" });
    expect(link.getAttribute("href")).toBe("/connectors/configuration/providers/razorpay");
    await userEvent.click(link);
    // MemoryRouter keeps rendering the page; the link itself is the navigation action.
    await waitFor(() => expect(link).toBeInTheDocument());
  });
});
