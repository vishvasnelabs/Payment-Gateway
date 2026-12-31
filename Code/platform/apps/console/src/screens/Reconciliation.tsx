import { useState } from "react";
import { Link } from "react-router-dom";
import { getJson, useApi, type Meta } from "../api.js";
import { Kpi, PartialBanner, countOf, money, relative, PageHead } from "../components.js";

interface Row {
  providerRef?: string; utr?: string; amount: number; currency?: string;
  settledOn?: string; narration?: string;
}

interface Report {
  file: { rows: number; total: number; currency: string | null };
  summary: {
    matched: number; matchedWeak: number; amountMismatch: number; duplicatesInFile: number;
    settledNotRecorded: number; recordedNotSettled: number;
    settledTotal: number; matchedTotal: number; unaccountedTotal: number;
  };
  matched: Array<{ row: Row; paymentId: string; outcome: string }>;
  amountMismatch: Array<{ row: Row; paymentId: string; difference: number }>;
  duplicatesInFile: Array<{ row: Row; firstSeen: Row }>;
  settledNotRecorded: Row[];
  recordedNotSettled: Array<{ id: string; amount: number; reference?: string; createdAt?: string }>;
  skipped: Array<{ line: number; reason: string }>;
  verdict: "clean" | "attention" | "shortfall";
  headline: string;
}

type State =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "done"; report: Report }
  | { kind: "error"; message: string };

const label = (r: Row) => r.utr || r.providerRef || r.narration || "—";

interface RunSummary {
  id: string; sourceName: string; fileName: string; rowsTotal: number; matched: number;
  unmatched: number; mismatched: number; proposed: number; createdAt: string;
}
interface Proposal {
  id: string; runId: string; paymentId: string; providerRef: string; currentStatus: string;
  proposedStatus: string; amount: number; reason: string; state: string;
}

export function Reconciliation({ meta }: { meta: Meta | null }) {
  const [csv, setCsv] = useState("");
  const runs = useApi<{ runs: RunSummary[]; proposals: Proposal[] }>("/api/reconciliation/runs");
  const [runNote, setRunNote] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null);

  async function recordRun() {
    setRunNote(null);
    try {
      const out = await getJson<{ run: RunSummary; proposals: Proposal[] }>("/api/reconciliation/runs", {
        method: "POST", body: JSON.stringify({ csv, source_name: "Settlement file" }),
      });
      setRunNote(`Run recorded: ${out.run.matched} matched · ${out.run.unmatched} unmatched · ${out.run.mismatched} mismatched · ${out.run.proposed} proposal(s). Nothing was changed.`);
      runs.reload();
    } catch (e) {
      setRunNote((e as Error).message);
    }
  }

  async function decide(id: string, approve: boolean) {
    setDeciding(id);
    setRunNote(null);
    try {
      const out = await getJson<{ applied: boolean; note?: string }>(`/api/reconciliation/proposals/${encodeURIComponent(id)}/${approve ? "approve" : "reject"}`, { method: "POST" });
      setRunNote(approve
        ? (out.applied ? "Approved: the payment now reflects the settlement evidence." : "Approved.")
        : "Rejected: the payment is unchanged.");
      runs.reload();
    } catch (e) {
      setRunNote((e as Error).message);
    } finally {
      setDeciding(null);
    }
  }
  const [state, setState] = useState<State>({ kind: "idle" });

  async function run() {
    setState({ kind: "busy" });
    try {
      const report = await getJson<Report>("/api/reconciliation", {
        method: "POST",
        body: JSON.stringify({ csv }),
      });
      setState({ kind: "done", report });
    } catch (error) {
      setState({ kind: "error", message: (error as Error).message });
    }
  }

  async function readFile(file: File) {
    const text = await file.text();
    setCsv(text);
    setState({ kind: "idle" });
  }

  return (
    <div className="stack" style={{ marginTop: 0 }}>
      <PageHead />
      <div className="card">
        <p className="hint" style={{ marginTop: 0 }}>
          Paste or upload the settlement file your provider sends. Each line is traced to a
          recorded payment. This reads only — it never moves money or alters a payment.
        </p>

        <div className="row" style={{ gap: "var(--space-3)", alignItems: "center", marginBottom: "var(--space-3)" }}>
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label="Settlement file"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void readFile(f); }}
          />
          <span className="hint">CSV with an amount column; UTR, reference, date and narration are used when present.</span>
        </div>

        <textarea
          className="input"
          aria-label="Settlement CSV"
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          rows={6}
          placeholder={"utr,amount,settlement_date,narration\nUTR123,500.00,2026-12-09,INV-1042"}
          style={{ width: "100%", fontFamily: "var(--font-mono)", fontSize: 12, height: "auto", padding: "10px 12px" }}
        />

        <div className="row" style={{ marginTop: "var(--space-3)" }}>
          <button className="btn btn-primary" onClick={run} disabled={state.kind === "busy" || csv.trim() === ""}>
            {state.kind === "busy" ? "Reconciling…" : "Reconcile"}
          </button>
          {state.kind === "done" && (
            <button className="btn btn-secondary" onClick={() => { setCsv(""); setState({ kind: "idle" }); }}>Clear</button>
          )}
        </div>

        {state.kind === "error" && (
          <div className="card" role="alert" style={{ marginTop: "var(--space-3)", borderColor: "var(--colour-danger)" }}>
            <strong>Reconciliation did not run</strong>
            <p style={{ margin: "var(--space-2) 0 0" }}>{state.message}</p>
            <p className="hint" style={{ marginBottom: 0 }}>A run that failed is not a clean run.</p>
          </div>
        )}
      </div>

      {state.kind === "done" && (() => {
        const r = state.report;
        const clean = r.verdict === "clean";
        return (
          <>
            {!clean && (
              <PartialBanner
                what={`${r.headline} Nothing here has been changed — review the lists below before treating the period as reconciled.`}
              />
            )}

            <div className="grid kpis">
              <Kpi label="Settled lines" value={countOf(r.file.rows)} meta={money(r.file.total)} to="/reconciliation" />
              <Kpi label="Matched" value={countOf(r.summary.matched)} meta={`${money(r.summary.matchedTotal)}${r.summary.matchedWeak > 0 ? ` · ${r.summary.matchedWeak} weak` : ""}`} to="/reconciliation" />
              <Kpi label="Settled, no payment" value={countOf(r.summary.settledNotRecorded)} meta={money(r.summary.unaccountedTotal)} to="/reconciliation" />
              <Kpi label="Succeeded, not settled" value={countOf(r.summary.recordedNotSettled)} meta="money we expected" to="/payments?status=SUCCEEDED" />
              <Kpi label="Amount mismatches" value={countOf(r.summary.amountMismatch)} meta="same reference, different money" to="/reconciliation" />
              <Kpi label="Duplicates in file" value={countOf(r.summary.duplicatesInFile)} meta="ignored after the first" to="/reconciliation" />
            </div>

            {r.summary.amountMismatch > 0 && (
              <div className="card">
                <h3 style={{ marginTop: 0 }}>Amount mismatches</h3>
                <table className="table">
                  <thead><tr><th>Settlement line</th><th>Payment</th><th>Settled</th><th>Difference</th></tr></thead>
                  <tbody>
                    {r.amountMismatch.map((m, i) => (
                      <tr key={i}>
                        <td className="mono">{label(m.row)}</td>
                        <td><Link to={`/payments/${encodeURIComponent(m.paymentId)}`}>{m.paymentId}</Link></td>
                        <td>{money(m.row.amount)}</td>
                        <td style={{ color: m.difference < 0 ? "var(--colour-danger)" : "var(--colour-warning)" }}>{money(m.difference)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {r.summary.settledNotRecorded > 0 && (
              <div className="card">
                <h3 style={{ marginTop: 0 }}>Settled with no payment recorded</h3>
                <p className="hint" style={{ marginTop: 0 }}>Money arrived that the platform cannot trace to a payment.</p>
                <table className="table">
                  <thead><tr><th>Reference</th><th>Amount</th><th>Date</th><th>Narration</th></tr></thead>
                  <tbody>
                    {r.settledNotRecorded.slice(0, 50).map((row, i) => (
                      <tr key={i}>
                        <td className="mono">{label(row)}</td>
                        <td>{money(row.amount)}</td>
                        <td>{row.settledOn ?? "—"}</td>
                        <td>{row.narration ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {r.summary.recordedNotSettled > 0 && (
              <div className="card">
                <h3 style={{ marginTop: 0 }}>Succeeded but not in the settlement file</h3>
                <p className="hint" style={{ marginTop: 0 }}>The payment is marked successful, but no money for it appears in this file.</p>
                <table className="table">
                  <thead><tr><th>Payment</th><th>Reference</th><th>Amount</th></tr></thead>
                  <tbody>
                    {r.recordedNotSettled.slice(0, 50).map((p) => (
                      <tr key={p.id}>
                        <td><Link to={`/payments/${encodeURIComponent(p.id)}`}>{p.id}</Link></td>
                        <td className="mono">{p.reference ?? "—"}</td>
                        <td>{money(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {r.skipped.length > 0 && (
              <div className="card">
                <h3 style={{ marginTop: 0 }}>Lines not read</h3>
                <p className="hint" style={{ marginTop: 0 }}>These rows were skipped, so they are not part of the result either way.</p>
                <ul style={{ margin: 0, paddingLeft: "1.2em" }}>
                  {r.skipped.slice(0, 20).map((s, i) => <li key={i}>Line {s.line}: {s.reason}</li>)}
                </ul>
              </div>
            )}

            {clean && (
              <div className="card">
                <h3 style={{ marginTop: 0 }}>Clean</h3>
                <p style={{ margin: 0 }}>{r.headline} No mismatches, no unaccounted money, no missing settlements.</p>
              </div>
            )}
          </>
        );
      })()}

      <div className="panel" style={{ marginTop: 18 }}>
        <div className="panel-head">
          <h2>Settlement runs</h2>
          <span className="caption">matching is automatic; decisions are signed</span>
        </div>

        {runNote && <div className="banner banner-info" role="status" style={{ margin: "0 14px 12px" }}><div>{runNote}</div></div>}

        <div style={{ padding: "0 14px 12px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="btn btn-secondary btn-sm" disabled={!csv.trim()} onClick={recordRun}>
            Record this file as a run
          </button>
          <span className="hint">Stores the run and its proposals. It does not change any payment.</span>
        </div>

        {(runs.data?.proposals ?? []).length > 0 ? (
          <div className="table-wrap" style={{ marginBottom: 10 }}>
            <table className="ref">
              <thead><tr><th>Payment</th><th>Proposed</th><th className="num">Amount</th><th>Because</th><th /></tr></thead>
              <tbody>
                {(runs.data?.proposals ?? []).map((p) => (
                  <tr key={p.id}>
                    <td><Link className="mono" to={`/payments/${encodeURIComponent(p.paymentId)}`}>{p.paymentId}</Link>
                      <span className="mono" style={{ display: "block", fontSize: 11.5, color: "#98A2B3" }}>{p.currentStatus} → {p.proposedStatus}</span></td>
                    <td><span className="tag info">{p.proposedStatus}</span></td>
                    <td className="num">{money(p.amount)}</td>
                    <td style={{ maxWidth: 380 }}>{p.reason}</td>
                    <td className="num">
                      <span style={{ display: "inline-flex", gap: 8 }}>
                        <button type="button" className="link-btn" disabled={deciding === p.id} onClick={() => decide(p.id, true)}>Approve</button>
                        <button type="button" className="link-btn" disabled={deciding === p.id} onClick={() => decide(p.id, false)}>Reject</button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="empty-note" style={{ margin: "0 14px 14px" }}>No proposals waiting. A proposal appears only when a certain match lands on a payment still awaiting an outcome.</p>}

        {(runs.data?.runs ?? []).length > 0 && (
          <div className="table-wrap">
            <table className="ref">
              <thead><tr><th>Run</th><th className="num">Rows</th><th className="num">Matched</th><th className="num">Unmatched</th><th className="num">Mismatched</th><th className="num">Proposed</th><th>When</th></tr></thead>
              <tbody>
                {(runs.data?.runs ?? []).map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{r.id}</td>
                    <td className="num">{r.rowsTotal}</td>
                    <td className="num">{r.matched}</td>
                    <td className="num">{r.unmatched}</td>
                    <td className="num">{r.mismatched}</td>
                    <td className="num">{r.proposed}</td>
                    <td title={r.createdAt}>{relative(r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {meta?.source === "demo" && (
        <p className="hint">Demo runs are computed against the demo ledger and kept in this console's memory.</p>
      )}
    </div>
  );
}
