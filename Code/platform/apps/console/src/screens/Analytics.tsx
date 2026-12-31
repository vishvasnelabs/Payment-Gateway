import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useLocation } from "react-router-dom";
import { useApi, type Meta } from "../api.js";
import { LoadingState, ErrorState, TrendChart, money, moneyCompact, percent, countOf } from "../components.js";

/**
 * Analytics computed from our own ledger.
 *
 * No OLAP store, no sampled numbers. Every figure here is the same rows the Payments page
 * lists, grouped three ways, so a merchant can check one against the other and find the
 * same total.
 */

interface Group {
  name: string; count: number; volume: number; succeeded: number; failed: number;
  decided: number; successRate: number | null;
}

interface Payload {
  source: "live" | "demo";
  generatedAt: string;
  days: number;
  truncated?: boolean;
  totals: {
    count: number; volume: number; succeeded: number; failed: number;
    decided: number; successRate: number | null; averageTicket: number;
  };
  byDay: Array<{ date: string; count: number; volume: number; succeeded: number; failed: number }>;
  byProvider: Group[];
  byMethod: Group[];
  statusMix: Array<{ status: string; count: number; share: number }>;
}

const RANGES = [7, 30, 90] as const;
type Tab = "overview" | "providers" | "methods";
const TAB_LABEL: Record<Tab, string> = { overview: "Overview", providers: "Providers", methods: "Methods" };

const METHOD_LABEL: Record<string, string> = {
  upi_collect: "UPI collect", upi_intent: "UPI intent", upi_qr: "UPI QR", card: "Card", netbanking: "Net banking",
};

export function Analytics({ meta }: { meta: Meta | null }) {
  const { pathname } = useLocation();
  // Two screens live under /analytics and they answer different questions. One shared "Analytics"
  // heading meant the page could not tell you which question you had opened.
  const heading = "Payment analytics";
  const [params, setParams] = useSearchParams();
  const days = Number(params.get("days") ?? 30);
  const [tab, setTab] = useState<Tab>("overview");
  const res = useApi<Payload>(`/api/analytics?days=${days}`);

  const d = res.data;
  const maxShare = useMemo(() => Math.max(0.0001, ...(d?.statusMix.map((s) => s.share) ?? [0])), [d]);

  if (res.state === "loading") return <div className="card"><LoadingState rows={6} label="Computing analytics…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not compute analytics" message={res.error ?? "unknown error"} onRetry={res.reload} /></div>;
  if (!d) return null;

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1>{heading}</h1>
          <p className="sub">
            Computed from the payment ledger — {countOf(d.totals.count)} payments in the last {d.days} days
            {d.truncated ? ", partial read" : ""}.
          </p>
        </div>
        <div className="range" role="group" aria-label="Reporting period">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              className={`range-btn${days === r ? " is-on" : ""}`}
              aria-pressed={days === r}
              onClick={() => { const next = new URLSearchParams(params); next.set("days", String(r)); setParams(next); }}
            >
              Last {r} days
            </button>
          ))}
        </div>
      </div>

      <div className="kpi-grid" style={{ marginBottom: 18 }}>
        <div className="kpi-ref"><div className="kpi-label">Processed volume</div><div className="kpi-value">{moneyCompact(d.totals.volume)}</div><div className="kpi-meta">in the last {d.days} days</div></div>
        <div className="kpi-ref"><div className="kpi-label">Payments</div><div className="kpi-value">{countOf(d.totals.count)}</div><div className="kpi-meta">{countOf(d.totals.succeeded)} succeeded · {countOf(d.totals.failed)} failed</div></div>
        <div className="kpi-ref"><div className="kpi-label">Average ticket</div><div className="kpi-value">{money(d.totals.averageTicket)}</div><div className="kpi-meta">per payment in this period</div></div>
      </div>

      <div className="tabs" role="tablist" aria-label="Analytics view">
        {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
          <button key={t} role="tab" type="button" aria-selected={tab === t}
            className={`tab${tab === t ? " is-on" : ""}`} onClick={() => setTab(t)}>
            {TAB_LABEL[t]}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <>
          <div className="panel" style={{ marginBottom: 18 }}>
            <div className="panel-head"><h2>Volume by day</h2><span className="caption">{d.source === "demo" ? "demo ledger" : "live ledger"}</span></div>
            {d.byDay.every((x) => x.count === 0) ? (
              <p className="empty-note" style={{ padding: "0 16px 16px" }}>No payments in this period.</p>
            ) : (
              <div className="chart-wrap"><TrendChart data={d.byDay} /></div>
            )}
          </div>

          <div className="panel">
            <div className="panel-head"><h2>Status mix</h2><span className="caption">share of payments</span></div>
            <ul className="mix" style={{ padding: "0 16px 16px" }}>
              {d.statusMix.map((s) => (
                <li key={s.status}>
                  <span className="mix-label">{s.status.replace(/_/g, " ").toLowerCase()}</span>
                  <span className="mix-bar"><span style={{ width: `${(s.share / maxShare) * 100}%` }} /></span>
                  <span className="mix-num">{countOf(s.count)} · {percent(s.share)}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      {(tab === "providers" || tab === "methods") && (
        <div className="panel">
          <div className="panel-head">
            <h2>{tab === "providers" ? "By provider" : "By method"}</h2>
            <span className="caption">{tab === "providers" ? d.byProvider.length : d.byMethod.length} groups</span>
          </div>
          <div className="table-wrap">
            <table className="ref">
              <thead>
                <tr>
                  <th>{tab === "providers" ? "Provider" : "Method"}</th>
                  <th className="num">Payments</th><th className="num">Volume</th>
                  <th className="num">Succeeded</th><th className="num">Failed</th>
                </tr>
              </thead>
              <tbody>
                {(tab === "providers" ? d.byProvider : d.byMethod).map((g) => (
                  <tr key={g.name}>
                    <td className="mono">{tab === "methods" ? (METHOD_LABEL[g.name] ?? g.name) : g.name}</td>
                    <td className="num">{countOf(g.count)}</td>
                    <td className="num">{money(g.volume)}</td>
                    <td className="num">{countOf(g.succeeded)}</td>
                    <td className="num">{countOf(g.failed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {tab === "providers" && d.byProvider.some((g) => g.name === "unrouted") && (
            <p className="hint" style={{ margin: "10px 14px 14px" }}>
              <strong>unrouted</strong> is not a provider: those payments never reached one.
            </p>
          )}
        </div>
      )}

      {meta?.source === "demo" && (
        <p className="hint" style={{ marginTop: 12 }}>Demo figures come from the generated ledger, not from a provider.</p>
      )}
    </div>
  );
}
