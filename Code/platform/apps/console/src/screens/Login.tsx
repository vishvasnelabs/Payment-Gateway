import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth.js";

/**
 * Sign in.
 *
 * Split layout: the brand side says what Nelabs is, the card does one job. One error message for an
 * unknown email and a wrong password — telling them apart would turn this page into a list of who
 * works here. The server decides whether sandbox role cards are offered; clicking one signs in as
 * that sandbox account. The shared sandbox password is never rendered on this page.
 *
 * Account help stays visible below the form (even when a password is wrong): a prominent link to
 * create an account when the server allows registration, and a clear link to the Forgot Password
 * screen. The Forgot Password screen handles Firebase reset availability and errors.
 */

interface DemoAccount { email: string; name: string; role: string }

/** What each sandbox role is for. Text is shown under the role name. */
const ROLE_COPY: Record<string, string> = {
  owner: "Full access",
  operator: "Manage payments",
  viewer: "Read-only — can see payments, refunds and reports; cannot change anything",
};

const ROLE_LABEL: Record<string, string> = { owner: "Owner", operator: "Operator", viewer: "Viewer" };

const FEATURES: Array<{ title: string; body: string; icon: React.ReactNode }> = [
  {
    title: "Higher Success Rate", body: "Smart routing and failover",
    icon: <path d="M9 1.8 4 8.6h3.6L6 13.2l5-6.8H7.4L9 1.8Z" />,
  },
  {
    title: "Better Margins", body: "Lower payment costs and higher returns",
    icon: <><ellipse cx="7" cy="4" rx="4.2" ry="1.8" /><path d="M2.8 4v3c0 1 1.9 1.8 4.2 1.8s4.2-.8 4.2-1.8V4M2.8 7v3c0 1 1.9 1.8 4.2 1.8s4.2-.8 4.2-1.8V7" /></>,
  },
  {
    title: "Complete Visibility", body: "Payments, costs and provider health",
    icon: <path d="M2 13V8M5.2 13V4.5M8.4 13V6.5M11.6 13V2" />,
  },
  {
    title: "Secure & Compliant", body: "Enterprise-grade security and audit trail",
    icon: <path d="M7 1.6 2.4 3.4v3.4c0 3 1.9 5.4 4.6 6.4 2.7-1 4.6-3.4 4.6-6.4V3.4L7 1.6Zm-1.6 5.2 1.2 1.2 2.1-2.3" />,
  },
];

function RoleIcon({ role }: { role: string }) {
  if (role === "owner") {
    return <svg viewBox="0 0 20 16" width="20" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinejoin="round" aria-hidden="true"><path d="M2 4.5 5.5 8 10 2.5 14.5 8 18 4.5l-1.6 8H3.6L2 4.5Zm1.8 10h12.4" /></svg>;
  }
  if (role === "operator") {
    return <svg viewBox="0 0 20 18" width="20" height="18" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" aria-hidden="true"><circle cx="7.5" cy="6" r="2.8" /><path d="M2.5 15.5c.4-2.7 2.4-4.3 5-4.3s4.6 1.6 5 4.3" /><path d="M13.5 5.2a2.4 2.4 0 1 1 0 4.6M14.6 11.6c1.7.5 2.8 1.9 3.1 3.9" /></svg>;
  }
  return <svg viewBox="0 0 20 14" width="20" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M1.5 7C3.3 3.7 6.3 2 10 2s6.7 1.7 8.5 5c-1.8 3.3-4.8 5-8.5 5s-6.7-1.7-8.5-5Z" /><circle cx="10" cy="7" r="2.2" /></svg>;
}

export function Login() {
  const { refresh } = useAuth();
  const [email, setEmail] = useState("");
  // Self-service registration is flag-gated; the link appears only when the server says so.
  const [regEnabled, setRegEnabled] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  useEffect(() => {
    fetch("/api/signup/config").then((r) => (r.ok ? r.json() : null)).then((b: { enabled?: boolean } | null) => setRegEnabled(Boolean(b?.enabled))).catch(() => {});
    fetch("/api/auth/config").then((r) => (r.ok ? r.json() : null))
      .then((b: { google?: { enabled?: boolean } } | null) => setGoogleEnabled(Boolean(b?.google?.enabled))).catch(() => {});
  }, []);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [notice] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("reset") === "done") return "Password changed. Sign in with your new password.";
      if (params.get("firebase") === "verified") {
        return "Email verified. Sign in with your email and password to finish connecting Firebase sign-in.";
      }
      const google = params.get("google");
      if (google === "cancelled") return "Google sign-in was cancelled.";
      if (google === "unavailable") return "Google sign-in is not configured on this deployment yet.";
      if (google === "conflict") return "Google sign-in could not be linked to this Nelabs account. Contact your administrator.";
      if (google === "suspended") return "This account or workspace is suspended. Contact your Nelabs administrator.";
      if (google === "no_workspace") return "No active Nelabs workspace is linked to this Google account yet.";
      if (google === "error") return "Google sign-in could not be completed. Try again.";
      return null;
    } catch { return null; }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState<{ password: string; accounts: DemoAccount[] } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [mfaStage, setMfaStage] = useState<{ methods: string[] } | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get("mfa") === "1" ? { methods: ["totp", "recovery"] } : null;
    } catch { return null; }
  });
  const [mfaCode, setMfaCode] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void fetch("/api/auth/demo-accounts").then(async (res) => {
      if (!alive || !res.ok) return;
      const body = await res.json() as { password?: string; accounts?: DemoAccount[] };
      if (body.accounts?.length) setDemo({ password: body.password ?? "", accounts: body.accounts });
    }).catch(() => { /* live deployment: no sandbox accounts, and none are shown */ });
    return () => { alive = false; };
  }, []);

  async function signIn(emailValue: string, passwordValue: string) {
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST", headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: emailValue, password: passwordValue }),
      });
      const body = await res.json() as { message?: string; mfaRequired?: boolean; methods?: string[] };
      if (!res.ok) { setError(body.message ?? "Sign-in failed."); return; }
      if (body.mfaRequired) {
        setMfaStage({ methods: body.methods ?? ["totp", "recovery"] });
        setMfaCode(""); setMfaError(null); setPicked(null);
        return;
      }
      await refresh();
      window.location.replace("/");
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function choose(account: DemoAccount) {
    if (!demo || busy) return;
    // A card signs in directly as its sandbox role. Do not fill the visible form with the shared
    // sandbox password — it is never shown on this page.
    setPicked(account.role);
    await signIn(account.email, demo.password);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) { setError("Enter your email and password."); return; }
    if (busy) return;
    await signIn(email.trim(), password);
  }

  async function verifyMfa(e: React.FormEvent) {
    e.preventDefault();
    if (!mfaCode.trim() || mfaBusy) return;
    setMfaBusy(true); setMfaError(null);
    try {
      const res = await fetch("/api/auth/mfa/verify", {
        method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin",
        body: JSON.stringify({ code: mfaCode.trim() }),
      });
      const body = await res.json().catch(() => ({})) as { message?: string };
      if (!res.ok) { setMfaError(body.message ?? "That code is not correct."); return; }
      await refresh();
      window.location.replace("/");
    } catch {
      setMfaError("Could not reach the server. Try again.");
    } finally { setMfaBusy(false); }
  }

  return (
    <div className="auth-split">
      {/* Left: what Nelabs is. Hidden on a phone so the card gets the whole screen. */}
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
          One Platform for<br />
          <span>All Your Payments</span>
        </h2>
        <p className="auth-lede">
          Accept payments, reduce failures, optimize costs and manage collections — all in one place.
        </p>

        <ul className="auth-features">
          {FEATURES.map((f) => (
            <li key={f.title}>
              <span className="auth-feature-icon">
                <svg viewBox="0 0 14 14" width="18" height="18" fill="none" stroke="currentColor"
                  strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{f.icon}</svg>
              </span>
              <span>
                <strong>{f.title}</strong>
                <span>{f.body}</span>
              </span>
            </li>
          ))}
        </ul>

        {/* A drawing, not a screenshot: abstract shapes so no figure on it can be read as a real metric. */}
        <div className="auth-mock">
          <div className="mock-window">
            <div className="mock-bar"><span className="mock-dot" /><span>Nelabs</span></div>
            <div className="mock-body">
              <div className="mock-side"><i /><i /><i /><i /><i /></div>
              <div className="mock-main">
                <div className="mock-tiles">
                  <div><span>Payments</span><b /></div>
                  <div><span>Success rate</span><b /></div>
                  <div><span>Providers</span><b /></div>
                </div>
                <svg className="mock-chart" viewBox="0 0 220 86" preserveAspectRatio="none">
                  <defs>
                    <linearGradient id="mockFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.35" />
                      <stop offset="100%" stopColor="#3B82F6" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path d="M0 68 C22 62, 34 70, 52 60 S84 52, 102 56 S138 34, 156 38 S188 18, 220 10 L220 86 L0 86 Z" fill="url(#mockFill)" />
                  <path d="M0 68 C22 62, 34 70, 52 60 S84 52, 102 56 S138 34, 156 38 S188 18, 220 10" fill="none" stroke="#2563EB" strokeWidth="2.4" strokeLinecap="round" />
                </svg>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Right: the card. */}
      <main className="auth-panel">
        {mfaStage ? (
          <form className="auth-card" onSubmit={verifyMfa} noValidate>
            <div className="auth-card-brand">
              <span className="auth-mark auth-mark-sm">N</span>
              <span>Nelabs</span>
            </div>
            <h1>Two-factor verification</h1>
            <p className="auth-card-sub">
              Enter the 6-digit code from your authenticator app{mfaStage.methods.includes("recovery") ? ", or one recovery code" : ""}.
            </p>
            {mfaError && (
              <div className="auth-error" role="alert"><span>{mfaError}</span></div>
            )}
            <label className="auth-field" htmlFor="login-mfa-code">
              <span>Authentication code</span>
              <span className="auth-input">
                <input id="login-mfa-code" inputMode="numeric" autoComplete="one-time-code" value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)} placeholder="6-digit code or recovery code" required autoFocus />
              </span>
            </label>
            <button className="auth-submit" type="submit" disabled={mfaBusy || !mfaCode.trim()} aria-busy={mfaBusy}>
              {mfaBusy ? "Verifying…" : "Verify and sign in"}
            </button>
            <div className="auth-account-help">
              <button type="button" className="auth-help-link"
                onClick={() => { setMfaStage(null); setMfaCode(""); setMfaError(null); }}>
                Use a different account
              </button>
            </div>
          </form>
        ) : (
        <form className="auth-card" onSubmit={submit} noValidate>
          <div className="auth-card-brand">
            <span className="auth-mark auth-mark-sm">N</span>
            <span>Nelabs</span>
          </div>
          <h1>Welcome back</h1>
          <p className="auth-card-sub">Sign in to your Nelabs console</p>

          {notice && <div className="banner banner-info" role="status" style={{ marginBottom: 12 }}>{notice}</div>}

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
              <div className="auth-divider"><span>or sign in with email</span></div>
            </>
          )}

          {error && (
            <div className="auth-error" role="alert">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <circle cx="8" cy="8" r="6.2" /><path d="M8 4.8v3.8M8 10.9v.2" strokeLinecap="round" />
              </svg>
              <span>{error}</span>
            </div>
          )}

          <label className="auth-field" htmlFor="login-email">
            <span>Email address</span>
            <span className="auth-input">
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                <rect x="1.8" y="3.2" width="12.4" height="9.6" rx="1.6" /><path d="m2.4 4.4 5.6 4.2 5.6-4.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <input id="login-email" type="email" autoComplete="username" value={email}
                onChange={(e) => { setEmail(e.target.value); setPicked(null); }}
                placeholder="you@company.example" required autoFocus />
            </span>
          </label>

          <label className="auth-field" htmlFor="login-password">
            <span>Password</span>
            <span className="auth-input">
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                <rect x="3" y="7" width="10" height="6.6" rx="1.4" /><path d="M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7" />
              </svg>
              <input id="login-password" type={showPassword ? "text" : "password"} autoComplete="current-password"
                value={password} onChange={(e) => { setPassword(e.target.value); setPicked(null); }} placeholder="Enter your password" required />
              <button type="button" className="auth-eye" onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}
                title={showPassword ? "Hide password" : "Show password"}>
                {showPassword ? (
                  <svg viewBox="0 0 20 14" width="18" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                    <path d="M1.5 7C3.3 3.7 6.3 2 10 2s6.7 1.7 8.5 5c-1.8 3.3-4.8 5-8.5 5s-6.7-1.7-8.5-5Z" /><circle cx="10" cy="7" r="2.2" /><path d="m3 12.5 14-11" strokeLinecap="round" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 20 14" width="18" height="13" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                    <path d="M1.5 7C3.3 3.7 6.3 2 10 2s6.7 1.7 8.5 5c-1.8 3.3-4.8 5-8.5 5s-6.7-1.7-8.5-5Z" /><circle cx="10" cy="7" r="2.2" />
                  </svg>
                )}
              </button>
            </span>
          </label>

          <button className="auth-submit" type="submit" disabled={busy} aria-busy={busy}>
            {busy ? (
              <><span className="auth-spinner" aria-hidden="true" />Signing in…</>
            ) : (
              <>Sign in
                <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8"
                  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 8h11M9.5 4 13.5 8l-4 4" /></svg>
              </>
            )}
          </button>

          {demo && (
            <div className="auth-sandbox">
              <div className="auth-divider"><span>or try a sandbox account</span></div>
              {/* One card design for all three roles: Owner and Operator sit side by side, Viewer
                  spans the full width below as part of the same group. */}
              <div className="auth-roles" role="group" aria-label="Sandbox accounts">
                {demo.accounts.map((a) => {
                  const wide = a.role === "viewer";
                  return (
                    <button key={a.email} type="button"
                      className={`auth-role auth-role-${a.role}${wide ? " auth-role-wide" : ""}${picked === a.role ? " is-picked" : ""}`}
                      aria-pressed={picked === a.role} aria-busy={busy && picked === a.role} title={a.email}
                      onClick={() => void choose(a)}>
                      <span className="auth-role-icon"><RoleIcon role={a.role} /></span>
                      <span className="auth-role-text">
                        <strong>{ROLE_LABEL[a.role] ?? a.role}</strong>
                        <span>{ROLE_COPY[a.role] ?? a.role}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Account help stays visible after a failed sign-in. Both actions are real links:
              registration is offered only when the server enables it; Forgot Password always
              reaches the reset screen, which handles availability and errors clearly. */}
          <div className="auth-account-help" aria-label="Account help">
            {regEnabled && (
              <Link to="/signup" className="auth-help-link auth-help-link-primary">
                <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6"
                  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="6.2" cy="5" r="2.4" /><path d="M1.8 13.2c.3-2.2 2-3.6 4.4-3.6 1 0 1.9.2 2.6.6M12.2 8.2v4M10.2 10.2h4" />
                </svg>
                Create an account
              </Link>
            )}
            <Link to="/forgot-password" className="auth-help-link">
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="8" cy="8" r="6" /><path d="M6.3 6.2a1.8 1.8 0 1 1 2.7 1.5c-.6.4-1 .8-1 1.6M8 11.5v.2" />
              </svg>
              Forgot your password?
            </Link>
          </div>
        </form>
        )}
      </main>
    </div>
  );
}
