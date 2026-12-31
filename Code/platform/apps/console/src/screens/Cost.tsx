import { useEffect, useState } from "react";
import { useApi, type Meta } from "../api.js";
import { LoadingState, ErrorState, money, moneyCompact, percent, countOf } from "../components.js";

/**
 * Cost analytics.
 *
 * There is no fee on a payment record and no connector response says what was charged: the
 * engine's net_amount is amount plus surcharge, not amount minus cost. So the only honest cost
 * figure is derived from a rate the merchant declares, and it is called an estimate everywhere.
 *
 * A provider with no declared rate contributes nothing and says so, rather than falling back to
 * a plausible-looking default. That distinction is the point of the page.
 */

interface CostRow {
  provider: string; count: number; volume: number;
  rateBps: number | null; fixedPaise: number | null;
  declaredBy: string | null; declaredAt: string | null;
  estimatedCost: number | null; effectiveRate: number | null;
}

interface Payload {
  source: "live" | "demo";
  days: number;
  providers: CostRow[];
  totals: { payments: number; volume: number; cost: number; unratedProviders: number };
  provenance: string;
  note: string;
}

interface OptProvider {
  provider: string; count: number; volume: number; decided: number;
  successRate: number | null; sample: string; permitted: boolean;
  rateBps: number | null; fixedPaise: number | null; estimatedCost: number | null; reason: string | null;
}
interface Optimisation {
  source: "live" | "demo";
  windowDays: number;
  providers: OptProvider[];
  best: { provider: string; rateBps: number; fixedPaise: number } | null;
  savings: { totalPaise: number; rows: Array<{ provider: string; volume: number; count: number;
    currentPaise: number; bestPaise: number; savingPaise: number }> } | null;
  suggestion: {
    order: string[];
    ranked: Array<{ provider: string; costPerCollectedBps: number; successRate: number; decided: number }>;
    excluded: Array<{ provider: string; reason: string }>;
    insufficient: boolean; why: string | null;
  };
  applied: false; note: string;
}

const REASON: Record<string, string> = {
  not_permitted: "no permission in force for this merchant",
  no_declared_rate: "no rate declared",
  thin_sample: "fewer than 20 decided payments",
  no_successes: "no succeeded payments yet",
};

const bps = (n: number) => `${(n / 100).toFixed(2)}%`;

export function Cost({ meta }: { meta: Meta | null }) {
  const [days, setDays] = useState(30);
  const res = useApi<Payload>(`/api/cost?days=${days}`);
  const opt = useApi<Optimisation>(`/api/cost/optimisation?days=${days}`);
  const [applying, setApplying] = useState(false);
  const [confirmingOrder, setConfirmingOrder] = useState(false);
  const [orderNote, setOrderNote] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [ratePct, setRatePct] = useState("");
  const [fixedRupees, setFixedRupees] = useState("0");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => { setEditing(null); setNotice(null); setOrderNote(null); }, [days]);

  /** Applying is a real routing write with a role and a permission check behind it; the server decides. */
  async function applyOrder(order: string[]) {
    setApplying(true); setOrderNote(null); setConfirmingOrder(false);
    try {
      const out = await fetch("/api/routing/priority", {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ connectors: order }),
      });
      const body = await out.json() as { message?: string; error?: string; changed?: boolean; connectors?: string[] };
      if (!out.ok) { setOrderNote(body.message ?? body.error ?? "The order was refused."); return; }
      setOrderNote(body.changed === false
        ? "That order was already in force."
        : `Routing priority set to ${(body.connectors ?? order).join(" → ")}. The audit trail records it.`);
      opt.reload();
    } catch (e) {
      setOrderNote(e instanceof Error ? e.message : "The order could not be sent.");
    } finally { setApplying(false); }
  }

  function begin(row: CostRow) {
    setEditing(row.provider);
    setRatePct(row.rateBps === null ? "" : (row.rateBps / 100).toFixed(2));
    setFixedRupees(row.fixedPaise === null ? "0" : (row.fixedPaise / 100).toFixed(2));
    setNotice(null);
  }

  async function save(provider: string) {
    const rate = Number(ratePct);
    const fixed = Number(fixedRupees || "0");
    if (!Number.isFinite(rate) || rate < 0 || rate > 50) {
      setNotice({ kind: "error", text: "A rate must be between 0% and 50%." });
      return;
    }
    if (!Number.isFinite(fixed) || fixed < 0) {
      setNotice({ kind: "error", text: "A fixed fee must be zero or more." });
      return;
    }
    setSaving(true);
    try {
      const out = await fetch(`/api/fees/${encodeURIComponent(provider)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rate_bps: Math.round(rate * 100), fixed_paise: Math.round(fixed * 100) }),
      });
      const body = await out.json() as { message?: string; error?: string };
      if (!out.ok) { setNotice({ kind: "error", text: body.message ?? body.error ?? "The rate was refused." }); return; }
      setNotice({ kind: "ok", text: `Rate saved for ${provider}. The totals below are estimates from your rate.` });
      setEditing(null);
      res.reload();
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "The rate could not be sent." });
    } finally { setSaving(false); }
  }

  if (res.state === "loading") return <div className="card"><LoadingState rows={5} label="Reading declared rates…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not read the declared rates" message={res.error ?? "unknown error"} onRetry={res.reload} /></div>;

  const d = res.data!;
  const t = d.totals;
  const rated = d.providers.filter((p) => p.estimatedCost !== null);
  const effective = t.volume === 0 || rated.length === 0 ? null : t.cost / t.volume;

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 14 }}>
        <div>
          <h1>Cost analytics</h1>
          <p className="sub">Estimated from the rates you declared, applied to the last {d.days} days. Not an invoice.</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Window">
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
        </div>
      </div>

      <div className="banner banner-warn" role="note" style={{ marginBottom: 16 }}>
        <div>
          <strong>Estimate, not an invoice.</strong> No provider reports what it charged. These figures apply the
          rates below to your payments; a provider with no declared rate is left out of the totals entirely.
        </div>
      </div>

      {notice && (
        <div className={`banner ${notice.kind === "ok" ? "banner-info" : "banner-error"}`} role="status" style={{ marginBottom: 16 }}>
          <div>{notice.text}</div>
        </div>
      )}

      <div className="kpi-grid" style={{ marginBottom: 18 }}>
        <div className="kpi-ref">
          <div className="kpi-label">Estimated cost</div>
          <div className="kpi-value">{rated.length === 0 ? "—" : moneyCompact(t.cost)}</div>
          <div className="kpi-meta">{rated.length === 0 ? "no rate declared for any provider" : `on ${countOf(t.payments)} rated payments`}</div>
        </div>
        <div className="kpi-ref">
          <div className="kpi-label">Effective rate</div>
          <div className="kpi-value">{effective === null ? "—" : percent(effective)}</div>
          <div className="kpi-meta">weighted by volume, rated providers only</div>
        </div>
        <div className="kpi-ref">
          <div className="kpi-label">Volume priced</div>
          <div className="kpi-value">{moneyCompact(t.volume)}</div>
          <div className="kpi-meta">the base the estimate is applied to</div>
        </div>
        <div className="kpi-ref">
          <div className="kpi-label">Providers without a rate</div>
          <div className="kpi-value">{t.unratedProviders}</div>
          <div className="kpi-meta">{t.unratedProviders === 0 ? "every provider has a declared rate" : "their volume is not priced"}</div>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-head">
          <h2>Declared rates by provider</h2>
          <span className="caption">{d.provenance === "merchant_declared" ? "merchant-declared" : d.provenance}</span>
        </div>
        {d.providers.length === 0 ? (
          <p className="empty-note" style={{ padding: "0 16px 16px" }}>
            No payments in this window, so there is nothing to price. A rate you declare now still applies going forward.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="ref">
              <thead>
                <tr>
                  <th>Provider</th>
                  <th className="num">Payments</th>
                  <th className="num">Volume</th>
                  <th className="num">Rate</th>
                  <th className="num">Est. cost</th>
                  <th>Declared</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {d.providers.map((p) => (
                  <tr key={p.provider}>
                    <td className="mono">{p.provider}</td>
                    <td className="num">{countOf(p.count)}</td>
                    <td className="num">{money(p.volume)}</td>
                    <td className="num">
                      {editing === p.provider ? (
                        <input value={ratePct} onChange={(e) => setRatePct(e.target.value)} style={{ width: 64 }}
                          aria-label={`Rate percent for ${p.provider}`} placeholder="2.00" />
                      ) : p.rateBps === null ? (
                        <span className="tag quiet">no rate</span>
                      ) : (
                        <span className="mono">{bps(p.rateBps)}{p.fixedPaise ? ` + ${money(p.fixedPaise)}` : ""}</span>
                      )}
                    </td>
                    <td className="num">{p.estimatedCost === null ? "—" : money(p.estimatedCost)}</td>
                    <td>
                      {p.declaredBy === null ? (
                        <span className="hint">nothing declared</span>
                      ) : p.declaredBy === "demo" ? (
                        <span className="tag demo">demo rate</span>
                      ) : (
                        <span className="caption">{p.declaredBy}</span>
                      )}
                    </td>
                    <td className="num">
                      {editing === p.provider ? (
                        <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                          <input value={fixedRupees} onChange={(e) => setFixedRupees(e.target.value)} style={{ width: 60 }}
                            aria-label={`Fixed fee in rupees for ${p.provider}`} placeholder="0.00" />
                          <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={() => save(p.provider)}>
                            {saving ? "Saving…" : "Save"}
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(null)}>Cancel</button>
                        </span>
                      ) : (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => begin(p)}>
                          {p.rateBps === null ? "Declare rate" : "Change"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint" style={{ margin: "0 16px 14px" }}>{d.note}</p>
      </div>

      {opt.state === "full" && opt.data?.suggestion && (
        <>
          <div className="panel" data-testid="cost-savings" style={{ marginBottom: 16 }}>
            <div className="panel-head">
              <h2>Where you could save</h2>
              <span className="caption">same volume, same payment count, cheapest permitted declared rate</span>
            </div>
            {opt.data.best === null ? (
              <p className="empty-note" style={{ margin: "0 16px 16px" }}>
                Nothing to compare: no provider has both a declared rate and a permission in force for this merchant.
              </p>
            ) : opt.data.savings && opt.data.savings.totalPaise > 0 ? (
              <>
                <div className="table-wrap">
                  <table className="ref">
                    <thead>
                      <tr><th>Provider used</th><th className="num">Est. cost now</th>
                        <th className="num">At {opt.data.best.provider}</th><th className="num">Difference</th></tr>
                    </thead>
                    <tbody>
                      {opt.data.savings.rows.map((r) => (
                        <tr key={r.provider}>
                          <td className="mono">{r.provider}</td>
                          <td className="num">{money(r.currentPaise)}</td>
                          <td className="num">{money(r.bestPaise)}</td>
                          <td className="num">
                            {r.savingPaise > 0
                              ? <strong style={{ color: "#067647" }}>{money(r.savingPaise)}</strong>
                              : <span className="muted">—</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="hint" style={{ margin: "0 16px 14px" }}>
                  <strong>{money(opt.data.savings.totalPaise)}</strong> is what routing all of this volume at
                  {" "}{opt.data.best.provider}'s declared rate would have saved on the rates you declared. It is a
                  comparison of quotes, not a promise: permissions, success rate and the payer's choice of method
                  still decide where a payment can go.
                </p>
              </>
            ) : (
              <p className="empty-note" style={{ margin: "0 16px 16px" }}>
                Every priced provider is already on the cheapest permitted declared rate. Nothing to move.
              </p>
            )}
          </div>

          <div className="panel" data-testid="cost-order" style={{ marginBottom: 16 }}>
            <div className="panel-head">
              <h2>Cost-weighted routing order</h2>
              <span className="caption">ranked by estimated cost per rupee collected</span>
            </div>
            {opt.data.suggestion.insufficient ? (
              <p className="empty-note" style={{ margin: "0 16px 16px" }}>{opt.data.suggestion.why}</p>
            ) : (
              <>
                <div className="table-wrap">
                  <table className="ref">
                    <thead>
                      <tr><th>#</th><th>Provider</th><th className="num">Cost per ₹100 collected</th>
                        <th className="num">Success rate</th><th className="num">Decided payments</th></tr>
                    </thead>
                    <tbody>
                      {opt.data.suggestion.ranked.map((r, i) => (
                        <tr key={r.provider}>
                          <td className="muted">{i + 1}</td>
                          <td className="mono">{r.provider}</td>
                          <td className="num">{money(r.costPerCollectedBps)}<span className="muted"> per ₹100</span></td>
                          <td className="num">{percent(r.successRate)}</td>
                          <td className="num">{countOf(r.decided)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="hint" style={{ margin: "0 16px 10px" }}>
                  A cheap provider that fails is not cheap: the ranking divides the declared cost by the share of
                  payments that actually succeeded. It uses the payments in this window only.
                </p>
                <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "0 16px 14px", flexWrap: "wrap" }}>
                  {confirmingOrder ? (
                    <>
                      <button className="btn btn-primary btn-sm" type="button" disabled={applying}
                        onClick={() => void applyOrder(opt.data!.suggestion.order)}>
                        {applying ? "Setting…" : "Confirm — change routing priority"}
                      </button>
                      <button className="btn btn-secondary btn-sm" type="button" disabled={applying}
                        onClick={() => setConfirmingOrder(false)}>Cancel</button>
                      <span className="hint" style={{ margin: 0 }}>
                        This writes the engine's default order. Nothing is applied until you confirm.
                      </span>
                    </>
                  ) : (
                    <>
                      <button className="btn btn-secondary btn-sm" type="button" disabled={applying}
                        onClick={() => setConfirmingOrder(true)}>
                        {`Set priority: ${opt.data.suggestion.order.join(" → ")}`}
                      </button>
                      <span className="hint" style={{ margin: 0 }}>
                        Changes the engine's default order only; it is not applied automatically, and a provider
                        without a permission in force still refuses it.
                      </span>
                    </>
                  )}
                </div>
              </>
            )}
            {opt.data.suggestion.excluded.length > 0 && (
              <ul className="legend" style={{ padding: "0 16px 14px" }}>
                {opt.data.suggestion.excluded.map((e) => (
                  <li key={e.provider}>
                    <span className="tag quiet">{e.provider}</span> left out — {REASON[e.reason] ?? e.reason}
                  </li>
                ))}
              </ul>
            )}
            {orderNote && (
              <div className="banner banner-info" role="status" style={{ margin: "0 16px 14px" }}>{orderNote}</div>
            )}
          </div>
        </>
      )}

      <div className="panel">
        <div className="panel-head">
          <h2>Why there is no exact figure</h2>
          <span className="caption">what the engine and the providers actually return</span>
        </div>
        <div style={{ padding: "0 16px 16px" }}>
          <p className="sub" style={{ marginTop: 0 }}>
            A payment record has an amount and a surcharge; it has no fee. The engine's <span className="mono">net_amount</span> is
            amount plus surcharge minus refunds, which is what you receive, not what the provider took. Settlement files would
            carry the real deduction, and we do not receive them in this deployment.
          </p>
          <p className="hint" style={{ marginBottom: 0 }}>
            Rates here are declarations, so changing one changes the estimate retroactively. That is the acknowledged weakness:
            a contract renegotiation mid-window cannot be applied only to the payments after it.
          </p>
        </div>
      </div>

      {meta?.source === "demo" && (
        <p className="hint" style={{ marginTop: 12 }}>Demo declarations are examples and are not your contracted rates.</p>
      )}
    </div>
  );
}
