import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi, getJson, type Meta } from "../api.js";
import { LoadingState, ErrorState, PartialBanner, countOf, PageHead } from "../components.js";

interface Permission {
  id: string; provider: string; method: string; flow: string; action: string;
  status: string; effectiveFrom?: string; expiresOn?: string;
  evidenceKind?: string; evidenceRef?: string; tosVersion?: string; grantedBy?: string;
}

interface Onboarding {
  source: "live" | "demo";
  today: string;
  methods: string[];
  flows: string[];
  actions: string[];
  evidenceKinds: string[];
  providers: Array<{ provider?: string; name?: string; status?: string }>;
  permissions: Permission[];
  note?: string;
}

const METHOD_LABEL: Record<string, string> = {
  upi_collect: "UPI collect", upi_intent: "UPI intent", upi_qr: "UPI QR",
  netbanking: "Net banking", card: "Card (hosted)", any: "Any",
};
const FLOW_LABEL: Record<string, string> = { one_time: "One-time", mandate: "Mandate", refund: "Refund", any: "Any" };
const KIND_LABEL: Record<string, string> = {
  provider_verification: "Verified by the provider (connected credentials)",
  provider_terms: "Provider terms accepted",
  provider_letter: "Provider letter on file",
  merchant_authorisation: "Merchant authorisation on file",
};

type Result =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "saved"; id: string }
  | { kind: "rejected"; message: string; issues?: Array<{ field: string; message: string }> }
  | { kind: "unknown"; message: string };

export function Onboarding({ meta }: { meta: Meta | null }) {
  const res = useApi<Onboarding>("/api/onboarding");
  const [actor, setActor] = useState("");
  const [provider, setProvider] = useState("");
  const [method, setMethod] = useState("upi_collect");
  const [flow, setFlow] = useState("one_time");
  const [evidenceKind, setEvidenceKind] = useState("provider_terms");
  const [evidenceRef, setEvidenceRef] = useState("");
  const [tosVersion, setTosVersion] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [authorised, setAuthorised] = useState(false);
  const [result, setResult] = useState<Result>({ kind: "idle" });

  if (res.state === "loading") return <div className="card"><LoadingState rows={5} label="Checking your provider connections…" /></div>;
  if (res.state === "error") {
    return <ErrorState title="We could not read your provider connections" message={res.error ?? "unknown error"} onRetry={res.reload} />;
  }
  if (!res.data) return null;
  const d = res.data;
  const active = d.permissions.filter((p) => p.status !== "revoked");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setResult({ kind: "busy" });
    try {
      const body = await getJson<{ permission: { id: string } }>("/api/onboarding/permissions", {
        method: "POST",
        headers: { "x-console-actor": actor },
        body: JSON.stringify({
          provider, method, flow, action: "create",
          evidenceKind, evidenceRef, tosVersion,
          effectiveFrom: d.today, expiresOn, authorised,
        }),
      });
      setResult({ kind: "saved", id: body.permission.id });
      res.reload();
    } catch (error) {
      const message = (error as Error).message;
      const issues = (error as Error & { issues?: Array<{ field: string; message: string }> }).issues;
      if ((error as Error & { status?: number }).status === 503) {
        setResult({ kind: "unknown", message });
        return;
      }
      setResult({ kind: "rejected", message, issues });
    }
  }

  return (
    <div className="stack" style={{ marginTop: 0 }}>
      {meta?.source === "demo" && <PartialBanner what="Demo mode: provider connections are not available here, so nothing here can be recorded." />}

      <ConnectCredentials onVerified={() => window.location.reload()} />

      <div className="card">
        <h2 style={{ fontSize: "var(--type-size-lg)", marginTop: 0 }}>Record a provider permission by hand</h2>
        <p className="hint" style={{ marginTop: 0 }}>
          Checkout stays closed until a permission exists for the method you want to take.
          Nothing is granted by filling this in: the platform records what you state, and the
          evidence reference is what an auditor would ask to see.
        </p>

        <form onSubmit={submit} style={{ display: "grid", gap: "var(--space-3)", maxWidth: 560 }}>
          <label className="field">
            <span className="hint">Your name (who is granting this)</span>
            <input className="input" value={actor} onChange={(e) => setActor(e.target.value)} aria-label="Your name" placeholder="Priya Shah, Finance" />
          </label>

          <label className="field">
            <span className="hint">Provider</span>
            <input className="input" value={provider} onChange={(e) => setProvider(e.target.value)} aria-label="Provider" placeholder="razorpay" />
            {d.providers.length > 0 && (
              <span className="hint">
                Known providers: {d.providers.map((p) => p.provider ?? p.name).filter(Boolean).join(", ")}
              </span>
            )}
          </label>

          <div className="row" style={{ gap: "var(--space-3)", flexWrap: "wrap" }}>
            <label className="field" style={{ flex: 1, minWidth: 180 }}>
              <span className="hint">Payment method</span>
              <select className="select" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Payment method">
                {d.methods.map((m) => <option key={m} value={m}>{METHOD_LABEL[m] ?? m}</option>)}
              </select>
            </label>
            <label className="field" style={{ flex: 1, minWidth: 180 }}>
              <span className="hint">Flow</span>
              <select className="select" value={flow} onChange={(e) => setFlow(e.target.value)} aria-label="Flow">
                {d.flows.map((f) => <option key={f} value={f}>{FLOW_LABEL[f] ?? f}</option>)}
              </select>
            </label>
          </div>

          <label className="field">
            <span className="hint">What the permission rests on</span>
            <select className="select" value={evidenceKind} onChange={(e) => setEvidenceKind(e.target.value)} aria-label="Evidence kind">
              {d.evidenceKinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k] ?? k}</option>)}
            </select>
          </label>

          <label className="field">
            <span className="hint">Evidence reference (contract id, letter ref, or ticket)</span>
            <input className="input" value={evidenceRef} onChange={(e) => setEvidenceRef(e.target.value)} aria-label="Evidence reference" placeholder="RZP-CONTRACT-2026-114" />
          </label>

          {evidenceKind === "provider_terms" && (
            <label className="field">
              <span className="hint">Terms version accepted</span>
              <input className="input" value={tosVersion} onChange={(e) => setTosVersion(e.target.value)} aria-label="Terms version" placeholder="2026-11-01" />
            </label>
          )}

          <label className="field">
            <span className="hint">Expires on (after today, {d.today})</span>
            <input className="input" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} aria-label="Expires on" placeholder="2027-11-01" />
          </label>

          <label className="row" style={{ gap: "var(--space-2)", alignItems: "flex-start" }}>
            <input type="checkbox" checked={authorised} onChange={(e) => setAuthorised(e.target.checked)} aria-label="Merchant authorisation" />
            <span className="hint" style={{ margin: 0 }}>
              I am authorised by this merchant to grant this permission, and the evidence
              reference above can be produced if it is audited.
            </span>
          </label>

          <button className="btn" type="submit" disabled={result.kind === "busy"}>
            {result.kind === "busy" ? "Recording…" : "Record permission"}
          </button>
        </form>

        {result.kind === "saved" && (
          <div className="card" style={{ marginTop: "var(--space-4)" }} role="status">
            <strong>Permission recorded</strong>
            <p style={{ margin: "var(--space-2) 0 0" }}>
              <span className="mono">{result.id}</span> · <Link to="/checkout">checkout can now use it</Link>
            </p>
          </div>
        )}

        {result.kind === "rejected" && (
          <div className="card" style={{ marginTop: "var(--space-4)" }} role="alert">
            <strong>Not recorded</strong>
            <p style={{ margin: "var(--space-2) 0 0" }}>{result.message}</p>
            {result.issues && result.issues.length > 0 && (
              <ul style={{ margin: "var(--space-2) 0 0", paddingLeft: "1.2em" }}>
                {result.issues.map((i) => <li key={i.field}>{i.message}</li>)}
              </ul>
            )}
          </div>
        )}

        {result.kind === "unknown" && (
          <div className="card" style={{ marginTop: "var(--space-4)" }} role="alert">
            <strong>We could not confirm this</strong>
            <p style={{ margin: "var(--space-2) 0 0" }}>{result.message}</p>
          </div>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0, fontSize: "var(--type-size-md)" }}>Permissions in force ({countOf(active.length)})</h3>
        {active.length === 0 ? (
          <p className="hint" style={{ marginBottom: 0 }}>
            None. Checkout will refuse every method until one is recorded — which is the
            intended state, not a fault.
          </p>
        ) : (
          <table className="table">
            <thead><tr><th>Provider</th><th>Method</th><th>Flow</th><th>Evidence</th><th>Expires</th><th>Granted by</th></tr></thead>
            <tbody>
              {active.map((p) => (
                <tr key={p.id}>
                  <td>{p.provider}</td>
                  <td>{METHOD_LABEL[p.method] ?? p.method}</td>
                  <td>{FLOW_LABEL[p.flow] ?? p.flow}</td>
                  <td className="mono">{p.evidenceKind ?? "—"}{p.tosVersion ? ` · ${p.tosVersion}` : ""}{p.evidenceRef ? ` · ${p.evidenceRef}` : ""}</td>
                  <td>{p.expiresOn ?? "—"}</td>
                  <td>{p.grantedBy ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/**
 * Connect the merchant's own provider credentials.
 *
 * This is the shortest honest path to an open checkout: the provider is the one that says
 * whether the keys work and in which environment, so no evidence has to be typed and none
 * can be invented. The secret is posted once and never displayed again.
 */
function ConnectCredentials({ onVerified }: { onVerified: () => void }) {
  const [provider, setProvider] = useState("razorpay");
  const [keyId, setKeyId] = useState("");
  const [keySecret, setKeySecret] = useState("");
  const [method, setMethod] = useState("upi_collect");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ mode: string; accountRef: string; count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mode = keyId.startsWith("rzp_live_") ? "live" : keyId.startsWith("rzp_test_") ? "test" : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setDone(null); setBusy(true);
    try {
      const res = await getJson<{
        mode: string; account_ref: string; permissions: Array<{ method: string }>;
      }>("/api/providers/verify-credentials", {
        method: "POST",
        body: JSON.stringify({ provider, key_id: keyId, key_secret: keySecret, methods: [method], flows: ["one_time"] }),
        headers: { "content-type": "application/json" },
      });
      setDone({ mode: res.mode, accountRef: res.account_ref, count: (res.permissions ?? []).length });
      setKeySecret("");
      onVerified();
    } catch (err) {
      setError((err as Error).message || "the provider did not confirm these keys");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" data-testid="connect-credentials">
      <PageHead />
      <h2 style={{ fontSize: "var(--type-size-lg)", marginTop: 0 }}>Connect your provider account</h2>
      <p className="hint" style={{ marginTop: 0 }}>
        Use your own {provider === "razorpay" ? "Razorpay" : provider} keys. We send them to the
        provider once to confirm the account and the environment; they are not stored in this
        console and never come back to this screen. A test key opens checkout in test mode only -
        live money needs a live key.
      </p>

      <form onSubmit={submit} style={{ display: "grid", gap: "var(--space-3)", maxWidth: 560 }}>
        <div className="row" style={{ gap: "var(--space-3)", flexWrap: "wrap" }}>
          <label className="field" style={{ flex: 1, minWidth: 160 }}>
            <span className="hint">Provider</span>
            <select className="select" value={provider} onChange={(e) => setProvider(e.target.value)} aria-label="Provider account">
              <option value="razorpay">Razorpay</option>
            </select>
          </label>
          <label className="field" style={{ flex: 1, minWidth: 160 }}>
            <span className="hint">Use these keys for</span>
            <select className="select" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Payment method">
              <option value="upi_collect">UPI collect</option>
              <option value="card">Cards</option>
            </select>
          </label>
        </div>

        <label className="field">
          <span className="hint">Key id{mode ? ` · detected ${mode} key` : ""}</span>
          <input className="input" value={keyId} onChange={(e) => setKeyId(e.target.value.trim())}
            aria-label="Key id" autoComplete="off" spellCheck={false} placeholder="rzp_test_… or rzp_live_…" />
        </label>

        <label className="field">
          <span className="hint">Key secret (stored only by the provider)</span>
          <input className="input" type="password" value={keySecret} onChange={(e) => setKeySecret(e.target.value)}
            aria-label="Key secret" autoComplete="off" />
        </label>

        <div className="row" style={{ gap: "var(--space-3)" }}>
          <button className="btn btn-primary" type="submit" disabled={busy || !keyId || !keySecret}>
            {busy ? "Asking the provider…" : "Connect and verify"}
          </button>
          {mode === "live" && (
            <span className="hint" style={{ color: "#7A4A00" }}>
              Live keys: a successful check opens live checkout.
            </span>
          )}
        </div>

        {error && (
          <div className="card" role="alert" style={{ borderColor: "#E3B4B4", background: "#FDF2F2", padding: 12 }}>
            <strong>The provider did not confirm these keys.</strong>
            <div className="hint">{error}</div>
          </div>
        )}

        {done && (
          <div className="card" role="status" style={{ borderColor: "#bfe3cd", background: "var(--nd-green-100)", padding: 12 }}>
            <strong>Verified · {done.mode} mode</strong>
            <div className="hint">
              Account {done.accountRef}. {done.count} permission{done.count === 1 ? "" : "s"} granted
              for {done.mode} payments.
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
