import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BankStatementEvidencePanel } from "../src/components/BankStatementEvidencePanel.js";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const imported = {
  id: "bsi_1", fileName: "hdfc-dec-2026.csv", sourceLabel: "HDFC current account", rowsTotal: 2,
  matchedCount: 1, unmatchedCount: 1, mismatchCount: 0, ambiguousCount: 0, alreadyMatchedCount: 0,
  ignoredDebitRows: 0, importedBy: "key_owner", importedAt: "2026-12-22T10:00:00.000Z",
};
const rowMatched = {
  id: "bsr_1", importId: "bsi_1", rowNumber: 1, utr: "401234567890", amountMinor: 149900,
  currency: "INR", creditedOn: "2026-12-20", narration: "UPI credit", reference: "ORDER-1001",
  matchState: "matched", matchedPaymentId: "p1", matchRule: "utr_and_amount",
  note: "exact UTR and amount match", matchedAt: "2026-12-22T10:00:00.000Z", matchedBy: "key_owner",
};
const rowUnmatched = {
  id: "bsr_2", importId: "bsi_1", rowNumber: 2, utr: null as string | null, amountMinor: 60000,
  currency: "INR", creditedOn: "2026-12-20", narration: "Unmatched direct credit", reference: null as string | null,
  matchState: "unmatched", matchedPaymentId: null as string | null, matchRule: null as string | null,
  note: "no exact UTR or reference match; amount-only matching is not treated as verified",
  matchedAt: null as string | null, matchedBy: null as string | null,
};
const detail = {
  imported, rows: [rowMatched, rowUnmatched],
  matches: [{
    id: "bsm_1", importId: "bsi_1", rowId: "bsr_1", paymentId: "p1", matchRule: "utr_and_amount",
    verified: true, label: "Verified bank-statement match (UTR + amount)", amountMinor: 149900,
    creditedOn: "2026-12-20", utr: "401234567890", matchedBy: "key_owner", matchedAt: "2026-12-22T10:00:00.000Z",
  }],
};

let fetchMock: ReturnType<typeof vi.fn>;
let confirmBodies: Array<Record<string, unknown>>;
let importBodies: Array<Record<string, unknown>>;

beforeEach(() => {
  confirmBodies = [];
  importBodies = [];
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url.endsWith("/api/upi/bank-statements") && method === "GET") {
      return json({ source: "live", available: true, data: [imported] });
    }
    if (url.endsWith("/api/upi/bank-statements/import") && method === "POST") {
      importBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return json({ source: "live", ...detail });
    }
    if (url.endsWith("/api/upi/bank-statements/bsi_1") && method === "GET") {
      return json({ source: "live", ...detail });
    }
    if (url.includes("/human-confirm") && method === "POST") {
      confirmBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return json({
        source: "live", human_confirmation: true, verified: false, applied_to_payment_status: false,
        label: "Human confirmation — not verified bank evidence",
      });
    }
    return json({ error: "not_found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("UPI Verification bank-statement evidence", () => {
  it("says bank evidence is Live-only in demo instead of faking an import", async () => {
    fetchMock.mockResolvedValueOnce(json({
      source: "demo", available: false, data: [],
      message: "Bank-statement import is available in the Live workspace only. Demo does not confirm payments from bank evidence.",
    }));
    render(<BankStatementEvidencePanel payments={[]} />);
    expect(await screen.findByText(/available in the Live workspace only/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Import statement" })).toBeNull();
    expect(screen.queryByRole("heading", { name: /Rows —/ })).toBeNull();
  });

  it("shows verified/unverified row labels and records human confirmation without claiming success", async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    render(<BankStatementEvidencePanel
      payments={[{ id: "p4", amount: 60000, status: "PENDING_VERIFICATION", provider: "upi_vpa" }]}
      onChanged={changed}
    />);
    expect(await screen.findByText("hdfc-dec-2026.csv")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "View rows" }));
    expect(await screen.findByText("Verified bank match")).toBeInTheDocument();
    expect(screen.getAllByText("Unmatched — not verified").length).toBeGreaterThan(0);
    expect(screen.getByText("Verified bank-statement match (UTR + amount)")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/Payment for row 2/), "p4");
    await user.click(screen.getByRole("button", { name: "Record human confirmation" }));
    await waitFor(() => expect(confirmBodies).toHaveLength(1));
    expect(confirmBodies[0]).toEqual({ payment_id: "p4" });
    expect(await screen.findByText(/Human confirmation — not verified bank evidence/i)).toBeInTheDocument();
    expect(screen.getByText(/Payment status is unchanged; this confirmation is not counted as verified routing success/i)).toBeInTheDocument();
    expect(changed).toHaveBeenCalled();
  });

  it("uploading a CSV imports it and reports the verified/unmatched breakdown", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/api/upi/bank-statements") && method === "GET") return json({ source: "live", available: true, data: [] });
      if (url.endsWith("/api/upi/bank-statements/import") && method === "POST") {
        importBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return json({ source: "live", ...detail });
      }
      return json({ error: "not_found" }, 404);
    });
    render(<BankStatementEvidencePanel payments={[]} />);
    expect(await screen.findByText("No bank statements imported yet.")).toBeInTheDocument();
    const file = new File([
      "utr,amount,currency,credited_on,narration,reference\n401234567890,1499.00,INR,2026-12-20,UPI credit,ORDER-1001\n",
    ], "statement.csv", { type: "text/csv" });
    await user.upload(screen.getByLabelText(/Credit statement CSV/i), file);
    await user.click(screen.getByRole("button", { name: "Import statement" }));
    await waitFor(() => expect(importBodies).toHaveLength(1));
    expect(importBodies[0]).toMatchObject({ file_name: "statement.csv" });
    expect(String(importBodies[0]?.csv)).toContain("401234567890");
    expect(await screen.findByText(/Imported 2 credit rows from hdfc-dec-2026.csv/i)).toBeInTheDocument();
    expect(screen.getByText("Verified bank match")).toBeInTheDocument();
  });
});
