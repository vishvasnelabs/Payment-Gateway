import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi, type Meta } from "../api.js";
import { LoadingState, ErrorState, EmptyState, money, relative, countOf } from "../components.js";

/**
 * Disputes.
 *
 * The list is a deadline, not a report: a case with no answer by the respond-by date is lost
 * by default. So the screen leads with time left, and the action that matters — send evidence
 * — is one click from the row. Accepting concedes the money, so it is separated.
 */

interface Dispute {
  id: string;
  paymentId: string;
  amount: number;
  currency: string;
  reason: string;
  status: string;
  dueBy: string;
  openedAt: string;
  network?: string;
  evidence?: Array<{ field: string; filename: string; at: string }>;
  history?: Array<{ at: string; text: string }>;
}

interface Payload {
  source: "live" | "demo";
  disputes: Dispute[];
  noEngine?: boolean;
  reason?: string;
}

const TONE: Record<string, string> = {
  needs_response: "warn", under_review: "info", won: "ok", lost: "bad",
};
const LABEL: Record<string, string> = {
  needs_response: "Needs response", under_review: "Under review", won: "Won", lost: "Lost",
};

const EVIDENCE_FIELDS: Array<{ id: string; label: string }> = [
  { id: "receipt", label: "Payment receipt" },
  { id: "service_documentation", label: "Proof of service delivered" },
  { id: "customer_communication", label: "Conversation with the customer" },
  { id: "shipping_documentation", label: "Shipping / delivery proof" },
  { id: "product_description", label: "Product or service description" },
  { id: "refund_policy", label: "Refund policy" },
  { id: "cancellation_policy", label: "Cancellation policy" },
];

const daysLeft = (iso: string): number | null => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : (t - Date.now()) / 86_400_000;
};

export function Disputes({ meta }: { meta: Meta | null }) {
  const res = useApi<Payload>("/api/disputes");
  const [openId, setOpenId] = useState<string | null>(null);
  const [field, setField] = useState("receipt");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  if (res.state === "loading") return <div className="card"><LoadingState rows={5} label="Loading disputes…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not load disputes" message={res.error ?? "unknown error"} onRetry={res.reload} /></div>;

  const disputes = res.data?.disputes ?? [];
  const open = disputes.find((x) => x.id === openId) ?? null;
  const awaiting = disputes.filter((x) => x.status === "needs_response").length;

  async function submitEvidence(d: Dispute) {
    if (!file) { setNote({ kind: "error", text: "Choose a file first." }); return; }
    setBusy(true); setNote(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(new Error("the file could not be read"));
        reader.readAsDataURL(file);
      });
      const out = await fetch(`/api/disputes/${encodeURIComponent(d.id)}/evidence`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ items: [{ field, filename: file.name, contentType: file.type || "application/pdf", base64 }] }),
      });
      const body = await out.json() as { message?: string; error?: string };
      if (!out.ok) { setNote({ kind: "error", text: body.message ?? body.error ?? "The evidence was refused." }); return; }
      setNote({ kind: "ok", text: "Evidence submitted. The case is now with the issuer." });
      setFile(null);
      res.reload();
    } catch (e) {
      setNote({ kind: "error", text: e instanceof Error ? e.message : "The evidence could not be sent." });
    } finally { setBusy(false); }
  }

  async function accept(d: Dispute) {
    setBusy(true); setNote(null);
    try {
      const out = await fetch(`/api/disputes/${encodeURIComponent(d.id)}/accept`, { method: "POST" });
      const body = await out.json() as { message?: string; error?: string };
      if (!out.ok) { setNote({ kind: "error", text: body.message ?? body.error ?? "The acceptance was refused." }); return; }
      setNote({ kind: "ok", text: "Accepted: the funds are conceded to the payer." });
      res.reload();
    } catch (e) {
      setNote({ kind: "error", text: e instanceof Error ? e.message : "The acceptance could not be sent." });
    } finally { setBusy(false); }
  }

  if (disputes.length === 0) {
    return (
      <div className="card">
        <EmptyState
          title={res.data?.noEngine ? "No engine configured" : "No disputes"}
          body={res.data?.noEngine
            ? (res.data.reason ?? "")
            : meta?.source === "demo"
              ? "The demo ledger has no disputed payments right now. Reset the demo to reseed it."
              : "No dispute has been raised against this merchant's payments."}
        />
      </div>
    );
  }

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1>Disputes</h1>
          <p className="sub">
            {countOf(disputes.length)} cases · {countOf(awaiting)} awaiting a response · money is lost by missing
            the date, not by arguing badly.
          </p>
        </div>
      </div>

      {note && (
        <div className={`banner ${note.kind === "ok" ? "banner-info" : "banner-error"}`} role="status" style={{ marginBottom: 14 }}>
          <div>{note.text}</div>
        </div>
      )}

      <div className="panel">
        <div className="table-wrap">
          <table className="ref">
            <thead>
              <tr><th>Dispute</th><th className="num">Amount</th><th>Reason</th><th>Status</th><th>Respond by</th><th /></tr>
            </thead>
            <tbody>
              {disputes.map((d) => {
                const left = daysLeft(d.dueBy);
                const urgent = left !== null && left <= 1;
                return (
                  <tr key={d.id}>
                    <td>
                      <button type="button" className="link-btn mono" onClick={() => setOpenId(openId === d.id ? null : d.id)}>{d.id}</button>
                      <div className="mono" style={{ fontSize: 11.5, color: "#98A2B3" }}>
                        {d.paymentId ? <Link to={`/payments/${encodeURIComponent(d.paymentId)}`}>{d.paymentId}</Link> : "—"}
                      </div>
                    </td>
                    <td className="num">{money(d.amount)}</td>
                    <td>{d.reason.replace(/_/g, " ")}</td>
                    <td><span className={`tag ${TONE[d.status] ?? "quiet"}`}>{LABEL[d.status] ?? d.status}</span></td>
                    <td>
                      {d.dueBy ? (
                        <span className={urgent ? "tag bad" : ""} title={d.dueBy}>
                          {left === null ? "—" : left < 0 ? "overdue" : `${Math.floor(left)} day${Math.floor(left) === 1 ? "" : "s"} left`}
                        </span>
                      ) : <span className="hint">—</span>}
                    </td>
                    <td className="num">
                      <button type="button" className="link-btn" onClick={() => setOpenId(openId === d.id ? null : d.id)}>
                        {openId === d.id ? "Close" : "Respond"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {open && (
        <div className="panel" style={{ marginTop: 16 }}>
          <div className="panel-head">
            <h2>{open.id} · {money(open.amount)}</h2>
            <span className="caption">{open.status.replace(/_/g, " ")} · opened {relative(open.openedAt)}</span>
          </div>

          <div style={{ padding: "0 14px 16px", display: "grid", gap: 14 }}>
            <div>
              <strong style={{ fontSize: 13 }}>What the issuer says</strong>
              <p className="sub" style={{ margin: "4px 0 0" }}>
                {open.reason.replace(/_/g, " ")} — the payer's bank is asking you to prove this charge was legitimate.
                {open.dueBy ? ` Answer by ${new Date(open.dueBy).toLocaleString()}.` : ""}
              </p>
            </div>

            {(open.history ?? []).length > 0 && (
              <div>
                <strong style={{ fontSize: 13 }}>Timeline</strong>
                <ul style={{ listStyle: "none", margin: "6px 0 0", padding: 0 }}>
                  {(open.history ?? []).map((h, i) => (
                    <li key={i} style={{ fontSize: 12.5, color: "var(--ref-muted)" }}>{relative(h.at)} — {h.text}</li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <strong style={{ fontSize: 13 }}>Evidence on file</strong>
              {(open.evidence ?? []).length === 0
                ? <p className="sub" style={{ margin: "4px 0 0" }}>Nothing submitted yet.</p>
                : (
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13 }}>
                    {(open.evidence ?? []).map((e, i) => (
                      <li key={i}>
                        {EVIDENCE_FIELDS.find((f) => f.id === e.field)?.label ?? e.field}: {e.filename}
                        <span className="hint"> · {relative(e.at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
            </div>

            <div style={{ display: "flex", gap: 10, alignItems: "end", flexWrap: "wrap" }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--ref-muted)" }}>
                What is the file
                <select value={field} onChange={(e) => setField(e.target.value)} aria-label="Evidence type">
                  {EVIDENCE_FIELDS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--ref-muted)" }}>
                File
                <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Evidence file" />
              </label>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || !file} onClick={() => submitEvidence(open)}>
                {busy ? "Sending…" : "Submit evidence"}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => accept(open)}
                title="Concede the dispute: the money goes back to the payer">
                Accept dispute
              </button>
            </div>
            <p className="hint" style={{ margin: 0 }}>
              Files go to the engine's file service and are referenced by id — the bank needs a document, not a link.
              Accepting concedes the funds and is recorded in the audit trail.
            </p>
          </div>
        </div>
      )}

      {meta?.source === "demo" && (
        <p className="hint" style={{ marginTop: 12 }}>
          Demo cases against demo payments. Submitting here records the evidence in this console's memory,
          not with a bank.
        </p>
      )}
    </div>
  );
}
