import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { WorkspaceSwitcher } from "../src/screens/WorkspaceSwitcher.js";

/**
 * The workspace switcher.
 *
 * It offers exactly what the server returned, marks the current one, and switching posts a merchant id
 * and nothing else — membership is the platform's decision, not the browser's.
 */

let switches: Array<Record<string, unknown>> = [];
let listBody: Record<string, unknown> = {
  data: [
    { merchantId: "tnt_a", name: "Acme Retail", role: "admin", active: true },
    { merchantId: "tnt_b", name: "Acme Online", role: "operator", active: true },
  ],
  current: "tnt_a",
  note: "Sandbox workspaces.",
};

beforeEach(() => {
  switches = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("/api/workspaces/switch") && init?.method === "POST") {
      switches.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return json({ tenantId: "tnt_b" });
    }
    if (url.includes("/api/workspaces")) return json(listBody);
    return json({});
  }));
  // A reload is the honest response to switching; jsdom has no navigation, so stub it.
  Object.defineProperty(window, "location", { value: { ...window.location, reload: vi.fn() }, writable: true });
});
afterEach(() => vi.unstubAllGlobals());

describe("workspace switcher", () => {
  it("shows the current workspace and how many there are", async () => {
    render(<MemoryRouter><WorkspaceSwitcher /></MemoryRouter>);
    const trigger = await screen.findByRole("button", { name: /switch workspace/i });
    expect(trigger).toHaveTextContent("Acme Retail");
    expect(trigger).toHaveTextContent("2 workspaces");
  });

  it("marks the current workspace and posts the other one's id", async () => {
    render(<MemoryRouter><WorkspaceSwitcher /></MemoryRouter>);
    await userEvent.click(await screen.findByRole("button", { name: /switch workspace/i }));
    const current = screen.getByRole("menuitemradio", { name: /acme retail/i });
    expect(current).toHaveAttribute("aria-checked", "true");

    await userEvent.click(screen.getByRole("menuitemradio", { name: /acme online/i }));
    await waitFor(() => expect(switches).toHaveLength(1));
    expect(switches[0]).toEqual({ merchantId: "tnt_b" });
  });

  it("offers a way to create one, next to the list", async () => {
    render(<MemoryRouter><WorkspaceSwitcher /></MemoryRouter>);
    await userEvent.click(await screen.findByRole("button", { name: /switch workspace/i }));
    expect(screen.getByRole("button", { name: /create a workspace/i })).toBeInTheDocument();
  });

  it("says the sandbox list is sandbox data", async () => {
    render(<MemoryRouter><WorkspaceSwitcher /></MemoryRouter>);
    await userEvent.click(await screen.findByRole("button", { name: /switch workspace/i }));
    expect(screen.getByText(/sandbox workspaces/i)).toBeInTheDocument();
  });
});
