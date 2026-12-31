import { useEffect, useState } from "react";
import { getJson } from "../api.js";
import { useCan } from "../auth.js";
import { money } from "../components.js";

/**
 * Bank-statement evidence panel for the Verification card.
 *
 * Live workspaces can import a credit CSV, inspect every reconciliation row, and record a
 * clearly labelled human confirmation for an unverified row. Importing never changes a
 * payment's status; only exact UTR/reference+amount matches count as verified routing
 * outcomes. Demo workspaces say plainly that bank evidence is Live-only.
 */

interface ImportSummary {
  id: string; fileName: string; sourceLabel: string; rowsTotal: number; matchedCount: number;
  unmatchedCount: number; mismatchCount: number; ambiguousCount: number; alreadyMatchedCount: number;
  ignoredDebitRows: number; importedBy: string; importedAt: string;
}
interface StatementRow {
  id: string; importId: string; rowNumber: number; utr: string | null; amountMinor: number;
  currency: "INR"; creditedOn: string; narration: string; reference: string | null;
  matchState: "unmatched" | "matched" | "amount_mismatch" | "ambiguous" | "already_matched" | "human_confirmed";
  matchedPaymentId: string | null; matchRule: string | null; note: string | null;
  varianceMinor?: number | null; varianceKind?: "underpayment" | "overpayment" | null;
  matchedAt: string | null; matchedBy: string | null;
}
interface UnresolvedRow extends StatementRow { fileName: string; sourceLabel: string; importedAt: string }
interface UnresolvedResponse {
  available?: boolean; message?: string; data?: UnresolvedRow[]; total?: number;
  summary?: { unmatched: number; amountMismatch: number; ambiguous: number; underpayment: number; overpayment: number };
}
interface StatementMatch {
  id: string; importId: string; rowId: string; paymentId: string; matchRule: string;
  verified: boolean; label: string; amountMinor: number; creditedOn: string; utr: string | null;
  matchedBy: string; matchedAt: string;
}
interface StatementDetail { imported: ImportSummary; rows: StatementRow[]; matches: StatementMatch[] }
interface ListResponse {
  source?: "live" | "demo";
  available?: boolean;
  message?: string;
  data?: ImportSummary[];
}
interface PendingPayment {
  id: string; amount: number; status: string; provider?: string; reference?: string; vpa?: string;
}

const STATE_LABEL: Record<StatementRow["matchState"], string> = {
  matched: "Verified bank match",
  human_confirmed: "Human confirmation — not verified",
  amount_mismatch: "Amount mismatch — not verified",
  ambiguous: "Ambiguous — not verified",
  already_matched: "Already verified",
  unmatched: "Unmatched — not verified",
};
const rowStateLabel = (row: StatementRow): string =>
  row.matchState === "amount_mismatch" && row.varianceKind
    ? `${row.varianceKind === "underpayment" ? "Underpayment" : "Overpayment"} — not verified`
    : STATE_LABEL[row.matchState];

async function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.readAsText(file);
  });
}

export function BankStatementEvidencePanel({
  payments,
  onChanged,
}: {
  payments: PendingPayment[];
  onChanged?: () => void;
}) {
  const canVerify = useCan("payment:verify");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [available, setAvailable] = useState(false);
  const [unavailableMessage, setUnavailableMessage] = useState<string | null>(null);
  const [imports, setImports] = useState<ImportSummary[]>([]);
  const [unresolved, setUnresolved] = useState<UnresolvedResponse | null>(null);
  const [detail, setDetail] = useState<StatementDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [sourceLabel, setSourceLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState<Record<string, string>>({});

  const loadList = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getJson<ListResponse>("/api/upi/bank-statements");
      if (res.available === false) {
        setAvailable(false);
        setUnavailableMessage(res.message ?? "Bank-statement import is available in the Live workspace only.");
        setImports([]);
        setUnresolved(null);
        setDetail(null);
      } else {
        setAvailable(true);
        setUnavailableMessage(null);
        setImports(Array.isArray(res.data) ? res.data : []);
        void loadUnresolved();
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Bank-statement evidence could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  const loadUnresolved = async () => {
    try {
      const res = await getJson<UnresolvedResponse>("/api/upi/bank-statements/unresolved");
      setUnresolved(res.available === false ? null : res);
    } catch {
      // The unresolved queue is supplementary; the import list above still remains usable.
      setUnresolved(null);
    }
  };

  useEffect(() => { void loadList(); }, []);

  const loadDetail = async (id: string) => {
    setDetailLoading(true);
    setActionError(null);
    try {
      const res = await getJson<StatementDetail>(`/api/upi/bank-statements/${encodeURIComponent(id)}`);
      if (!res?.imported || !Array.isArray(res.rows) || !Array.isArray(res.matches)) {
        throw new Error("The bank statement response was incomplete.");
      }
      setDetail(res);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "The statement detail could not be loaded.");
    } finally {
      setDetailLoading(false);
    }
  };

  const importStatement = async () => {
    if (!file || busy) return;
    setBusy(true);
    setActionError(null);
    setStatusMessage(null);
    try {
      const csv = await readFileText(file);
      if (!csv.trim()) throw new Error("The selected CSV file is empty.");
      const res = await getJson<StatementDetail & { source?: string }>("/api/upi/bank-statements/import", {
        method: "POST",
        body: JSON.stringify({
          file_name: file.name, csv,
          ...(sourceLabel.trim() ? { source_label: sourceLabel.trim() } : {}),
        }),
      });
      if (!res?.imported || !Array.isArray(res.rows) || !Array.isArray(res.matches)) {
        throw new Error("The import response was incomplete.");
      }
      setDetail({ imported: res.imported, rows: res.rows, matches: res.matches });
      setStatusMessage(
        `Imported ${res.imported.rowsTotal} credit row${res.imported.rowsTotal === 1 ? "" : "s"} from ${res.imported.fileName}: ` +
        `${res.imported.matchedCount} verified match${res.imported.matchedCount === 1 ? "" : "es"}, ` +
        `${res.imported.unmatchedCount} unmatched, ${res.imported.mismatchCount} amount mismatch, ${res.imported.ambiguousCount} ambiguous.`,
      );
      setFile(null);
      await loadList();
      await loadUnresolved();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "The bank statement could not be imported.");
    } finally {
      setBusy(false);
    }
  };

  const confirmHuman = async (row: StatementRow, paymentId: string) => {
    if (!paymentId || busy) return;
    setBusy(true);
    setActionError(null);
    setStatusMessage(null);
    try {
      const res = await getJson<{ label?: string; verified?: boolean; applied_to_payment_status?: boolean }>(
        `/api/upi/bank-statements/rows/${encodeURIComponent(row.id)}/human-confirm`,
        { method: "POST", body: JSON.stringify({ payment_id: paymentId }) },
      );
      setStatusMessage(
        `${res.label ?? "Human confirmation — not verified bank evidence"}. ` +
        "Payment status is unchanged; this confirmation is not counted as verified routing success.",
      );
      if (detail) await loadDetail(detail.imported.id);
      await loadUnresolved();
      onChanged?.();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Human confirmation could not be recorded.");
    } finally {
      setBusy(false);
    }
  };

  const pendingDirect = payments.filter((p) =>
    p.provider === "upi_vpa" && !["SUCCEEDED", "FAILED", "REVERSED"].includes(p.status));

  return (
    <div className="upi-verif-group upi-bank-evidence" aria-label="Bank statement evidence">
      <div className="upi-subhead-row">
        <div>
          <h3 className="upi-subhead">Bank statement evidence</h3>
          <p className="upi-subtext">
            Import a credit CSV to reconcile direct-UPI payments. Only exact UTR+amount or unique
            reference+amount matches become verified evidence; nothing here changes payment status.
          </p>
        </div>
      </div>

      {loading && <p className="upi-empty-inline" role="status">Loading bank statement evidence…</p>}
      {!loading && loadError && (
        <div className="banner banner-error" role="alert">
          <p>Bank statement evidence could not be loaded: {loadError}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadList()}>Retry</button>
        </div>
      )}
      {!loading && !loadError && !available && (
        <div className="upi-empty-inline" role="note">
          <span className="upi-status-dot" aria-hidden="true" />
          {unavailableMessage}
        </div>
      )}

      {!loading && !loadError && available && (
        <>
          {canVerify && (
            <div className="upi-bank-import">
              <label className="upi-field" htmlFor="upi-bank-file">
                <span className="upi-field-label">Credit statement CSV</span>
                <input
                  id="upi-bank-file"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setFile(f);
                    if (f && !sourceLabel) setSourceLabel(f.name.replace(/\.csv$/i, ""));
                    setActionError(null);
                  }}
                  disabled={busy}
                />
              </label>
              <label className="upi-field" htmlFor="upi-bank-source">
                <span className="upi-field-label">Statement source label (optional)</span>
                <input
                  id="upi-bank-source"
                  className="input"
                  value={sourceLabel}
                  maxLength={120}
                  onChange={(e) => setSourceLabel(e.target.value)}
                  placeholder="HDFC current account Dec 2026"
                  disabled={busy}
                />
              </label>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void importStatement()}
                disabled={!file || busy}
              >
                {busy ? "Working…" : "Import statement"}
              </button>
              <p className="studio-hint">
                Required columns: <code>amount</code> (INR decimal) or <code>amount_minor</code>,{" "}
                <code>currency</code> (INR), <code>credited_on</code> (YYYY-MM-DD), plus{" "}
                <code>utr</code>, <code>reference</code> or <code>narration</code>. Any malformed row
                rejects the whole import; no partial evidence is stored.
              </p>
            </div>
          )}
          {actionError && <p className="upi-inline-error" role="alert">{actionError}</p>}
          {statusMessage && <p className="upi-verifier-note" role="status">{statusMessage}</p>}

          {unresolved && (unresolved.data?.length ?? 0) > 0 && unresolved.summary && (
            <div className="upi-bank-detail" aria-label="Unresolved bank credits">
              <div className="upi-subhead-row">
                <div>
                  <h4 className="upi-subhead">Unresolved bank credits</h4>
                  <p className="upi-subtext">
                    {unresolved.summary.unmatched} unmatched · {unresolved.summary.underpayment} underpayment · {unresolved.summary.overpayment} overpayment · {unresolved.summary.ambiguous} ambiguous.
                    These are not verified evidence and never mark a payment paid.
                  </p>
                </div>
              </div>
              <div className="table-wrap upi-table-wrap upi-responsive-table">
                <table className="ref upi-data-table">
                  <thead><tr><th>Statement</th><th>Row</th><th>Credit</th><th>Issue</th><th>Evidence / note</th><th /></tr></thead>
                  <tbody>
                    {(unresolved.data ?? []).slice(0, 50).map((row) => (
                      <tr key={row.id}>
                        <td data-label="Statement"><strong>{row.fileName}</strong><span className="upi-vpa-sub">{row.sourceLabel} · {new Date(row.importedAt).toLocaleDateString("en-IN")}</span></td>
                        <td data-label="Row">#{row.rowNumber}</td>
                        <td data-label="Credit" className="num">{money(row.amountMinor)}<span className="upi-vpa-sub">{row.creditedOn}</span></td>
                        <td data-label="Issue">
                          <span className="tag warn">{rowStateLabel(row)}</span>
                          {row.matchState === "amount_mismatch" && row.varianceMinor !== null && row.varianceMinor !== undefined ? (
                            <span className="upi-vpa-sub">{row.varianceMinor < 0 ? "Short by " : "Extra "}{money(Math.abs(row.varianceMinor))}</span>
                          ) : null}
                        </td>
                        <td data-label="Evidence" className="upi-decision-cell"><span className="upi-decision-meta">{row.reference || row.utr || row.narration || row.note || "—"}</span></td>
                        <td data-label="Actions">
                          <button type="button" className="upi-inline-link upi-inline-button" disabled={detailLoading} onClick={() => void loadDetail(row.importId)}>Open statement</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {(unresolved.total ?? 0) > 50 && <p className="studio-hint">Showing first 50 of {unresolved.total} unresolved rows.</p>}
            </div>
          )}

          <div className="upi-bank-import-list">
            {imports.length === 0 ? (
              <div className="upi-empty-inline">
                <span className="upi-status-dot" aria-hidden="true" />
                No bank statements imported yet.
              </div>
            ) : (
              <div className="table-wrap upi-table-wrap upi-responsive-table">
                <table className="ref upi-data-table">
                  <thead><tr><th>Statement</th><th>Imported</th><th>Rows</th><th>Verified</th><th>Unmatched / issues</th><th>Actions</th></tr></thead>
                  <tbody>
                    {imports.map((imp) => (
                      <tr key={imp.id}>
                        <td data-label="Statement"><strong>{imp.fileName}</strong><span className="upi-vpa-sub">{imp.sourceLabel}</span></td>
                        <td data-label="Imported" className="muted">{new Date(imp.importedAt).toLocaleString("en-IN")}</td>
                        <td data-label="Rows">{imp.rowsTotal}</td>
                        <td data-label="Verified">{imp.matchedCount}</td>
                        <td data-label="Unmatched / issues">{imp.unmatchedCount} unmatched · {imp.mismatchCount} mismatch · {imp.ambiguousCount} ambiguous</td>
                        <td data-label="Actions">
                          <button type="button" className="upi-inline-link upi-inline-button"
                            disabled={detailLoading} onClick={() => void loadDetail(imp.id)}>
                            {detail?.imported.id === imp.id ? "Refresh" : "View rows"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {detailLoading && <p className="upi-empty-inline" role="status">Loading statement rows…</p>}
          {detail && (
            <div className="upi-bank-detail" aria-label={`Statement ${detail.imported.fileName} rows`}>
              <div className="upi-subhead-row">
                <div>
                  <h4 className="upi-subhead">Rows — {detail.imported.fileName}</h4>
                  <p className="upi-subtext">
                    {detail.imported.matchedCount} verified match{detail.imported.matchedCount === 1 ? "" : "es"} ·{" "}
                    {detail.imported.unmatchedCount} unmatched · {detail.imported.mismatchCount} amount mismatch ·{" "}
                    {detail.imported.ambiguousCount} ambiguous
                    {detail.imported.ignoredDebitRows > 0 ? ` · ${detail.imported.ignoredDebitRows} debit row(s) ignored` : ""}.
                    Human confirmation is labelled and excluded from verified success.
                  </p>
                </div>
              </div>
              <div className="table-wrap upi-table-wrap upi-responsive-table">
                <table className="ref upi-data-table">
                  <thead><tr><th>Row</th><th>Credit</th><th>UTR / reference</th><th>State</th><th>Evidence / note</th><th>Actions</th></tr></thead>
                  <tbody>
                    {detail.rows.map((row) => {
                      const candidates = pendingDirect.filter((p) => Number(p.amount) === row.amountMinor);
                      const canHuman = canVerify && ["unmatched", "amount_mismatch", "ambiguous"].includes(row.matchState);
                      const match = detail.matches.find((m) => m.rowId === row.id);
                      return (
                        <tr key={row.id}>
                          <td data-label="Row">#{row.rowNumber}</td>
                          <td data-label="Credit" className="num">{money(row.amountMinor)}<span className="upi-vpa-sub">{row.creditedOn}</span></td>
                          <td data-label="UTR / reference">
                            <div className="upi-cell-stack">
                              {row.utr ? <span className="mono upi-utr">{row.utr}</span> : null}
                              <span className="upi-ref-text">{row.reference || row.narration || "—"}</span>
                            </div>
                          </td>
                          <td data-label="State">
                            <span className={`tag ${row.matchState === "matched" ? "ok" : row.matchState === "human_confirmed" ? "quiet" : "warn"}`}>
                              {rowStateLabel(row)}
                            </span>
                            {row.matchState === "amount_mismatch" && row.varianceMinor !== null && row.varianceMinor !== undefined ? (
                              <span className="upi-vpa-sub">{row.varianceMinor < 0 ? "Short by " : "Extra "}{money(Math.abs(row.varianceMinor))}</span>
                            ) : null}
                          </td>
                          <td data-label="Evidence" className="upi-decision-cell">
                            <div className="upi-cell-stack">
                              <span className="upi-decision-meta">{match?.label ?? row.note ?? "—"}</span>
                              {row.matchedPaymentId ? <span className="upi-vpa-sub">payment {row.matchedPaymentId}</span> : null}
                            </div>
                          </td>
                          <td data-label="Actions" className="upi-actions-cell">
                            {canHuman && candidates.length > 0 ? (
                              <span className="upi-bank-confirm-actions">
                                <select
                                  className="select"
                                  aria-label={`Payment for row ${row.rowNumber}`}
                                  value={selection[row.id] ?? ""}
                                  onChange={(e) => setSelection({ ...selection, [row.id]: e.target.value })}
                                  disabled={busy}
                                >
                                  <option value="">Choose direct payment…</option>
                                  {candidates.map((p) => (
                                    <option key={p.id} value={p.id}>{p.id} · {money(Number(p.amount))} · {p.status}</option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  disabled={busy || !selection[row.id]}
                                  onClick={() => void confirmHuman(row, selection[row.id] ?? "")}
                                >
                                  Record human confirmation
                                </button>
                                <span className="studio-hint">Not verified bank evidence; payment status stays unchanged.</span>
                              </span>
                            ) : <span className="studio-muted">—</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
