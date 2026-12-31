import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { Keys } from "../src/screens/Keys.js";

const meta = { source: "demo" as const, tenant: "tnt_demo", providers: [], rows: 0, generatedAt: "", note: "Demo data." };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let posted: Array<Record<string, unknown>> = [];

beforeEach(() => {
  posted = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/api/keys") && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      posted.push(body);
      return json({ key: { id: "k_new", label: body.label, role: body.role, key: "nlbs_demo_secret_once" } }, 201);
    }
    if (url.includes("/api/keys")) {
      return json({ keys: [
        { id: "k1", label: "Website checkout server", role: "operator", prefix: "nlbs_1234", createdAt: "2026-12-01T00:00:00Z", lastUsedAt: null },
      ] });
    }
    throw new Error(`no stub for ${url}`);
  }));
});
afterEach(() => vi.unstubAllGlobals());

function renderAt(el: React.ReactElement) {
  return render(<MemoryRouter>{el}</MemoryRouter>);
}

describe("developer redesign", () => {
  it("shows only three Developer tabs and creates one meaningful Website checkout key", async () => {
    renderAt(<Keys meta={meta} />);
    await screen.findByText("Website checkout server");

    // Exactly three developer pages: How to integrate, API key, Webhook.
    expect(screen.getByRole("link", { name: "How to integrate" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "API key" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Webhook" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "API documentation" })).toBeNull();
    expect(screen.getByText("Website checkout")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Create API key" }));
    const dialog = await screen.findByRole("dialog", { name: "Create API key" });
    expect(dialog).toHaveTextContent("Website checkout");
    // One fixed purpose — no confusing role picker.
    expect(screen.queryByRole("radio")).toBeNull();
    expect(dialog).toHaveTextContent("Create payments");
    expect(dialog).toHaveTextContent("Cannot change routing, providers, keys or team.");

    await userEvent.type(screen.getByLabelText("Key name"), "Store checkout");
    await userEvent.click(screen.getByRole("button", { name: "Create key" }));

    expect(await screen.findByText("nlbs_demo_secret_once")).toBeInTheDocument();
    expect(screen.getAllByText(/Copy this key now/i).length).toBeGreaterThan(0);
    expect(posted).toEqual([{ label: "Store checkout", role: "operator" }]);
  });
});
