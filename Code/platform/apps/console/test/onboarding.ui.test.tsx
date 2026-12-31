import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { Onboarding } from "../src/screens/Onboarding.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let registry: unknown[] = [];
let post: (init?: RequestInit) => Response;
const posts: Array<{ body: Record<string, unknown>; headers?: HeadersInit }> = [];

beforeEach(() => {
  registry = [];
  posts.length = 0;
  post = () => json({ permission: { id: "pp_new" } }, 201);
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/api/onboarding/permissions")) {
      posts.push({ body: JSON.parse(String(init?.body ?? "{}")), headers: init?.headers });
      return post(init);
    }
    if (url.includes("/api/onboarding")) {
      return json({
        source: "live", today: "2026-12-09",
        methods: ["card", "upi_collect", "netbanking", "any"],
        flows: ["one_time", "mandate", "refund", "any"],
        actions: ["create"], evidenceKinds: ["provider_terms", "provider_letter", "merchant_authorisation"],
        providers: [], permissions: registry,
      });
    }
    throw new Error(`no stub for ${url}`);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const meta = {
  source: "live" as const, tenant: "tnt_a", providers: [], rows: 0,
  generatedAt: new Date().toISOString(), note: "Live.",
};
const renderAt = (el: React.ReactElement) => render(<MemoryRouter>{el}</MemoryRouter>);

describe("Provider onboarding", () => {
  it("says checkout is closed while no permission exists", async () => {
    renderAt(<Onboarding meta={meta} />);
    expect(await screen.findByText(/checkout will refuse every method until one is recorded/i)).toBeTruthy();
  });

  it("sends the evidence the merchant typed, and the person granting it", async () => {
    renderAt(<Onboarding meta={meta} />);
    await screen.findByLabelText(/your name/i);
    await userEvent.type(screen.getByRole("textbox", { name: "Your name" }), "Priya Shah");
    await userEvent.type(screen.getByRole("textbox", { name: "Provider" }), "razorpay");
    await userEvent.type(screen.getByRole("textbox", { name: "Evidence reference" }), "RZP-CONTRACT-2026-114");
    await userEvent.type(screen.getByRole("textbox", { name: "Terms version" }), "2026-11-01");
    await userEvent.type(screen.getByRole("textbox", { name: "Expires on" }), "2027-11-01");
    await userEvent.click(screen.getByLabelText(/merchant authorisation/i));
    await userEvent.click(screen.getByRole("button", { name: /record permission/i }));

    await waitFor(() => expect(posts.length).toBe(1));
    const sent = posts[0]!;
    expect(sent.body.provider).toBe("razorpay");
    expect(sent.body.evidenceRef).toBe("RZP-CONTRACT-2026-114");
    expect(sent.body.evidenceKind).toBe("provider_terms");
    expect(sent.body.tosVersion).toBe("2026-11-01");
    expect(sent.body.expiresOn).toBe("2027-11-01");
    expect(sent.body.authorised).toBe(true);
    // The granter travels in the header the server reads, not invented server-side.
    expect(JSON.stringify(sent.headers)).toContain("Priya Shah");
    expect(await screen.findByText(/permission recorded/i)).toBeTruthy();
  });

  it("shows why a permission was refused instead of a generic failure", async () => {
    post = () => json({ error: "invalid_permission", issues: [{ field: "expiresOn", message: "An expiry date after today is required." }] }, 422);
    renderAt(<Onboarding meta={meta} />);
    await screen.findByLabelText(/your name/i);
    await userEvent.type(screen.getByRole("textbox", { name: "Your name" }), "Priya");
    await userEvent.type(screen.getByRole("textbox", { name: "Provider" }), "razorpay");
    await userEvent.type(screen.getByRole("textbox", { name: "Evidence reference" }), "RZP-1");
    await userEvent.type(screen.getByRole("textbox", { name: "Expires on" }), "2020-01-01");
    await userEvent.click(screen.getByLabelText(/merchant authorisation/i));
    await userEvent.click(screen.getByRole("button", { name: /record permission/i }));
    expect(await screen.findByText(/expiry date after today is required/i)).toBeTruthy();
  });
});
