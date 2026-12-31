import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PageHead } from "../src/components.js";

/**
 * One heading per page.
 *
 * The bug this guards: the shell printed a heading from its own title map and the screen printed
 * another, so /orchestration/routing-rules said "Routing rules" twice. Headings belong to the
 * screen, and the title map is shared so the two can never disagree.
 */

const at = (path: string) => render(<MemoryRouter initialEntries={[path]}><PageHead /></MemoryRouter>);

describe("page heading", () => {
  it("renders exactly one h1, from the shared title map", () => {
    at("/orchestration/routing-rules");
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]!.textContent).toBe("Routing rules");
    expect(screen.getByText("How a payment picks a provider")).toBeInTheDocument();
  });

  it("has one analytics screen, since the success-rate variant was removed", () => {
    at("/analytics/payments");
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]!.textContent).toBe("Payment analytics");
  });

  it("lets a screen override the copy and keep its own actions", () => {
    render(
      <MemoryRouter initialEntries={["/refunds"]}>
        <PageHead title="Refunds" sub="Provider outcomes">
          <button type="button">Export</button>
        </PageHead>
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Refunds");
    expect(screen.getByRole("button", { name: /export/i })).toBeInTheDocument();
  });
});
