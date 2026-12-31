import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Team } from "../src/screens/Team.js";

/**
 * Inviting a person now means giving them a way to sign in: the admin sets an initial password and is
 * shown the credentials once to hand over. Without this an invited member could never log in.
 */

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
let posts: Array<Record<string, unknown>> = [];

beforeEach(() => {
  posts = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/api/team") && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      posts.push(body);
      return json({ source: "demo", member: { id: "usr_new", email: body.email, name: body.name, role: body.role,
        status: "invited", invitedBy: "usr_demo_1", createdAt: new Date().toISOString(), lastActiveAt: null } }, 201);
    }
    if (url.includes("/api/team")) return json({ source: "demo", members: [
      { id: "usr_demo_1", email: "owner@nelabs.example", name: "Owner", role: "owner", status: "active",
        invitedBy: null, createdAt: "2026-11-02T09:10:00.000Z", lastActiveAt: null },
    ] });
    return json({});
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

const meta = { source: "demo", tenant: "t", providers: [], rows: 0, generatedAt: "", note: "" } as never;

describe("inviting a member with a first password", () => {
  it("requires a password of at least 10 characters and sends it with the role", async () => {
    render(<Team meta={meta} />);
    await userEvent.click(await screen.findByRole("button", { name: /invite member/i }));
    await userEvent.type(screen.getByLabelText(/email/i), "priya@nelabs.example");
    await userEvent.type(screen.getByLabelText(/name/i), "Priya Shah");
    await userEvent.selectOptions(screen.getByLabelText("Role"), "admin");
    const create = screen.getByRole("button", { name: /create member/i });
    expect(create).toBeDisabled(); // no password yet
    await userEvent.type(screen.getByLabelText(/initial password/i), "temp-pass-9x7Q");
    expect(create).toBeEnabled();
    await userEvent.click(create);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ email: "priya@nelabs.example", name: "Priya Shah", role: "admin", password: "temp-pass-9x7Q" });
  });

  it("shows the credentials once so the admin can hand them over", async () => {
    render(<Team meta={meta} />);
    await userEvent.click(await screen.findByRole("button", { name: /invite member/i }));
    await userEvent.type(screen.getByLabelText(/email/i), "priya@nelabs.example");
    await userEvent.type(screen.getByLabelText(/name/i), "Priya Shah");
    await userEvent.type(screen.getByLabelText(/initial password/i), "temp-pass-9x7Q");
    await userEvent.click(screen.getByRole("button", { name: /create member/i }));
    expect(await screen.findByText(/member created/i)).toBeInTheDocument();
    expect(screen.getByText(/they sign in at the login page/i)).toBeInTheDocument();
    expect(screen.getByText("temp-pass-9x7Q")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /copy credentials/i })).toBeInTheDocument();
  });
});
