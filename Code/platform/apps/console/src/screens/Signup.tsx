import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

/**
 * Self-service registration — step 1 of 3.
 *
 * Creates a staged signup and sends a verification link. The response is deliberately the same whether
 * or not the address already exists: the form must not become a way to check who has an account.
 */
export function Signup() {
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "", terms: false });
  const [state, setState] = useState<{ kind: "idle" | "busy" | "sent" | "error"; message?: string; demoVerifyUrl?: string }>({ kind: "idle" });
  const [resend, setResend] = useState<"idle" | "busy" | "sent">("idle");
  const [googleEnabled, setGoogleEnabled] = useState(false);
  useEffect(() => {
    fetch("/api/auth/config").then((r) => (r.ok ? r.json() : null))
      .then((b: { google?: { enabled?: boolean } } | null) => setGoogleEnabled(Boolean(b?.google?.enabled))).catch(() => {});
  }, []);

  const pwProblem = !form.password ? null
    : form.password.length < 10 ? "A password needs at least 10 characters."
    : form.email && form.password.toLowerCase().includes(form.email.split("@")[0]?.toLowerCase() ?? "\u0000")
      ? "A password must not contain the email address."
    : null;
  const mismatch = form.confirm && form.confirm !== form.password ? "The passwords do not match." : null;
  const canSubmit = form.name.trim().length >= 2 && /.+@.+\..+/.test(form.email) && form.password.length >= 10
    && !pwProblem && form.confirm === form.password && form.terms;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setState({ kind: "busy" });
    try {
      const r = await fetch("/api/signup", {
        method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin",
        body: JSON.stringify({ name: form.name.trim(), email: form.email.trim(), password: form.password,
          termsAccepted: form.terms }),
      });
      const b = (await r.json().catch(() => ({}))) as { message?: string; demoVerifyUrl?: string };
      if (!r.ok) { setState({ kind: "error", message: b.message ?? "We could not create your account. Try again." }); return; }
      setState({ kind: "sent", demoVerifyUrl: b.demoVerifyUrl });
    } catch {
      setState({ kind: "error", message: "The console could not be reached." });
    }
  }

  async function resendLink() {
    setResend("busy");
    try {
      await fetch("/api/signup/resend", { method: "POST", headers: { "content-type": "application/json" },
        credentials: "same-origin", body: JSON.stringify({ email: form.email.trim() }) });
      setResend("sent");
    } catch { setResend("idle"); }
  }

  return (
    <div className="auth-split">
      <aside className="auth-brand">
        <div className="auth-brand-top">
          <span className="auth-mark">N</span>
          <span className="auth-brand-name"><strong>Nelabs</strong><span>Payment Orchestration Platform</span></span>
        </div>
        <span className="auth-badge"><span className="auth-badge-flag" aria-hidden="true" />India-first Payment Platform</span>
        <h2 className="auth-headline">Set up your <span>workspace</span></h2>
        <p className="auth-lede">
          Create an account, tell us about your business, and you get a workspace with you as its Owner.
          Payments stay off until Nelabs approves them — nothing here moves money by itself.
        </p>
        <ol className="signup-steps" aria-label="How it works">
          <li><strong>1</strong> Register and verify your email</li>
          <li><strong>2</strong> Tell us about your business</li>
          <li><strong>3</strong> Your workspace is created — you are its Owner</li>
        </ol>
      </aside>

      <main className="auth-panel">
        {state.kind === "sent" ? (
          <div className="auth-card signup-card">
            <div className="auth-card-brand"><span className="auth-mark auth-mark-sm">N</span><span>Nelabs</span></div>
            <h1>{state.demoVerifyUrl ? "Sandbox signup — no email sent" : "Check your email"}</h1>
            {state.demoVerifyUrl ? (
              <>
                <p className="pw-lede" style={{ textAlign: "center" }}>
                  <strong>Sandbox mode</strong> — no email is sent. Continue with the demo verification link for{" "}
                  <strong>{form.email.trim()}</strong>.
                </p>
                <Link className="auth-submit" style={{ textDecoration: "none", marginBottom: 12 }} to={state.demoVerifyUrl}>
                  Open demo verification link
                </Link>
                <p className="hint" style={{ textAlign: "center", marginBottom: 10 }}>
                  <strong>This is the sandbox: no email is sent here.</strong> Use the demo link above. Real
                  verification emails only come from the live deployment (the console on :8786 in this setup).
                  Nothing here creates real payment data.
                </p>
              </>
            ) : (
              <p className="pw-lede" style={{ textAlign: "center" }}>
                We sent a verification link to <strong>{form.email.trim()}</strong>. Open it to continue —
                the link works once, can be opened on any device, and expires automatically.
              </p>
            )}
            <div className="created-actions" style={{ justifyContent: "center" }}>
              {!state.demoVerifyUrl && (
                <button type="button" className="btn btn-secondary" onClick={() => void resendLink()} disabled={resend !== "idle"}>
                  {resend === "sent" ? "Link sent again" : resend === "busy" ? "Sending…" : "Resend the link"}
                </button>
              )}
              <Link to="/login" className="link-btn">Back to sign in</Link>
            </div>
            {!state.demoVerifyUrl && (
              <p className="auth-help" style={{ marginTop: 18 }}>
                The email comes from Firebase (<span className="mono">noreply@…firebaseapp.com</span>).
                If it is not in your inbox within a minute, check <strong>Spam</strong> and <strong>Promotions</strong>,
                then use <strong>Resend the link</strong>. A Nelabs operator can also generate a fresh link if it never arrives.
              </p>
            )}
          </div>
        ) : (
          <form className="auth-card signup-card" onSubmit={submit} noValidate>
            <div className="auth-card-brand"><span className="auth-mark auth-mark-sm">N</span><span>Nelabs</span></div>
            <h1>Create your workspace</h1>
            <p className="auth-card-sub">Start with your details — the business form comes after you verify your email.</p>

            {state.kind === "error" && <div className="auth-error" role="alert"><span>{state.message}</span></div>}

            {googleEnabled && (
              <>
                <a className="auth-google" href="/api/auth/google/start">
                  <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
                    <path fill="#4285F4" d="M17.64 9.205c0-.638-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.797 2.716v2.258h2.909c1.702-1.567 2.684-3.874 2.684-6.614Z" />
                    <path fill="#34A853" d="M9 18c2.43 0 4.468-.806 5.957-2.181l-2.909-2.258c-.806.54-1.837.859-3.048.859-2.344 0-4.328-1.583-5.036-3.71H.957v2.332A9 9 0 0 0 9 18Z" />
                    <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A9 9 0 0 0 0 9c0 1.452.347 2.827.957 4.042l3.007-2.332Z" />
                    <path fill="#EA4335" d="M9 3.58c1.322 0 2.508.454 3.441 1.346l2.581-2.581C13.464.892 11.426 0 9 0A9 9 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58Z" />
                  </svg>
                  Continue with Google
                </a>
                <div className="auth-divider"><span>or register with email</span></div>
              </>
            )}

            <label className="auth-field">Full name
              <span className="auth-input">
                <input value={form.name} autoComplete="name" placeholder="Meera Shah"
                  onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </span>
            </label>
            <label className="auth-field">Business email
              <span className="auth-input">
                <input type="email" value={form.email} autoComplete="email" placeholder="you@company.com"
                  onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </span>
            </label>
            <label className="auth-field">Password
              <span className="auth-input">
                <input type="password" value={form.password} autoComplete="new-password" placeholder="At least 10 characters"
                  onChange={(e) => setForm({ ...form, password: e.target.value })} />
              </span>
            </label>
            <label className="auth-field">Confirm password
              <span className="auth-input">
                <input type="password" value={form.confirm} autoComplete="new-password"
                  onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
              </span>
            </label>
            {(pwProblem || mismatch) && <p className="hint" style={{ color: "#B42318", marginTop: -8 }}>{pwProblem ?? mismatch}</p>}
            <label className="signup-terms">
              <input type="checkbox" checked={form.terms} onChange={(e) => setForm({ ...form, terms: e.target.checked })} />
              <span>I accept the <strong>Terms of Service</strong> and <strong>Privacy Policy</strong>.</span>
            </label>
            <button className="auth-submit" type="submit" disabled={state.kind === "busy" || !canSubmit}>
              {state.kind === "busy" ? "Creating your account…" : "Create account"}
            </button>
            <p className="auth-help" style={{ marginTop: 14 }}>
              Already have an account? <Link to="/login">Sign in</Link>
            </p>
          </form>
        )}
      </main>
    </div>
  );
}
