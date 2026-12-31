import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

/** Landing page for the verification link. Single use; success continues straight into onboarding. */
export function VerifyEmail() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get("token") ?? "";
  const fromFirebase = params.get("mode") === "verifyEmail" || params.get("source") === "firebase";
  const signupCapability = params.get("signup") ?? params.get("pending") ?? "";
  const [state, setState] = useState<{ kind: "checking" | "ok" | "error"; message?: string }>({ kind: "checking" });
  const [email, setEmail] = useState("");
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (!fromFirebase && !token) { setState({ kind: "error", message: "This link has no verification token." }); return; }
    let alive = true;
    (async () => {
      try {
        // Firebase's link returns here after confirming the address. The pending registration rides in an
        // HttpOnly cookie, and the server asks Firebase whether the UID is verified — the page cannot claim it.
        const r = fromFirebase
          ? await fetch("/api/signup/firebase/confirm", {
            method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin",
            body: JSON.stringify(signupCapability ? { pendingToken: signupCapability } : {}),
          })
          : await fetch("/api/signup/verify", { method: "POST", headers: { "content-type": "application/json" },
            credentials: "same-origin", body: JSON.stringify({ token }) });
        const b = (await r.json().catch(() => ({}))) as { message?: string };
        if (!alive) return;
        if (!r.ok) { setState({ kind: "error", message: b.message ?? "This verification link is not valid." }); return; }
        setState({ kind: "ok" });
        window.setTimeout(() => navigate("/onboarding", { replace: true }), 700);
      } catch {
        if (alive) setState({ kind: "error", message: "The console could not be reached." });
      }
    })();
    return () => { alive = false; };
  }, [token, fromFirebase, signupCapability, navigate]);

  async function resend() {
    if (!/.+@.+\..+/.test(email)) return;
    await fetch("/api/signup/resend", { method: "POST", headers: { "content-type": "application/json" },
      credentials: "same-origin", body: JSON.stringify({ email: email.trim() }) }).catch(() => null);
    setResent(true);
  }

  return (
    <div className="pw-change">
      <div className="pw-card" data-testid="verify-screen">
        <div className="auth-card-brand"><span className="auth-mark auth-mark-sm">N</span><span>Nelabs</span></div>
        {state.kind === "checking" && (
          <><h1>Verifying your email…</h1><p className="pw-lede">One moment while we check this link.</p></>
        )}
        {state.kind === "ok" && (
          <><h1>Email verified</h1><p className="pw-lede">Taking you to the business details form…</p></>
        )}
        {state.kind === "error" && (
          <>
            <h1>This link can’t be used</h1>
            <p className="pw-lede" role="alert">{state.message} Verification links work once and expire.</p>
            <label className="auth-field">Email address
              <span className="auth-input">
                <input type="email" value={email} placeholder="you@company.com"
                  onChange={(e) => setEmail(e.target.value)} />
              </span>
            </label>
            <button type="button" className="btn btn-primary" onClick={() => void resend()} disabled={resent}>
              {resent ? "If that address is waiting, a new link is on its way" : "Send a new link"}
            </button>
            <p className="pw-foot" style={{ marginTop: 14 }}>
              <Link to="/signup">Start again</Link> · <Link to="/login">Sign in</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
