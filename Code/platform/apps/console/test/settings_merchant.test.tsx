import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render as rtlRender, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { MerchantIdentity } from "../src/screens/MerchantSettings.js";

/**
 * The merchant profile screen.
 *
 * Two claims are worth testing: the name is the only editable thing and saving it goes through the
 * server, and everything the platform does not store is stated as such rather than drawn as an
 * empty field (an empty billing address reads as "ours is blank", not "this product does not hold it").
 */

// PageHead reads the route for its heading, so the screen needs a router.
const render = (ui: React.ReactElement) => rtlRender(<MemoryRouter initialEntries={["/settings/merchant"]}>{ui}</MemoryRouter>);

const demo = {
  source: "demo" as const,
  merchant: { id: "tnt_demo", name: "Nelabs Demo Store", status: "active", createdAt: "2026-11-04T09:00:00.000Z" },
  note: "Sandbox merchant.",
};

const patches: Array<{ url: string; body: unknown }> = [];

beforeEach(() => {
  patches.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if ((init?.method ?? "GET") === "PATCH") {
      patches.push({ url, body: JSON.parse(String(init?.body)) });
      const b = JSON.parse(String(init?.body)) as { name: string };
      return new Response(JSON.stringify({ source: "demo", merchant: { ...demo.merchant, name: b.name } }),
        { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify(demo), { status: 200, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("merchant profile", () => {
  it("shows what the platform stores: the id as a fact, the name as the one editable field", async () => {
    render(<MerchantIdentity meta={null} />);
    // The id is not an input any more: a read-only field invites people to try to edit it.
    expect(await screen.findByText("tnt_demo")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Nelabs Demo Store")).toBeInTheDocument();
    expect(screen.getByText(/created/i)).toBeInTheDocument();
  });

  it("saves the display name through the server, then says so", async () => {
    render(<MerchantIdentity meta={{ source: "demo", note: "" } as never} />);
    const input = await screen.findByLabelText(/display name/i);
    await userEvent.clear(input);
    await userEvent.type(input, "Patel Traders");
    await userEvent.click(screen.getByRole("button", { name: /save name/i }));

    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]!.body).toEqual({ name: "Patel Traders" });
    expect(await screen.findByText(/name saved for this sandbox session/i)).toBeInTheDocument();
  });

  it("refuses a name that is too short, without calling the server", async () => {
    render(<MerchantIdentity meta={null} />);
    const input = await screen.findByLabelText(/display name/i);
    await userEvent.clear(input);
    await userEvent.type(input, "A");
    await userEvent.click(screen.getByRole("button", { name: /save name/i }));
    expect(await screen.findByText(/at least two characters/i)).toBeInTheDocument();
    expect(patches).toHaveLength(0);
  });

  it("offers no field it cannot store, and no card listing the absences either", async () => {
    render(<MerchantIdentity meta={null} />);
    await screen.findByText("tnt_demo");
    // The page draws only what exists: an identity block and one editable name.
    expect(screen.getByLabelText(/display name/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/billing address/i)).toBeNull();
    expect(screen.queryByText(/legal entity name/i)).toBeNull();
    expect(screen.queryByRole("heading", { name: /not configurable here/i })).toBeNull();
  });

  it("says the account is a sandbox one when the source is demo", async () => {
    render(<MerchantIdentity meta={{ source: "demo", note: "Sandbox data." } as never} />);
    await screen.findByText("tnt_demo");
    expect(screen.getByText(/sandbox — simulated/i)).toBeInTheDocument();
  });
});
