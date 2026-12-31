import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi, type Meta } from "../api.js";
import { LoadingState, ErrorState, EmptyState, money, relative, countOf } from "../components.js";

/**
 * Routing decisions.
 *
 * The engine owns routing; this page reports what it actually chose for each payment, and
 * why the others were not eligible. It is a read of the ledger, so it cannot disagree with
 * the payment list. Editing rules is a separate step: the platform has no write-through to
 * the engine's routing config, and pretending otherwise would be a button that lies.
 */

interface Decision {
  paymentId: string; at: string; amount: number; status: string;
  chosen: string;
  eligible: string[];
  excluded: Array<{ provider: string; reason: string }>;
}

interface Payload {
  source: "live" | "demo";
  days: number;
  strategy: string;
  decisions: Decision[];
}

export function RoutingDecisions({ meta }: { meta: Meta | null }) {
  const [days, setDays] = useState(30);
  const res = useApi<Payload>(`/api/routing-decisions?days=${days}`, { isEmpty: (d) => d.decisions.length === 0 });

  if (res.state === "loading") return <div className="card"><LoadingState rows={6} label="Reading routing decisions…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not read routing decisions" message={res.error ?? "unknown error"} onRetry={res.reload} /></div>;

  const d = res.data!;
  const unrouted = d.decisions.filter((x) => x.chosen === "unrouted").length;

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1>Routing decisions</h1>
          <p className="sub">
            What the engine chose for {countOf(d.decisions.length)} payments in {days} days
            {unrouted > 0 ? ` · ${countOf(unrouted)} never reached a provider` : ""}.
          </p>
        </div>
        <div className="range" role="group" aria-label="Period">
          {[7, 30, 90].map((r) => (
            <button key={r} type="button" className={`range-btn${days === r ? " is-on" : ""}`} aria-pressed={days === r} onClick={() => setDays(r)}>
              Last {r} days
            </button>
          ))}
        </div>
      </div>

      <div className="banner banner-info" role="note" style={{ marginBottom: 14 }}>
        <div>
          <strong>Read-only.</strong> Strategy in force: {d.strategy}. The engine holds the routing
          configuration; Nelabs does not write to it yet, so this page reports rather than edits.
        </div>
      </div>

      {d.decisions.length === 0 ? (
        <div className="card"><EmptyState title="No decisions in this period" body="Payments will appear here as soon as routing runs." /></div>
      ) : (
        <div className="panel">
          <div className="table-wrap">
            <table className="ref">
              <thead>
                <tr><th>Payment</th><th>When</th><th className="num">Amount</th><th>Chosen</th><th>Eligible</th><th>Excluded for</th></tr>
              </thead>
              <tbody>
                {d.decisions.map((x) => (
                  <tr key={x.paymentId}>
                    <td><Link className="mono" to={`/payments/${encodeURIComponent(x.paymentId)}`}>{x.paymentId}</Link></td>
                    <td title={x.at}>{relative(x.at)}</td>
                    <td className="num">{money(x.amount)}</td>
                    <td>{x.chosen === "unrouted" ? <span className="tag quiet">unrouted</span> : <span className="mono">{x.chosen}</span>}</td>
                    <td className="mono">{x.eligible.length === 0 ? "—" : x.eligible.join(", ")}</td>
                    <td>
                      {x.excluded.length === 0
                        ? <span className="hint">nothing excluded</span>
                        : x.excluded.map((e) => (
                            <div key={`${x.paymentId}-${e.provider}`} className="excl">
                              <span className="mono">{e.provider}</span> — {e.reason.replace(/_/g, " ")}
                            </div>
                          ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <p className="hint" style={{ marginTop: 12 }}>
        {meta?.source === "demo"
          ? "Demo decisions come from the generated ledger: one provider, no competition, so nothing is excluded."
          : "Exclusions are the engine's own reasons, shown unedited."}
      </p>
    </div>
  );
}
