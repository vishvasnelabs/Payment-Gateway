import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { UpiRoutingPolicyPanel } from "../src/components/UpiRoutingPolicyPanel.js";
import { previewDemoUpiRouting } from "../server/upi_routing_shadow_demo.js";
import type { DemoUpiRoutingPolicy } from "../server/upi_routing_policy_demo.js";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

function response(overrides: Record<string, unknown> = {}) {
  return {
    source: "demo",
    shadow: true,
    configured: false,
    version: 0,
    updated_by: null,
    updated_at: null,
    policy: {
      mode: "auto_balanced",
      priority: [],
      minimum_sample: 30,
      allow_degraded: false,
    },
    route_options: [
      { key: "upi_vpa:vpa_demo_1", label: "Own UPI ID · Store collections (nelabs.collect@okhdfcbank)", kind: "upi_vpa" },
      { key: "upi_vpa:vpa_demo_2", label: "Own UPI ID · Online checkout (nelabs.online@okicici)", kind: "upi_vpa" },
      { key: "provider:razorpay", label: "Razorpay UPI Collect (DEMO route)", kind: "provider", simulated: true },
      { key: "provider:iatapay", label: "IATA Pay UPI Collect (DEMO route)", kind: "provider", simulated: true },
    ],
    ...overrides,
  };
}

let fetchMock: ReturnType<typeof vi.fn>;
let savedBodies: Array<Record<string, unknown>>;

beforeEach(() => {
  savedBodies = [];
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/api/upi-routing-policy") && (init?.method ?? "GET") === "GET") return json(response());
    if (url.endsWith("/api/upi-routing-policy/preview") && init?.method === "POST") {
      const body = JSON.parse(String(init.body ?? "{}")) as { amountMinor?: number; policy: DemoUpiRoutingPolicy };
      const preview = previewDemoUpiRouting(body.policy, body.amountMinor ?? 149900);
      return json({
        source: "demo", ...preview,
        policy: { ...body.policy, minimum_sample: body.policy.minimumSample, allow_degraded: body.policy.allowDegraded },
        route_options: response().route_options,
      });
    }
    if (url.endsWith("/api/upi-routing-policy") && init?.method === "PUT") {
      const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
      savedBodies.push(body);
      return json(response({
        configured: true, version: 1, updated_by: "demo-merchant", updated_at: "2026-12-22T10:00:00.000Z",
        policy: {
          mode: body.mode, priority: body.priority, minimum_sample: body.minimumSample,
          allow_degraded: body.allowDegraded, ...(body.manualRouteKey ? { manual_route_key: body.manualRouteKey } : {}),
        },
      }));
    }
    return json({ error: "not_found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Checkout Studio UPI routing policy panel", () => {
  it("shows loading, then the saved/default policy and a clear shadow-only warning", async () => {
    render(<UpiRoutingPolicyPanel />);
    expect(screen.getByText("Loading UPI routing policy…")).toBeInTheDocument();
    expect(await screen.findByText(/Using default policy/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "UPI routing policy" })).toBeInTheDocument();
    expect(screen.getByText("Demo policy only")).toBeInTheDocument();
    expect(document.querySelector(".upi-routing-policy")?.textContent).toContain("does not change live payment routing");
    expect(screen.getByLabelText(/Routing mode/)).toHaveValue("auto_balanced");
    expect(screen.getByLabelText(/Minimum verified decided payments/)).toHaveValue(30);
    expect(screen.getByText(/Approved default: Auto Balanced/)).toBeInTheDocument();
  });

  it("edits merchant priority order and saves the shadow policy payload", async () => {
    const user = userEvent.setup();
    render(<UpiRoutingPolicyPanel />);
    await screen.findByText(/Using default policy/);

    await user.selectOptions(screen.getByLabelText(/Routing mode/), "priority");
    const save = screen.getByRole("button", { name: "Save policy" });
    expect(save).toBeDisabled();
    expect(screen.getByText("Add at least one route to the merchant priority order.")).toBeInTheDocument();

    const add = screen.getByLabelText(/Add route to priority/);
    const options = Array.from(add.querySelectorAll("option")).map((o) => o.value);
    expect(options).toContain("provider:razorpay");
    await user.selectOptions(add, "provider:razorpay");
    expect(save).toBeEnabled();
    expect(screen.getByLabelText("Merchant priority order").textContent).toContain("Razorpay UPI Collect");

    await user.selectOptions(screen.getByLabelText(/Add route to priority/), "upi_vpa:vpa_demo_1");
    expect(screen.getByLabelText("Merchant priority order").textContent).toContain("Store collections");

    // Move direct UPI above Razorpay, then save.
    const up = screen.getByRole("button", { name: /Move Own UPI ID.*up/ });
    await user.click(up);
    await user.click(save);
    await waitFor(() => expect(savedBodies).toHaveLength(1));
    expect(savedBodies[0]).toEqual({
      mode: "priority",
      priority: ["upi_vpa:vpa_demo_1", "provider:razorpay"],
      minimumSample: 30,
      allowDegraded: false,
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Saved version 1 — demo policy only; live routing is unchanged.");
    expect(screen.getAllByText(/live routing is unchanged/).length).toBeGreaterThan(0);
  });

  it("supports manual selection only with a route chosen", async () => {
    const user = userEvent.setup();
    render(<UpiRoutingPolicyPanel />);
    await screen.findByText(/Using default policy/);
    await user.selectOptions(screen.getByLabelText(/Routing mode/), "manual");
    expect(screen.getByRole("button", { name: "Save policy" })).toBeDisabled();
    expect(screen.getByText("Select a route for manual selection.")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/Manual route/), "provider:razorpay");
    await user.click(screen.getByRole("button", { name: "Save policy" }));
    await waitFor(() => expect(savedBodies[0]).toMatchObject({
      mode: "manual", manualRouteKey: "provider:razorpay",
    }));
  });

  it("runs a DEMO shadow preview through the routing core and labels it with no live effect", async () => {
    const user = userEvent.setup();
    render(<UpiRoutingPolicyPanel />);
    await screen.findByText(/Using default policy/);
    const previewButton = screen.getByRole("button", { name: "Preview shadow decision (DEMO)" });
    await user.click(previewButton);
    const region = await screen.findByRole("region", { name: "Shadow routing preview" });
    expect(region.textContent).toContain("DEMO simulated · no live effect");
    expect(region.textContent).toContain("Chosen route:");
    expect(region.textContent).toContain("IATA Pay UPI Collect");
    expect(region.textContent).toContain("₹1,474.51");
    expect(region.textContent).toContain("96.0%");
    expect(region.textContent).toContain("insufficient history");
    expect(region.textContent).toContain("DEMO simulated preview");
    expect(region.textContent).not.toContain("Live provider data");
  });

  it("shows a real-data live preview with route labels and notes, preview only", async () => {
    const user = userEvent.setup();
    const livePolicy = {
      source: "live", shadow: true, configured: true, version: 2,
      updated_by: "owner@nelabs.test", updated_at: "2026-12-22T10:00:00.000Z",
      policy: { mode: "auto_balanced", priority: [], minimum_sample: 30, allow_degraded: false },
      route_options: [],
    };
    const liveDecision = previewDemoUpiRouting({
      mode: "auto_balanced", priority: [], minimumSample: 30, allowDegraded: false,
    }).decision;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/upi-routing-policy") && (init?.method ?? "GET") === "GET") return json(livePolicy);
      if (url.endsWith("/api/upi-routing-policy/preview") && init?.method === "POST") {
        return json({
          source: "live", simulated: false, shadow: true, applied_live: false,
          label: "Real workspace shadow preview — actual platform permissions, declared fees and verified outcomes; evaluates the saved policy; preview only, no payment created.",
          amountMinor: 149900, decision: liveDecision,
          route_labels: { "upi_vpa:vpa_demo_1": "Own UPI ID · Store collections", "provider:iatapay": "iatapay · UPI Collect" },
          notes: ["Direct UPI verified outcomes require reconciled bank-statement evidence; no verified direct outcomes are recorded yet."],
          decision_id: "sdc_live_1",
        });
      }
      return json({ error: "not_found" }, 404);
    });
    render(<UpiRoutingPolicyPanel />);
    expect(await screen.findByText(/Saved version 2/)).toBeInTheDocument();
    expect(screen.getByText(/Live preview evaluates the saved policy/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Preview shadow decision (LIVE · saved policy)" }));
    const region = await screen.findByRole("region", { name: "Shadow routing preview" });
    expect(region.textContent).toContain("REAL data · preview only");
    expect(region.textContent).toContain("iatapay · UPI Collect");
    expect(region.textContent).toContain("reconciled bank-statement evidence");
    expect(region.textContent).toContain("applied_live = false");
    expect(region.textContent).not.toContain("DEMO simulated preview");
  });

  it("shows an error with retry instead of fake default data when loading fails", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "routing_policy_unavailable", message: "platform unavailable" }, 502));
    render(<UpiRoutingPolicyPanel />);
    expect(await screen.findByText(/could not be loaded: platform unavailable/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Routing mode")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save policy" })).toBeNull();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});
