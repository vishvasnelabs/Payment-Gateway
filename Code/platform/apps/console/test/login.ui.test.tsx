import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../src/App.js";

/**
 * Signing in and what a role may see.
 *
 * The login page is the only screen without a session; the sidebar follows the actions the server
 * returned, so a viewer is not offered a screens they cannot use.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const ALL = ["payment:create", "payment:read", "payment:verify", "refund:create", "webhook:manage",
  "key:manage", "user:manage", "permission:manage", "provider:manage", "routing:manage",
  "merchant:manage", "audit:read"];

let me: Record<string, unknown> | null;
let logins: Array<{ email: string; password: string }>;
let demo: { password: string; accounts: Array<{ email: string; name: string; role: string }> };
let extra: Record<string, unknown>;
let mfaMode = false;
let mfaCodes: string[] = [];

beforeEach(() => {
  me = null;
  logins = [];
  extra = {};
  mfaMode = false;
  mfaCodes = [];
  demo = { password: "sandbox-pass-1234", accounts: [
    { email: "owner@nelabs.example", name: "Nelabs Owner", role: "owner" },
    { email: "ops@nelabs.example", name: "Ops Person", role: "operator" },
    { email: "viewer@nelabs.example", name: "Read-only Person", role: "viewer" },
  ] };
  Object.defineProperty(window, "location", {
    value: { ...window.location, pathname: "/", search: "", hash: "", replace: vi.fn() }, writable: true,
  });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/api/auth/me")) {
      return me ? json({ authenticated: true, ...me }) : json({ error: "unauthenticated" }, 401);
    }
    if (url.includes("/api/auth/demo-accounts")) return json(demo);
    if (url.includes("/api/auth/mfa/verify") && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { code: string };
      mfaCodes.push(body.code);
      me = { email: "owner@nelabs.example", name: "Nelabs Owner", role: "owner", tenant: "tnt_demo", source: "live",
        actions: ALL, mustChangePassword: false };
      return json({ authenticated: true, ...me });
    }
    if (url.includes("/api/auth/login") && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as { email: string; password: string };
      logins.push(body);
      if (mfaMode) return json({ mfaRequired: true, methods: ["totp", "recovery"] });
      const account = demo.accounts.find((a) => a.email === body.email);
      if (!account || body.password !== demo.password) {
        return json({ error: "invalid_credentials", message: "Email or password is not correct" }, 401);
      }
      me = { email: account.email, name: account.name, role: account.role, tenant: "tnt_demo", source: "demo",
        actions: account.role === "owner" ? ALL : account.role === "operator"
          ? ["payment:create", "payment:read", "payment:verify", "refund:create"] : ["payment:read"] };
      return json({ authenticated: true, ...me });
    }
    if (url.includes("/api/me/password") && init?.method === "PUT") {
      // The real server clears the flag; the stub must do the same or the test could not move past the gate.
      me = me ? { ...me, mustChangePassword: false } : null;
      return json({ ok: true, mustChangePassword: false });
    }
    {
      const key = Object.keys(extra).find((k) => url.includes(k));
      if (key) return json(extra[key]);
    }
    if (url.includes("/api/meta")) {
      return json({ source: "demo", tenant: "tnt_demo", providers: ["razorpay"], rows: 100,
        generatedAt: new Date().toISOString(), note: "Demo data." });
    }
    return json({});
  }));
});

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("login", () => {
  it("asks for email and password when there is no session", async () => {
    render(<App />);
    expect(await screen.findByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
    expect(screen.getByText(/sign in to your nelabs console/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument();
    // No shell around it: a signed-out visitor cannot see the navigation.
    expect(screen.queryByRole("navigation", { name: /main/i })).toBeNull();
    // The Forgot Password action is always a real link, even before any server capability fetch.
    expect(screen.getByRole("link", { name: /^forgot your password\?$/i })).toHaveAttribute("href", "/forgot-password");
  });

  it("shows the brand panel on desktop with the product promise and the four features", async () => {
    render(<App />);
    await screen.findByRole("heading", { name: /welcome back/i });
    const brand = document.querySelector(".auth-brand")!;
    expect(brand.textContent).toContain("India-first Payment Platform");
    expect(brand.textContent).toContain("One Platform for");
    expect(brand.textContent).toContain("All Your Payments");
    for (const f of ["Higher Success Rate", "Better Margins", "Complete Visibility", "Secure & Compliant"]) {
      expect(brand.textContent).toContain(f);
    }
  });

  it("offers all three sandbox roles as one consistent card group, without revealing the password", async () => {
    render(<App />);
    const owner = await screen.findByRole("button", { name: /owner\s*full access/i });
    const operator = screen.getByRole("button", { name: /operator\s*manage payments/i });
    const viewer = screen.getByRole("button", { name: /viewer.*read-only.*cannot change anything/i });
    expect(owner).toBeInTheDocument();
    expect(operator).toBeInTheDocument();
    expect(screen.getByText("or try a sandbox account")).toBeInTheDocument();
    expect(document.querySelectorAll(".auth-roles .auth-role")).toHaveLength(3);
    expect(viewer.className).toContain("auth-role-wide");
    expect(owner.className).not.toContain("auth-role-secondary");
    expect(viewer.className).not.toContain("auth-role-secondary");
    expect(document.body.textContent).not.toContain("sandbox-pass-1234");
    expect(screen.queryByText(/sandbox mode is for demonstration only/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /copy sandbox password/i })).toBeNull();

    await userEvent.click(operator);
    await waitFor(() => expect(logins).toHaveLength(1));
    expect(logins[0]).toEqual({ email: "ops@nelabs.example", password: "sandbox-pass-1234" });
    expect(window.location.replace).toHaveBeenCalledWith("/");
  });

  it("clicking the Owner card signs in with the owner sandbox account", async () => {
    render(<App />);
    const owner = await screen.findByRole("button", { name: /owner\s*full access/i });
    await userEvent.click(owner);
    await waitFor(() => expect(logins).toHaveLength(1));
    expect(logins[0]).toEqual({ email: "owner@nelabs.example", password: "sandbox-pass-1234" });
    expect(window.location.replace).toHaveBeenCalledWith("/");
  });

  it("lets the password be shown and hidden, and never shows it by default", async () => {
    render(<App />);
    const pw = await screen.findByLabelText(/^password$/i) as HTMLInputElement;
    expect(pw.type).toBe("password");
    await userEvent.click(screen.getByRole("button", { name: /show password/i }));
    expect(pw.type).toBe("text");
    await userEvent.click(screen.getByRole("button", { name: /hide password/i }));
    expect(pw.type).toBe("password");
  });

  it("keeps Viewer full-width below Owner and Operator, using the same card class, and signs in read-only on click", async () => {
    render(<App />);
    await screen.findByRole("heading", { name: /welcome back/i });
    // All three are one grid: Owner and Operator share row one, Viewer spans the row below.
    expect(document.querySelectorAll(".auth-roles .auth-role")).toHaveLength(3);
    const viewer = screen.getByRole("button", { name: /viewer.*read-only/i });
    expect(viewer.className).toContain("auth-role");
    expect(viewer.className).toContain("auth-role-wide");
    expect(viewer).toHaveTextContent(/cannot change anything/i);
    await userEvent.click(viewer);
    await waitFor(() => expect(logins).toHaveLength(1));
    expect(logins[0]).toEqual({ email: "viewer@nelabs.example", password: "sandbox-pass-1234" });
    expect(window.location.replace).toHaveBeenCalledWith("/");
  });

  it("hides sandbox accounts when the server returns none", async () => {
    demo = { password: "", accounts: [] };
    render(<App />);
    await screen.findByRole("heading", { name: /welcome back/i });
    expect(screen.queryByText(/sandbox mode is for demonstration only/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /owner/i })).toBeNull();
  });

  it("shows a prominent Create an account link when registration is enabled, next to Forgot your password", async () => {
    extra["/api/signup/config"] = { enabled: true };
    render(<App />);
    const link = await screen.findByRole("link", { name: /create an account/i });
    expect(link).toHaveAttribute("href", "/signup");
    expect(link.className).toContain("auth-help-link-primary");
    const forgot = screen.getByRole("link", { name: /^forgot your password\?$/i });
    expect(forgot).toHaveAttribute("href", "/forgot-password");
    expect(forgot.closest(".auth-account-help")).toBe(link.closest(".auth-account-help"));
  });

  it("shows one plain error for a wrong password, keeps Forgot your password visible, and does not sign in", async () => {
    render(<App />);
    await userEvent.type(await screen.findByLabelText(/email address/i), "owner@nelabs.example");
    await userEvent.type(screen.getByLabelText(/^password$/i), "wrong-password");
    await userEvent.click(screen.getByRole("button", { name: /^sign in$/i }));
    expect(await screen.findByText(/Email or password is not correct/i)).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: /main/i })).toBeNull();
    expect(screen.getByRole("link", { name: /^forgot your password\?$/i })).toHaveAttribute("href", "/forgot-password");
  });

  it("shows a clear success notice on returning from a completed Firebase reset", async () => {
    Object.defineProperty(window, "location", {
      value: { ...window.location, pathname: "/login", search: "?reset=done", hash: "", replace: vi.fn() },
      writable: true,
    });
    render(<App />);
    await screen.findByRole("heading", { name: /welcome back/i });
    expect(screen.getByRole("status")).toHaveTextContent(/Password changed\. Sign in with your new password\./i);
    expect(screen.getByRole("link", { name: /^forgot your password\?$/i })).toBeInTheDocument();
  });

  it("signs in and lands in the console", async () => {
    render(<App />);
    await userEvent.type(await screen.findByLabelText(/email address/i), "owner@nelabs.example");
    await userEvent.type(screen.getByLabelText(/^password$/i), "sandbox-pass-1234");
    await userEvent.click(screen.getByRole("button", { name: /^sign in$/i }));
    await waitFor(() => expect(logins).toHaveLength(1));
    expect(logins[0]).toEqual({ email: "owner@nelabs.example", password: "sandbox-pass-1234" });
    expect(window.location.replace).toHaveBeenCalledWith("/");
  });
});

describe("signed in, by role", () => {
  it("shows who is signed in, the role, and a way out", async () => {
    me = { email: "owner@nelabs.example", name: "Nelabs Owner", role: "owner", tenant: "tnt_demo", source: "demo", actions: ALL };
    render(<App />);
    expect(await screen.findAllByText("owner@nelabs.example")).not.toHaveLength(0);
    // The signed-in account and role live at the bottom-left of the sidebar; the old banner is gone.
    expect(screen.queryByTestId("role-notice")).not.toBeInTheDocument();
    const footer = screen.getByTestId("account-footer");
    expect(footer).toHaveTextContent("owner@nelabs.example");
    expect(footer).toHaveTextContent(/owner/i);
    expect(within(footer).getByRole("button", { name: /sign out/i })).toBeInTheDocument();
  });

  it("a viewer is not offered pages that would only refuse them", async () => {
    me = { email: "viewer@nelabs.example", name: "Read-only", role: "viewer", tenant: "tnt_demo", source: "demo", actions: ["payment:read"] };
    render(<App />);
    const nav = await screen.findByRole("navigation", { name: /main/i });
    expect(screen.getAllByText("viewer").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("role-notice")).not.toBeInTheDocument();
    expect(screen.getByTestId("account-footer")).toHaveTextContent(/viewer/i);
    // Configuration and creation are not the viewer's: no provider setup, keys, team, or taking money.
    expect(nav.querySelector('a[href="/checkout"]')).toBeNull();
    expect(nav.querySelector('a[href="/keys"]')).toBeNull();
    expect(nav.querySelector('a[href="/webhooks"]')).toBeNull();
    expect(nav.querySelector('a[href="/team"]')).toBeNull();
    expect(nav.querySelector('a[href="/connectors"]')).toBeNull();
    expect(nav.querySelector('a[href="/connectors/upi-adapter"]')).toBeNull();
    expect(nav.querySelector('a[href="/verification"]')).toBeNull();
    expect(nav.querySelector('a[href="/analytics/cost"]')).toBeNull();
    // Reading is still theirs: the ledger, refunds they may audit, disputes, reports.
    expect(nav.querySelector('a[href="/payments"]')).not.toBeNull();
    expect(nav.querySelector('a[href="/refunds"]')).not.toBeNull();
    expect(nav.querySelector('a[href="/disputes"]')).not.toBeNull();
    // Analytics is collapsed by default: the group is offered, its configuration entry is not.
    expect([...nav.querySelectorAll("button")].some((b) => /analytics/i.test(b.textContent ?? ""))).toBe(true);
  });

  it("an operator keeps refunds and verification but not keys or team", async () => {
    me = { email: "ops@nelabs.example", name: "Ops", role: "operator", tenant: "tnt_demo", source: "demo",
      actions: ["payment:create", "payment:read", "payment:verify", "refund:create"] };
    render(<App />);
    const nav = await screen.findByRole("navigation", { name: /main/i });
    expect(nav.querySelector('a[href="/refunds"]')).not.toBeNull();
    expect(nav.querySelector('a[href="/checkout"]')).not.toBeNull();
    expect(nav.querySelector('a[href="/keys"]')).toBeNull();
    expect(nav.querySelector('a[href="/team"]')).toBeNull();
  });
});

/** jsdom navigation for a test that replaced window.location: point the router at a path. */
function at(path: string) {
  Object.defineProperty(window, "location", {
    value: { ...window.location, pathname: path, search: "", hash: "", replace: vi.fn() }, writable: true,
  });
}

describe("first sign-in with a password somebody else set", () => {
  it("opens on the change screen, not the console, and continues once the password is replaced", async () => {
    me = { email: "invited@nelabs.example", name: "Invited", role: "owner", tenant: "tnt_demo",
      source: "demo", actions: ALL, mustChangePassword: true };
    render(<App />);

    expect(await screen.findByRole("heading", { name: /set your own password/i })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: /main/i })).toBeNull();
    expect(screen.getByText(/invited@nelabs\.example/)).toBeInTheDocument();

    const save = screen.getByRole("button", { name: /save password and continue/i });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/current password/i), "handover-pass-2027");
    await userEvent.type(screen.getByLabelText(/^new password/i), "my-own-passphrase-2027");
    await userEvent.type(screen.getByLabelText(/confirm new password/i), "my-own-passphrase-2027");
    expect(save).toBeEnabled();
    await userEvent.click(save);

    // The gate lifts only after the server says the flag is gone.
    expect(await screen.findByTestId("account-footer")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: /main/i })).toBeInTheDocument();
  });
});

describe("role differences are visible and enforced in the UI", () => {
  const operator = { email: "ops@nelabs.example", name: "Ops", role: "operator", tenant: "tnt_demo", source: "demo",
    actions: ["payment:create", "payment:read", "payment:verify", "refund:create"] };
  const viewer = { email: "viewer@nelabs.example", name: "Read-only", role: "viewer", tenant: "tnt_demo", source: "demo",
    actions: ["payment:read"] };

  it("operator: role is shown in the account footer, and configuration pages are closed by URL too", async () => {
    me = operator;
    extra["/api/keys"] = { keys: [] };
    at("/keys");
    render(<App />);
    expect(await screen.findByTestId("account-footer")).toHaveTextContent(/operator/i);
    // Keys are configuration: an operator who types the URL is told so rather than shown a dead form.
    expect(await screen.findByTestId("no-access")).toHaveTextContent(/not available for your role/i);
    expect(screen.getByTestId("no-access")).toHaveTextContent(/key:manage/);
    expect(screen.queryByRole("button", { name: /create (api )?key/i })).toBeNull();
  });

  it("viewer: footer shows the read-only role and the refund button cannot be used", async () => {
    me = viewer;
    extra["/api/refunds"] = { source: "demo", rows: [], summary: { count: 0, amount: 0 } };
    at("/refunds");
    render(<App />);
    expect(await screen.findByTestId("account-footer")).toHaveTextContent(/viewer/i);
    const refund = await screen.findByRole("button", { name: /^refund$/i });
    expect(refund).toBeDisabled();
    expect(refund).toHaveAttribute("title", expect.stringMatching(/refund:create/));
  });

  it("viewer: a provider-configuration page typed by URL is refused, not rendered read-only", async () => {
    me = viewer;
    at("/connectors/upi-adapter");
    render(<App />);
    const no = await screen.findByTestId("no-access");
    expect(no).toHaveTextContent(/not available for your role/i);
    expect(no).toHaveTextContent(/provider:manage/);
    // The reason is the role's design, not a missing setting.
    expect(no).toHaveTextContent(/viewer is read-only by design/i);
  });

  it("operator: merchant administration stays with owners and admins", async () => {
    me = operator;
    at("/settings/merchants");
    render(<App />);
    expect(await screen.findByTestId("no-access")).toHaveTextContent(/merchant:manage/);
  });

  it("owner: the same controls are enabled", async () => {
    me = { email: "owner@nelabs.example", name: "Owner", role: "owner", tenant: "tnt_demo", source: "demo", actions: ALL };
    extra["/api/keys"] = { keys: [] };
    at("/keys");
    render(<App />);
    const create = await screen.findByRole("button", { name: /create (api )?key/i });
    expect(create).toBeEnabled();
    expect(screen.getByTestId("account-footer")).toHaveTextContent(/owner/i);
  });
});

describe("MFA and Google sign-in", () => {
  it("offers Continue with Google when the auth config enables it", async () => {
    extra["/api/auth/config"] = { google: { enabled: true } };
    render(<App />);
    const google = await screen.findByRole("link", { name: /continue with google/i });
    expect(google).toHaveAttribute("href", "/api/auth/google/start");
  });

  it("asks for a six-digit code when the server returns an MFA challenge", async () => {
    mfaMode = true;
    render(<App />);
    await screen.findByRole("heading", { name: /welcome back/i });
    await userEvent.type(screen.getByLabelText(/email address/i), "owner@nelabs.example");
    await userEvent.type(screen.getByLabelText(/^password$/i), "some-password-2027");
    await userEvent.click(screen.getByRole("button", { name: /^sign in$/i }));
    expect(await screen.findByRole("heading", { name: /two-factor verification/i })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/authentication code/i), "123456");
    await userEvent.click(screen.getByRole("button", { name: /verify and sign in/i }));
    await waitFor(() => expect(mfaCodes).toEqual(["123456"]));
    expect(window.location.replace).toHaveBeenCalledWith("/");
  });
});
