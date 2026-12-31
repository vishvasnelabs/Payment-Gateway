import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "../src/auth.js";
import { SettingsOverview } from "../src/screens/SettingsOverview.js";

const meta = { source: "demo" as const, tenant: "demo", providers: [], rows: 0, generatedAt: "", note: "", acceptingPayments: false };

let wiremockCalls = 0;
let running = false;
let controls: string[] = [];

function installFetch(role: "owner" | "operator") {
  wiremockCalls = 0;
  controls = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("/api/auth/me")) {
      return json({ authenticated: true, email: `${role}@nelabs.example`, name: "Nelabs User",
        role, tenant: "tnt_demo", actions: [], source: "demo" });
    }
    if (url.includes("/api/owner/testing/wiremock/start") && init?.method === "POST") {
      controls.push("start");
      running = true;
      return json({ ok: true, action: "start", source: "demo", label: "TEST ONLY", provider: "wiremock",
        simulated: true, environment: "test", url: "http://127.0.0.1:8099", reachable: true, status: "running",
        command: "bash services/payments/test-support/wiremock/run_wiremock.sh start",
        note: "Simulated test provider for automated routing tests only.", livePaymentsAffected: false });
    }
    if (url.includes("/api/owner/testing/wiremock/stop") && init?.method === "POST") {
      controls.push("stop");
      running = false;
      return json({ ok: true, action: "stop", source: "demo", label: "TEST ONLY", provider: "wiremock",
        simulated: true, environment: "test", url: "http://127.0.0.1:8099", reachable: false, status: "stopped",
        command: "bash services/payments/test-support/wiremock/run_wiremock.sh start",
        note: "Simulated test provider for automated routing tests only.", livePaymentsAffected: false });
    }
    if (url.includes("/api/owner/testing/wiremock")) {
      wiremockCalls += 1;
      return json({
        source: "demo", label: "TEST ONLY", provider: "wiremock", simulated: true, environment: "test",
        url: "http://127.0.0.1:8099", reachable: running, status: running ? "running" : "stopped",
        command: "bash services/payments/test-support/wiremock/run_wiremock.sh start",
        note: "Simulated test provider for automated routing tests only.",
        livePaymentsAffected: false,
      });
    }
    if (url.includes("/api/settings/merchant")) return json({ merchant: { id: "tnt_demo", name: "Nelabs", status: "active" } });
    return json({});
  }));
}

beforeEach(() => { running = false; vi.restoreAllMocks(); });
afterEach(() => vi.unstubAllGlobals());

describe("owner-only WireMock testing card", () => {
  it("owner can start and stop WireMock from the card", async () => {
    installFetch("owner");
    render(<AuthProvider><MemoryRouter><SettingsOverview meta={meta} /></MemoryRouter></AuthProvider>);
    expect(await screen.findByRole("heading", { name: "Developer / Testing" })).toBeInTheDocument();
    expect(screen.getByText("TEST ONLY")).toBeInTheDocument();
    expect(await screen.findByText("Stopped")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Start WireMock" }));
    expect(await screen.findByText("Running")).toBeInTheDocument();
    expect(screen.getByText("http://127.0.0.1:8099")).toBeInTheDocument();
    expect(screen.getByText(/run_wiremock\.sh start/)).toBeInTheDocument();
    expect(controls).toEqual(["start"]);

    await userEvent.click(screen.getByRole("button", { name: "Stop WireMock" }));
    expect(await screen.findByText("Stopped")).toBeInTheDocument();
    expect(controls).toEqual(["start", "stop"]);
    expect(screen.getByRole("button", { name: "Start WireMock" })).toBeInTheDocument();
  });

  it("operator does not see the card and the owner endpoint is not called", async () => {
    installFetch("operator");
    render(<AuthProvider><MemoryRouter><SettingsOverview meta={meta} /></MemoryRouter></AuthProvider>);
    expect(await screen.findByRole("heading", { name: /this workspace/i })).toBeInTheDocument();
    await waitFor(() => expect(wiremockCalls).toBe(0));
    expect(screen.queryByRole("heading", { name: "Developer / Testing" })).not.toBeInTheDocument();
    expect(screen.queryByText(/WireMock/)).not.toBeInTheDocument();
    expect(controls).toEqual([]);
  });
});
