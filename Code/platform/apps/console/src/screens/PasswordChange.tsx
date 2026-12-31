import { useState } from "react";
import { useAuth } from "../auth.js";

/**
 * The screen a person sees while their password is still the one somebody else chose.
 *
 * An invited member, a reset account and the bootstrap owner all receive a password they did not pick.
 * Until they replace it, the console shows this and nothing else — the BFF refuses every other route for
 * that session, so this is a rule, not a hint.
 */
export function PasswordChange() {
  const { me, refresh, logout } = useAuth();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [state, setState] = useState<{ kind: "idle" | "busy" | "error"; text?: string }>({ kind: "idle" });

  const problem = !form.current || !form.next || !form.confirm ? "Fill all three fields."
    : form.next.length < 10 ? "A new password needs at least 10 characters."
    : form.next === form.current ? "The new password must be different from the current one."
    : form.next !== form.confirm ? "The new password and its confirmation do not match."
    : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (problem) return;
    setState({ kind: "busy" });
    try {
      const r = await fetch("/api/me/password", {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ current_password: form.current, new_password: form.next }),
      });
      const b = (await r.json().catch(() => ({}))) as { message?: string };
      if (!r.ok) { setState({ kind: "error", text: b.message ?? "The password was not changed." }); return; }
      await refresh();
    } catch {
      setState({ kind: "error", text: "The console could not be reached." });
    }
  }

  return (
    <div className="pw-change">
      <div className="pw-card">
        <div className="auth-card-brand"><span className="auth-mark auth-mark-sm">N</span>Nelabs</div>
        <h1>Set your own password</h1>
        <p className="pw-lede">
          {me?.email ? <><strong>{me.email}</strong> is signed in with an initial password set for this account.</> : null}{" "}
          Choose one only you know to continue — that password stops working when you do.
        </p>
        <form onSubmit={submit} className="pw-form">
          <label className="auth-field">Current password
            <span className="auth-input">
              <input type="password" autoComplete="current-password" value={form.current}
                onChange={(e) => setForm({ ...form, current: e.target.value })} autoFocus />
            </span>
          </label>
          <label className="auth-field">New password
            <span className="auth-input">
              <input type="password" autoComplete="new-password" value={form.next}
                onChange={(e) => setForm({ ...form, next: e.target.value })} />
            </span>
          </label>
          <label className="auth-field">Confirm new password
            <span className="auth-input">
              <input type="password" autoComplete="new-password" value={form.confirm}
                onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
            </span>
          </label>
          {state.kind === "error" && <div className="auth-error" role="alert">{state.text}</div>}
          <button className="auth-submit" type="submit" disabled={state.kind === "busy" || Boolean(problem)}
            title={problem ?? undefined}>
            {state.kind === "busy" ? "Changing…" : "Save password and continue"}
          </button>
          {problem && <p className="hint" style={{ margin: 0 }}>{problem}</p>}
        </form>
        <p className="pw-foot">
          Not you? <button type="button" className="link-btn" onClick={() => void logout()}>Sign out</button>
        </p>
      </div>
    </div>
  );
}
