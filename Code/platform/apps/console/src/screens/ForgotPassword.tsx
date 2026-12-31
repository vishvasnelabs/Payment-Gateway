import { useState } from "react";
import { Link } from "react-router-dom";

/**
 * Forgot password.
 *
 * Firebase owns the reset email and the new password. This screen asks for the registered email and
 * shows the server's generic answer — the same words whether or not an account exists. A local-password
 * account gets a passwordless Firebase identity prepared on request; completing the reset verifies
 * the email, and the next verified Firebase login links the existing Nelabs account.
 */
export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true); setError(null); setSent(null);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST", headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: value }),
      });
      const body = await res.json().catch(() => ({})) as { message?: string };
      if (!res.ok) {
        setError(body.message ?? "Could not send the reset link. Try again.");
        return;
      }
      setSent(body.message ?? "If that email belongs to a registered Nelabs account, a Firebase password-reset link is on its way. Check your inbox and spam folder.");
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-split">
      <aside className="auth-brand" aria-hidden="true">
        <div className="auth-brand-top">
          <span className="auth-mark">N</span>
          <span className="auth-brand-name">
            <strong>Nelabs</strong>
            <span>Payment Orchestration Platform</span>
          </span>
        </div>
        <span className="auth-badge"><span className="auth-badge-flag" />India-first Payment Platform</span>
        <h2 className="auth-headline">
          Reset access to<br />
          <span>your workspace</span>
        </h2>
        <p className="auth-lede">
          Firebase sends the reset link. Nelabs keeps your workspace, roles and sessions secure.
        </p>
      </aside>

      <main className="auth-panel">
        <form className="auth-card" onSubmit={submit} noValidate>
          <div className="auth-card-brand">
            <span className="auth-mark auth-mark-sm">N</span>
            <span>Nelabs</span>
          </div>
          <h1>Reset your password</h1>
          <p className="auth-card-sub">
            Enter the email registered to your Nelabs account. Firebase will send you a secure link to set a
            new password.
          </p>

          {sent && <div className="banner banner-info" role="status" style={{ marginBottom: 12 }}>{sent}</div>}
          {error && (
            <div className="auth-error" role="alert">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <circle cx="8" cy="8" r="6.2" /><path d="M8 4.8v3.8M8 10.9v.2" strokeLinecap="round" />
              </svg>
              <span>{error}</span>
            </div>
          )}

          <label className="auth-field" htmlFor="forgot-email">
            <span>Email address</span>
            <span className="auth-input">
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                <rect x="1.8" y="3.2" width="12.4" height="9.6" rx="1.6" /><path d="m2.4 4.4 5.6 4.2 5.6-4.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <input id="forgot-email" type="email" autoComplete="email" value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.example" required autoFocus />
            </span>
          </label>

          <p className="hint" style={{ margin: "0 0 14px", lineHeight: 1.55 }}>
            Open the link in the email, choose a new password, then return to sign in with that new
            password. Check spam or promotions if it hasn&apos;t arrived within a minute.
          </p>

          <button className="auth-submit" type="submit" disabled={busy} aria-busy={busy}>
            {busy ? (
              <><span className="auth-spinner" aria-hidden="true" />Sending…</>
            ) : "Send reset link"}
          </button>

          <p className="auth-help">
            <Link to="/login">Back to sign in</Link>
          </p>
        </form>
      </main>
    </div>
  );
}
