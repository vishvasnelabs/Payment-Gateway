import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DemoCheckoutSimulator, type SimulatorOption } from "../src/screens/DemoCheckoutSimulator.js";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const OPTIONS: SimulatorOption[] = [
  {
    optionKey: "method:upi", label: "UPI", kind: "method", logo: "/logos/upi.png", iconKey: "upi",
    description: "Pay with any UPI app.", flowKey: "method_routing:upi_collect", demoOnly: true,
    simulationLabel: "DEMO simulated method routing adapter",
    binding: { adapter: "method_routing", method: "upi_collect" },
    demoProfile: {
      simulated: true, connectionStatus: "Connected (simulated)", environment: "Demo — simulated",
      successRatePct: 94.2, transactionCount: 18420, fees: "1.5% + ₹2 (simulated)",
      settlement: "T+1 (simulated)", adapterLabel: "DEMO simulated method routing adapter",
      liveStatus: "Uses existing routing in live execution; demo figures are simulated.",
      note: "Simulated demo profile — not real provider data.",
    },
  },
  {
    optionKey: "provider_hosted:razorpay", label: "Razorpay", kind: "provider_hosted", logo: "/logos/razorpay.png", iconKey: "provider",
    description: "Simulated Razorpay-hosted checkout.", flowKey: "provider_hosted:razorpay:hosted_checkout", demoOnly: true,
    simulationLabel: "DEMO simulated Razorpay hosted-checkout adapter",
    binding: { adapter: "provider_hosted", provider: "razorpay" },
    demoProfile: {
      simulated: true, connectionStatus: "Connected (simulated)", environment: "Demo — simulated",
      successRatePct: 90.2, transactionCount: 8676, fees: "2.0% (simulated)",
      settlement: "T+1 (simulated)", adapterLabel: "DEMO simulated Razorpay hosted-checkout adapter",
      liveStatus: "Pinned Hyperswitch connector has no provider-hosted checkout flow; DEMO simulation only.",
      note: "Simulated demo profile — not real provider data.",
    },
  },
  {
    optionKey: "provider_hosted:paypal", label: "PayPal", kind: "provider_hosted", logo: "/logos/paypal.svg", iconKey: "provider",
    description: "Simulated PayPal-hosted checkout.", flowKey: "provider_hosted:paypal:hosted_checkout", demoOnly: true,
    simulationLabel: "DEMO simulated PayPal hosted-checkout adapter",
    binding: { adapter: "provider_hosted", provider: "paypal" },
    demoProfile: {
      simulated: true, connectionStatus: "Connected (simulated)", environment: "Demo — simulated",
      successRatePct: 94.1, transactionCount: 3420, fees: "3.49% + ₹3 (simulated)",
      settlement: "T+2 (simulated)", adapterLabel: "DEMO simulated PayPal hosted-checkout adapter",
      liveStatus: "Live onboarding pending; demo uses a simulated adapter.",
      note: "Simulated demo profile — not real provider data.",
    },
  },
];

function payment(overrides: Record<string, unknown> = {}) {
  return {
    id: "demopay_test_3001",
    simulated: true as const,
    environment: "demo" as const,
    demoLabel: "DEMO" as const,
    optionKey: "method:upi",
    optionLabel: "UPI",
    optionKind: "method" as const,
    flowKey: "method_routing:upi_collect",
    adapterType: "method_routing" as const,
    adapterLabel: "DEMO simulated method routing adapter",
    amountMinor: 149900,
    currency: "INR" as const,
    status: "SUCCEEDED" as const,
    statusLabel: "Succeeded (DEMO)",
    failureReason: null as string | null,
    createdAt: "2026-12-18T09:05:00.000Z",
    updatedAt: "2026-12-18T09:05:04.000Z",
    events: [
      { at: "2026-12-18T09:05:00.000Z", status: "PENDING" as const, note: "Simulated checkout started — DEMO; no real provider request was sent." },
      { at: "2026-12-18T09:05:04.000Z", status: "SUCCEEDED" as const, note: "Simulated approval via DEMO simulated method routing adapter — DEMO; no real payment was captured." },
    ],
    ...overrides,
  };
}

let calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }> = [];
let simulateResponder: (body: Record<string, unknown>) => Response;
let resolveResponder: (id: string, body: Record<string, unknown>) => Response;
let historyPayments: Array<Record<string, unknown>> = [];

beforeEach(() => {
  calls = [];
  historyPayments = [
    payment({
      id: "demopay_demo_2003", optionKey: "provider_hosted:razorpay", optionLabel: "Razorpay", optionKind: "provider_hosted",
      flowKey: "provider_hosted:razorpay:hosted_checkout", adapterType: "provider_hosted",
      adapterLabel: "DEMO simulated Razorpay hosted-checkout adapter", status: "PENDING", statusLabel: "Pending (DEMO)",
      events: [{ at: "2026-12-18T09:31:00.000Z", status: "PENDING", note: "Simulated checkout awaiting customer completion — DEMO; no real provider request was sent." }],
      createdAt: "2026-12-18T09:31:00.000Z", updatedAt: "2026-12-18T09:31:00.000Z",
    }),
  ];
  simulateResponder = (body) => {
    const key = String(body.option_key);
    const option = OPTIONS.find((o) => o.optionKey === key)!;
    const outcome = String(body.outcome);
    const failed = outcome === "failure";
    const pending = outcome === "pending";
    return json({
      source: "demo", environment: "demo", simulated: true, demoLabel: "DEMO",
      payment: payment({
        id: "demopay_test_3001", optionKey: key, optionLabel: option.label, optionKind: option.kind,
        flowKey: option.flowKey, adapterType: option.binding.adapter, adapterLabel: option.demoProfile!.adapterLabel,
        status: failed ? "FAILED" : pending ? "PENDING" : "SUCCEEDED",
        statusLabel: failed ? "Failed (DEMO)" : pending ? "Pending (DEMO)" : "Succeeded (DEMO)",
        failureReason: failed ? "Simulated payment declined — DEMO failure path; no real payment was attempted." : null,
        events: pending
          ? [{ at: "2026-12-18T10:00:00.000Z", status: "PENDING", note: "Simulated payment pending — DEMO; resolve it in the demo simulator to complete the flow." }]
          : [
            { at: "2026-12-18T10:00:00.000Z", status: "PENDING", note: "Simulated checkout started — DEMO; no real provider request was sent." },
            { at: "2026-12-18T10:00:00.000Z", status: failed ? "FAILED" : "SUCCEEDED", note: failed ? "Simulated payment declined — DEMO failure path; no real payment was attempted." : "Simulated approval — DEMO; no real payment was captured." },
          ],
      }),
    }, 201);
  };
  resolveResponder = (id, body) => json({
    source: "demo", environment: "demo", simulated: true, demoLabel: "DEMO",
    payment: payment({
      id, optionKey: "provider_hosted:razorpay", optionLabel: "Razorpay", optionKind: "provider_hosted",
      flowKey: "provider_hosted:razorpay:hosted_checkout", adapterType: "provider_hosted",
      adapterLabel: "DEMO simulated Razorpay hosted-checkout adapter",
      status: body.outcome === "success" ? "SUCCEEDED" : "FAILED",
      statusLabel: body.outcome === "success" ? "Succeeded (DEMO)" : "Failed (DEMO)",
      failureReason: body.outcome === "failure" ? "Simulated payment declined — DEMO failure path; no real payment was attempted." : null,
      events: [
        { at: "2026-12-18T09:31:00.000Z", status: "PENDING", note: "Simulated checkout awaiting customer completion — DEMO." },
        { at: "2026-12-18T10:05:00.000Z", status: body.outcome === "success" ? "SUCCEEDED" : "FAILED", note: body.outcome === "success" ? "Resolved to succeeded in the demo simulator — DEMO; no real payment was captured." : "Simulated payment declined — DEMO failure path; no real payment was attempted." },
      ],
    }),
  });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
    calls.push({ url, method, body });
    if (url === "/api/checkout-studio/demo/payments" && method === "GET") {
      return json({ source: "demo", environment: "demo", simulated: true, label: "DEMO simulated payments", payments: historyPayments });
    }
    if (url === "/api/checkout-studio/demo/payments/simulate" && method === "POST") return simulateResponder(body ?? {});
    if (url.startsWith("/api/checkout-studio/demo/payments/") && url.endsWith("/resolve") && method === "POST") {
      const id = decodeURIComponent(url.split("/").slice(-2, -1)[0]!);
      return resolveResponder(id, body ?? {});
    }
    return json({ error: "unexpected_url" }, 500);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("DemoCheckoutSimulator", () => {
  it("renders independent DEMO customer option selection, simulated outcome control and DEMO-labelled history", async () => {
    render(<DemoCheckoutSimulator options={OPTIONS} source="demo" />);
    expect(screen.getByRole("heading", { name: "Demo checkout simulator" })).toBeInTheDocument();
    expect(screen.getAllByText("DEMO", { exact: true }).length).toBeGreaterThanOrEqual(1);
    for (const label of ["UPI", "Razorpay", "PayPal"]) {
      expect(screen.getByRole("radio", { name: `Choose simulated option ${label}` })).toBeInTheDocument();
    }
    expect(screen.getByLabelText(/Simulated outcome \(DEMO\)/)).toHaveValue("auto");
    expect(screen.getByRole("button", { name: "Simulate DEMO payment" })).toBeInTheDocument();
    expect(await screen.findByText("Razorpay")).toBeInTheDocument();
    expect(screen.getAllByText("Pending (DEMO)").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("DEMO simulated Razorpay hosted-checkout adapter").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/All rows are simulated DEMO payments stored only in this demo session/)).toBeInTheDocument();
    // Only the demo-payments history endpoint is called for loading.
    expect(calls.filter((c) => c.method === "GET").map((c) => c.url)).toEqual(["/api/checkout-studio/demo/payments"]);
  });

  it("simulates a failure for the provider-hosted Razorpay option and prepends it to demo history", async () => {
    render(<DemoCheckoutSimulator options={OPTIONS} source="demo" />);
    await screen.findByText("Pending (DEMO)");
    await userEvent.click(screen.getByRole("radio", { name: "Choose simulated option Razorpay" }));
    await userEvent.selectOptions(screen.getByLabelText(/Simulated outcome \(DEMO\)/), "failure");
    expect(screen.getByText(/Execution path:/).textContent).toContain("DEMO simulated Razorpay hosted-checkout adapter");
    await userEvent.click(screen.getByRole("button", { name: "Simulate DEMO payment" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("/api/checkout-studio/demo/payments/simulate");
    expect(post.body).toMatchObject({ option_key: "provider_hosted:razorpay", outcome: "failure" });
    expect(typeof post.body!.idempotency_key).toBe("string");
    expect(String(post.body!.idempotency_key).length).toBeGreaterThan(8);

    const result = await screen.findByLabelText("Latest simulated payment result");
    expect(result).toHaveTextContent("Failed (DEMO)");
    expect(result).toHaveTextContent(/DEMO failure path/);
    expect(result).toHaveTextContent("DEMO simulated Razorpay hosted-checkout adapter");
    const rows = document.querySelectorAll(".studio-sim-table tbody tr");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Failed (DEMO)");
    expect(rows[0]!.textContent).toContain("Razorpay");
    expect(rows[0]!.textContent).toContain("DEMO · simulated");
  });

  it("simulates a pending flow and resolves it to success through the DEMO resolve endpoint", async () => {
    render(<DemoCheckoutSimulator options={OPTIONS} source="demo" />);
    await screen.findByText("Pending (DEMO)");
    await userEvent.click(screen.getByRole("radio", { name: "Choose simulated option PayPal" }));
    await userEvent.selectOptions(screen.getByLabelText(/Simulated outcome \(DEMO\)/), "pending");
    await userEvent.click(screen.getByRole("button", { name: "Simulate DEMO payment" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ option_key: "provider_hosted:paypal", outcome: "pending" });
    expect((await screen.findByLabelText("Latest simulated payment result")).textContent).toContain("Pending (DEMO)");

    const rows = document.querySelectorAll(".studio-sim-table tbody tr");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Pending (DEMO)");
    const resolveSuccess = rows[0]!.querySelector('button[type="button"]') as HTMLButtonElement;
    expect(resolveSuccess.textContent).toMatch(/Simulate success/);
    await userEvent.click(resolveSuccess);
    await waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(2));
    const secondPost = calls.filter((c) => c.method === "POST")[1]!;
    expect(secondPost.url).toBe("/api/checkout-studio/demo/payments/demopay_test_3001/resolve");
    expect(secondPost.body).toEqual({ outcome: "success" });
    await waitFor(() => expect(screen.getAllByText("Succeeded (DEMO)").length).toBeGreaterThanOrEqual(1));
    expect(document.querySelectorAll(".studio-sim-table tbody tr")[0]!.textContent).toContain("Succeeded (DEMO)");

    // No real payment/engine endpoints were called by the simulator.
    expect(calls.every((c) => c.url.startsWith("/api/checkout-studio/demo/payments"))).toBe(true);
  });

  it("shows an empty state and an honest retryable error for demo history", async () => {
    historyPayments = [];
    const { unmount } = render(<DemoCheckoutSimulator options={OPTIONS} source="demo" />);
    expect(await screen.findByText(/No simulated demo payments yet/)).toBeInTheDocument();
    unmount();

    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/checkout-studio/demo/payments" && (init?.method ?? "GET") === "GET") {
        if (fail) { fail = false; return json({ error: "unavailable", message: "Demo simulator storage is unavailable." }, 503); }
        return json({ source: "demo", payments: [] });
      }
      return json({});
    }));
    render(<DemoCheckoutSimulator options={OPTIONS} source="demo" />);
    expect(await screen.findByText("Demo simulator storage is unavailable.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/No simulated demo payments yet/)).toBeInTheDocument();
  });

  it("does not render the simulator for live source", () => {
    const { container } = render(<DemoCheckoutSimulator options={OPTIONS} source="live" />);
    expect(container).toBeEmptyDOMElement();
  });
});
