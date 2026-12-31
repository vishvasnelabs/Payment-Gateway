import { useState } from "react";
import { useApi, getJson, type Meta } from "../api.js";
import { useCan } from "../auth.js";
import { MerchantIdentity } from "./MerchantSettings.js";
import { LoadingState, ErrorState, countOf } from "../components.js";

/**
 * Merchant accounts — the operator's list.
 *
 * This is the one page that is not scoped to a merchant, because its job is to manage them. In a live
 * console it reads the platform's admin API and needs an operator key; without one it says so instead of
 * showing an empty list that reads like "you have no merchants".
 */

interface MerchantRow {
  id: string; name: string; status: string; createdAt: string;
  archivedAt: string | null; activeKeys: number; payments: number;
}
interface Payload { data: MerchantRow[]; current?: string; unavailable?: boolean; reason?: string; note?: string }
interface Created { id?: string; name?: string; source?: string; simulated?: boolean;
  owner?: { email: string; role: string; secret?: string; otpauth?: string; simulated?: boolean } | null }

/** "4 Nov 2026" — a date that cannot be read as month-first or day-first. */
function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

export function Merchants({ meta }: { meta: Meta | null }) {
  const canManage = useCan("merchant:manage");
  const res = useApi<Payload>("/api/merchants");
  const [name, setName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [state, setState] = useState<{ kind: "idle" | "done" | "error"; message?: string }>({ kind: "idle" });
  const [created, setCreated] = useState<Created | null>(null);

  async function act(id: string, body: Record<string, unknown>, message: string) {
    setBusy(id);
    try {
      await getJson(`/api/merchants/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) });
      setState({ kind: "done", message });
      res.reload();
    } catch (e) {
      setState({ kind: "error", message: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy("new");
    try {
      const body = await getJson<Created>("/api/merchants",
        { method: "POST", body: JSON.stringify({ name,
          ...(ownerEmail.trim() ? { ownerEmail: ownerEmail.trim(),
            ...(ownerName.trim() ? { ownerName: ownerName.trim() } : {}),
            ...(ownerPassword ? { ownerPassword } : {}) } : {}) }) });
      setCreated(body);
      setState({ kind: "done", message: `${name} created.` });
      // Creating a merchant with an owner adds a workspace; the switcher refetches instead of lying.
      window.dispatchEvent(new Event("nelabs:workspaces"));
      setName("");
      setOwnerEmail("");
      setOwnerName("");
      setOwnerPassword("");
      res.reload();
    } catch (err) {
      setState({ kind: "error", message: (err as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function open(id: string) {
    setBusy(id);
    setState({ kind: "idle" });
    try {
      await getJson("/api/workspaces/switch", { method: "POST", body: JSON.stringify({ merchantId: id }) });
      window.location.href = "/";
    } catch (e) {
      setState({ kind: "error", message: `Could not open that workspace: ${(e as Error).message}` });
    } finally {
      setBusy(null);
    }
  }

  if (res.state === "loading") return <div className="card"><LoadingState rows={3} label="Reading merchant records…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not read the merchant list" message={res.error ?? "unknown error"} onRetry={() => res.reload()} /></div>;

  const rows = res.data?.data ?? [];

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1>Merchants</h1>
          <p className="sub">The account you are working in, and every other account on this platform.</p>
        </div>
      </div>

      {/* One page for the merchant: what this account is, then who else exists. */}
      <MerchantIdentity meta={meta} />

      {res.data?.unavailable && (
        <div className="banner banner-warn" role="alert" style={{ marginBottom: 16 }}>
          <div><strong>Merchant records are not readable here.</strong> {res.data.reason}</div>
        </div>
      )}
      {res.data?.note && <p className="hint" style={{ margin: "0 0 12px" }}>{res.data.note}</p>}

      {!res.data?.unavailable && (
        <section className="panel" style={{ marginBottom: 18 }}>
          <div className="panel-head">
            <h2>All merchants</h2>
            <span className="caption">{countOf(rows.length)} on this platform</span>
          </div>
          {rows.length === 0 ? (
            <p className="empty-note" style={{ margin: "0 16px 16px" }}>No merchants yet. Create the first one below.</p>
          ) : (
            <div className="table-wrap">
              <table className="ref merch-table">
                <thead>
                  <tr><th>Merchant</th><th>Status</th><th className="num">Keys</th><th className="num">Payments</th><th>Created</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {rows.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <span className="pp-name">
                          <span>{m.name}</span>
                          {m.id === res.data?.current && (
                            <span className="tag current-tag" title="This console is inside this merchant">current</span>
                          )}
                        </span>
                        <span className="pp-sub mono">{m.id}</span>
                      </td>
                      <td>
                        <span className={`tag ${m.status === "active" ? "ok" : m.status === "suspended" ? "warn" : "quiet"}`}>
                          {m.status === "closed" ? "archived" : m.status}
                        </span>
                      </td>
                      <td className="num" title={m.activeKeys === 0 ? "No API key has been issued to this merchant yet" : undefined}>
                        {m.activeKeys === 0 ? <span className="muted">none yet</span> : countOf(m.activeKeys)}
                      </td>
                      <td className="num">{countOf(m.payments)}</td>
                      <td className="muted">{shortDate(m.createdAt)}</td>
                      <td>
                        {m.archivedAt ? <span className="muted">—</span> : (
                          <span className="acct-actions">
                            {m.status === "active" && m.id !== res.data?.current && (
                              <>
                                <button type="button" className="link-btn" disabled={busy === m.id}
                                  title="Switch this console into this merchant"
                                  onClick={() => void open(m.id)}>
                                  {busy === m.id ? "Opening…" : "Open"}
                                </button>
                                <span className="sep" />
                              </>
                            )}
                            {m.status === "active"
                              ? <button type="button" className="link-btn" disabled={busy === m.id || !canManage}
                                  onClick={() => void act(m.id, { status: "suspended" }, `${m.name} suspended — its keys are on hold.`)}>
                                  Suspend
                                </button>
                              : <button type="button" className="link-btn" disabled={busy === m.id || !canManage}
                                  onClick={() => void act(m.id, { status: "active" }, `${m.name} is active again.`)}>
                                  Reactivate
                                </button>}
                            <span className="sep sep-wide" />
                            <button type="button" className="link-btn link-danger" disabled={busy === m.id || !canManage}
                              title="Keeps the payment history; revokes the keys for good"
                              onClick={() => {
                                // Archiving revokes the keys for good; a mis-click here cannot be undone.
                                if (!window.confirm(`Archive ${m.name}? Its keys are revoked and it cannot be reopened. Payments history is kept.`)) return;
                                void act(m.id, { archive: true }, `${m.name} archived. History is kept.`);
                              }}>
                              Archive
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {/* The confirmation panel already says it was created; repeating it under the table is noise. */}
          {state.message && !(state.kind === "done" && created) && (
            <p className="hint" role={state.kind === "error" ? "alert" : "status"} style={{ margin: "0 16px 16px" }}>
              {state.message}
            </p>
          )}
        </section>
      )}

      <section className="panel">
        <div className="panel-head"><h2>Add a merchant</h2></div>
        <form onSubmit={create} className="acct-register acct-register--create" style={{ padding: "4px 16px 12px" }}>
          <div className="field">
            <label htmlFor="merchant-name">Business name <span className="req" aria-hidden="true">required</span></label>
            <input id="merchant-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Retail" required aria-required="true" />
          </div>
          <div className="field">
            <label htmlFor="merchant-owner">First owner's email <span className="opt">optional</span></label>
            <input id="merchant-owner" type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)}
              placeholder="owner@acme.example" aria-describedby="owner-help" />
          </div>
          {ownerEmail.trim() !== "" && (
            <>
              <div className="field">
                <label htmlFor="merchant-owner-name">Owner's name <span className="opt">optional</span></label>
                <input id="merchant-owner-name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Priya Shah" />
              </div>
              <div className="field">
                <label htmlFor="merchant-owner-password">Owner's first password <span className="req" aria-hidden="true">required</span></label>
                <input id="merchant-owner-password" type="text" autoComplete="off" value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)} placeholder="At least 10 characters"
                  aria-describedby="owner-help" />
              </div>
            </>
          )}
          <div className="actions">
            <button className="btn btn-primary" type="submit"
              disabled={busy === "new" || name.trim().length < 2 || !canManage
                || (ownerEmail.trim() !== "" && ownerPassword.length < 10)
                || (ownerEmail.trim() === "" && ownerPassword !== "")}
              title={!canManage ? "Your role cannot create merchants (needs merchant:manage)." : undefined}>
              {busy === "new" ? "Creating…" : "Create merchant"}
            </button>
          </div>
        </form>
        <p className="hint" id="owner-help" style={{ margin: "0 16px 12px" }}>
          An owner can sign in and open the merchant straight away. Without one, you will need to invite a
          member before anyone can use it — and a merchant needs a key and a provider before it can take a
          payment.
        </p>

        {created && (
          <div className="created-note" role="status">
            <div className="created-head">
              <strong>{created.name ?? "Merchant"} is ready.</strong>
              <span className="mono muted">{created.id}</span>
            </div>
            {created.owner?.email && (
              <p className="hint" style={{ margin: "0 0 6px" }}>
                Owner <strong>{created.owner.email}</strong> can sign in now.
                {created.owner.simulated ? " Sandbox: no sign-in record is created here." : " Share the enrolment code below once — it is not shown again."}
              </p>
            )}
            {created.owner?.secret && (
              <div className="secret-line">
                <span className="caption">Enrolment secret</span>
                <code>{created.owner.secret}</code>
              </div>
            )}
            <div className="created-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void open(String(created.id))}>
                Open this workspace
              </button>
              <a className="link-btn" href="/settings/merchants" onClick={(e) => { e.preventDefault(); setCreated(null); }}>
                Stay here
              </a>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
