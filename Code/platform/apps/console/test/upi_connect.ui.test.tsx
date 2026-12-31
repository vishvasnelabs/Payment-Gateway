import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { UpiAdapterConnect } from "../src/screens/UpiAdapterConnect.js";

/**
 * The connect wizard.
 *
 * What matters here is what it refuses and what it does on failure: a gated capability must be
 * unselectable, and a rejected credential must leave the user on the credentials step with nothing
 * looking granted.
 */

const mount = () =>
  render(
    <MemoryRouter initialEntries={["/connectors/upi-adapter/connect"]}>
      <Routes>
        <Route path="/connectors/upi-adapter/connect" element={<UpiAdapterConnect meta={null} />} />
        <Route path="/connectors/upi-adapter" element={<div>adapter home</div>} />
      </Routes>
    </MemoryRouter>,
  );

const caps = {
  source: "demo", environment: "sandbox", connectable: ["razorpay"],
  capabilities: [
    { id: "upi_collect", label: "UPI Collect", available: true, reason: null },
    { id: "utr_verification", label: "UTR verification", available: false, reason: "no verifier is bound to a connection" },
    { id: "upi_intent", label: "UPI Intent", available: false, reason: "no provider in this engine pin declares an intent channel" },
  ],
};

let posts: Array<Record<string, unknown>> = [];
let failNext = false;

beforeEach(() => {
  posts = []; failNext = false;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/api/upi/capabilities")) {
      return new Response(JSON.stringify(caps), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.includes("/api/upi/connections") && init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      if (failNext) {
        return new Response(JSON.stringify({ error: "unsupported_provider", message: "phonepe_pg cannot be verified by this build" }),
          { status: 422, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ connection: { id: "pc_1" }, permissions: [{ method: "upi_collect" }],
        can_verify: "razorpay", cannot_verify: null }), { status: 201, headers: { "content-type": "application/json" } });
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("connect wizard", () => {
  it("shows a gated capability disabled, with the reason, and cannot select it", async () => {
    mount();
    const intent = await screen.findByRole("button", { name: /UPI Intent/i });
    expect(intent).toBeDisabled();
    expect(intent).toHaveTextContent(/engine pin/);
  });

  it("walks collect → provider → credentials and posts what it collected", async () => {
    mount();
    await userEvent.click(await screen.findByRole("button", { name: /UPI Collect/i }));
    await userEvent.click(await screen.findByRole("radio", { name: /Razorpay/i }));
    await userEvent.click(screen.getByRole("button", { name: /Continue/i }));

    await userEvent.type(screen.getByLabelText(/^Key id$/i), "rzp_test_9k");
    await userEvent.type(screen.getByLabelText(/^Key secret$/i), "shh");
    await userEvent.click(screen.getByRole("button", { name: /Verify and connect/i }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ provider: "razorpay", env: "test", key_id: "rzp_test_9k", methods: ["upi_collect"] });
    expect(await screen.findByText(/connected\./i)).toBeInTheDocument();
    expect(screen.getByText(/1 permission\(s\) granted/i)).toBeInTheDocument();
  });

  it("stays on the credentials step when the provider refuses, and says nothing was connected", async () => {
    failNext = true;
    mount();
    await userEvent.click(await screen.findByRole("button", { name: /UPI Collect/i }));
    await userEvent.click(await screen.findByRole("radio", { name: /Razorpay/i }));
    await userEvent.click(screen.getByRole("button", { name: /Continue/i }));
    await userEvent.type(screen.getByLabelText(/^Key id$/i), "rzp_test_9k");
    await userEvent.type(screen.getByLabelText(/^Key secret$/i), "bad");
    await userEvent.click(screen.getByRole("button", { name: /Verify and connect/i }));

    expect(await screen.findByText(/nothing was connected/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Key id$/i)).toBeInTheDocument();   // still on step 3
    expect(screen.queryByText(/permission\(s\) granted/i)).not.toBeInTheDocument();
  });
});
