import { useSearchParams, Link } from "react-router-dom";
import { useApi } from "../api.js";
import { LoadingState, ErrorState, percent, countOf } from "../components.js";

/**
 * Provider performance.
 *
 * Everything here comes from the merchant's own payments: how many each provider decided, how many it
 * approved, and what it can take over UPI. Nothing is invented — there is no latency or uptime because
 * nothing measures them, and a provider outside the payment path is shown as not measured rather than
 * scored on a ledger it never touched.
 */

interface FlowFact { flow: string; state: "usable" | "blocked" | "unavailable" }

interface ProviderPerformance {
  provider: string;
  decided: number; succeeded: number; failed: number;
  successRate: number | null;
  signal: "strong" | "mixed" | "weak" | "thin_sample" | "no_data" | "not_measured";
  category: string;
  inPaymentPath: boolean;
  lastFailureAt: string | null;
  upi?: FlowFact[] | null;
  connectionState?: string | null;
  evidenceRef?: string | null;
  expiresOn?: string | null;
  connected?: boolean;
}

interface Payload { providers: ProviderPerformance[]; days: number; note: string }

const CATEGORY_LABEL: Record<string, string> = {
  payment_processors: "Payment processor",
  upi: "UPI gateway",
  three_ds: "3DS authenticator",
  fraud: "Fraud and risk",
  method_auth: "Method authentication",
  tax: "Tax processor",
};

/** Four states the merchant can act on, each with a reason in its tooltip. */
function statusOf(p: ProviderPerformance): { label: string; tone: string; why: string } {
  if (p.connectionState === "revoked" || p.connectionState === "inactive") {
    return { label: "Unavailable", tone: "bad", why: "The connection was revoked, so it cannot take payments" };
  }
  if (!p.inPaymentPath) {
    return { label: "Not measured", tone: "quiet", why: "Outside the payment path, so approval rates would not mean anything" };
  }
  if (p.decided === 0) {
    return { label: "Available", tone: "info", why: "Connected and ready — no payments have reached it yet" };
  }
  return { label: "Active", tone: "ok", why: "Taking payments and being measured" };
}

const FLOW_LABEL: Record<string, string> = { collect: "Collect", intent: "Intent", qr: "QR" };
const FLOW_TONE: Record<FlowFact["state"], string> = { usable: "ok", blocked: "warn", unavailable: "quiet" };
const FLOW_WORD: Record<FlowFact["state"], string> = { usable: "available", blocked: "blocked", unavailable: "unavailable" };

export function ProviderHealth({ days = 30 }: { days?: number }) {
  const res = useApi<Payload>(`/api/providers/health?days=${days}`);
  const [params] = useSearchParams();
  const focus = params.get("provider");

  if (res.state === "loading") return <div className="card"><LoadingState rows={5} label="Reading your payments…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not load provider performance" message={res.error ?? "unknown error"} onRetry={() => res.reload()} /></div>;
  const d = res.data;
  if (!d) return null;

  const rows = focus ? d.providers.filter((p) => p.provider === focus) : d.providers;
  const shown = rows.length ? rows : d.providers;
  const inPath = d.providers.filter((p) => p.inPaymentPath);
  const measured = inPath.filter((p) => p.decided > 0);
  const decided = d.providers.reduce((n, p) => n + p.decided, 0);
  const approved = d.providers.reduce((n, p) => n + p.succeeded, 0);
  const needsAttention = d.providers.filter((p) => p.failed > 0).length;

  return (
    <div className="pp-page">
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1>Provider performance</h1>
          <p className="sub">
            How each of your providers handled payments in the last {d.days} days.
            {focus ? ` Showing ${focus} only.` : ""}
          </p>
        </div>
        {focus && <Link className="btn btn-secondary btn-sm" to="/analytics/provider-health">Show every provider</Link>}
      </div>

      <div className="metric-row">
        <div className="metric accent-blue">
          <span className="metric-label">Providers connected</span>
          <span className="metric-value">{countOf(d.providers.filter((p) => p.connected).length)}</span>
          <span className="metric-note">{inPath.length} can take a payment today</span>
        </div>
        <div className="metric accent-green">
          <span className="metric-label">Approval rate</span>
          <span className="metric-value">{decided === 0 ? "—" : percent(approved / decided)}</span>
          <span className="metric-note">
            {decided === 0 ? "no decided payments yet" : `of ${countOf(decided)} decided payments`}
          </span>
        </div>
        <div className="metric accent-violet">
          <span className="metric-label">Decided payments</span>
          <span className="metric-value">{countOf(decided)}</span>
          <span className="metric-note">approved or declined by a provider</span>
        </div>
        <div className="metric accent-amber">
          <span className="metric-label">Needs attention</span>
          <span className="metric-value">{needsAttention}</span>
          <span className="metric-note">{needsAttention === 0 ? "no declined payments" : "providers with a declined payment"}</span>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Providers</h2>
          <span className="caption">
            {measured.length} of {d.providers.length} have enough payments to rank
          </span>
        </div>

        <div className="table-wrap">
          <table className="ref pp-table">
            <thead>
              <tr>
                <th>Provider</th>
                <th>Status</th>
                <th>UPI</th>
                <th className="num">Decided</th>
                <th className="num">Approved</th>
                <th className="num">Failed</th>
                <th className="num">Approval</th>
                <th>Last decline</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const st = statusOf(p);
                return (
                  <tr key={p.provider}>
                    <td>
                      <Link className="pp-name" to={`/payments?provider=${encodeURIComponent(p.provider)}`}>{p.provider}</Link>
                      <span className="pp-sub">{CATEGORY_LABEL[p.category] ?? p.category}</span>
                    </td>
                    <td>
                      <span className={`tag ${st.tone}`} title={st.why}>{st.label}</span>
                      {p.signal === "thin_sample" && (
                        <span className="tag quiet" style={{ marginLeft: 6 }} title="Fewer than 20 decided payments — too few to rank">
                          Few payments
                        </span>
                      )}
                    </td>
                    <td>
                      {p.upi && p.upi.length > 0 ? (
                        <span className="flow-chips">
                          {p.upi.map((f) => (
                            <span key={f.flow} className={`flow-chip is-${f.state}`} title={`${FLOW_LABEL[f.flow] ?? f.flow}: ${FLOW_WORD[f.state]}`}>
                              {FLOW_LABEL[f.flow] ?? f.flow}
                            </span>
                          ))}
                        </span>
                      ) : <span className="muted">—</span>}
                    </td>
                    <td className="num">{p.inPaymentPath ? countOf(p.decided) : "—"}</td>
                    <td className="num">{p.inPaymentPath ? countOf(p.succeeded) : "—"}</td>
                    <td className="num">{p.inPaymentPath ? countOf(p.failed) : "—"}</td>
                    <td className="num">
                      {p.inPaymentPath && p.successRate !== null ? (
                        <span className="pp-rate">
                          <span className="pp-bar" aria-hidden="true"><span style={{ width: `${Math.round(p.successRate * 100)}%` }} /></span>
                          {percent(p.successRate)}
                        </span>
                      ) : <span className="muted">{p.inPaymentPath ? "no data yet" : "not measured"}</span>}
                    </td>
                    <td className="muted">{p.lastFailureAt ? new Date(p.lastFailureAt).toLocaleDateString() : "never"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="hint" style={{ margin: "0 16px 16px" }}>
          Approval rates come from your own payments. Latency and uptime are not measured — no telemetry is
          collected for them — and a provider outside the payment path, such as 3DS or tax, is not scored.
        </p>
      </section>

      <section className="panel" style={{ marginTop: 18 }}>
        <div className="panel-head">
          <h2>What the badges mean</h2>
        </div>
        <ul className="legend">
          <li><span className="tag ok">Active</span> taking payments now, and being measured.</li>
          <li><span className="tag info">Available</span> connected and ready; no payment has reached it in this period.</li>
          <li><span className="tag quiet">Not measured</span> outside the payment path, so an approval rate would be meaningless.</li>
          <li><span className="tag bad">Unavailable</span> the connection was revoked; it cannot take payments until it is reconnected.</li>
        </ul>
      </section>
    </div>
  );
}
