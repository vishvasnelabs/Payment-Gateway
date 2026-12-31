import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, act, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../src/App.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let routes: Record<string, (url: string, init?: RequestInit) => Response | Promise<Response>>;

beforeEach(() => {
  routes = {
    "/api/auth/me": () => json({ authenticated: true, email: "owner@nelabs.example", name: "Nelabs Owner", role: "owner", tenant: "tnt_demo", source: "demo", actions: ["payment:create", "payment:read", "payment:verify", "refund:create", "webhook:manage", "key:manage", "user:manage", "permission:manage", "provider:manage", "routing:manage", "merchant:manage", "audit:read"] }),
    "/api/meta": () => json({
      source: "demo", tenant: "tnt_demo", providers: ["razorpay"], rows: 100,
      generatedAt: new Date().toISOString(), note: "Demo data generated locally. Not real payments.",
    }),
  };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) throw new Error(`no stub for ${url}`);
    return routes[key]!(url, init);
  }));
  window.history.pushState({}, "", "/");
});

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function go(path: string) {
  window.history.pushState({}, "", path);
}

describe("sidebar navigation", () => {
  it("shows the approved module groups, not a flat list", async () => {
    render(<App />);
    await screen.findByRole("navigation", { name: /main/i });
    for (const label of ["Home", "Payments", "Operations", "Orchestration", "Connectors", "Analytics", "Developers", "Team", "Settings"]) {
      expect(screen.getAllByText(label).length, label).toBeGreaterThan(0);
    }
  });

  it("puts Connectors directly after Payments", async () => {
    render(<App />);
    await screen.findByRole("navigation", { name: /main/i });
    const heads = [...document.querySelectorAll(".nav-group-head")].map((h) => h.textContent?.trim() ?? "");
    expect(heads[0]).toMatch(/Payments/);
    expect(heads[1]).toMatch(/Connectors/);
    expect(heads[2]).toMatch(/Operations/);
  });

  it("nests reconciliation inside Payment verification, and drops provider permissions", async () => {
    render(<App />);
    const nav = await screen.findByRole("navigation", { name: /main/i });
    // Payment verification is a parent; reconciliation is its child, not a sibling.
    const verification = within(nav).getByRole("link", { name: /^Payment verification$/i });
    expect(verification.parentElement?.querySelector(".nav-sub")).toBeTruthy();
    expect(within(nav).getByRole("link", { name: /^Reconciliation$/i })).toBeInTheDocument();
    expect(within(nav).queryByRole("link", { name: /Provider permissions/i })).toBeNull();
  });

  it("offers disputes under Operations, like the reference", async () => {
    render(<App />);
    const nav = await screen.findByRole("navigation", { name: /main/i });
    const disputes = within(nav).getByRole("link", { name: /^Disputes$/i });
    // It sits in the Operations group, not among the transaction filters.
    const group = disputes.closest(".nav-group");
    expect(group?.textContent).toMatch(/Operations/);
    expect(group?.textContent).not.toMatch(/Take a payment/);
  });

  it("greets the merchant on the home screen instead of naming it", async () => {
    render(<App />);
    await screen.findByRole("navigation", { name: /main/i });
    // The reference greets; the literal word "Dashboard" no longer appears as a heading.
    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading.textContent).toMatch(/good (morning|afternoon|evening)/i);
  });

  it("groups expand and collapse, and say so with aria-expanded", async () => {
    render(<App />);
    const header = await screen.findByRole("button", { name: /orchestration/i });
    expect(header).toHaveAttribute("aria-expanded", "false");

    await act(async () => { await userEvent.click(header); });
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: /routing rules/i })).toBeInTheDocument();

    await act(async () => { await userEvent.click(header); });
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: /routing rules/i })).not.toBeInTheDocument();
  });

  it("lists every connector category that actually exists, and nothing that does not", async () => {
    render(<App />);
    await screen.findByRole("navigation", { name: /main/i });
    // Connectors opens by default; clicking the group would collapse it.
    for (const label of ["3DS authenticators", "Fraud & risk", "Method authentication", "Tax processor"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    // Removed on purpose: outbound money is out of scope.
    expect(screen.queryByText(/Disbursement processors/i)).toBeNull();
  });

  it("gives every section a symbol of its own, so the sidebar is not eight copies of one plug", async () => {
    render(<App />);
    await screen.findByRole("navigation", { name: /main/i });
    const groups = screen.getAllByRole("button").filter((b) => b.querySelector("svg path"));
    const paths = groups.map((b) => b.querySelector("svg path")!.getAttribute("d")!);
    expect(groups.length).toBeGreaterThanOrEqual(8);
    expect(new Set(paths).size).toBe(groups.length);
    // Connectors keeps its plug: it is the one section where the metaphor is literal.
    const connectors = groups.find((b) => /^connectors/i.test(b.textContent ?? ""))!;
    expect(connectors.querySelector("svg path")!.getAttribute("d")).toBe("M5 2v4M11 2v4M4 6h8v3a4 4 0 0 1-8 0zM8 13v2");
  });

  it("has exactly one Provider performance entry, and it is the real page", async () => {
    render(<App />);
    await screen.findByRole("navigation", { name: /main/i });
    // Analytics is collapsed by default.
    await act(async () => { await userEvent.click(screen.getByRole("button", { name: /^analytics/i })); });
    // A placeholder under Orchestration once duplicated this screen; two entries for one page
    // is how a merchant ends up reading the wrong one.
    const links = screen.getAllByRole("link", { name: /^provider performance$/i });
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe("/analytics/provider-health");
  });

  it("the quick-filter entries point at filtered transaction lists", async () => {
    render(<App />);
    await screen.findByRole("navigation", { name: /main/i });
    const failed = screen.getByRole("link", { name: /failed payments/i });
    expect(failed.getAttribute("href")).toContain("status=FAILED");
    const pending = screen.getByRole("link", { name: /pending payments/i });
    expect(pending.getAttribute("href")).toContain("status=PENDING_VERIFICATION");
  });
});

describe("approved shell layout and sidebar collapse", () => {
  it("keeps only the global search in the top header and removes the old banners", async () => {
    render(<App />);
    await screen.findByRole("navigation", { name: /main/i });
    const topbar = document.querySelector(".topbar") as HTMLElement;
    expect(within(topbar).getByLabelText("Search Nelabs")).toBeInTheDocument();
    expect(within(topbar).queryByRole("button", { name: /refresh/i })).toBeNull();
    expect(document.querySelector(".refresh-btn")).toBeNull();
    expect(screen.queryByTestId("role-notice")).toBeNull();
    expect(screen.queryByTestId("sandbox-banner")).toBeNull();
    expect(document.querySelector(".side-user .side-signout")).toBeTruthy();
  });

  it("orders the sidebar with the workspace selector near the top and the signed-in account at the bottom", async () => {
    render(<App />);
    await screen.findByRole("navigation", { name: /main/i });
    const sidebar = document.querySelector(".sidebar")!;
    const account = sidebar.querySelector(".side-account")!;
    const nav = sidebar.querySelector("nav.nav")!;
    const footer = sidebar.querySelector('[data-testid="account-footer"]')!;
    expect(account.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(nav.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sidebar.lastElementChild).toBe(footer);
    expect(sidebar.querySelector(".side-account .account-btn")).toBeTruthy();
    expect(footer).toHaveTextContent("owner@nelabs.example");
    expect(footer).toHaveTextContent(/owner/i);
    expect(within(footer as HTMLElement).getByRole("button", { name: /sign out/i })).toBeInTheDocument();
    expect(footer.querySelector(".side-avatar")?.textContent).toMatch(/^[A-Z]{1,2}$/);
  });

  it("collapses and re-expands the sidebar through explicit controls", async () => {
    render(<App />);
    await screen.findByRole("navigation", { name: /main/i });
    const shell = document.querySelector(".shell")!;
    const collapse = screen.getByRole("button", { name: "Collapse navigation" });
    await userEvent.click(collapse);
    expect(shell.classList.contains("is-collapsed")).toBe(true);
    expect(document.querySelector(".side-collapse")?.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getAllByRole("button", { name: "Expand navigation" }).length).toBeGreaterThan(0);
    const topbarExpand = document.querySelector(".topbar .nav-toggle");
    expect(topbarExpand?.querySelector(".collapsed-brand-mark")?.textContent).toBe("N");
    await userEvent.click(document.querySelector(".side-collapse") as HTMLElement);
    expect(shell.classList.contains("is-collapsed")).toBe(false);
    expect(document.querySelector(".side-collapse")?.getAttribute("aria-expanded")).toBe("true");
  });

  it("highlights the owning Payments destination on a nested payment detail URL", async () => {
    go("/payments/pay_nested");
    render(<App />);
    const nav = await screen.findByRole("navigation", { name: /main/i });
    expect(within(nav as HTMLElement).getByRole("link", { name: "All transactions" })).toHaveAttribute("aria-current", "page");
    const activeGroup = nav.querySelector('.nav-group-head[data-active="true"]');
    expect(activeGroup?.textContent).toMatch(/Payments/);
  });

  it("keeps a filtered Payments destination active when a days window is present", async () => {
    go("/payments?status=FAILED&days=30");
    render(<App />);
    const nav = await screen.findByRole("navigation", { name: /main/i });
    expect(within(nav as HTMLElement).getByRole("link", { name: "Failed payments" })).toHaveAttribute("aria-current", "page");
    expect(within(nav as HTMLElement).getByRole("link", { name: "All transactions" })).not.toHaveAttribute("aria-current");
  });

  it("keeps Configuration highlighted while its reporting-period query is present", async () => {
    go("/connectors/configuration?days=7");
    render(<App />);
    const nav = await screen.findByRole("navigation", { name: /main/i });
    expect(within(nav as HTMLElement).getByRole("link", { name: "Configuration" })).toHaveAttribute("aria-current", "page");
    expect(nav.querySelector('.nav-group-head[data-active="true"]')?.textContent).toMatch(/Connectors/);
  });

  it("offers Checkout Studio under Orchestration and redirects the old return-domains URL to its editor", async () => {
    render(<App />);
    const nav = await screen.findByRole("navigation", { name: /main/i });
    await userEvent.click(within(nav as HTMLElement).getByRole("button", { name: /orchestration/i }));
    expect(within(nav as HTMLElement).getByRole("link", { name: /checkout studio/i })).toHaveAttribute("href", "/checkout-studio");
  });

  it("sends the legacy return-domains address to the merchant editor section", async () => {
    go("/settings/return-domains");
    render(<App />);
    await waitFor(() => expect(window.location.pathname).toBe("/settings/merchants"));
    expect(window.location.hash).toBe("#return-domains");
  });
});

describe("screens that do not exist yet", () => {
  it("Team lists members with their roles", async () => {
    routes["/api/team"] = () => json({ source: "demo", members: [
      { id: "u1", email: "owner@x.example", name: "Owner", role: "owner", status: "active", invitedBy: null, createdAt: new Date().toISOString(), lastActiveAt: null },
      { id: "u2", email: "ops@x.example", name: "Ops", role: "operator", status: "invited", invitedBy: "u1", createdAt: new Date().toISOString(), lastActiveAt: null },
    ] });
    go("/team");
    render(<App />);
    expect(await screen.findByRole("heading", { name: /^team$/i })).toBeInTheDocument();
    const main = document.querySelector("main.content") as HTMLElement;
    expect(await within(main).findByText("ops@x.example")).toBeInTheDocument();
    expect(within(main).getAllByRole("table").length).toBe(1);
  });

  it("Routing rules shows the order the engine holds", async () => {
    routes["/api/routing"] = () => json({ source: "demo", configured: true, connectors: ["razorpay"] });
    routes["/api/connectors/catalogue"] = () => json({ source: "demo", providers: [] });
    go("/orchestration/routing-rules");
    render(<App />);
    expect(await screen.findByText("razorpay")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save order/i })).toBeInTheDocument();
  });

  it("an unknown address says not found", async () => {
    go("/nowhere");
    render(<App />);
    expect(await screen.findByText(/no screen at this address/i)).toBeInTheDocument();
  });
});

describe("branding", () => {
  it("the app is Nelabs, and never claims to be Hyperswitch", async () => {
    render(<App />);
    await screen.findByRole("navigation", { name: /main/i });
    expect(screen.getAllByText("Nelabs").length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/hyperswitch/i);
  });

  it("the environment is labelled so demo figures cannot be mistaken for real ones", async () => {
    render(<App />);
    expect((await screen.findAllByText(/demo/i)).length).toBeGreaterThan(0);
  });
});
