import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth.js";
import { LoadingState } from "../components.js";

interface Status {
  merchantId: string; businessProfileComplete: boolean; teamMembers: number; verifiedProviders: number;
  activation: { state: string; requested_at: string | null; decided_at: string | null; reason: string | null };
}
interface ProfileRow {
  legalName: string; displayName: string; businessType: string; businessEmail: string; city: string; state: string;
}

const TOUR_STEPS = [
  { title: "Welcome to Nelabs", body: "Nelabs orchestrates payments across providers, verifies them, and gives you one place to see costs, refunds and reconciliation. Nelabs never holds, pools or settles your funds — money moves between your providers and your bank." },
  { title: "How a payment moves", body: "You create a payment (or your checkout calls the API) → Nelabs picks a permitted provider through your routing order → the provider confirms by webhook or verification → the payment is marked verified → refunds and reconciliation follow. Open Payments to see the live ledger." },
  { title: "Your team and what they can do", body: "Owner: everything, including people and settings. Admin: day-to-day operations, keys and team, but cannot add an owner. Operator: creates, verifies and refunds payments only. Viewer: read-only — payments, refunds, disputes and reports." },
  { title: "Connect a provider — next step, not now", body: "A provider connection is made under Connectors. Entering keys proves you possess them; it does not grant permission to route payments until the provider verifies them. Test connections stay test-only and never unlock live payments." },
  { title: "Your go-live checklist", body: "The checklist on the next screen shows what is genuinely done: business profile ✓, team (optional), a verified provider connection, and Nelabs approval of payment activation. Until the last one is approved, live payments stay off — that is deliberate." },
];

/** First-run orientation: a short tour, then the checklist that stays until every step is really done. */
export function GetStarted() {
  const { me } = useAuth();
  const [status, setStatus] = useState<Status | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actBusy, setActBusy] = useState(false);
  const [actError, setActError] = useState<string | null>(null);

  const tourKey = useMemo(() => `nelabs.walkthrough.v1.${me?.email ?? "anonymous"}`, [me?.email]);
  const [seen, setSeen] = useState<boolean>(() => {
    try { return window.localStorage.getItem(tourKey) === "done"; } catch { return false; }
  });
  const [step, setStep] = useState(0);
  const [showTour, setShowTour] = useState(false);

  useEffect(() => {
    const welcome = new URLSearchParams(window.location.search).get("welcome") === "1";
    setShowTour(welcome || !seen);
  }, [seen, tourKey]);

  async function load() {
    try {
      const r = await fetch("/api/onboarding/status", { credentials: "same-origin" });
      if (!r.ok) throw new Error("status");
      setStatus(await r.json() as Status);
      const p = await fetch("/api/onboarding/profile", { credentials: "same-origin" });
      if (p.ok) {
        const b = await p.json() as { profile: ProfileRow | null };
        setProfile(b.profile);
      }
    } catch {
      setError("We could not load your setup checklist.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []);

  function finishTour() {
    try { window.localStorage.setItem(tourKey, "done"); } catch { /* private mode: the tour simply returns next visit */ }
    setSeen(true);
    setShowTour(false);
    if (new URLSearchParams(window.location.search).get("welcome") === "1") {
      window.history.replaceState({}, "", "/get-started");
    }
  }

  async function requestActivation() {
    setActBusy(true);
    setActError(null);
    try {
      const r = await fetch("/api/activation/request", { method: "POST", credentials: "same-origin" });
      const b = (await r.json().catch(() => ({}))) as { message?: string };
      if (!r.ok) { setActError(b.message ?? "The request could not be sent."); return; }
      await load();
    } catch {
      setActError("The console could not be reached.");
    } finally {
      setActBusy(false);
    }
  }

  if (loading) return <LoadingState label="Loading your setup checklist…" />;
  if (error || !status) {
    return <section className="panel"><div className="panel-head"><h1>Go-live checklist</h1></div>
      <p className="banner banner-error" role="alert" style={{ margin: 16 }}>{error ?? "Unavailable."}</p></section>;
  }

  const act = status.activation;
  const approved = act.state === "approved";
  const canRequest = me?.role === "owner" || me?.role === "admin";

  return (
    <div className="get-started" data-testid="get-started">
      <header className="page-head">
        <div>
          <h1>{seen ? "Go-live checklist" : "Welcome to Nelabs"}</h1>
          <p className="sub">
            {approved ? "Your workspace is set up and payment activation is approved."
              : "Your workspace is set up. Live payments are not active yet — the checklist below shows what is left."}
          </p>
        </div>
      </header>

      {!approved && (
        <div className="role-notice role-notice-viewer" role="status" data-testid="payments-inactive">
          <span className="role-notice-tag">Setup</span>
          <span className="role-notice-text">
            Setup complete — live payments are not active yet. You can explore the console and connect a provider;
            processing real payments needs Nelabs approval.
          </span>
        </div>
      )}

      <div className="check-grid">
        <section className={`panel check-card${status.businessProfileComplete ? " done" : ""}`}>
          <div className="panel-head"><h2>1 · Business profile</h2><span className="tag">{status.businessProfileComplete ? "Done" : "Pending"}</span></div>
          <div className="check-body">
            {profile ? (
              <dl className="check-kv">
                <dt>Legal name</dt><dd>{profile.legalName}</dd>
                <dt>Display name</dt><dd>{profile.displayName}</dd>
                <dt>Type</dt><dd>{profile.businessType.replace(/_/g, " ")}</dd>
                <dt>Location</dt><dd>{[profile.city, profile.state].filter(Boolean).join(", ") || "—"}</dd>
              </dl>
            ) : (
              <p className="hint">No business profile on this workspace yet.</p>
            )}
            <p className="hint">GSTIN and PAN are stored here when given; they are required for payment activation.</p>
          </div>
        </section>

        <section className={`panel check-card${status.teamMembers > 1 ? " done" : ""}`}>
          <div className="panel-head"><h2>2 · Your team</h2><span className="tag">{status.teamMembers > 1 ? "Done" : "Optional"}</span></div>
          <div className="check-body">
            <p>{status.teamMembers === 1 ? "Only you — invite an Admin, Operator or Viewer when you are ready."
              : `${status.teamMembers} people have access.`}</p>
            <Link className="btn btn-secondary btn-sm" to="/team">Invite your team</Link>
          </div>
        </section>

        <section className={`panel check-card${status.verifiedProviders > 0 ? " done" : ""}`}>
          <div className="panel-head"><h2>3 · Provider connection</h2><span className="tag">{status.verifiedProviders > 0 ? "Done" : "Next step"}</span></div>
          <div className="check-body">
            <p>{status.verifiedProviders > 0
              ? `${status.verifiedProviders} verified provider connection${status.verifiedProviders === 1 ? "" : "s"}.`
              : "Connect a provider and let it verify your keys. A test connection never unlocks live payments."}</p>
            <Link className="btn btn-secondary btn-sm" to="/connectors">Open connectors</Link>
          </div>
        </section>

        <section className={`panel check-card${approved ? " done" : ""}`}>
          <div className="panel-head"><h2>4 · Payment activation</h2><span className="tag">{act.state.replace(/_/g, " ")}</span></div>
          <div className="check-body">
            {act.state === "not_requested" && (
              <p>When your profile and provider are ready, request activation. A Nelabs operator reviews it; nothing here moves money by itself.</p>
            )}
            {act.state === "requested" && <p>Requested — waiting for Nelabs to review. You will see the decision here.</p>}
            {act.state === "rejected" && <p className="banner banner-error" role="alert">Not approved: {act.reason ?? "no reason recorded"}.</p>}
            {approved && <p>Approved. Payment processing is enabled for this workspace, subject to your provider permissions.</p>}
            {actError && <p className="banner banner-error" role="alert">{actError}</p>}
            {(act.state === "not_requested" || act.state === "rejected") && canRequest && (
              <button className="btn btn-primary btn-sm" onClick={() => void requestActivation()} disabled={actBusy}>
                {actBusy ? "Requesting…" : "Request payment activation"}
              </button>
            )}
            {!canRequest && !approved && <p className="hint">Only an owner or admin can request activation.</p>}
          </div>
        </section>
      </div>

      {showTour && (
        <div className="tour-backdrop" role="dialog" aria-modal="true" aria-label="Nelabs walkthrough">
          <div className="tour-card">
            <div className="tour-step-count">Step {step + 1} of {TOUR_STEPS.length}</div>
            <h2>{TOUR_STEPS[step]!.title}</h2>
            <p>{TOUR_STEPS[step]!.body}</p>
            <div className="tour-actions">
              <button type="button" className="link-btn" onClick={finishTour}>Skip for now</button>
              <span style={{ flex: 1 }} />
              {step > 0 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStep(step - 1)}>Back</button>}
              {step < TOUR_STEPS.length - 1
                ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setStep(step + 1)}>Next</button>
                : <button type="button" className="btn btn-primary btn-sm" onClick={finishTour}>See the checklist</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
