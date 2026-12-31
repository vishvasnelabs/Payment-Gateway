import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { DeveloperGuide } from "../src/screens/DeveloperGuide.js";

beforeEach(() => window.localStorage.clear());
afterEach(() => { cleanup(); window.localStorage.clear(); });

describe("developer setup guide", () => {
  it("scopes the guide to website connection only with a clear 4-step path", async () => {
    render(<MemoryRouter><DeveloperGuide /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Connect your website" })).toBeInTheDocument();
    expect(screen.getByText(/Start with step 1/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Create a server key" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Allow your store as a return address" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Send customers to Nelabs Checkout" })).toBeInTheDocument();
    expect(screen.getAllByText(/Checkout Studio/).length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Receive updates and verify payments" })).toBeInTheDocument();
    expect(screen.getByText(/Website connection only/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open UPI collections" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Providers \(optional\)/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Create API key" })).toHaveAttribute("href", "/keys");
    expect(screen.getAllByRole("button", { name: "Copy developer brief" }).length).toBeGreaterThan(0);
    expect(screen.getByText(/Not technical\?/)).toBeInTheDocument();
    expect(screen.getAllByText(/For your developer \/ technical details/).length).toBeGreaterThan(0);
  });

  it("saves checklist progress in this browser and can reset it", async () => {
    render(<MemoryRouter><DeveloperGuide /></MemoryRouter>);
    const step1 = screen.getByLabelText("Step 1").querySelector("input[type=checkbox]")!;
    await userEvent.click(step1);
    expect(await screen.findByText("1 of 4 steps checked")).toBeInTheDocument();
    expect(window.localStorage.getItem("nelabs.developerGuide.v3")).toContain('"key":true');
    await userEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(await screen.findByText(/Start with step 1/)).toBeInTheDocument();
  });
});
