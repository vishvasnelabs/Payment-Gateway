import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { SettingsOverview } from "../src/screens/SettingsOverview.js";
import { MerchantIdentity } from "../src/screens/MerchantSettings.js";
import { SecuritySettings } from "../src/screens/SecuritySettings.js";

/**
 * Settings as a section.
 *
 * The old arrangement had two pages writing the same merchant name under two labels. These tests hold
 * the new shape: one index that says which area is which, one editor for the name, and a security page
 * that summarises people instead of duplicating the Team table.
 */

let patches: Array<Record<string, unknown>> = [];
let domains: string[] = [];
let domainPuts: string[][] = [];
let ended: string[] = [];

beforeEach(() => {
  patches = [];
  domains = [];
  domainPuts = [];
  ended = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("/api/settings/merchant") && init?.method === "PATCH") {
      patches.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return json({ merchant: { id: "tnt_demo", name: "Nelabs Retail", status: "active" } });
    }
    if (url.includes("/api/settings/merchant")) return json({ merchant: { id: "tnt_demo", name: "Nelabs", status: "active", createdAt: "2026-11-04T08:00:00.000Z" } });
    if (url.includes("/api/settings/redirect-domains") && init?.method === "PUT") {
      const body = JSON.parse(String(init.body)) as { domains?: string[] };
      domainPuts.push(body.domains ?? []);
      domains = body.domains ?? [];
      return json({ source: "demo", data: domains });
    }
    if (url.includes("/api/settings/redirect-domains")) return json({ source: "demo", data: domains });
    if (url.includes("/api/me/mfa")) return json({ source: "demo", available: false, enabled: false, pending: false,
      recoveryCodesRemaining: 0, reason: "Sandbox accounts use the fixed demo sign-in; two-factor authentication applies to live accounts." });
    if (url.includes("/api/webhooks")) return json({
      endpoints: [{ id: "whe_1", url: "https://merchant.example/hook", active: true }],
      deliveries: [{ status: "failed" }, { status: "delivered" }],
    });
    if (url.includes("/api/team")) return json({ members: [
      { id: "u1", email: "owner@nelabs.example", role: "owner", status: "active" },
      { id: "u2", email: "ops@nelabs.example", role: "operator", status: "active" },
    ] });
    if (url.includes("/api/keys")) return json({ data: [{ id: "k1" }, { id: "k2" }] });
    if (url.includes("/api/security/events")) return json({ data: [
      { at: "2026-12-14T09:00:00.000Z", action: "session.started", actor: "owner@nelabs.example", target: "tnt_demo" },
      { at: "2026-12-14T09:30:00.000Z", action: "payment.manual_review", actor: "ops@nelabs.example", target: "pay_1" },
    ] });
    if (url.includes("/api/security/sessions/") && init?.method === "DELETE") {
      ended.push(url);
      return json({ ok: true });
    }
    if (url.includes("/api/security/sessions")) return json({ source: "demo", data: [
      { id: "cs_now", issuedAt: "2026-12-14T08:00:00.000Z", lastSeenAt: "2026-12-14T09:00:00.000Z",
        expiresAt: "2026-12-14T20:00:00.000Z", current: true },
      { id: "cs_other", issuedAt: "2026-12-12T08:00:00.000Z", lastSeenAt: "2026-12-13T07:00:00.000Z",
        expiresAt: "2026-12-13T20:00:00.000Z", current: false },
    ] });
    return json({});
  }));
});
afterEach(() => vi.unstubAllGlobals());

const meta = { source: "demo" as const, tenant: "demo", providers: [], rows: 0, generatedAt: "", note: "", acceptingPayments: false };

describe("settings overview", () => {
  it("answers which workspace, who can reach it, and what changed", async () => {
    render(<MemoryRouter><SettingsOverview meta={meta} /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: /this workspace/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Access" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /recently changed/i })).toBeInTheDocument();
    // The mode is stated here, not only in a global banner.
    expect(screen.getByText(/sandbox — simulated/i)).toBeInTheDocument();
  });

  it("shows the trail's own rows rather than a made-up summary", async () => {
    render(<MemoryRouter><SettingsOverview meta={meta} /></MemoryRouter>);
    expect(await screen.findByText("Signed in")).toBeInTheDocument();
    expect(screen.getByText("Recorded a manual review")).toBeInTheDocument();
  });

  it("names the merchant and its id as facts, not as links", async () => {
    render(<MemoryRouter><SettingsOverview meta={meta} /></MemoryRouter>);
    expect(await screen.findByText("Nelabs")).toBeInTheDocument();
    expect(screen.getByText("tnt_demo")).toBeInTheDocument();
  });
});

describe("settings overview as a hub", () => {
  it("summarises environment, payments, people and keys with working navigation", async () => {
    render(<MemoryRouter><SettingsOverview meta={meta} /></MemoryRouter>);
    const overview = await screen.findByRole("region", { name: "Workspace overview" });
    expect(overview).toHaveTextContent("Environment");
    expect(overview).toHaveTextContent("Sandbox");
    expect(overview).toHaveTextContent("Payments");
    expect(overview).toHaveTextContent("Simulated");
    expect(overview).toHaveTextContent("Demo data only — no real money moves");
    expect(overview).toHaveTextContent("People with access");
    expect(overview).toHaveTextContent("API keys");
    expect(overview.querySelector('a[href="/settings/merchants"]')).toBeTruthy();
    expect(overview.querySelector('a[href="/connectors/configuration"]')).toBeTruthy();
    expect(overview.querySelector('a[href="/team"]')).toBeTruthy();
    expect(overview.querySelector('a[href="/keys"]')).toBeTruthy();
  });

  it("shows the real team, webhook and return-domain state instead of empty menus", async () => {
    domains = ["shop.example.com", "pay.example.com"];
    render(<MemoryRouter><SettingsOverview meta={meta} /></MemoryRouter>);
    const team = await screen.findByRole("region", { name: "Team & roles" });
    expect(team).toHaveTextContent("People who can sign in");
    expect(team).toHaveTextContent("2 active people · 1 owner · 1 operator");
    expect(screen.getByRole("region", { name: "Workspace overview" })).toHaveTextContent("2");
    expect(team).toHaveTextContent("owner@nelabs.example");
    expect(team).toHaveTextContent("ops@nelabs.example");
    expect(team).toHaveTextContent("owner");
    expect(team).toHaveTextContent("operator");

    const integrations = screen.getByRole("region", { name: "Developer & integrations" });
    expect(integrations).toHaveTextContent("1 endpoint receiving events");
    expect(integrations).toHaveTextContent("1 failed delivery in recent deliveries");
    expect(integrations).toHaveTextContent("2 hosts allowlisted for return after hosted checkout: shop.example.com, pay.example.com");
    expect(integrations.querySelector('a[href="/settings/merchants#return-domains"]')).toBeTruthy();
    expect(integrations.querySelector('a[href="/webhooks"]')).toBeTruthy();
    expect(integrations.querySelector('a[href="/developers/guide"]')).toBeTruthy();
  });

  it("never turns a failed read into a zero", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/webhooks")) return new Response(JSON.stringify({ error: "webhooks_unavailable", message: "webhooks unavailable" }), { status: 502, headers: { "content-type": "application/json" } });
      if (url.includes("/api/settings/redirect-domains")) return new Response(JSON.stringify({ error: "domains_unavailable", message: "domains unavailable" }), { status: 502, headers: { "content-type": "application/json" } });
      if (url.includes("/api/settings/merchant")) return new Response(JSON.stringify({ source: "demo", merchant: { id: "tnt_demo", name: "Nelabs", status: "active", createdAt: "2026-11-04T08:00:00.000Z" } }), { status: 200, headers: { "content-type": "application/json" } });
      if (url.includes("/api/team")) return new Response(JSON.stringify({ members: [] }), { status: 200, headers: { "content-type": "application/json" } });
      if (url.includes("/api/keys")) return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "content-type": "application/json" } });
      if (url.includes("/api/security/sessions")) return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "content-type": "application/json" } });
      if (url.includes("/api/security/events")) return new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } });
    }));
    render(<MemoryRouter><SettingsOverview meta={meta} /></MemoryRouter>);
    const integrations = await screen.findByRole("region", { name: "Developer & integrations" });
    await waitFor(() => expect(integrations).toHaveTextContent("Webhook endpoints could not be read."));
    expect(integrations).toHaveTextContent("Return domains could not be read.");
    expect(integrations).not.toHaveTextContent("No webhook endpoints registered");
    expect(integrations).not.toHaveTextContent("No return domains configured");
  });
});

describe("merchant page", () => {
  it("edits the name in one place and says when it is saved", async () => {
    render(<MemoryRouter><MerchantIdentity meta={meta} /></MemoryRouter>);
    const input = await screen.findByLabelText(/display name/i);
    expect((input as HTMLInputElement).value).toBe("Nelabs");
    expect(screen.getByText(/^Saved\.$/)).toBeInTheDocument();
    await userEvent.clear(input);
    await userEvent.type(input, "Nelabs Retail");
    await userEvent.click(screen.getByRole("button", { name: /save name/i }));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toEqual({ name: "Nelabs Retail" });
    expect(await screen.findByText(/name saved for this sandbox session/i)).toBeInTheDocument();
  });

  it("draws only what it stores: no card of things it does not", async () => {
    render(<MemoryRouter><MerchantIdentity meta={meta} /></MemoryRouter>);
    expect(await screen.findByText("tnt_demo")).toBeInTheDocument();
    expect(screen.queryByText(/legal entity name/i)).toBeNull();
    expect(screen.queryByRole("heading", { name: /not configurable here/i })).toBeNull();
  });
});

describe("return domains setting", () => {
  it("validates host-only entries, saves the allowlist and can remove hosts", async () => {
    render(<MemoryRouter><MerchantIdentity meta={meta} /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "Return domains" })).toBeInTheDocument();
    expect(await screen.findByText(/no return domains configured/i)).toBeInTheDocument();
    const input = screen.getByLabelText("Return domain");

    await userEvent.type(input, "https://shop.example.com");
    await userEvent.click(screen.getByRole("button", { name: "Add domain" }));
    expect(screen.getByRole("alert")).toHaveTextContent("plain hostname only");
    expect(document.querySelectorAll(".domain-chip")).toHaveLength(0);

    await userEvent.clear(input);
    await userEvent.type(input, "Shop.Example.com");
    await userEvent.click(screen.getByRole("button", { name: "Add domain" }));
    expect(document.querySelector(".domain-chip")?.textContent).toContain("shop.example.com");
    await userEvent.click(screen.getByRole("button", { name: "Save return domains" }));
    await waitFor(() => expect(domainPuts).toEqual([["shop.example.com"]]));
    expect(await screen.findByRole("status")).toHaveTextContent(/return domains saved for this sandbox/i);

    await userEvent.click(screen.getByRole("button", { name: "Remove shop.example.com" }));
    await userEvent.click(screen.getByRole("button", { name: "Save return domains" }));
    await waitFor(() => expect(domainPuts).toEqual([["shop.example.com"], []]));
  });
});

describe("access and security", () => {
  it("counts the people and the keys it actually read", async () => {
    render(<MemoryRouter><SecuritySettings meta={meta} /></MemoryRouter>);
    const people = (await screen.findByText(/people with access/i)).closest(".metric")!;
    expect(people.textContent).toContain("2");
    expect(await screen.findByText(/2 people: owner@nelabs\.example \(owner\)/i)).toBeInTheDocument();
    const keys = screen.getAllByText(/api keys/i).map((el) => el.closest(".metric")).find(Boolean)!;
    expect(keys.textContent).toContain("2");
  });

  it("lists where you are signed in, marks this browser, and can end another", async () => {
    // Ending a session is irreversible, so the page asks; the answer here is yes.
    vi.stubGlobal("confirm", () => true);
    render(<MemoryRouter><SecuritySettings meta={meta} /></MemoryRouter>);
    expect(await screen.findByText("this browser")).toBeInTheDocument();
    const end = await screen.findByRole("button", { name: /^end$/i });
    expect(screen.getAllByRole("button", { name: /^end$/i })).toHaveLength(1);
    await userEvent.click(end);
    await waitFor(() => expect(ended.length).toBe(1));
    expect(ended[0]).toContain("cs_other");
    expect(await screen.findByText(/that device has to sign in again/i)).toBeInTheDocument();
  });

  it("says what happened in words, and can show only access changes", async () => {
    render(<MemoryRouter><SecuritySettings meta={meta} /></MemoryRouter>);
    expect(await screen.findByText("Signed in")).toBeInTheDocument();
    // Payment activity is not an access event, so the default view leaves it out.
    expect(screen.queryByText("Recorded a manual review")).toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: /everything/i }));
    expect(await screen.findByText("Recorded a manual review")).toBeInTheDocument();
  });

  it("points at Team and Roles rather than repeating their tables", async () => {
    render(<MemoryRouter><SecuritySettings meta={meta} /></MemoryRouter>);
    expect(await screen.findByRole("link", { name: /^team$/i })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /roles/i }).length).toBeGreaterThan(0);
  });

  it("lets you change your own password, and names what is still not self-service", async () => {
    render(<MemoryRouter><SecuritySettings meta={meta} /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: /your password/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /change password/i })).toBeDisabled(); // nothing typed yet
    expect(await screen.findByRole("heading", { name: /two-factor authentication/i })).toBeInTheDocument();
    expect(await screen.findByText(/sandbox accounts use the fixed demo sign-in/i)).toBeInTheDocument();
    expect(screen.queryByText(/changing your password from this page/i)).toBeNull();
    // Ending other sessions is real now, so it must not be listed as missing.
    expect(screen.queryByText(/signing out other sessions/i)).toBeNull();
  });

  it("says an empty trail is empty rather than showing a blank table", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
      if (url.includes("/api/security/events")) return json({ data: [] });
      if (url.includes("/api/security/sessions")) return json({ source: "demo", data: [] });
      return json({ data: [] });
    }));
    render(<MemoryRouter><SecuritySettings meta={meta} /></MemoryRouter>);
    expect(await screen.findByText(/nothing recorded yet/i)).toBeInTheDocument();
  });
});
