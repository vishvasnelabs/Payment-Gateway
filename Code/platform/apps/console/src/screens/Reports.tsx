import { useEffect, useMemo, useState } from "react";
import { type Meta } from "../api.js";
import { LoadingState, PageHead } from "../components.js";

interface Column { key: string; label: string }
interface ReportResponse {
  source: "live"; generatedAt: string; report: string; title: string;
  columns: Column[]; rows: Array<Record<string, unknown>>; preview: Array<Record<string, unknown>>;
  total: number; filters: Record<string, string>; note: string;
}
interface SavedFilter {
  id: string; name: string; report: string; from: string; to: string;
  status: string; method: string; provider: string;
}

const REPORTS: Array<{ id: string; label: string; description: string }> = [
  { id: "payments", label: "Payments", description: "Live ledger payments with amount, status, provider, method and setup attribution." },
  { id: "refunds", label: "Refunds", description: "Provider refunds and own-UPI external refund evidence, clearly separated by source." },
  { id: "utr_claims", label: "UTR claims", description: "Customer-submitted UTR claims — evidence, not payment confirmation." },
  { id: "reconciliation", label: "Reconciliation runs", description: "Uploaded settlement reconciliation runs and how many fees were captured." },
  { id: "setup_performance", label: "Setup performance", description: "Live attributed payments per Checkout Studio setup; cost and retained value are estimates." },
  { id: "audit", label: "Audit trail", description: "Recorded audit events; requires the audit:read permission." },
];

const STORAGE_KEY = "nelabs.reports.savedFilters.v1";
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

function loadSaved(): SavedFilter[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => x && typeof x.id === "string") : [];
  } catch {
    return [];
  }
}

export function Reports({ meta }: { meta: Meta | null }) {
  const live = meta?.source === "live";
  const [type, setType] = useState("payments");
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(today());
  const [status, setStatus] = useState("");
  const [method, setMethod] = useState("");
  const [provider, setProvider] = useState("");
  const [saved, setSaved] = useState<SavedFilter[]>(() => loadSaved());
  const [saveName, setSaveName] = useState("");
  const [data, setData] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const params = useMemo(() => {
    const p = new URLSearchParams();
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    if (type === "payments") {
      if (status) p.set("status", status);
      if (method) p.set("method", method);
      if (provider) p.set("provider", provider);
    }
    return p;
  }, [type, from, to, status, method, provider]);

  useEffect(() => {
    if (!live) { setData(null); return; }
    let cancelled = false;
    setLoading(true); setError(null);
    void fetch(`/api/reports/${encodeURIComponent(type)}?format=json&${params.toString()}`, { credentials: "same-origin" })
      .then(async (r) => {
        const body = await r.json() as ReportResponse & { message?: string; error?: string };
        if (!r.ok) throw new Error(body.message ?? body.error ?? "The report could not be loaded.");
        return body;
      })
      .then((body) => { if (!cancelled) setData(body); })
      .catch((e) => { if (!cancelled) { setData(null); setError(e instanceof Error ? e.message : "The report could not be loaded."); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [live, type, params]);

  function download(format: "csv" | "xls" | "pdf") {
    const url = `/api/reports/${encodeURIComponent(type)}?format=${format}&${params.toString()}`;
    const a = document.createElement("a");
    a.href = url;
    a.download = "";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function persist(next: SavedFilter[]) {
    setSaved(next);
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  }

  function saveFilter() {
    const name = saveName.trim();
    if (!name) return;
    const entry: SavedFilter = {
      id: `flt_${Date.now().toString(36)}`, name, report: type, from, to,
      status: status || "", method: method || "", provider: provider || "",
    };
    persist([entry, ...saved.filter((s) => s.name.toLowerCase() !== name.toLowerCase())].slice(0, 12));
    setSaveName("");
  }

  function applyFilter(s: SavedFilter) {
    setType(s.report); setFrom(s.from); setTo(s.to);
    setStatus(s.status || ""); setMethod(s.method || ""); setProvider(s.provider || "");
  }

  const selected = REPORTS.find((r) => r.id === type) ?? REPORTS[0]!;
  const pdfTooLarge = (data?.total ?? 0) > 1500;

  return (
    <div className="stack" style={{ marginTop: 0 }}>
      <PageHead />
      {!live ? (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Reports &amp; accounting</h2>
          <p>
            Reports are available in Live mode only. Demo data is simulated and is never included in accounting exports.
          </p>
        </div>
      ) : (
        <>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Choose a report</h2>
            <div className="filter-grid" style={{ display: "grid", gap: "var(--space-3)" }}>
              <label className="field">
                <span>Report</span>
                <select className="select" value={type} onChange={(e) => setType(e.target.value)} aria-label="Report type">
                  {REPORTS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                </select>
              </label>
              <p className="hint" style={{ margin: 0 }}>{selected.description}</p>
              <div className="row" style={{ gap: "var(--space-3)", flexWrap: "wrap", alignItems: "flex-end" }}>
                <label className="field">From
                  <input className="input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
                </label>
                <label className="field">To
                  <input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
                </label>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setFrom(daysAgo(7)); setTo(today()); }}>Last 7 days</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setFrom(daysAgo(30)); setTo(today()); }}>Last 30 days</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setFrom(""); setTo(""); }}>All dates</button>
              </div>
              {type === "payments" && (
                <div className="row" style={{ gap: "var(--space-3)", flexWrap: "wrap", alignItems: "flex-end" }}>
                  <label className="field">Status
                    <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
                      <option value="">All statuses</option>
                      {["SUCCEEDED", "FAILED", "PENDING_VERIFICATION", "CREATED", "PROCESSING", "REVERSED", "REQUIRES_ACTION"].map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </label>
                  <label className="field">Method
                    <select className="select" value={method} onChange={(e) => setMethod(e.target.value)}>
                      <option value="">All methods</option>
                      <option value="upi_collect">upi_collect</option>
                      <option value="upi_intent">upi_intent</option>
                      <option value="card">card</option>
                    </select>
                  </label>
                  <label className="field">Provider
                    <input className="input" value={provider} onChange={(e) => setProvider(e.target.value)} placeholder="upi_vpa" />
                  </label>
                </div>
              )}
              <div className="row" style={{ gap: "var(--space-2)", flexWrap: "wrap", alignItems: "center" }}>
                <label className="field" style={{ flex: "1 1 220px" }}>Save this filter
                  <input className="input" value={saveName} onChange={(e) => setSaveName(e.target.value)} maxLength={48} placeholder="e.g. December UPI payments" />
                </label>
                <button type="button" className="btn btn-secondary btn-sm" onClick={saveFilter} disabled={!saveName.trim()}>Save filter</button>
              </div>
              {saved.length > 0 && (
                <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                  <span className="hint">Saved:</span>
                  {saved.map((s) => (
                    <span key={s.id} className="row" style={{ gap: 4 }}>
                      <button type="button" className="chip chip-on" onClick={() => applyFilter(s)} title={`${s.report} · ${s.from || "all"} → ${s.to || "all"}`}>{s.name}</button>
                      <button type="button" className="chip" aria-label={`Delete saved filter ${s.name}`} onClick={() => persist(saved.filter((x) => x.id !== s.id))}>✕</button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {error && <div className="banner banner-error" role="alert"><div><strong>Report failed.</strong> {error}</div></div>}

          <div className="card">
            <div className="row" style={{ flexWrap: "wrap", gap: 10, alignItems: "center" }}>
              <h2 style={{ margin: 0 }}>{data?.title ?? selected.label}</h2>
              <span className="spacer" />
              <button type="button" className="btn btn-primary btn-sm" onClick={() => download("csv")} disabled={!data || loading}>Download CSV</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => download("xls")} disabled={!data || loading}>Download Excel (.xls)</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => download("pdf")} disabled={!data || loading || pdfTooLarge}
                title={pdfTooLarge ? "PDF is limited to 1500 rows; narrow the date range or use CSV/Excel." : undefined}>Download PDF</button>
            </div>
            {loading && <div style={{ marginTop: 12 }}><LoadingState rows={3} label="Building live report…" /></div>}
            {!loading && data && (
              <>
                <p className="hint" style={{ marginTop: 10 }}>
                  {data.total.toLocaleString("en-IN")} row{data.total === 1 ? "" : "s"} · generated {new Date(data.generatedAt).toLocaleString("en-IN")} · source <strong>Live</strong>
                  {Object.keys(data.filters).length > 0 ? ` · filters: ${Object.entries(data.filters).map(([k, v]) => `${k}=${v}`).join(", ")}` : ""}
                </p>
                <p className="hint">{data.note} <details className="help-details" style={{ display: "inline-block", marginLeft: 6 }}><summary>Export formats</summary><span>CSV is UTF-8. Excel uses SpreadsheetML (.xls). PDF is ASCII-safe (₹ shown as Rs.) and limited to 1,500 rows.</span></details></p>
                <div className="table-wrap" style={{ marginTop: 10 }}>
                  <table className="table">
                    <thead><tr>{data.columns.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
                    <tbody>
                      {data.preview.length === 0 ? (
                        <tr><td colSpan={Math.max(1, data.columns.length)} className="hint">No rows match these filters.</td></tr>
                      ) : data.preview.map((row, i) => (
                        <tr key={i}>{data.columns.map((c) => <td key={c.key} className="mono" style={{ fontSize: 12 }}>{String(row[c.key] ?? "—")}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {data.total > data.preview.length && <p className="hint">Preview shows first {data.preview.length} of {data.total.toLocaleString("en-IN")} rows. Download for the full report.</p>}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
