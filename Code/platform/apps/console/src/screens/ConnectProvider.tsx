import { useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useApi } from "../api.js";
import { LoadingState, ErrorState } from "../components.js";

/**
 * Connecting a provider, in three steps a non-technical merchant can follow.
 *
 * The old flow dropped a form into the middle of the connector list: two generic boxes labelled
 * "key id" and "key secret" for every provider, plus method checkboxes. Paytm does not have a
 * key id, a merchant who has never opened their dashboard does not know which string is the
 * secret, and the checkboxes asked them to make a routing decision they were not making.
 *
 * So this page asks one thing at a time, names each field the way the provider's own dashboard
 * names it, says where to find it, and links there. Nothing is sent anywhere until the merchant
 * presses Connect, and the secret is masked.
 */

interface Field {
  id: string; label: string; hint: string; placeholder: string; secret?: boolean; optional?: boolean;
}
interface Provider {
  id: string; name: string; category: string; region: string; methods: string;
  note: string; connected: boolean; logo?: string;
  fields?: Field[];
  dashboard?: { label: string; url: string };
  unavailable?: string;
}
interface Catalogue { source: "live" | "demo"; providers: Provider[] }

const CATEGORY_NAME: Record<string, string> = {
  payment_processors: "Payment processor",
  upi: "UPI gateway",
  three_ds: "3DS authenticator",
  fraud: "Fraud and risk",
  method_auth: "Method authentication",
  tax: "Tax processor",
};

/** What the merchant should have open before they start, in their own terms. */
/** Plural, for "Back to …" buttons. The subtitle uses the singular. */
const CATEGORY_PLURAL: Record<string, string> = {
  payment_processors: "payment processors",
  upi: "UPI gateways",
  three_ds: "3DS authenticators",
  fraud: "fraud and risk connectors",
  method_auth: "method authentication connectors",
  tax: "tax processors",
};

const WHY: Record<string, string> = {
  payment_processors: "Once connected, this connector can take payments for you.",
  three_ds: "This connector handles the card challenge. It never takes the payment itself.",
  fraud: "This connector is asked before a charge and can stop it. It cannot approve one on its own.",
  method_auth: "This connector checks tokens and mandates, not new payments.",
  tax: "This connector prices a payment for tax. It cannot move money.",
  upi: "This connector collects your UPI payments into your own account.",
};

export function ConnectProvider() {
  const { category: rawCategory, provider: providerId } = useParams();
  const location = useLocation();
  const fromPath = location.pathname.split("/").filter(Boolean);
  const category = (rawCategory ?? fromPath[fromPath.length - 3] ?? "payment_processors").replace(/-/g, "_");
  const provider = (providerId ?? fromPath[fromPath.length - 1] ?? "").toLowerCase();

  const res = useApi<Catalogue>(`/api/connectors/catalogue?category=${encodeURIComponent(category)}`);
  const match = useMemo(() => res.data?.providers.find((p) => p.id === provider), [res.data, provider]);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [values, setValues] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState<{ demo: boolean } | null>(null);

  if (res.state === "loading") return <div className="card"><LoadingState rows={4} label="Loading this connector…" /></div>;
  if (res.state === "error") return <div className="card"><ErrorState title="We could not load this connector" message={res.error ?? "unknown error"} onRetry={res.reload} /></div>;
  if (!res.data || !match) {
    return (
      <div className="card" style={{ padding: 18 }}>
        <h1 style={{ marginTop: 0 }}>We do not have that connector</h1>
        <p className="sub">Nothing at this address. It may have been removed, or the link is out of date.</p>
        <Link className="btn btn-secondary" to="/connectors">Back to connectors</Link>
      </div>
    );
  }

  const fields = match.fields ?? [];
  const noSchema = fields.length === 0;
  const required = fields.filter((f) => !f.optional);
  const missing = required.filter((f) => !(values[f.id] ?? "").trim());
  const isDemo = res.data.source === "demo";

  if (match.unavailable) {
    return (
      <div className="connect-page">
        <p className="crumb">
          <Link to="/connectors">Connectors</Link> / <Link to={`/connectors/${category.replace(/_/g, "-")}`}>{CATEGORY_NAME[category] ?? category}</Link> / <span>Connect {match.name}</span>
        </p>
        <div className="connect-head">
          <div className="connect-mark" aria-hidden="true">
            {match.logo ? <img src={match.logo} alt="" width={26} height={26} /> : match.name.slice(0, 1)}
          </div>
          <div>
            <h1>Connect {match.name}</h1>
            <p className="sub">{CATEGORY_NAME[match.category] ?? match.category} · {match.region}</p>
          </div>
        </div>
        <section className="card connect-card">
          <h2>{match.name} India is not available yet</h2>
          <div className="banner banner-error" role="alert">{match.unavailable}</div>
          <p className="hint">
            No keys are accepted here, and nothing was sent or saved. Connecting a working provider needs a
            connector this engine actually supports.
          </p>
          <div className="connect-actions">
            <Link className="btn btn-secondary" to={`/connectors/${category.replace(/_/g, "-")}`}>
              Back to {CATEGORY_PLURAL[category] ?? "connectors"}
            </Link>
          </div>
        </section>
      </div>
    );
  }

  async function submit() {
    setTouched(true);
    if (missing.length > 0) return;
    setBusy(true);
    setError(null);
    try {
      const out = await fetch("/api/providers", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider, category, credentials: values }),
      });
      const body = await out.json() as { message?: string; error?: string };
      if (!out.ok) {
        // The server names the missing fields; showing them beside the input is the whole point.
        setError(body.message ?? body.error ?? "The provider refused these keys.");
        setBusy(false);
        return;
      }
      setConnected({ demo: isDemo });
      setStep(3);
    } catch (e) {
      setError(e instanceof Error ? e.message : "We could not send the keys.");
    } finally { setBusy(false); }
  }

  return (
    <div className="connect-page">
      <p className="crumb">
        <Link to="/connectors">Connectors</Link> / <Link to={`/connectors/${category.replace(/_/g, "-")}`}>{CATEGORY_NAME[category] ?? category}</Link> / <span>Connect {match.name}</span>
      </p>

      <div className="connect-head">
        <div className="connect-mark" aria-hidden="true">
          {match.logo ? <img src={match.logo} alt="" width={26} height={26} /> : match.name.slice(0, 1)}
        </div>
        <div>
          <h1>Connect {match.name}</h1>
          <p className="sub">
            {CATEGORY_NAME[match.category] ?? match.category} · {match.region}
            {match.connected && <> · <span className="tag ok">Already connected</span></>}
          </p>
        </div>
      </div>

      <ol className="steps" aria-label="Progress">
        {[["1", "Get your keys"], ["2", "Paste them"], ["3", "Connected"]].map(([n, label], i) => {
          const state = step === i + 1 ? "on" : step > i + 1 ? "done" : "todo";
          return (
            <li key={n} className={`step ${state}`}>
              <span className="step-n">{state === "done" ? "✓" : n}</span>
              <span className="step-l">{label}</span>
            </li>
          );
        })}
      </ol>

      {step === 1 && (
        <section className="card connect-card">
          <h2>What you will need</h2>
          <p className="sub" style={{ marginTop: 0 }}>
            {WHY[match.category] ?? "This connector becomes available to your account once connected."}
          </p>
          <ul className="need-list">
            {(fields.length > 0 ? fields.map((f) => f.label) : ["An API key from this provider"]).map((label) => (
              <li key={label}>
                <span className="need-tick" aria-hidden="true">✓</span>
                <strong>{label}</strong>
              </li>
            ))}
          </ul>
          {match.dashboard && (
            <p className="hint">
              You will find them in your {match.name} account:{" "}
              <a href={match.dashboard.url} target="_blank" rel="noreferrer">{match.dashboard.label} ↗</a>
            </p>
          )}
          <p className="hint">
            Nothing is charged and no money moves while you connect. Keys are sent to Nelabs, which passes them to your
            provider over a server-to-server call; they are never shown again after you save.
          </p>
          <div className="connect-actions">
            <Link className="btn btn-secondary" to={`/connectors/${category.replace(/_/g, "-")}`}>Back</Link>
            <button type="button" className="btn btn-primary" onClick={() => setStep(2)}>I have them — continue</button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="card connect-card">
          <h2>Paste your {match.name} keys</h2>
          <p className="sub" style={{ marginTop: 0 }}>
            Copy each value from your {match.name} dashboard.{" "}
            {match.dashboard && <a href={match.dashboard.url} target="_blank" rel="noreferrer">Where do I find these? ↗</a>}
          </p>

          {noSchema && (
            <div className="banner banner-error" role="alert">
              This connector has no field list in the catalogue, so there is nothing to paste yet. Adding a made-up
              "API key" box would guess at what your provider wants.
            </div>
          )}
          <div className="connect-fields">
            {fields.map((f) => {
              const invalid = touched && !f.optional && !(values[f.id] ?? "").trim();
              return (
                <label key={f.id} className={`field ${invalid ? "field-invalid" : ""}`}>
                  <span className="field-label">
                    {f.label}{f.optional && <span className="hint"> (optional)</span>}
                  </span>
                  <span className="field-input">
                    <input
                      type={f.secret && !revealed[f.id] ? "password" : "text"}
                      value={values[f.id] ?? ""}
                      placeholder={f.placeholder}
                      autoComplete="off"
                      spellCheck={false}
                      aria-label={f.label}
                      aria-invalid={invalid || undefined}
                      onChange={(e) => setValues({ ...values, [f.id]: e.target.value })}
                    />
                    {f.secret && (
                      <button type="button" className="reveal" onClick={() => setRevealed({ ...revealed, [f.id]: !revealed[f.id] })}
                        aria-label={revealed[f.id] ? `Hide ${f.label}` : `Show ${f.label}`}>
                        {revealed[f.id] ? "Hide" : "Show"}
                      </button>
                    )}
                  </span>
                  {f.hint && <span className="field-hint">{f.hint}</span>}
                  {invalid && <span className="field-error">This one is required.</span>}
                </label>
              );
            })}
          </div>

          {error && <div className="banner banner-error" role="alert">{error}</div>}
          {isDemo && (
            <p className="hint">
              Demo mode: these values are not sent anywhere. Connecting records the connector in this console so the rest
              of the product can be explored.
            </p>
          )}

          <div className="connect-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setStep(1)}>Back</button>
            <button type="button" className="btn btn-primary" disabled={busy || noSchema} onClick={submit}>
              {busy ? "Connecting…" : `Connect ${match.name}`}
            </button>
          </div>
          {touched && missing.length > 0 && (
            <p className="field-error" role="status">Fill {missing.map((f) => f.label).join(" and ")} to continue.</p>
          )}
        </section>
      )}

      {step === 3 && connected && (
        <section className="card connect-card connect-done">
          <div className="done-mark" aria-hidden="true">✓</div>
          <h2>{match.name} is connected</h2>
          <p className="sub" style={{ marginTop: 0 }}>
            {connected.demo
              ? "Recorded in this console. In a live deployment this is where your provider confirms the keys."
              : "Your provider accepted the keys. You can take payments with it now."}
          </p>
          <div className="connect-actions">
            <Link className="btn btn-primary" to="/checkout">Take a test payment</Link>
            <Link className="btn btn-secondary" to={`/connectors/${category.replace(/_/g, "-")}`}>Back to {CATEGORY_PLURAL[category] ?? "connectors"}</Link>
          </div>
          <p className="hint" style={{ marginBottom: 0 }}>
            You can change or remove these keys later from the connector's Manage panel.
          </p>
        </section>
      )}
    </div>
  );
}
