import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import { useApi, deleteJson, type Meta } from "../api.js";
import { LoadingState, ErrorState, timestamp, countOf } from "../components.js";
import { useAuth } from "../auth.js";

/**
 * Access and security.
 *
 * The question a merchant actually has is "who can get in, and what has been done about it". So the page
 * answers that in order: where I am signed in (and how to end a session that is not mine), who holds a
 * role, and what the audit trail recorded — in sentences, not action codes.
 *
 * Lists that have their own page are linked, not copied: people are on Team, permissions on Roles, and
 * credentials on API keys. A second copy of a table is a second place to be wrong.
 */

interface Event { at: string; action: string; actor: string; target: string | null; after?: unknown }
interface TeamMember { id: string; email: string; role: string; status: string }
interface SessionRow { id: string; issuedAt: string; lastSeenAt: string | null; expiresAt: string; current: boolean }
interface SessionsPayload { data: SessionRow[]; note?: string; source?: string }

/** Action codes are for machines; the page says what happened. Unknown codes fall through unchanged. */
const SAY: Record<string, string> = {
  "session.started": "Signed in",
  "session.switched": "Switched workspace",
  "session.revoked": "Ended a session",
  "key.created": "Issued an API key",
  "key.rotated": "Rotated an API key",
  "key.revoked": "Revoked an API key",
  "user.invited": "Invited a person",
  "user.firebase_link_requested": "Requested Firebase sign-in setup",
  "user.firebase_linked": "Connected Firebase sign-in",
  "user.mfa_started": "Started two-factor setup",
  "user.mfa_enabled": "Enabled two-factor authentication",
  "user.mfa_verified": "Verified two-factor code",
  "user.mfa_failed": "Failed a two-factor check",
  "user.mfa_disabled": "Disabled two-factor authentication",
  "user.mfa_recovery_regenerated": "Regenerated recovery codes",
  "user.mfa_challenge": "Requested two-factor code",
  "user.role_changed": "Changed a role",
  "user.removed": "Removed a person",
  "merchant.created": "Created a merchant",
  "merchant.status_changed": "Changed a merchant's status",
  "merchant.archived": "Archived a merchant",
  "merchant.updated": "Renamed the merchant",
  "provider.connected": "Connected a provider",
  "provider.revoked": "Revoked a provider",
  "upi.vpa_added": "Added a UPI ID",
  "upi.vpa_updated": "Changed a UPI ID",
  "payment.manual_review": "Recorded a manual review",
  "payment.redirect_domains_updated": "Changed the allowed return hosts",
};

const ACCESS_ACTIONS = /^(session\.|key\.|user\.|merchant\.|auth\.)/;

/** "1 owner · 1 admin · 1 viewer" — the card must add up to the list below it. */
function roleBreakdown(users: TeamMember[]): string {
  if (users.length === 0) return "nobody yet";
  const count = (role: string) => users.filter((u) => u.role === role).length;
  const parts: string[] = [];
  for (const role of ["owner", "admin", "operator", "viewer"]) {
    const n = count(role);
    if (n) parts.push(`${n} ${role}${n === 1 ? "" : "s"}`);
  }
  return parts.join(" · ");
}


/** Changing your own password. Needs the current one, so a borrowed session cannot lock you out. */
function PasswordPanel() {
  const { me } = useAuth();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [state, setState] = useState<{ kind: "idle" | "busy" | "ok" | "error"; text?: string }>({ kind: "idle" });
  const problem = !form.current || !form.next ? "Fill all three fields."
    : form.next.length < 10 ? "A new password needs at least 10 characters."
    : form.next !== form.confirm ? "The new password and its confirmation do not match."
    : null;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (problem) return;
    setState({ kind: "busy" });
    try {
      const r = await fetch("/api/me/password", { method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ current_password: form.current, new_password: form.next }) });
      const b = (await r.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!r.ok) { setState({ kind: "error", text: b.message ?? "The password was not changed." }); return; }
      setState({ kind: "ok", text: "Password changed. The next sign-in uses the new one." });
      setForm({ current: "", next: "", confirm: "" });
    } catch { setState({ kind: "error", text: "The console could not be reached." }); }
  }
  const firebaseManaged = me?.source === "live" && Boolean(me?.firebaseLinked || me?.authProvider === "firebase");
  if (firebaseManaged) {
    return (
      <section className="panel">
        <div className="panel-head"><h2>Your password</h2><span className="caption">signed in as {me?.email}</span></div>
        <p className="hint" style={{ margin: "0 16px 16px" }}>
          Firebase manages the password for this account. To change it, sign out and choose{" "}
          <strong>Forgotten your password? Reset it</strong> on the sign-in page — Firebase sends the reset link.
        </p>
      </section>
    );
  }
  return (
    <section className="panel">
      <div className="panel-head"><h2>Your password</h2><span className="caption">signed in as {me?.email}</span></div>
      <form onSubmit={submit} style={{ padding: "0 16px 16px", display: "grid", gap: 12, maxWidth: 460 }}>
        <label className="auth-field" style={{ margin: 0 }}>Current password
          <input className="input" type="password" autoComplete="current-password" value={form.current}
            onChange={(e) => setForm({ ...form, current: e.target.value })} />
        </label>
        <label className="auth-field" style={{ margin: 0 }}>New password
          <input className="input" type="password" autoComplete="new-password" value={form.next}
            onChange={(e) => setForm({ ...form, next: e.target.value })} />
        </label>
        <label className="auth-field" style={{ margin: 0 }}>Confirm new password
          <input className="input" type="password" autoComplete="new-password" value={form.confirm}
            onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
        </label>
        {state.kind === "error" && <div className="banner banner-error" role="alert">{state.text}</div>}
        {state.kind === "ok" && <div className="banner banner-info" role="status">{state.text}</div>}
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button className="btn btn-primary" type="submit" disabled={state.kind === "busy" || Boolean(problem)}
            title={problem ?? undefined}>
            {state.kind === "busy" ? "Changing…" : "Change password"}
          </button>
          {problem && <span className="hint">{problem}</span>}
        </div>
        <p className="hint" style={{ margin: 0 }}>
          {me?.source === "demo"
            ? "The three built-in sandbox accounts share the fixed sandbox password; a member you created on Team changes their own here."
            : "The change applies to every workspace this email belongs to. You can return here any time."}
        </p>
      </form>
    </section>
  );
}

/** Connect an existing local-password account to Firebase. Firebase verifies the email before linking. */
function FirebasePanel() {
  const { me } = useAuth();
  const [cfg, setCfg] = useState<{ mode?: string; firebase?: { ready?: boolean } } | null>(null);
  const [current, setCurrent] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "busy" | "ok" | "error"; text?: string }>({ kind: "idle" });
  useEffect(() => {
    if (me?.source !== "live") return;
    let alive = true;
    fetch("/api/auth/config", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => { if (alive) setCfg((b ?? null) as { mode?: string; firebase?: { ready?: boolean } } | null); })
      .catch(() => {});
    return () => { alive = false; };
  }, [me?.source]);

  if (me?.source !== "live") return null;
  const linked = Boolean(me?.firebaseLinked || me?.authProvider === "firebase");
  const enabled = Boolean(cfg && cfg.mode && cfg.mode !== "legacy" && cfg.firebase?.ready);
  if (!linked && !enabled) return null;
  if (linked) {
    return (
      <section className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-head"><h2>Firebase sign-in</h2><span className="caption">connected</span></div>
        <p className="hint" style={{ margin: "0 16px 16px" }}>
          {me?.email} signs in through Firebase. Nelabs still holds your role, workspace and sessions; the old
          local-password check for this account is disabled.
        </p>
      </section>
    );
  }
  async function connect(e: React.FormEvent) {
    e.preventDefault();
    if (!current) return;
    setState({ kind: "busy" });
    try {
      const r = await fetch("/api/me/firebase/start-link", { method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ current_password: current }) });
      const b = (await r.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!r.ok) { setState({ kind: "error", text: b.message ?? "Firebase sign-in could not be connected." }); return; }
      setState({ kind: "ok", text: b.message ?? "Verification email sent. Open the link, then sign in with the same email and password." });
      setCurrent("");
    } catch { setState({ kind: "error", text: "The console could not be reached." }); }
  }
  return (
    <section className="panel" style={{ marginBottom: 18 }}>
      <div className="panel-head"><h2>Firebase sign-in</h2><span className="caption">not connected</span></div>
      <form onSubmit={connect} style={{ padding: "0 16px 16px", display: "grid", gap: 12, maxWidth: 460 }}>
        <p className="hint" style={{ margin: 0 }}>
          Connect this account to Firebase using your current password. Firebase emails a verification link; after
          you open it, sign in with the same email and password to finish linking. Once linked, the local-password
          check for this account is disabled.
        </p>
        <label className="auth-field" style={{ margin: 0 }}>Current password
          <input className="input" type="password" autoComplete="current-password" value={current}
            onChange={(e) => setCurrent(e.target.value)} />
        </label>
        {state.kind === "error" && <div className="banner banner-error" role="alert">{state.text}</div>}
        {state.kind === "ok" && <div className="banner banner-info" role="status">{state.text}</div>}
        <div>
          <button className="btn btn-primary" type="submit" disabled={state.kind === "busy" || !current}>
            {state.kind === "busy" ? "Connecting…" : "Connect Firebase sign-in"}
          </button>
        </div>
      </form>
    </section>
  );
}

/** Self-service TOTP two-factor authentication. Sandbox accounts stay on the fixed demo sign-in. */
function MfaPanel() {
  const { me } = useAuth();
  const [status, setStatus] = useState<{
    source?: string; available?: boolean; enabled?: boolean; pending?: boolean;
    recoveryCodesRemaining?: number; reason?: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string; qr: string } | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  async function load() {
    setLoading(true); setError(null);
    try {
      const r = await fetch("/api/me/mfa", { credentials: "same-origin" });
      const b = await r.json().catch(() => ({})) as typeof status;
      if (!r.ok) { setError((b as { message?: string } | null)?.message ?? "Could not read two-factor status."); return; }
      setStatus(b);
    } catch { setError("The console could not be reached."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [me?.email]);

  async function post(action: "start" | "confirm" | "disable" | "recovery-codes"): Promise<Record<string, unknown> | null> {
    setBusy(true); setError(null); setNotice(null);
    try {
      const r = await fetch(`/api/me/mfa/${action}`, {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify(action === "start" ? {} : { code: code.trim() }),
      });
      const b = await r.json().catch(() => ({})) as Record<string, unknown> & { message?: string };
      if (!r.ok) { setError(b.message ?? "That action could not be completed."); return null; }
      return b;
    } catch { setError("The console could not be reached."); return null; }
    finally { setBusy(false); }
  }

  async function startSetup() {
    const b = await post("start");
    if (!b) return;
    const secret = String(b.secret ?? "");
    const otpauthUrl = String(b.otpauthUrl ?? "");
    if (!secret || !otpauthUrl) { setError("The server did not return a setup key."); return; }
    try {
      const qr = await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 220 });
      setSetup({ secret, otpauthUrl, qr });
      setCode("");
    } catch {
      setSetup({ secret, otpauthUrl, qr: "" });
      setCode("");
    }
  }

  async function confirmSetup(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    const b = await post("confirm");
    if (!b) return;
    setRecoveryCodes(Array.isArray(b.recoveryCodes) ? b.recoveryCodes.map(String) : []);
    setSetup(null); setCode("");
    setStatus((prev) => ({ ...(prev ?? {}), enabled: true, pending: false }));
    setNotice("Two-factor authentication is on. Save the recovery codes before continuing.");
  }

  async function turnOff(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    const b = await post("disable");
    if (!b) return;
    setStatus((prev) => ({ ...(prev ?? {}), enabled: false, pending: false, recoveryCodesRemaining: 0 }));
    setRecoveryCodes(null); setCode("");
    setNotice("Two-factor authentication is turned off.");
  }

  async function newRecoveryCodes() {
    if (!code.trim()) { setError("Enter a current code to regenerate recovery codes."); return; }
    const b = await post("recovery-codes");
    if (!b) return;
    setRecoveryCodes(Array.isArray(b.recoveryCodes) ? b.recoveryCodes.map(String) : []);
    setCode("");
    setNotice("New recovery codes generated. Earlier codes no longer work.");
    setStatus((prev) => ({ ...(prev ?? {}), recoveryCodesRemaining: Array.isArray(b.recoveryCodes) ? b.recoveryCodes.length : 0 }));
  }

  return (
    <section className="panel" style={{ marginBottom: 18 }} aria-label="Two-factor authentication">
      <div className="panel-head">
        <div>
          <h2>Two-factor authentication</h2>
          <p>Protect your account with a 6-digit code from an authenticator app and single-use recovery codes.</p>
        </div>
        {status && status.available !== false && (
          <span className={`tag ${status.enabled ? "ok" : "quiet"}`}>{status.enabled ? "Enabled" : "Off"}</span>
        )}
      </div>

      {loading && <LoadingState rows={2} label="Reading two-factor status…" />}
      {error && <div className="banner banner-error" role="alert" style={{ marginBottom: 12 }}>{error}</div>}
      {notice && <div className="banner banner-info" role="status" style={{ marginBottom: 12 }}>{notice}</div>}

      {status && !loading && status.available === false && (
        <p className="hint" style={{ margin: 0 }}>{status.reason ?? "Two-factor authentication is available on live accounts."}</p>
      )}

      {status && status.available !== false && !loading && recoveryCodes && (
        <div>
          <p className="hint" style={{ marginTop: 0 }}>
            Store these recovery codes somewhere safe. Each works once if you lose access to your authenticator app.
          </p>
          <div className="mfa-recovery-grid">
            {recoveryCodes.map((c) => <code key={c}>{c}</code>)}
          </div>
          <button type="button" className="btn btn-primary" style={{ marginTop: 12 }} onClick={() => setRecoveryCodes(null)}>
            I have saved these codes
          </button>
        </div>
      )}

      {status && status.available !== false && !loading && !recoveryCodes && setup && (
        <form onSubmit={confirmSetup} className="mfa-setup-grid">
          <div>
            {setup.qr
              ? <img src={setup.qr} alt="QR code for your authenticator app" width={220} height={220} className="mfa-qr" />
              : <p className="hint">Scan the setup URI in your authenticator app, or enter the setup key manually.</p>}
          </div>
          <div style={{ minWidth: 0 }}>
            <p className="hint" style={{ marginTop: 0 }}>
              Scan the QR code with an authenticator app, or enter this setup key:
            </p>
            <code className="mfa-secret">{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
            <label className="auth-field" style={{ marginTop: 12 }}>6-digit code
              <input className="input" inputMode="numeric" autoComplete="one-time-code" value={code}
                onChange={(e) => setCode(e.target.value)} placeholder="123456" />
            </label>
            <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              <button type="submit" className="btn btn-primary" disabled={busy || !code.trim()}>
                {busy ? "Verifying…" : "Verify and enable"}
              </button>
              <button type="button" className="btn btn-secondary" disabled={busy}
                onClick={() => { setSetup(null); setCode(""); setError(null); }}>Cancel</button>
            </div>
          </div>
        </form>
      )}

      {status && status.available !== false && !loading && !recoveryCodes && !setup && (
        status.enabled ? (
          <form onSubmit={turnOff} style={{ display: "grid", gap: 10, maxWidth: 460 }}>
            <p className="hint" style={{ margin: 0 }}>
              Sign-in now asks for a 6-digit code after your password. Recovery codes remaining:{" "}
              <strong>{status.recoveryCodesRemaining ?? 0}</strong>.
            </p>
            <label className="auth-field" style={{ margin: 0 }}>Code to turn off or regenerate recovery codes
              <input className="input" autoComplete="one-time-code" value={code}
                onChange={(e) => setCode(e.target.value)} placeholder="6-digit code or recovery code" />
            </label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="submit" className="btn btn-secondary" disabled={busy || !code.trim()}>
                {busy ? "Checking…" : "Turn off two-factor"}
              </button>
              <button type="button" className="btn btn-ghost" disabled={busy || !code.trim()} onClick={() => void newRecoveryCodes()}>
                New recovery codes
              </button>
            </div>
          </form>
        ) : (
          <div>
            <p className="hint" style={{ margin: "0 0 12px" }}>
              Two-factor authentication is off. Enable it with an authenticator app; you will receive 10 single-use recovery codes.
            </p>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void startSetup()}>
              {busy ? "Starting…" : "Set up two-factor authentication"}
            </button>
          </div>
        )
      )}
    </section>
  );
}

export function SecuritySettings({ meta }: { meta: Meta | null }) {
  const events = useApi<{ data: Event[]; note?: string }>("/api/security/events");
  const team = useApi<{ members?: TeamMember[]; users?: TeamMember[]; data?: TeamMember[] }>("/api/team");
  const keys = useApi<{ data?: Array<{ id: string }>; keys?: Array<{ id: string }> }>("/api/keys");
  const sessions = useApi<SessionsPayload>("/api/security/sessions");

  const [filter, setFilter] = useState<"access" | "all">("access");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const users = team.data?.members ?? team.data?.users ?? team.data?.data ?? [];
  const owners = users.filter((u) => u.role === "owner").length;
  const adminCount = users.filter((u) => u.role === "admin" || u.role === "owner").length;
  const keyCount = (keys.data?.data ?? keys.data?.keys ?? []).length;
  const live = sessions.data?.data ?? [];
  const all = events.data?.data ?? [];
  const shown = filter === "access" ? all.filter((e) => ACCESS_ACTIONS.test(e.action)) : all;

  async function endSession(id: string) {
    setBusy(id); setNote(null);
    try {
      await deleteJson(`/api/security/sessions/${encodeURIComponent(id)}`);
      setNote("Session ended. That device has to sign in again.");
      sessions.reload();
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div>
          <h1>Access &amp; security</h1>
          <p className="sub">Where you are signed in, who can get in, and what has been done about it.</p>
        </div>
      </div>

      <div className="metric-row" style={{ gridTemplateColumns: "repeat(3, minmax(0,1fr))" }}>
        <div className="metric accent-amber">
          <span className="metric-label">Sessions signed in</span>
          <span className="metric-value">{sessions.state === "loading" ? "—" : countOf(live.length)}</span>
          <span className="metric-note">{live.some((s) => s.current) ? "yours in this workspace; one is this browser" : "yours in this workspace"}</span>
        </div>
        <div className="metric accent-blue">
          <span className="metric-label">People with access</span>
          <span className="metric-value">{team.state === "loading" ? "—" : countOf(users.length)}</span>
          <span className="metric-note">{roleBreakdown(users)}</span>
        </div>
        <div className="metric accent-green">
          <span className="metric-label">API keys</span>
          <span className="metric-value">{keys.state === "loading" ? "—" : countOf(keyCount)}</span>
          <span className="metric-note">machine credentials for this merchant</span>
        </div>
      </div>

      <section className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-head">
          <h2>Sessions</h2>
          <span className="caption">{sessions.data?.source === "demo" ? "sandbox · your sessions" : "your sessions in this workspace"}</span>
        </div>
        {sessions.state === "loading" && <LoadingState rows={2} label="Reading your sessions…" />}
        {sessions.state === "error" && (
          <ErrorState title="We could not read your sessions" message={sessions.error ?? "unknown error"} onRetry={() => sessions.reload()} />
        )}
        {sessions.state === "full" && live.length === 0 && (
          <p className="empty-note" style={{ margin: "0 16px 16px" }}>
            No session is signed in. That is only possible from an API key, where "signed in" does not apply.
          </p>
        )}
        {live.length > 0 && (
          <div className="table-wrap">
            <table className="ref">
              <thead><tr><th>Session started</th><th>Last active</th><th>Expires</th><th>Action</th></tr></thead>
              <tbody>
                {live.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {timestamp(s.issuedAt)}
                      {s.current && <span className="tag current-tag" style={{ marginLeft: 8 }}>this browser</span>}
                    </td>
                    <td className="muted">{s.lastSeenAt ? timestamp(s.lastSeenAt) : "—"}</td>
                    <td className="muted">{timestamp(s.expiresAt)}</td>
                    <td>
                      {s.current
                        ? <span className="muted">this session</span>
                        : (
                          <button type="button" className="link-btn link-danger" disabled={busy === s.id}
                            onClick={() => {
                              // Irreversible from here, so it asks: a mis-click would sign a colleague out of
                              // a workspace they are working in.
                              if (!window.confirm("End this session? That browser will have to sign in again.")) return;
                              void endSession(s.id);
                            }}>
                            {busy === s.id ? "Ending…" : "End"}
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint" style={{ margin: "0 16px 16px" }}>
          A session ends when you end it, when it expires, when you switch workspace, or when the merchant is
          suspended. Ending one here signs that browser out; it cannot be undone from this page.
        </p>
        {note && <div className="banner banner-info" role="status" style={{ margin: "0 16px 16px" }}>{note}</div>}
      </section>

      <section className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-head">
          <h2>Who can get in</h2>
          <span className="si-links">
            <Link className="link-btn" to="/team">Team</Link>
            <Link className="link-btn" to="/team/roles">Roles</Link>
            <Link className="link-btn" to="/keys">API keys</Link>
          </span>
        </div>
        {team.state === "loading" && <LoadingState rows={2} label="Reading your team…" />}
        {team.state === "error" && <ErrorState title="We could not read the team" message={team.error ?? "unknown error"} onRetry={() => team.reload()} />}
        {team.state === "full" && (
          <p className="empty-note" style={{ margin: "0 16px 16px" }}>
            {users.length === 0
              ? "Nobody holds a role in this merchant yet. Invite the first person from Team."
              : `${countOf(users.length)} people: ${users.slice(0, 4).map((u) => `${u.email} (${u.role})`).join(", ")}${users.length > 4 ? `, and ${users.length - 4} more` : ""}. The full list, with invitations and removals, is on Team.`}
          </p>
        )}
      </section>

      <section className="panel" style={{ marginBottom: 18 }}>
        <div className="panel-head">
          <h2>Security events</h2>
          <span className="seg" role="tablist" aria-label="Which events">
            <button type="button" role="tab" aria-selected={filter === "access"} className={filter === "access" ? "on" : ""}
              onClick={() => setFilter("access")}>Sign-ins and changes</button>
            <button type="button" role="tab" aria-selected={filter === "all"} className={filter === "all" ? "on" : ""}
              onClick={() => setFilter("all")}>Everything</button>
          </span>
        </div>
        {events.state === "loading" && <LoadingState rows={3} label="Reading the audit trail…" />}
        {events.state === "error" && <ErrorState title="We could not read the audit trail" message={events.error ?? "unknown error"} onRetry={() => events.reload()} />}
        {events.state === "full" && shown.length === 0 && (
          <p className="empty-note" style={{ margin: "0 16px 16px" }}>
            {all.length === 0
              ? "Nothing recorded yet. Signing in, inviting a person, issuing a key or connecting a provider each appears here."
              : "No sign-in or access change recorded. Switch to Everything to see payment activity."}
          </p>
        )}
        {shown.length > 0 && (
          <div className="table-wrap">
            <table className="ref">
              <thead><tr><th>When</th><th>What happened</th><th>Who</th><th>Object</th></tr></thead>
              <tbody>
                {shown.slice(0, 25).map((e, i) => (
                  <tr key={`${e.at}-${i}`}>
                    <td className="muted">{timestamp(e.at)}</td>
                    <td title={e.action}>{SAY[e.action] ?? e.action}</td>
                    <td className="muted">{e.actor}</td>
                    <td className="mono muted">{e.target ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint" style={{ margin: "0 16px 16px" }}>
          The trail is written by the platform as things happen; it is not a summary this page invents.
          {meta?.source !== "live" && " In the sandbox it is seeded, so it can be shorter than a live month."}
        </p>
      </section>

      <PasswordPanel />
      <FirebasePanel />
      <MfaPanel />

      <p className="hint">
        Sessions can be ended above, keys are issued on <Link to="/keys">API keys</Link>, and roles are set on{" "}
        <Link to="/team/roles">Roles</Link>.
      </p>
    </div>
  );
}
