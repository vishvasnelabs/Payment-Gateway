import { useState } from "react";
import { useApi, type Meta } from "../api.js";
import { LoadingState, ErrorState, EmptyState, relative, timestamp } from "../components.js";

/**
 * Team, built the way the reference does it: a list of people with a role and a state, an
 * invite form, and a role change in place.
 *
 * The roles are the platform's four, so what a member may do here is exactly what their role
 * allows in the API. An admin cannot mint an owner — that refusal comes from the platform, and
 * the page shows the sentence the platform returned rather than its own paraphrase.
 */

interface Member {
  id: string; email: string; name: string; role: MemberRole; status: string;
  invitedBy: string | null; createdAt: string; lastActiveAt: string | null;
}

type MemberRole = "owner" | "admin" | "operator" | "viewer";

const ROLES: MemberRole[] = ["owner", "admin", "operator", "viewer"];
const ROLE_COPY: Record<MemberRole, string> = {
  owner: "Owner — everything, including members and keys",
  admin: "Admin — operations and settings, cannot mint an owner",
  operator: "Operator — payments, refunds and verification",
  viewer: "Viewer — read-only",
};

export function Team({ meta }: { meta: Meta | null }) {
  const res = useApi<{ members: Member[]; unsupported?: boolean; reason?: string }>("/api/team", { isEmpty: (d) => d.members.length === 0 });
  const [invite, setInvite] = useState({ open: false, email: "", name: "", role: "operator" as MemberRole, password: "" });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  // Shown once after an invite: the admin needs the email and the temporary password to hand over.
  const [created, setCreated] = useState<{ email: string; password: string; role: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [reset, setReset] = useState<{ id: string; email: string; password: string } | null>(null);

  if (res.state === "loading") return <div className="card"><LoadingState rows={4} label="Loading members…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not load the team" message={res.error ?? "unknown error"} onRetry={res.reload} /></div>;

  const members = res.data?.members ?? [];
  const owners = members.filter((m) => m.role === "owner").length;
  const activeMembers = members.filter((m) => m.status === "active").length;
  const invitedMembers = members.filter((m) => m.status === "invited").length;
  const privileged = members.filter((m) => m.role === "owner" || m.role === "admin").length;

  const call = async (path: string, init: RequestInit) => {
    setBusy(true);
    setNote(null);
    try {
      const out = await fetch(path, init);
      const body = out.status === 204 ? {} : await out.json() as { message?: string; error?: string; secret?: string };
      if (!out.ok) {
        setNote({ kind: "error", text: body.message ?? body.error ?? "The change was refused." });
        return false;
      }
      res.reload();
      return true;
    } catch (e) {
      setNote({ kind: "error", text: e instanceof Error ? e.message : "The change could not be sent." });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1>Team</h1>
          <p className="sub">
            {members.length} member{members.length === 1 ? "" : "s"} · {owners} owner{owners === 1 ? "" : "s"}
            {meta?.source === "demo" ? " · demo list" : ""}
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setInvite({ ...invite, open: !invite.open })}>
          {invite.open ? "Cancel" : "Invite member"}
        </button>
      </div>

      <div className="metric-row team-summary" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
        <div className="metric accent-blue">
          <span className="metric-label">Total members</span>
          <span className="metric-value">{members.length}</span>
          <span className="metric-note">People attached to this workspace</span>
        </div>
        <div className="metric accent-green">
          <span className="metric-label">Active</span>
          <span className="metric-value">{activeMembers}</span>
          <span className="metric-note">Can sign in now</span>
        </div>
        <div className="metric accent-violet">
          <span className="metric-label">Owners &amp; admins</span>
          <span className="metric-value">{privileged}</span>
          <span className="metric-note">{owners} owner{owners === 1 ? "" : "s"} · {privileged - owners} admin{privileged - owners === 1 ? "" : "s"}</span>
        </div>
        <div className="metric accent-amber">
          <span className="metric-label">Invited</span>
          <span className="metric-value">{invitedMembers}</span>
          <span className="metric-note">Awaiting first sign-in</span>
        </div>
      </div>

      {res.data?.unsupported && (
        <div className="banner banner-warn" role="note" style={{ marginBottom: 14 }}>
          <div><strong>No member store.</strong> {res.data.reason}</div>
        </div>
      )}

      {invite.open && (
        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="panel-head"><h2>Invite</h2><span className="caption">you set the first password and hand it over</span></div>
          <div className="invite-grid" style={{ padding: "0 16px 16px" }}>
            <label>Email<input value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} placeholder="name@company.com" type="email" /></label>
            <label>Name<input value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} placeholder="Priya Shah" /></label>
            <label>Role
              <select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value as MemberRole })}>
                {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
            <label>Initial password
              <input type="text" autoComplete="off" value={invite.password}
                onChange={(e) => setInvite({ ...invite, password: e.target.value })}
                placeholder="At least 10 characters" aria-label="Initial password" />
            </label>
            <button type="button" className="btn btn-primary"
              disabled={busy || !invite.email || !invite.name || invite.password.length < 10}
              title={invite.password.length > 0 && invite.password.length < 10 ? "A password needs at least 10 characters." : undefined}
              onClick={async () => {
                const ok = await call("/api/team", {
                  method: "POST", headers: { "content-type": "application/json" },
                  body: JSON.stringify({ email: invite.email, name: invite.name, role: invite.role, password: invite.password }),
                });
                if (ok && invite.email) {
                  setCreated({ email: invite.email.trim().toLowerCase(), password: invite.password, role: invite.role });
                  setInvite({ open: false, email: "", name: "", role: "operator", password: "" });
                }
              }}>
              {busy ? "Creating…" : "Create member"}
            </button>
          </div>
          <p className="hint" style={{ margin: "0 16px 14px" }}>{ROLE_COPY[invite.role]}</p>
        </div>
      )}

      {created && (
        <div className="created-note" role="status">
          <div className="created-head">
            <strong>Member created.</strong>
            <span className="muted">They sign in at the login page with the email and this password.</span>
          </div>
          <div className="secret-line">
            <span className="caption">Email</span><code>{created.email}</code>
            <span className="caption">Password</span><code>{created.password}</code>
            <span className="tag quiet">{created.role}</span>
          </div>
          <div className="created-actions">
            <button type="button" className="btn btn-secondary btn-sm"
              onClick={() => { void navigator.clipboard?.writeText(`${created.email} / ${created.password}`); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }}>
              {copied ? "Copied" : "Copy credentials"}
            </button>
            <button type="button" className="link-btn" onClick={() => setCreated(null)}>Dismiss</button>
            <span className="hint">Shown once. They can change it after signing in.</span>
          </div>
        </div>
      )}

      {note && <div className={`banner ${note.kind === "ok" ? "banner-info" : "banner-error"}`} role="status" style={{ marginBottom: 14 }}><div>{note.text}</div></div>}

      {members.length === 0 ? (
        <div className="card"><EmptyState title="No members yet" body="Invite the first person. Until then, only API keys act on this merchant's behalf." /></div>
      ) : (
        <div className="panel">
          <div className="table-wrap">
            <table className="ref">
              <thead><tr><th>Member</th><th>Role</th><th>Status</th><th>Invited</th><th>Last active</th><th /></tr></thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <div className="member">
                        <span className="prov-mark" aria-hidden="true">{(m.name || m.email).slice(0, 1).toUpperCase()}</span>
                        <span><strong>{m.name || m.email.split("@")[0]}</strong><span className="member-mail">{m.email}</span></span>
                      </div>
                    </td>
                    <td>
                      <select
                        aria-label={`Role for ${m.email}`}
                        value={m.role}
                        disabled={busy}
                        onChange={(e) => call(`/api/team/${encodeURIComponent(m.id)}`, {
                          method: "PATCH", headers: { "content-type": "application/json" },
                          body: JSON.stringify({ role: e.target.value }),
                        })}
                      >
                        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </td>
                    <td>
                      {m.status === "active" ? <span className="tag ok">Active</span>
                        : m.status === "invited" ? <span className="tag info">Invited</span>
                        : <span className="tag quiet">{m.status}</span>}
                    </td>
                    <td title={m.createdAt}>{relative(m.createdAt)}</td>
                    <td>{m.lastActiveAt ? <span title={timestamp(m.lastActiveAt)}>{relative(m.lastActiveAt)}</span> : <span className="hint">never</span>}</td>
                    <td>
                      {reset?.id === m.id ? (
                        <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                          <input className="input" type="text" autoComplete="off" aria-label={`New password for ${m.email}`}
                            value={reset.password} placeholder="At least 10 characters" style={{ width: 170 }}
                            onChange={(e) => setReset({ ...reset, password: e.target.value })} />
                          <button type="button" className="btn btn-primary btn-sm" disabled={busy || reset.password.length < 10}
                            onClick={async () => {
                              const ok = await call(`/api/team/${encodeURIComponent(m.id)}/password`, {
                                method: "PUT", headers: { "content-type": "application/json" },
                                body: JSON.stringify({ password: reset.password }),
                              });
                              if (ok) { setNote({ kind: "ok", text: `Password set for ${m.email}. Tell them out of band.` }); setReset(null); }
                            }}>Set password</button>
                          <button type="button" className="link-btn" onClick={() => setReset(null)}>Cancel</button>
                        </span>
                      ) : (
                        <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                          <button type="button" className="btn btn-secondary btn-sm" disabled={busy}
                            onClick={() => setReset({ id: m.id, email: m.email, password: "" })}>
                            Set password
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" disabled={busy || (m.role === "owner" && owners <= 1)}
                            title={m.role === "owner" && owners <= 1 ? "A merchant must keep at least one owner" : undefined}
                            onClick={() => call(`/api/team/${encodeURIComponent(m.id)}`, { method: "DELETE" })}>
                            Remove
                          </button>
                        </span>
                      )}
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
          ? "Demo list: changes are kept in this console's memory and are not sent to the platform."
          : "Roles are enforced by the platform on every request; this page cannot grant more than an owner can."}
      </p>
    </div>
  );
}
