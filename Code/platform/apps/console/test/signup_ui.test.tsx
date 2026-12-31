import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Signup } from "../src/screens/Signup.js";
import { VerifyEmail } from "../src/screens/VerifyEmail.js";
import { GetStarted } from "../src/screens/GetStarted.js";
import { AuthProvider } from "../src/auth.js";

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

let calls: Array<{ url: string; body?: unknown }> = [];
beforeEach(() => {
  calls = [];
  try { window.localStorage.clear(); } catch { /* ignore */ }
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) as unknown : undefined });
    if (url.includes("/api/signup/firebase/confirm") && init?.method === "POST") return json({ status: "verified", email: "meera@example.com" });
    if (url.includes("/api/signup") && init?.method === "POST") return json({ status: "check_email" }, 202);
    if (url.includes("/api/onboarding/status")) {
      return json({ merchantId: "tnt_x", businessProfileComplete: true, teamMembers: 1, verifiedProviders: 0,
        activation: { state: "not_requested", requested_at: null, decided_at: null, reason: null } });
    }
    if (url.includes("/api/onboarding/profile")) {
      return json({ profile: { legalName: "Meera Textiles Private Limited", displayName: "Meera Textiles",
        businessType: "private_limited", businessEmail: "a@b.example", city: "Ahmedabad", state: "Gujarat" } });
    }
    if (url.includes("/api/activation/request")) return json({ state: "requested" });
    if (url.includes("/api/auth/me")) {
      return json({ authenticated: true, email: "meera@example.com", name: "Meera", role: "owner", tenant: "tnt_x",
        actions: ["payment:read", "user:manage"], source: "live", mustChangePassword: false });
    }
    return json({});
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("self-service signup screen", () => {
  it("will not submit until the form is complete, then says to check email without echoing a token", async () => {
    render(<MemoryRouter><Signup /></MemoryRouter>);
    const submit = screen.getByRole("button", { name: /create account/i });
    expect(submit).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/full name/i), "Meera Shah");
    await userEvent.type(screen.getByLabelText(/business email/i), "meera@example.com");
    await userEvent.type(screen.getByLabelText(/^password/i), "textile-flow-pass-2027");
    await userEvent.type(screen.getByLabelText(/confirm password/i), "textile-flow-pass-2027");
    expect(submit).toBeDisabled(); // terms not accepted yet
    await userEvent.click(screen.getByRole("checkbox"));
    expect(submit).toBeEnabled();
    await userEvent.click(submit);

    expect(await screen.findByRole("heading", { name: /check your email/i })).toBeInTheDocument();
    expect(screen.getByText(/meera@example\.com/)).toBeInTheDocument();
    const post = calls.find((c) => c.url.includes("/api/signup") && (c.body as { password?: string } | undefined)?.password);
    expect(post?.body).toMatchObject({ email: "meera@example.com", termsAccepted: true });
    // The response body is a status, never a verification token.
    expect(document.body.textContent).not.toMatch(/verify\?token=/);
  });

  it("blocks a weak password before any request is sent", async () => {
    render(<MemoryRouter><Signup /></MemoryRouter>);
    await userEvent.type(screen.getByLabelText(/business email/i), "meera@example.com");
    await userEvent.type(screen.getByLabelText(/^password/i), "short");
    expect(await screen.findByText(/at least 10 characters/i)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/full name/i), "Meera");
    await userEvent.type(screen.getByLabelText(/confirm password/i), "short");
    await userEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("button", { name: /create account/i })).toBeDisabled();
    expect(calls.filter((c) => c.url.includes("/api/signup") && Boolean(c.body))).toHaveLength(0);
  });
});

describe("Firebase email verification link", () => {
  it("passes the signup capability from the link so it works on a different browser", async () => {
    render(
      <MemoryRouter initialEntries={["/verify?source=firebase&mode=verifyEmail&signup=cap_123"]}>
        <Routes>
          <Route path="/verify" element={<VerifyEmail />} />
          <Route path="/onboarding" element={<div>onboarding destination</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: /email verified/i })).toBeInTheDocument();
    const confirm = calls.find((c) => c.url.includes("/api/signup/firebase/confirm"));
    expect(confirm?.body).toEqual({ pendingToken: "cap_123" });
  });
});

describe("first-login tour and go-live checklist", () => {
  it("shows the tour first, then the checklist with an honest 'payments not active' status", async () => {
    render(<MemoryRouter><AuthProvider><GetStarted /></AuthProvider></MemoryRouter>);
    expect(await screen.findByRole("dialog", { name: /walkthrough/i })).toBeInTheDocument();
    const dialog = screen.getByRole("dialog", { name: /walkthrough/i });
    expect(dialog).toHaveTextContent(/Welcome to Nelabs/);
    expect(dialog).toHaveTextContent(/never holds, pools or settles/i);
    await userEvent.click(screen.getByRole("button", { name: /skip for now/i }));
    expect(await screen.findByTestId("payments-inactive")).toHaveTextContent(/live payments are not active yet/i);
    expect(screen.getByText("2 · Your team")).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: /request payment activation/i }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("/api/activation/request"))).toBe(true));
  });
});
