import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { ForgotPassword } from "../src/screens/ForgotPassword.js";

/**
 * Forgot password screen. It asks for the registered email, posts it, and repeats the server's
 * generic answer. Local-password accounts can complete reset too: submitting prepares a Firebase
 * identity when needed, and the reset link verifies the email before the next login links it.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let calls: string[];
let response: { status: number; body: unknown };

beforeEach(() => {
  calls = [];
  response = { status: 202, body: { ok: true,
    message: "If that email belongs to a registered Nelabs account, a Firebase password-reset link is on its way. Check your inbox and spam folder." } };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/api/auth/forgot-password") && init?.method === "POST") {
      calls.push(String(init.body ?? ""));
      return json(response.body, response.status);
    }
    return json({}, 404);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const renderAt = () => render(
  <MemoryRouter initialEntries={["/forgot-password"]}><ForgotPassword /></MemoryRouter>,
);

describe("forgot password screen", () => {
  it("asks for a registered email, posts it, and shows the generic answer with a way back to sign in", async () => {
    renderAt();
    expect(screen.getByRole("heading", { name: /reset your password/i })).toBeInTheDocument();
    expect(screen.getByText(/Open the link in the email, choose a new password, then return to sign in/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^password$/i)).toBeNull();

    await userEvent.type(screen.getByLabelText(/email address/i), "Owner@Example.com");
    await userEvent.click(screen.getByRole("button", { name: /send reset link/i }));

    expect(await screen.findByRole("status")).toHaveTextContent(/If that email belongs to a registered Nelabs account/i);
    expect(screen.getByRole("status")).toHaveTextContent(/Check your inbox and spam folder/i);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]!)).toEqual({ email: "owner@example.com" });
    expect(screen.getByRole("link", { name: /back to sign in/i })).toHaveAttribute("href", "/login");
  });

  it("refuses an invalid address before calling the server", async () => {
    renderAt();
    await userEvent.type(screen.getByLabelText(/email address/i), "not-an-email");
    await userEvent.click(screen.getByRole("button", { name: /send reset link/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/enter a valid email address/i);
    expect(calls).toHaveLength(0);
  });

  it("shows the server's refusal when reset is unavailable", async () => {
    response = { status: 409, body: { error: "password_reset_unavailable",
      message: "Password reset by email is not available on this deployment. Ask an owner or admin to reset your password." } };
    renderAt();
    await userEvent.type(screen.getByLabelText(/email address/i), "owner@example.com");
    await userEvent.click(screen.getByRole("button", { name: /send reset link/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/not available on this deployment/i);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows a clear rate-limit error from the server without claiming a link was sent", async () => {
    response = { status: 429, body: { error: "too_many_attempts",
      message: "Too many reset requests. Try again in 600 seconds." } };
    renderAt();
    await userEvent.type(screen.getByLabelText(/email address/i), "owner@example.com");
    await userEvent.click(screen.getByRole("button", { name: /send reset link/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Too many reset requests/i);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("is reachable from a signed-out visit to /forgot-password", async () => {
    const { App } = await import("../src/App.js");
    Object.defineProperty(window, "location", {
      value: { ...window.location, pathname: "/forgot-password", search: "", hash: "", replace: vi.fn() }, writable: true,
    });
    render(<App />);
    expect(await screen.findByRole("heading", { name: /reset your password/i })).toBeInTheDocument();
  });
});
