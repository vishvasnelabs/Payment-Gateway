import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { ProviderDetail } from "../src/screens/ProviderDetail.js";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

function razorpayDetail() {
  return {
    source: "demo",
    providerKey: "razorpay",
    header: {
      key: "razorpay", name: "Razorpay", logo: "/logos/razorpay.png", logoTone: "blue",
      category: "payment_provider", categoryLabel: "Payment Provider",
      description: "UPI collect, cards and netbanking via Razorpay account.",
      connectionStatusLabel: "Connected", environment: "test", environmentLabel: "Test environment",
    },
    basic: {
      region: "India", note: "UPI QR and intent are refused by this connector.",
      sourceNote: "Demo profile — illustrative metadata; performance computed from demo ledger rows.",
    },
    connection: [
      { label: "Connection status", value: "Connected (demo)" },
      { label: "Environment", value: "Test environment" },
      { label: "Connector account ID", value: "mca_DEMO_RZP_7F3A" },
      { label: "Connector label", value: "razorpay_default" },
      { label: "Account reference", value: "Demo account — reference not recorded" },
      { label: "Key fingerprint", value: "Not recorded in demo" },
      { label: "Connected at", value: "4 Nov 2026, 1:30 pm" },
      { label: "Verified at", value: "Not recorded in demo" },
      { label: "Evidence reference", value: "LETTER-2026-014" },
      { label: "Credential version", value: "Not recorded in demo" },
    ],
    coverage: { countries: "India", currencies: "INR", note: "Demo profile metadata — illustrative." },
    methods: [
      { id: "upi_collect", label: "UPI", statusNote: "90.0% success over 200 decided demo payments." },
      { id: "card", label: "Card", statusNote: "Insufficient data — 12 decided demo payments (needs 30)." },
    ],
    performance: {
      status: "measured", label: "Measured", successRate: "89.7%", sample: "8,676 decided demo payments",
      window: "Last 90 days", note: "89.7% success over 8,676 decided demo payments.",
    },
    fees: {
      status: "configured", label: "2% per transaction", declaredBy: "Demo declared fee schedule",
      declaredAt: "Not recorded", sourceNote: "Declared demo rate — estimate, not a provider invoice.",
      margin: {
        sampleAmount: "₹1,499.00", estimatedFee: "₹29.98", estimatedNet: "₹1,469.02",
        marginPercent: "98.0%", note: "Estimate from the declared demo fee at a ₹1,499.00 sample order.",
      },
    },
    settlement: { label: "Settlement details", value: "T+1 (demo profile — illustrative)" },
    refunds: { label: "Refund capability", value: "Full refunds supported through the engine's refund flow (demo profile)." },
    chargebacks: { label: "Chargeback / dispute capability", value: "Disputes are handled as chargebacks; provider policy is not verified in this build." },
    integration: {
      capabilities: ["Hosted checkout", "Direct API", "Webhooks"],
      apiSupport: "Provider API via engine connector",
      webhookSupport: "Engine webhooks; connector webhook verification configured by the engine",
    },
    permissions: {
      status: "available",
      items: [
        {
          id: "demo_perm_razorpay_upi_collect", method: "upi_collect", flow: "one_time", action: "create",
          status: "active", evidenceKind: "merchant_authorisation", evidenceRef: "LETTER-2026-014",
          effectiveFrom: "2026-11-04T08:00:00.000Z", expiresOn: "2027-12-01", mode: "test",
        },
      ],
      note: "Demo permission rows — simulated for this demo workspace.",
    },
    requirements: {
      credentials: [
        { id: "key_id", label: "Key ID", hint: "Razorpay Dashboard → API keys." },
        { id: "key_secret", label: "Key secret", hint: "Shown once when the key pair is generated." },
      ],
      dashboard: { label: "Open Razorpay → API keys", url: "https://dashboard.razorpay.com/app/keys" },
      configuration: [
        { label: "Connector label", value: "razorpay_default" },
        { label: "Merchant connector ID", value: "mca_DEMO_RZP_7F3A" },
        { label: "Environment", value: "Test environment" },
      ],
      note: "Credential values are never displayed here — only the fields required to connect the provider.",
    },
    limitations: [
      "UPI QR and intent are refused by this connector.",
      "Only payment methods recorded for the connected account are shown.",
    ],
  };
}

function upiDetail() {
  return {
    source: "demo", providerKey: "upi_collections",
    header: {
      key: "upi_collections", name: "UPI Collections", logo: "/logos/upi.png", logoTone: "green",
      category: "collection_service", categoryLabel: "Collection Service",
      description: "Direct UPI collections to your verified UPI accounts.",
      connectionStatusLabel: "Connected", environment: "test", environmentLabel: "Test environment",
    },
    basic: { region: "India", note: "Merchant-owned UPI IDs collect directly into the merchant's bank account.", sourceNote: "Demo UPI Collections." },
    connection: [
      { label: "Connection status", value: "Connected" },
      { label: "Environment", value: "Test environment" },
      { label: "Account reference", value: "2 active UPI accounts" },
      { label: "Key fingerprint", value: "Not applicable — no API credentials" },
    ],
    coverage: { countries: "India", currencies: "INR", note: "UPI collections only." },
    methods: [{ id: "upi_collect", label: "UPI collect", statusNote: "Own-UPI collection — signed UPI request / locally generated UPI QR." }],
    performance: {
      status: "not_measured", label: "Not measured automatically", successRate: "—", sample: "—", window: "—",
      note: "Automatic transaction outcome performance is not tracked for own-UPI collections.",
    },
    fees: {
      status: "configured", label: "No provider MDR — direct to bank account", declaredBy: "Direct UPI collection model",
      declaredAt: "Not recorded", sourceNote: "Direct UPI collection has no Nelabs provider MDR.",
      margin: { sampleAmount: "₹1,499.00", estimatedFee: "₹0.00", estimatedNet: "₹1,499.00", marginPercent: "100.0%", note: "Estimate excludes bank/PSP charges." },
    },
    settlement: { label: "Settlement details", value: "Direct to your linked merchant bank account via UPI. Nelabs does not hold funds." },
    refunds: { label: "Refund capability", value: "Not available for own-UPI collections in this build." },
    chargebacks: { label: "Chargeback / dispute capability", value: "Not available — UPI disputes are handled outside this collection flow." },
    integration: {
      capabilities: ["Signed UPI requests", "Locally generated UPI QR", "Public pay page"],
      apiSupport: "Platform API for creating requests; no provider API exists for merchant-owned UPI accounts.",
      webhookSupport: "No provider webhook; status changes come from merchant evidence and confirmed dashboard actions.",
    },
    permissions: { status: "not_applicable", items: [], note: "Own-UPI collections use accepted account ownership evidence and the VPA registry." },
    requirements: {
      credentials: [], dashboard: null,
      configuration: [{ label: "Collection model", value: "Merchant-owned UPI IDs" }],
      note: "No API credentials are required.",
    },
    limitations: [
      "UPI collections only — no cards, netbanking or wallets on this service.",
      "A UTR is evidence, not proof. Manual resolution is a human assertion and is never labelled bank-verified.",
    ],
    upi: {
      activeCount: 2,
      accounts: [
        {
          id: "vpa_demo_1", vpa: "nelabs.collect@okhdfcbank", label: "Store collections",
          holderName: "Nelabs Retail LLP", statusLabel: "Active", acceptingLabel: "Accepting",
          defaultLabel: "Default UPI ID", evidenceLabel: "Provider letter", evidenceRef: "LETTER-2026-014",
          verifier: "manual", createdAtLabel: "20 Nov 2026", revokedAtLabel: "—",
          limitLabel: "₹50,000.00", usedTodayLabel: "₹12,400.00",
        },
      ],
      autoSwitchLabel: "Disabled",
      verificationNote: "UTR claims are reviewed from the payment verification queue. A UTR is evidence, not proof.",
      managePath: "/connectors/upi-adapter",
    },
  };
}

let current: unknown = razorpayDetail();
let currentStatus = 200;

beforeEach(() => {
  current = razorpayDetail();
  currentStatus = 200;
  vi.stubGlobal("fetch", vi.fn(async () => json(current, currentStatus)));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const mount = (key = "razorpay") => render(
  <MemoryRouter initialEntries={[`/connectors/configuration/providers/${key}`]}>
    <Routes>
      <Route path="/connectors/configuration/providers/:providerKey" element={<ProviderDetail />} />
    </Routes>
  </MemoryRouter>,
);

describe("Provider detail page", () => {
  it("renders all connected-provider sections for Razorpay without exposing secret values or checkout controls", async () => {
    mount();
    expect(screen.getByText("Loading provider details…")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Razorpay", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Demo environment")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to Configuration/ })).toHaveAttribute("href", "/connectors/configuration");
    expect(screen.getAllByText("Payment Provider").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Connected")).toBeInTheDocument();

    const requiredHeadings = [
      "Provider information",
      "Connection and account status",
      "Supported countries and currencies",
      "Supported payment methods",
      "Transaction performance",
      "Transaction fees and estimated margin",
      "Settlement information",
      "Refunds and chargebacks",
      "API and webhook capabilities",
      "Provider permissions and status",
      "Required credentials and connection configuration",
      "Limitations and unavailable capabilities",
    ];
    for (const heading of requiredHeadings) {
      expect(screen.getByRole("heading", { name: heading, level: 2 })).toBeInTheDocument();
    }

    expect(screen.getAllByText("mca_DEMO_RZP_7F3A").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("razorpay_default").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("LETTER-2026-014").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("India").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("INR")).toBeInTheDocument();
    expect(screen.getByText("89.7%")).toBeInTheDocument();
    expect(screen.getByText("8,676 decided demo payments")).toBeInTheDocument();
    expect(screen.getByText("2% per transaction")).toBeInTheDocument();
    expect(screen.getByText("₹29.98")).toBeInTheDocument();
    expect(screen.getByText("₹1,469.02")).toBeInTheDocument();
    expect(screen.getByText("98.0%")).toBeInTheDocument();
    expect(screen.getByText("T+1 (demo profile — illustrative)")).toBeInTheDocument();
    expect(screen.getByText(/Full refunds supported/)).toBeInTheDocument();
    expect(screen.getByText(/Disputes are handled as chargebacks/)).toBeInTheDocument();
    expect(screen.getByText("Provider API via engine connector")).toBeInTheDocument();
    expect(screen.getByText("Hosted checkout")).toBeInTheDocument();
    expect(screen.getByText("Direct API")).toBeInTheDocument();
    expect(screen.getByText("Webhooks")).toBeInTheDocument();

    const permissionTable = screen.getByRole("table");
    expect(within(permissionTable).getByText("upi_collect")).toBeInTheDocument();
    expect(within(permissionTable).getByText("test")).toBeInTheDocument();
    expect(screen.getByText("Key ID")).toBeInTheDocument();
    expect(screen.getByText("Key secret")).toBeInTheDocument();
    expect(screen.getByText(/Razorpay Dashboard → API keys/)).toBeInTheDocument();
    const dashboard = screen.getByRole("link", { name: /Open Razorpay → API keys/ });
    expect(dashboard).toHaveAttribute("href", "https://dashboard.razorpay.com/app/keys");
    expect(screen.getAllByText(/UPI QR and intent are refused by this connector/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Secret values are never shown on this page/)).toBeInTheDocument();

    // Read-only provider detail: no checkout controls, no ranking, and no credential values.
    expect(screen.queryByRole("button", { name: /apply changes/i })).toBeNull();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByText(/rzp_test_secret|super_secret|key_secret_value/i)).toBeNull();
  });

  it("renders the UPI Collections detail with connected accounts, account evidence and not-applicable provider permissions", async () => {
    current = upiDetail();
    mount("upi_collections");
    expect(await screen.findByRole("heading", { name: "UPI Collections", level: 1 })).toBeInTheDocument();
    expect(screen.getAllByText("Collection Service").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("heading", { name: "Connected UPI accounts", level: 2 })).toBeInTheDocument();
    expect(screen.getByText("nelabs.collect@okhdfcbank")).toBeInTheDocument();
    expect(screen.getByText("Store collections")).toBeInTheDocument();
    expect(screen.getAllByText("LETTER-2026-014").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Default UPI ID")).toBeInTheDocument();
    expect(screen.getByText("₹50,000.00")).toBeInTheDocument();
    expect(screen.getByText("₹12,400.00")).toBeInTheDocument();
    expect(screen.getByText(/2 active accepting accounts · Auto-switch: Disabled/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Manage UPI collections/ })).toHaveAttribute("href", "/connectors/upi-adapter");
    expect(screen.getByRole("heading", { name: "Transaction performance", level: 2 })).toBeInTheDocument();
    expect(screen.getByText("Not measured automatically")).toBeInTheDocument();
    expect(screen.getAllByText(/UTR is evidence, not proof/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Not applicable — Own-UPI collections use accepted account ownership evidence/)).toBeInTheDocument();
    expect(screen.getByText(/No API credentials are required for this connection/)).toBeInTheDocument();
    expect(screen.getByText("No provider MDR — direct to bank account")).toBeInTheDocument();
    expect(screen.getByText(/Nelabs does not hold funds/)).toBeInTheDocument();
  });

  it("shows an explicit missing-data state when provider metadata is unavailable", async () => {
    const detail = razorpayDetail();
    detail.coverage = { countries: "Not verified", currencies: "Not verified", note: "No verified country/currency metadata is stored for this live provider." };
    detail.performance = { status: "unavailable", label: "Unavailable", successRate: "—", sample: "0 decided transactions", window: "Last 90 days", note: "Performance could not be read from the ledger; no rate is shown." };
    detail.fees = { ...detail.fees, status: "unavailable", label: "Not available", declaredBy: "Not recorded", declaredAt: "Not recorded", sourceNote: "The fee schedule could not be loaded; no fee or margin is shown.", margin: null as unknown as typeof detail.fees.margin };
    detail.permissions = { status: "unavailable", items: [], note: "Permissions could not be loaded from the platform permission registry — status is not available." };
    current = detail;
    mount();
    expect(await screen.findByRole("heading", { name: "Razorpay", level: 1 })).toBeInTheDocument();
    expect(screen.getAllByText("Not verified").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.getByText("Not available")).toBeInTheDocument();
    expect(screen.getByText(/Estimated margin: Not available/)).toBeInTheDocument();
    expect(screen.getByText(/Not available — Permissions could not be loaded/)).toBeInTheDocument();
    expect(screen.queryByText("₹29.98")).toBeNull();
  });

  it("shows a clear not-connected/error state with a back link", async () => {
    current = { error: "not_connected", message: "This provider is not connected in this workspace." };
    currentStatus = 404;
    mount("cashfree");
    expect(await screen.findByText(/Provider details are not available/)).toBeInTheDocument();
    expect(screen.getByText(/This provider is not connected in this workspace/)).toBeInTheDocument();
    const back = screen.getByRole("link", { name: "Back to Configuration" });
    expect(back).toHaveAttribute("href", "/connectors/configuration");
    expect(screen.queryByRole("heading", { name: "Cashfree", level: 1 })).toBeNull();
    expect(screen.queryByText("Demo environment")).toBeNull();
    expect(screen.queryByText(/Apply changes/)).toBeNull();
  });

  it("presents the five intelligence tabs with metrics, capabilities, fee calculator and governance states", async () => {
    const base = razorpayDetail();
    const intel = {
      windowDays: 30, windowLabel: "Last 30 days", providerRole: "Method routing and provider-hosted checkout",
      performance: {
        windowDays: 30, transactionCount: 3392, decided: 2939, succeeded: 2631, failed: 308,
        successRatePct: 89.5, sampleStatus: "sufficient", processedAmountMinor: 995_696_884,
        succeededAmountMinor: 788_235_329, estimatedCostMinor: 15_764_733, costPer100CollectedPaise: 200,
        lastTransactionAt: "2026-12-19T05:31:21.862Z",
      },
      trend: [
        { date: "2026-12-18", transactions: 120, succeeded: 100, failed: 20, processedAmountMinor: 3_000_000, successRatePct: 83.3 },
        { date: "2026-12-19", transactions: 90, succeeded: 82, failed: 8, processedAmountMinor: 2_200_000, successRatePct: 91.1 },
      ],
      byMethod: [
        { id: "upi_collect", label: "UPI collect", state: "supported", transactionCount: 1726, decided: 1501, succeeded: 1340, failed: 161, successRatePct: 89.3, sampleStatus: "sufficient", processedAmountMinor: 400_000_000, succeededAmountMinor: 320_000_000, estimatedCostMinor: 8_000_000, note: "1340 succeeded and 161 failed." },
        { id: "upi_intent", label: "UPI intent", state: "not_supported", transactionCount: 1099, decided: 948, succeeded: 857, failed: 91, successRatePct: 90.4, sampleStatus: "sufficient", processedAmountMinor: 200_000_000, succeededAmountMinor: 160_000_000, estimatedCostMinor: 4_000_000, note: "Observed in the demo ledger, but the provider capability metadata does not list UPI intent." },
      ],
      bySetup: [
        { setupId: "setup_demo_ecommerce", setupName: "E-commerce setup", kindLabel: "E-commerce", isActive: true, roles: ["Method routing — UPI", "Provider-hosted checkout — Razorpay hosted flow"], transactionCount: null, successRatePct: null, estimatedCostMinor: null, note: "Transaction attribution by checkout setup is not recorded in the ledger yet." },
      ],
      setupAttributionRecorded: false,
      capabilities: {
        note: "Demo capability metadata.",
        items: [
          { id: "upi_collect", label: "UPI Collect", state: "supported", note: "Capability metadata marks collect usable.", source: "Connection capability flows" },
          { id: "upi_intent", label: "UPI Intent", state: "not_supported", note: "Capability metadata marks intent unavailable.", source: "Connection capability flows" },
          { id: "upi_qr", label: "UPI QR", state: "not_supported", note: "Capability metadata marks qr unavailable.", source: "Connection capability flows" },
          { id: "card", label: "Cards", state: "supported", note: "Listed in connected methods.", source: "Demo connection metadata" },
          { id: "netbanking", label: "Netbanking", state: "supported", note: "Listed in connected methods.", source: "Demo connection metadata" },
          { id: "hosted_checkout", label: "Hosted checkout", state: "supported", note: "Hosted checkout listed.", source: "Provider integration metadata" },
          { id: "refunds", label: "Refunds", state: "supported", note: "Full refunds supported.", source: "Provider profile note" },
          { id: "chargebacks", label: "Chargebacks", state: "not_verified", note: "Provider policy is not verified.", source: "Provider profile note" },
          { id: "api", label: "API access", state: "supported", note: "Provider API via engine connector.", source: "Provider integration metadata" },
          { id: "webhooks", label: "Webhooks", state: "supported", note: "Engine webhooks.", source: "Provider integration metadata" },
        ],
      },
      fees: {
        status: "configured", rateBps: 200, fixedPaise: 0, ratePctLabel: "2.00%", fixedLabel: "₹0.00", feeLabel: "2% per transaction",
        source: "Demo declared fee schedule", declaredBy: "Demo declared fee schedule", declaredAt: "Seeded demo profile",
        methodRates: [{ method: "upi_collect", label: "UPI Collect", state: "not_configured", note: "No override." }],
        taxes: { state: "not_configured", label: "Not Configured", note: "Tax treatment is not recorded; calculator shows a pre-tax estimate." },
        estimatedCostMinor: 15_764_733, costPer100CollectedPaise: 200,
        margin: { sampleAmount: "₹1,499.00", estimatedFee: "₹29.98", estimatedNet: "₹1,469.02", marginPercent: "98.0%", note: "Estimate at sample order." },
        settlement: { state: "verified", label: "Settlement schedule", value: "T+1 (demo profile — illustrative)", note: "Demo settlement note." },
        refundFee: { state: "not_configured", label: "Not Configured", note: "No refund fee schedule is recorded." },
        chargebackFee: { state: "not_configured", label: "Not Configured", note: "No chargeback fee schedule is recorded." },
        calculator: { configured: true, rateBps: 200, fixedPaise: 0, note: "Declared percentage plus fixed fee only; taxes excluded; estimate only." },
      },
      governance: {
        credentials: {
          state: "supported", label: "Configured", note: "Credential values and secrets are never displayed.",
          items: [
            { id: "key_id", label: "Key ID", hint: "Razorpay Dashboard → API keys.", state: "configured" },
            { id: "key_secret", label: "Key secret", hint: "Shown once.", state: "configured" },
          ],
        },
        integration: { connector: "Connected through engine connector", api: "Provider API via engine connector", webhooks: "Engine webhooks", capabilities: ["Hosted checkout", "Direct API", "Webhooks"] },
        permissions: base.permissions,
        environment: { label: "Test environment", connectionStatus: "Connected", connectedAt: "4 Nov 2026, 1:30 pm", verifiedAt: "Not recorded", expiresOn: "2027-12-01", evidenceRef: "LETTER-2026-014", connectorAccountId: "mca_DEMO_RZP_7F3A", connectorLabel: "razorpay_default", note: "Demo connection metadata." },
        limitations: ["UPI QR and intent are refused by this connector."],
      },
      recommendation: {
        bestFor: [{ method: "card", methodLabel: "Cards", reason: "Razorpay is the only connected provider supporting Cards; no performance comparison is available.", rank: 1, costPer100CollectedPaise: 200, successRatePct: 88.6, decided: 490, soleEligible: true }],
        considerOthers: [{ method: "upi_collect", methodLabel: "UPI collect", reason: "Ranked #2 for UPI collect. IATA Pay is currently recommended first." }],
        notSupported: [],
        rationale: "Razorpay is best suited for Cards based on the current demo performance evidence and declared fees.",
        evidenceNote: "Based on simulated DEMO ledger payments, demo fee declarations and demo capability metadata. Not actual provider performance.",
      },
      activeSetups: [{ setupId: "setup_demo_ecommerce", setupName: "E-commerce setup", kindLabel: "E-commerce", isActive: true, roles: ["Method routing — UPI", "Provider-hosted checkout — Razorpay hosted flow"] }],
      setupsAvailable: true,
      definitions: { successRate: "Succeeded divided by succeeded + failed.", processingCost: "Declared fee applied to successful payments; estimate only.", sampleThreshold: 30 },
    };
    current = { ...base, intel };
    mount();
    expect(await screen.findByRole("heading", { name: "Razorpay", level: 1 })).toBeInTheDocument();
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs).toEqual(["Overview", "Performance", "Payment Methods & Capabilities", "Fees & Settlement", "Technical Details & Governance"]);

    // Overview: volume, active setup, recommendation, identity visible.
    expect(screen.getByText("3,392")).toBeInTheDocument();
    expect(screen.getByText("2,631 / 308")).toBeInTheDocument();
    expect(screen.getByText("89.5%")).toBeInTheDocument();
    expect(screen.getAllByText("E-commerce setup").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("heading", { name: "Nelabs Recommendation" })).toBeInTheDocument();
    expect(screen.getByText(/Razorpay is best suited for Cards/)).toBeInTheDocument();
    expect(screen.getByText(/Simulated DEMO data/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Review routing priority in Routing rules/ })).toHaveAttribute("href", "/orchestration/routing-rules");

    // Performance tab.
    await userEvent.click(screen.getByRole("tab", { name: "Performance" }));
    expect(screen.getByRole("heading", { name: "Success and failure trends" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Daily succeeded and failed payments/ })).toBeInTheDocument();
    expect(screen.getByText(/Observed in the demo ledger/)).toBeInTheDocument();
    expect(screen.getAllByText("Not recorded").length).toBeGreaterThanOrEqual(1);

    // Capabilities tab shows explicit states.
    await userEvent.click(screen.getByRole("tab", { name: "Payment Methods & Capabilities" }));
    expect(screen.getAllByText("Supported").length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByText("Not Supported").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Not Verified").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Not Configured").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Provider policy is not verified/)).toBeInTheDocument();

    // Fees tab: declared schedule, taxes not configured, calculator works, settlement visible.
    await userEvent.click(screen.getByRole("tab", { name: "Fees & Settlement" }));
    expect(screen.getAllByText("2.00%").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Tax treatment is not recorded/)).toBeInTheDocument();
    expect(screen.getByText("T+1 (demo profile — illustrative)")).toBeInTheDocument();
    const amountInput = screen.getByLabelText("Order amount in rupees");
    await userEvent.clear(amountInput);
    await userEvent.type(amountInput, "2000");
    expect(screen.getByText("₹40.00")).toBeInTheDocument();
    expect(screen.getByText("₹1,960.00")).toBeInTheDocument();
    expect(screen.getByLabelText("Calculation payment method")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /apply changes/i })).toBeNull();

    // Technical tab: credentials, permissions and limitations; never secret values.
    await userEvent.click(screen.getByRole("tab", { name: "Technical Details & Governance" }));
    expect(screen.getByRole("heading", { name: "API, webhook and integration status" })).toBeInTheDocument();
    expect(screen.getAllByText("mca_DEMO_RZP_7F3A").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("heading", { name: "Provider permissions and status" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Method" })).toBeInTheDocument();
    expect(screen.getByText(/Secret values are never shown/)).toBeInTheDocument();
    expect(screen.getByText("Key ID")).toBeInTheDocument();
    expect(screen.queryByText(/rzp_test_secret|super_secret|key_secret_value/i)).toBeNull();
  });
});
