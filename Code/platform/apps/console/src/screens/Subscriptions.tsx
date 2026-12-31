import { useState } from "react";
import { useApi, type Meta } from "../api.js";
import { LoadingState, ErrorState, EmptyState, money, relative, countOf } from "../components.js";

/**
 * Subscriptions.
 *
 * A subscription is standing permission to take money later, so the screen states the amount
 * and cadence in the row, and every lifecycle action is a deliberate click with the resulting
 * state read back from the engine — never assumed.
 */

interface Sub {
  id: string; amount: number; interval: string; description: string;
  status: string; createdAt: string; nextChargeAt: string | null;
}

interface Payload { source: "live" | "demo"; subscriptions: Sub[]; noEngine?: boolean; reason?: string }

const TONE: Record<string, string> = { active: "ok", paused: "warn", cancelled: "quiet", created: "info" };

export function Subscriptions({ meta }: { meta: Meta | null }) {
  const res = useApi<Payload>("/api/subscriptions", { isEmpty: (d) => d.subscriptions.length === 0 && !d.noEngine });
  const [amount, setAmount] = useState("");
  const [interval, setIntervalValue] = useState("month");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const paise = Math.round(Number(amount) * 100);
    if (!Number.isFinite(paise) || paise <= 0) { setNote({ kind: "error", text: "Enter an amount above zero." }); return; }
    setBusy("create"); setNote(null);
    try {
      const out = await fetch("/api/subscriptions", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount: paise, interval, description }),
      });
      const body = await out.json() as { subscription?: Sub; message?: string; error?: string };
      if (!out.ok) { setNote({ kind: "error", text: body.message ?? body.error ?? "The subscription was refused." }); return; }
      setNote({ kind: "ok", text: `Subscription created: ${money(paise)} every ${interval}.` });
      setAmount(""); setDescription("");
      res.reload();
    } catch (err) {
      setNote({ kind: "error", text: err instanceof Error ? err.message : "The subscription could not be created." });
    } finally { setBusy(null); }
  }

  async function act(id: string, action: "pause" | "resume" | "cancel") {
    setBusy(id + action); setNote(null);
    try {
      const out = await fetch(`/api/subscriptions/${encodeURIComponent(id)}/${action}`, { method: "POST" });
      const body = await out.json() as { subscription?: Sub; message?: string; error?: string };
      if (!out.ok) { setNote({ kind: "error", text: body.message ?? body.error ?? "The change was refused." }); return; }
      setNote({ kind: "ok", text: action === "cancel"
        ? "Cancelled: no further charges will be attempted."
        : action === "pause" ? "Paused: no charges until you resume." : "Resumed: charging continues on the next cycle." });
      res.reload();
    } catch (err) {
      setNote({ kind: "error", text: err instanceof Error ? err.message : "The change could not be sent." });
    } finally { setBusy(null); }
  }

  if (res.state === "loading") return <div className="card"><LoadingState rows={4} label="Loading subscriptions…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not load subscriptions" message={res.error ?? "unknown error"} onRetry={res.reload} /></div>;

  const subs = res.data?.subscriptions ?? [];
  const active = subs.filter((s) => s.status === "active").length;

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1>Subscriptions</h1>
          <p className="sub">
            {countOf(subs.length)} mandates · {countOf(active)} active · the amount and cadence are fixed when the
            mandate is created.
          </p>
        </div>
      </div>

      {res.data?.noEngine && (
        <div className="banner banner-warn" role="note" style={{ marginBottom: 14 }}>
          <div><strong>No engine configured.</strong> {res.data.reason}</div>
        </div>
      )}
      {note && (
        <div className={`banner ${note.kind === "ok" ? "banner-info" : "banner-error"}`} role="status" style={{ marginBottom: 14 }}>
          <div>{note.text}</div>
        </div>
      )}

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-head"><h2>Create a mandate</h2><span className="caption">amount in rupees, charged every period</span></div>
        <form className="inline-form" onSubmit={create} style={{ padding: "0 14px 16px", flexWrap: "wrap" }}>
          <label htmlFor="sub-amount">Amount (₹)</label>
          <input id="sub-amount" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="499.00" required style={{ width: 110 }} />
          <label htmlFor="sub-interval">Every</label>
          <select id="sub-interval" value={interval} onChange={(e) => setIntervalValue(e.target.value)}>
            <option value="day">Day</option><option value="week">Week</option>
            <option value="month">Month</option><option value="year">Year</option>
          </select>
          <label htmlFor="sub-desc">Description</label>
          <input id="sub-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Pro plan" style={{ minWidth: 200 }} />
          <button className="btn btn-primary" type="submit" disabled={busy === "create" || !amount.trim()}>
            {busy === "create" ? "Creating…" : "Create"}
          </button>
        </form>
      </div>

      {subs.length === 0 ? (
        <div className="card"><EmptyState title="No subscriptions" body="Create a mandate to charge a customer on a repeating schedule." /></div>
      ) : (
        <div className="panel">
          <div className="table-wrap">
            <table className="ref">
              <thead><tr><th>Subscription</th><th className="num">Amount</th><th>Every</th><th>Status</th><th>Next charge</th><th /></tr></thead>
              <tbody>
                {subs.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div className="mono">{s.id}</div>
                      {s.description && <div style={{ fontSize: 12, color: "var(--ref-muted)" }}>{s.description}</div>}
                    </td>
                    <td className="num">{money(s.amount)}</td>
                    <td>{s.interval}</td>
                    <td><span className={`tag ${TONE[s.status] ?? "quiet"}`}>{s.status}</span></td>
                    <td>{s.nextChargeAt ? relative(s.nextChargeAt) : <span className="hint">—</span>}</td>
                    <td className="num">
                      <span style={{ display: "inline-flex", gap: 8 }}>
                        {s.status === "active" && <button type="button" className="link-btn" disabled={busy === s.id + "pause"} onClick={() => act(s.id, "pause")}>Pause</button>}
                        {s.status === "paused" && <button type="button" className="link-btn" disabled={busy === s.id + "resume"} onClick={() => act(s.id, "resume")}>Resume</button>}
                        {s.status !== "cancelled" && <button type="button" className="link-btn" disabled={busy === s.id + "cancel"} onClick={() => act(s.id, "cancel")}>Cancel</button>}
                        {s.status === "cancelled" && <span className="hint">ended</span>}
                      </span>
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
          ? "Demo mandates are kept in this console's memory; no schedule runs and no customer is charged."
          : "Pause and cancel are enforced by the engine. This screen reports the state the engine returns, not the one it hoped for."}
      </p>
    </div>
  );
}
