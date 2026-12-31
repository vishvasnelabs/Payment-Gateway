import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useApi, getJson, type Meta } from "../api.js";
import { useCan } from "../auth.js";
import {
  StatusPill, LoadingState, ErrorState, EmptyState,
  money, countOf, timestamp, PageHead } from "../components.js";

interface RefundRow {
  id: string; paymentId: string; reference: string;
  amount: number; status: string; createdAt: string;
}

interface RefundsData {
  source: "live" | "demo"; generatedAt: string;
  unsupported?: boolean; reason?: string;
  total?: number; page?: number; pages?: number; rows?: RefundRow[];
  summary?: { amount: number; count: number; ambiguous: number };
}

export function Refunds({ meta }: { meta: Meta | null }) {
  const canRefund = useCan("refund:create");
  const [params, setParams] = useSearchParams();
  const page = Number(params.get("page") ?? 1) || 1;
  // A link from the home page carries the state it counted, so the table matches the number.
  const state = params.get("state");
  const res = useApi<RefundsData>(`/api/refunds?page=${page}${state ? `&state=${encodeURIComponent(state)}` : ""}`);
  const [note, setNote] = useState<string | null>(null);

  if (res.state === "loading") return <div className="card"><LoadingState rows={6} label="Loading refunds…" /></div>;
  if (res.state === "error") return <ErrorState title="We could not load refunds" message={res.error ?? "unknown error"} onRetry={res.reload} />;
  if (!res.data) return null;

  // A missing capability is not an empty list. Say which one it is.
  if (res.data.unsupported) {
    return (
      <div className="card">
        <h2 style={{ fontSize: "var(--type-size-lg)" }}>Refunds are per payment</h2>
        <p style={{ marginTop: 0 }}>{res.data.reason}</p>
        <div className="row" style={{ marginTop: "var(--space-3)" }}>
          <Link className="btn btn-secondary" to="/payments?status=SUCCEEDED">Open succeeded payments</Link>
        </div>
      </div>
    );
  }

  const rows = res.data.rows ?? [];
  const summary = res.data.summary;

  return (
    <div>
      <PageHead>
        {state && (
          <button type="button" className="chip chip-on" onClick={() => { const next = new URLSearchParams(params); next.delete("state"); setParams(next, { replace: true }); }}>
            {state === "ambiguous" ? "Unresolved only" : `${state} only`} ✕
          </button>
        )}
      </PageHead>

      {note && <div className="banner banner-info" role="status" style={{ marginBottom: "var(--space-3)" }}>{note}</div>}

      <section className="grid-kpi" style={{ gridTemplateColumns: "repeat(3, minmax(0,1fr))" }}>
        <div className="kpi"><div className="label">Refunded</div><div className="value">{money(summary?.amount ?? 0)}</div><div className="meta">succeeded refunds</div></div>
        <div className="kpi"><div className="label">Refunds</div><div className="value">{countOf(summary?.count ?? 0)}</div><div className="meta">all states</div></div>
        <div className="kpi"><div className="label">Ambiguous</div><div className="value">{countOf(summary?.ambiguous ?? 0)}</div><div className="meta">awaiting a provider read</div></div>
      </section>

      <div className="card" style={{ marginTop: "var(--space-4)" }}>
        <h2>Refund a payment</h2>
        <form
          className="row"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = new FormData(form);
            setNote("Asking the platform…");
            try {
              const body = await getJson<{ refund: { id: string; status: string } }>("/api/refunds", {
                method: "POST",
                body: JSON.stringify({
                  payment_id: String(data.get("payment_id") ?? ""),
                  amount: Number(data.get("amount") ?? 0),
                  reason: "requested from console",
                }),
              });
              setNote(`Refund ${body.refund.id} is ${body.refund.status}.`);
              res.reload();
              form.reset();
            } catch (err) {
              // The platform's refusal is the answer; do not invent a success.
              setNote((err as Error).message);
            }
          }}
        >
          <label className="field">Payment id
            <input className="input" name="payment_id" placeholder="pay_…" required />
          </label>
          <label className="field">Amount (paise)
            <input className="input" name="amount" type="number" min={1} placeholder="1000" required />
          </label>
          <button className="btn btn-primary" type="submit" style={{ alignSelf: "flex-end" }} disabled={!canRefund}
            title={!canRefund ? "Your role cannot create refunds (needs refund:create)." : undefined}>Refund</button>
          <span className="hint">A refund never exceeds the payment, and needs a provider to carry it.</span>
        </form>
      </div>

      <div style={{ marginTop: "var(--space-4)" }}>
        {rows.length === 0 ? (
          <div className="card"><EmptyState title="No refunds yet" body="Refunds appear here once one is created against a succeeded payment." /></div>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Refund</th><th>Payment</th><th>Status</th><th className="num">Amount</th><th>Created</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="mono">{r.id}</td>
                      <td className="mono"><Link to={`/payments/${r.paymentId}`}>{r.reference || r.paymentId}</Link></td>
                      <td><StatusPill status={r.status} /></td>
                      <td className="num">{money(r.amount)}</td>
                      <td>{timestamp(r.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pager">
              <span className="hint">Page {countOf(res.data.page ?? 1)} of {countOf(res.data.pages ?? 1)} · {countOf(res.data.total ?? 0)} refunds</span>
              <div className="row">
                <button className="btn btn-secondary btn-sm" disabled={page <= 1}
                  onClick={() => setParams({ page: String(page - 1) }, { replace: true })}>Previous</button>
                <button className="btn btn-secondary btn-sm" disabled={page >= (res.data.pages ?? 1)}
                  onClick={() => setParams({ page: String(page + 1) }, { replace: true })}>Next</button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
