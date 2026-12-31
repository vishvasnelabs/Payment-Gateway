import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi, type Meta } from "../api.js";
import { LoadingState, ErrorState, EmptyState, money, relative } from "../components.js";

/**
 * Payment links.
 *
 * The engine creates the link and the payment behind it; this screen creates, shares and
 * reports. Two rules kept visible: a link's status is never inferred from the fact that it
 * exists, and the demo "mark as paid" button is demo only — in live, the payer pays and the
 * engine reports it.
 */

interface PaymentLink {
  id: string; url: string; amount: number; description: string;
  status: string; createdAt: string; paidAt: string | null; paymentId: string | null;
}

interface Payload {
  source: "live" | "demo";
  links: PaymentLink[];
  note?: string;
  noEngine?: boolean;
  reason?: string;
}

interface OwnUpiLink {
  id: string; url: string; amount: number; description: string; status: string;
  createdAt: string; paidAt: string | null; paymentId: string;
  providerName?: string; vpa?: string; expiresAt?: string | null;
}
interface OwnUpiPayload { source: string; links: OwnUpiLink[]; note?: string }

/** Live own-UPI payment links — no payment provider or engine link is needed. */
export function OwnUpiLinks() {
  const res = useApi<OwnUpiPayload>("/api/upi/payment-links", { isEmpty: (d) => d.links.length === 0 });
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [hours, setHours] = useState("24");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const paise = Math.round(Number(amount) * 100);
    if (!Number.isFinite(paise) || paise <= 0) { setError("Enter an amount in rupees, for example 499.00."); return; }
    setBusy(true); setError(null); setNote(null);
    try {
      const out = await fetch("/api/upi/payment-links", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount: paise, description, expiresInHours: Number(hours) }),
      });
      const body = await out.json() as { link?: OwnUpiLink; message?: string; error?: string };
      if (!out.ok) { setError(body.message ?? body.error ?? "Could not create the own-UPI link."); return; }
      setNote(`Own-UPI link created: ${body.link?.url ?? ""}`);
      setAmount(""); setDescription(""); setHours("24");
      res.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      setError("Your browser blocked the clipboard; select the link text and copy it manually.");
    }
  }

  const links = res.data?.links ?? [];

  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <div className="panel-head">
        <h2>Direct UPI payment links</h2>
        <span className="caption">own UPI · no provider needed</span>
      </div>
      <p className="hint" style={{ margin: "0 14px 10px" }}>
        Creates a Nelabs hosted payment link for your own UPI ID. Valid for 1–24 hours. It becomes paid only after
        verification from a bank statement or manual evidence.
      </p>
      {note && <div className="banner banner-info" aria-live="polite" style={{ margin: "0 14px 10px" }}><div>{note}</div></div>}
      {error && <div className="banner banner-error" aria-live="polite" style={{ margin: "0 14px 10px" }}><div>{error}</div></div>}
      <form className="inline-form" onSubmit={create} style={{ padding: "0 14px 14px", flexWrap: "wrap" }}>
        <label htmlFor="own-link-amount">Amount (₹)</label>
        <input id="own-link-amount" value={amount} onChange={(e) => setAmount(e.target.value)}
          inputMode="decimal" placeholder="499.00" required style={{ width: 110 }} />
        <label htmlFor="own-link-desc">Description</label>
        <input id="own-link-desc" value={description} onChange={(e) => setDescription(e.target.value)}
          placeholder="Invoice 1042" style={{ minWidth: 220 }} />
        <label htmlFor="own-link-expiry">Expires</label>
        <select id="own-link-expiry" value={hours} onChange={(e) => setHours(e.target.value)}>
          <option value="1">In 1 hour</option>
          <option value="6">In 6 hours</option>
          <option value="24">In 24 hours</option>
        </select>
        <button className="btn btn-primary" type="submit" disabled={busy || !amount.trim()}>
          {busy ? "Creating…" : "Create direct UPI link"}
        </button>
      </form>
      {res.state === "loading" && <div style={{ padding: "0 14px 14px" }}><LoadingState rows={2} label="Loading direct UPI links…" /></div>}
      {res.state === "error" && (
        <div style={{ padding: "0 14px 14px" }} aria-live="polite">
          <p className="hint" style={{ margin: 0 }}>Could not load direct UPI links: {res.error ?? "unknown error"}.</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={res.reload}>Try again</button>
        </div>
      )}
      {res.state !== "loading" && res.state !== "error" && links.length === 0 && (
        <div style={{ padding: "0 14px 14px" }}><EmptyState title="No direct UPI links yet" body="Create one above to share an own-UPI payment page without a provider." /></div>
      )}
      {links.length > 0 && (
        <div className="table-wrap">
          <table className="ref">
            <thead><tr><th>Link</th><th className="num">Amount</th><th>Description</th><th>Status</th><th>Created</th><th>Payment</th><th /></tr></thead>
            <tbody>
              {links.map((l) => (
                <tr key={l.id}>
                  <td>
                    <div className="mono" style={{ fontSize: 12 }}>{l.id}</div>
                    <div className="mono" style={{ fontSize: 11.5, color: "#98A2B3", wordBreak: "break-all" }}>{l.url}</div>
                  </td>
                  <td className="num">{money(l.amount)}</td>
                  <td>{l.description || "—"}</td>
                  <td><span className={`tag ${TONE[l.status] ?? "quiet"}`}>{l.status.replace(/_/g, " ")}</span></td>
                  <td title={l.createdAt}>{relative(l.createdAt)}</td>
                  <td>{l.paymentId ? <Link className="mono" to={`/payments/${encodeURIComponent(l.paymentId)}`}>{l.paymentId}</Link> : <span className="hint">none</span>}</td>
                  <td className="num">
                    <button type="button" className="link-btn" onClick={() => void copy(l.url)}>
                      {copied === l.url ? "Copied" : "Copy"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {res.data?.note && <p className="hint" style={{ margin: "10px 14px 14px" }}>{res.data.note}</p>}
    </div>
  );
}

const TONE: Record<string, string> = { active: "info", paid: "ok", expired: "quiet", unknown: "quiet", pending_verification: "info", failed: "bad" };

export function PaymentLinks({ meta }: { meta: Meta | null }) {
  const res = useApi<Payload>("/api/payment-links", { isEmpty: (d) => d.links.length === 0 && !d.noEngine });
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [expires, setExpires] = useState("0");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const paise = Math.round(Number(amount) * 100);
    if (!Number.isFinite(paise) || paise <= 0) { setError("Enter an amount in rupees, for example 499.00."); return; }
    setBusy(true); setError(null); setNote(null);
    try {
      const out = await fetch("/api/payment-links", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ amount: paise, description, expiresInDays: Number(expires) }),
      });
      const body = await out.json() as { link?: PaymentLink; message?: string; error?: string };
      if (!out.ok) { setError(body.message ?? body.error ?? "The link was refused."); return; }
      setNote(`Link created: ${body.link?.url ?? ""}`);
      setAmount(""); setDescription(""); setExpires("0");
      res.reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function simulate(id: string) {
    setError(null);
    try {
      const out = await fetch(`/api/payment-links/${encodeURIComponent(id)}/simulate`, { method: "POST" });
      const body = await out.json() as { message?: string; error?: string };
      if (!out.ok) { setError(body.message ?? body.error ?? "Could not simulate the payment."); return; }
      setNote("Demo payment recorded against this link.");
      res.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      setError("Your browser blocked the clipboard; select the link text and copy it manually.");
    }
  }

  if (res.state === "loading") return <div className="card"><LoadingState rows={4} label="Loading payment links…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not load payment links" message={res.error ?? "unknown error"} onRetry={res.reload} /></div>;

  const links = res.data?.links ?? [];

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1>Payment links</h1>
          <p className="sub">
            A link is a payment waiting for a payer. Share it; when they pay, the payment appears in Payments.
          </p>
        </div>
      </div>

      {res.data?.noEngine && (
        <div className="banner banner-warn" role="note" style={{ marginBottom: 14 }}>
          <div><strong>No engine configured.</strong> {res.data.reason}</div>
        </div>
      )}

      {note && <div className="banner banner-info" role="status" style={{ marginBottom: 14 }}><div>{note}</div></div>}
      {error && <div className="banner banner-error" role="alert" style={{ marginBottom: 14 }}><div>{error}</div></div>}

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-head"><h2>Create a link</h2><span className="caption">amount in rupees</span></div>
        <form className="inline-form" onSubmit={create} style={{ padding: "0 14px 16px", flexWrap: "wrap" }}>
          <label htmlFor="plink-amount">Amount (₹)</label>
          <input id="plink-amount" value={amount} onChange={(e) => setAmount(e.target.value)}
            inputMode="decimal" placeholder="499.00" required style={{ width: 110 }} />
          <label htmlFor="plink-desc">Description</label>
          <input id="plink-desc" value={description} onChange={(e) => setDescription(e.target.value)}
            placeholder="Invoice 1042" style={{ minWidth: 220 }} />
          <label htmlFor="plink-expiry">Expires</label>
          <select id="plink-expiry" value={expires} onChange={(e) => setExpires(e.target.value)}>
            <option value="0">Never</option>
            <option value="1">In 1 day</option>
            <option value="7">In 7 days</option>
            <option value="30">In 30 days</option>
          </select>
          <button className="btn btn-primary" type="submit" disabled={busy || !amount.trim()}>
            {busy ? "Creating…" : "Create link"}
          </button>
        </form>
      </div>

      {meta?.source === "live" && <OwnUpiLinks />}

      {links.length === 0 ? (
        <div className="card"><EmptyState title="No links yet" body="Create one, share the URL, and it appears here with whatever the engine reports." /></div>
      ) : (
        <div className="panel">
          <div className="panel-head">
            <h2>Links</h2>
            <span className="caption">{links.length} · {meta?.source === "demo" ? "demo ledger" : "from the engine"}</span>
          </div>
          <div className="table-wrap">
            <table className="ref">
              <thead>
                <tr><th>Link</th><th className="num">Amount</th><th>Description</th><th>Status</th><th>Created</th><th>Payment</th><th /></tr>
              </thead>
              <tbody>
                {links.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <div className="mono" style={{ fontSize: 12 }}>{l.id}</div>
                      <div className="mono" style={{ fontSize: 11.5, color: "#98A2B3", wordBreak: "break-all" }}>{l.url}</div>
                    </td>
                    <td className="num">{money(l.amount)}</td>
                    <td>{l.description || "—"}</td>
                    <td><span className={`tag ${TONE[l.status] ?? "quiet"}`}>{l.status}</span></td>
                    <td title={l.createdAt}>{relative(l.createdAt)}</td>
                    <td>{l.paymentId ? <Link className="mono" to={`/payments/${encodeURIComponent(l.paymentId)}`}>{l.paymentId}</Link> : <span className="hint">none yet</span>}</td>
                    <td className="num">
                      <span style={{ display: "inline-flex", gap: 8 }}>
                        <button type="button" className="link-btn" onClick={() => copy(l.url)}>
                          {copied === l.url ? "Copied" : "Copy"}
                        </button>
                        {meta?.source === "demo" && l.status === "active" && (
                          <button type="button" className="link-btn" onClick={() => simulate(l.id)}>Mark paid (demo)</button>
                        )}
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
          ? "Demo links are simulated. Use “Mark paid (demo)” to record a demo payment and test the full flow."
          : "Links are created and paid through the payment engine. Only the engine's verified status marks them paid."}
      </p>
    </div>
  );
}
