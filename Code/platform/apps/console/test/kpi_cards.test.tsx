import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { KpiCard, pctChange } from "../src/screens/KpiCards.js";

/**
 * The KPI cards.
 *
 * Two rules matter more than the look: a figure must never sit at zero because an animation did not
 * run, and a change pill must state the direction of the change while colouring it by whether that
 * change is good — refunds falling is favourable and still a fall.
 */

beforeEach(() => {
  vi.useRealTimers();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const card = (props: Partial<Parameters<typeof KpiCard>[0]> = {}) => (
  <MemoryRouter>
    <KpiCard
      tone="orange" label="Refunded" meta="240 refunds" to="/refunds" testId="kpi"
      value={5808643} format={(n) => `₹${Math.round(n / 100000)}L`}
      change={{ value: -13.7, unit: "percent", favourable: true }}
      visual={<span />}
      {...props}
    />
  </MemoryRouter>
);

describe("kpi cards", () => {
  it("settles on the real figure even when animation frames never run", async () => {
    // A background tab throttles rAF to nothing; the count must still arrive.
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
    render(card());
    await waitFor(() => expect(screen.getByTestId("kpi")).toHaveTextContent("₹58L"), { timeout: 2500 });
  });

  it("shows the direction of the change, coloured by whether it is good", async () => {
    render(card());
    const pill = document.querySelector(".kpi-delta")!;
    // Refunds fell: the arrow points down, and the colour is the favourable one.
    expect(pill.textContent).toContain("↓");
    expect(pill.textContent).toContain("13.7%");
    expect(pill.className).toContain("up");
  });

  it("an increase in refunds is shown as up and unfavourable", async () => {
    render(card({ change: { value: 8.2, unit: "percent", favourable: false } }));
    const pill = document.querySelector(".kpi-delta")!;
    expect(pill.textContent).toContain("↑");
    expect(pill.className).toContain("down");
  });

  it("renders an em dash, not a zero, when there is no figure", async () => {
    render(card({ value: null, change: null }));
    expect(await screen.findByTestId("kpi")).toHaveTextContent("—");
    expect(screen.getByTestId("kpi").textContent).not.toContain("₹0");
    expect(document.querySelector(".kpi-delta")).toBeNull();
  });

  it("computes a change only against a baseline it can trust", () => {
    expect(pctChange(120, 100)).toBeCloseTo(20);
    expect(pctChange(80, 100)).toBeCloseTo(-20);
    // No previous period, or a zero one, means no percentage rather than infinity.
    expect(pctChange(100, 0)).toBeNull();
    expect(pctChange(Number.NaN, 10)).toBeNull();
  });
});
