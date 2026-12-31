import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { Merchants } from "../src/screens/Merchants.js";

/**
 * The operator's merchant list.
 *
 * Two things must hold: it says when merchant records are unreadable instead of showing an empty list,
 * and the actions send the platform's own words (status/archive), not a UI invention.
 */

const rows = [
  { id: "tnt_a", name: "Acme Retail", status: "active", createdAt: "2026-11-04T08:00:00.000Z", archivedAt: null, activeKeys: 2, payments: 120 },
  { id: "tnt_b", name: "Retired LLP", status: "closed", createdAt: "2026-09-01T08:00:00.000Z", archivedAt: "2026-11-30T17:05:00.000Z", activeKeys: 0, payments: 9 },
];
let patches: Array<{ url: string; body: Record<string, unknown> }> = [];
let creates: Array<Record<string, unknown>> = [];
let listBody: Record<string, unknown> = { source: "demo", data: rows };

beforeEach(() => {
  patches = [];
  creates = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("/api/merchants") && init?.method === "PATCH") {
      patches.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      return json({ ok: true });
    }
    if (url.includes("/api/merchants") && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      creates.push(body);
      // The server only creates an owner when one was named; the mock must not be more generous.
      return json({ source: "demo", id: "tnt_new", name: "New Shop", simulated: true,
        owner: body.ownerEmail ? { email: String(body.ownerEmail), role: "owner", simulated: true } : null });
    }
    if (url.includes("/api/merchants")) return json(listBody);
    return json({});
  }));
});
afterEach(() => vi.unstubAllGlobals());

const mount = () => render(<MemoryRouter><Merchants meta={null} /></MemoryRouter>);

describe("merchants", () => {
  it("lists accounts with their state, and hides actions on an archived one", async () => {
    mount();
    const acme = (await screen.findByText("Acme Retail")).closest("tr")!;
    expect(within(acme).getByRole("button", { name: /suspend/i })).toBeInTheDocument();
    const retired = screen.getByText("Retired LLP").closest("tr")!;
    expect(within(retired).getByText(/archived/i)).toBeInTheDocument();
    expect(within(retired).queryByRole("button")).toBeNull();
  });

  it("suspends with the platform's status value", async () => {
    mount();
    const acme = (await screen.findByText("Acme Retail")).closest("tr")!;
    await userEvent.click(within(acme).getByRole("button", { name: /suspend/i }));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]!.body).toEqual({ status: "suspended" });
  });

  it("says merchant records are unreadable rather than showing an empty table", async () => {
    listBody = { source: "live", data: [], unavailable: true, reason: "This console has no operator key configured." };
    mount();
    expect(await screen.findByText(/merchant records are not readable here/i)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("creates with the owner's address, and says who can sign in", async () => {
    mount();
    await userEvent.type(await screen.findByLabelText(/business name/i), "New Shop");
    await userEvent.type(screen.getByLabelText(/first owner/i), "owner@new.example");
    const submit = screen.getByRole("button", { name: /create merchant/i });
    expect(submit).toBeDisabled(); // an owner with no first password could never sign in
    await userEvent.type(screen.getByLabelText(/first password/i), "new-shop-pass-2027");
    await userEvent.click(submit);

    await waitFor(() => expect(creates).toHaveLength(1));
    expect(creates[0]).toEqual({ name: "New Shop", ownerEmail: "owner@new.example", ownerPassword: "new-shop-pass-2027" });
    expect(await screen.findByText(/New Shop is ready/i)).toBeInTheDocument();
    expect(screen.getByText(/owner@new\.example/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /open this workspace/i })).toBeInTheDocument();
  });

  it("says nothing about an owner when none was given", async () => {
    mount();
    await userEvent.type(await screen.findByLabelText(/business name/i), "New Shop");
    await userEvent.click(screen.getByRole("button", { name: /create merchant/i }));
    await waitFor(() => expect(creates).toHaveLength(1));
    expect(creates[0]).toEqual({ name: "New Shop" });
    expect(await screen.findByText(/New Shop is ready/i)).toBeInTheDocument();
    // No owner was named, so there is no "Owner … can sign in now" line.
    expect(screen.queryByText(/^Owner /)).toBeNull();
  });
});
