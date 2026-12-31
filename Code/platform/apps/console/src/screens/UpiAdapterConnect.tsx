import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApi, postJson, type Meta } from "../api.js";

/**
 * Connecting a UPI capability.
 *
 * Four steps, one decision each, and the refusals come first: a capability your provider setup cannot serve
 * is shown disabled with the reason, before anyone types a credential. Secrets are write-only here — the
 * platform keeps a fingerprint and the provider's own account reference, never the key.
 */

interface Capability {
  id: string; label: string; available: boolean; reason: string | null; providers?: string[];
}
interface Capabilities {
  source?: string;
  environment: string;
  capabilities: Capability[];
  connectable: string[];
}

const PROVIDER_LABEL: Record<string, string> = {
  razorpay: "Razorpay",
  paytm_business: "Paytm for Business",
  paytm_pg: "Paytm PG",
  phonepe_pg: "PhonePe PG",
};

export function UpiAdapterConnect({ meta }: { meta: Meta | null }) {
  const navigate = useNavigate();
  const caps = useApi<Capabilities>("/api/upi/capabilities");

  const [step, setStep] = useState(1);
  const [capability, setCapability] = useState<string>("upi_collect");
  const [provider, setProvider] = useState<string>("");
  const [env, setEnv] = useState<"test" | "live">(meta?.source === "live" ? "live" : "test");
  const [keyId, setKeyId] = useState("");
  const [keySecret, setKeySecret] = useState("");
  const [bindVerifier, setBindVerifier] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [granted, setGranted] = useState<{ permissions?: unknown[]; can_verify?: string | null; cannot_verify?: string | null } | null>(null);

  const connectable = caps.data?.connectable ?? [];
  const chosen = caps.data?.capabilities.find((c) => c.id === capability);

  async function submit() {
    setBusy(true);
    setFailure(null);
    try {
      const body = await postJson<{ permissions?: unknown[]; can_verify?: string | null; cannot_verify?: string | null }>("/api/upi/connections", {
        provider,
        env,
        key_id: keyId,
        key_secret: keySecret,
        methods: capability === "utr_verification" ? [] : [capability === "upi_collect" ? "upi_collect" : capability],
        verifier_id: bindVerifier ? provider : null,
      });
      setGranted(body);
      setStep(4);
      setKeySecret("");
    } catch (e) {
      // Their words, not ours, and we stay on this step so nothing looks granted.
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><Link to="/connectors/upi-adapter">UPI collections</Link> / Connect</div>
          <h1>Connect a UPI capability</h1>
          <p className="hint" style={{ margin: "6px 0 0" }}>
            We keep a fingerprint of the key and the provider's account reference. Never the secret itself.
          </p>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 20 }}>
        <div className="panel-head">
          <h2>Step {Math.min(step, 4)} of 4</h2>
          <span className="caption">
            {step === 1 && "What do you need"}
            {step === 2 && "Who provides it"}
            {step === 3 && "Prove the account is yours"}
            {step === 4 && "What was granted"}
          </span>
        </div>

        {caps.state === "loading" && <p className="hint" style={{ padding: 14 }}>Reading what this build can serve…</p>}
        {caps.state === "error" && (
          <p className="hint" style={{ padding: 14 }} role="alert">
            We could not read the capability list: {caps.error}
          </p>
        )}

        {caps.data && step === 1 && (
          <div style={{ padding: 14 }}>
            <div className="connect-choices">
              {caps.data.capabilities.map((c) => {
                const disabled = !c.available || !connectable.length;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`connect-choice${capability === c.id ? " is-chosen" : ""}${disabled ? " is-off" : ""}`}
                    disabled={disabled}
                    aria-pressed={capability === c.id}
                    onClick={() => { setCapability(c.id); setStep(2); }}
                  >
                    <span className="cc-title">{c.label}</span>
                    <span className="cc-note">{c.available ? "Available with a connected account" : c.reason}</span>
                  </button>
                );
              })}
            </div>
            <p className="hint" style={{ marginBottom: 0 }}>
              A greyed-out option is not "coming soon". Your current provider setup cannot take that kind of
              payment yet, and adding keys here would not change it.
            </p>
          </div>
        )}

        {caps.data && step === 2 && (
          <div style={{ padding: 14 }}>
            <fieldset className="radio-list">
              <legend className="hint">Providers this build can verify</legend>
              {connectable.map((p) => (
                <label key={p} className="radio-row">
                  <input type="radio" name="provider" value={p} checked={provider === p}
                    onChange={() => setProvider(p)} />
                  <span>{PROVIDER_LABEL[p] ?? p}</span>
                  <span className="hint">key id + key secret</span>
                </label>
              ))}
            </fieldset>
            <p className="hint">
              {chosen?.available
                ? `${chosen.label} is already served here; a second account replaces the live one for this environment.`
                : "Only providers whose credentials this build can actually check are listed."}
            </p>
            <div className="row">
              <button className="btn btn-secondary" type="button" onClick={() => setStep(1)}>Back</button>
              <button className="btn btn-primary" type="button" disabled={!provider} onClick={() => setStep(3)}>
                Continue
              </button>
            </div>
          </div>
        )}

        {caps.data && step === 3 && (
          <form style={{ padding: 14 }} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
              <label className="field" style={{ flex: "1 1 260px" }}>
                <span className="hint">Key id</span>
                <input className="input" value={keyId} onChange={(e) => setKeyId(e.target.value)}
                  placeholder={provider === "razorpay" ? "rzp_test_…" : "account reference"} aria-label="Key id" />
              </label>
              <label className="field" style={{ flex: "1 1 260px" }}>
                <span className="hint">Key secret</span>
                <input className="input" type="password" value={keySecret} onChange={(e) => setKeySecret(e.target.value)}
                  aria-label="Key secret" autoComplete="off" />
              </label>
            </div>
            <fieldset className="radio-list" style={{ marginTop: 10 }}>
              <legend className="hint">Environment</legend>
              <label className="radio-row">
                <input type="radio" name="env" checked={env === "test"} onChange={() => setEnv("test")} />
                <span>Test</span><span className="hint">proves the key, moves no money</span>
              </label>
              <label className="radio-row">
                <input type="radio" name="env" checked={env === "live"} onChange={() => setEnv("live")} />
                <span>Live</span><span className="hint">collects for real once connected</span>
              </label>
            </fieldset>
            <label className="check-row" style={{ marginTop: 10 }}>
              <input type="checkbox" checked={bindVerifier} onChange={(e) => setBindVerifier(e.target.checked)} />
              <span>Also bind this provider as the verifier for claims</span>
              <span className="hint">without it, claims are recorded but nobody asks</span>
            </label>
            {failure && (
              <p className="hint" role="alert" style={{ color: "var(--colour-danger)" }}>
                {failure} — nothing was connected.
              </p>
            )}
            <div className="row" style={{ marginTop: 12 }}>
              <button className="btn btn-secondary" type="button" onClick={() => setStep(2)}>Back</button>
              <button className="btn btn-primary" type="submit" disabled={busy || !keyId || !keySecret}>
                {busy ? "Asking the provider…" : "Verify and connect"}
              </button>
            </div>
            <p className="hint" style={{ marginBottom: 0 }}>
              The secret is sent once, used to verify, and not stored. On failure nothing is created — no
              connection, no permission.
            </p>
          </form>
        )}

        {step === 4 && (
          <div style={{ padding: 14 }}>
            <p style={{ marginTop: 0 }}>
              <strong>{PROVIDER_LABEL[provider] ?? provider}</strong> connected.
            </p>
            <p className="hint" style={{ marginTop: 0 }}>
              {Array.isArray(granted?.permissions) ? `${granted.permissions.length} permission(s) granted` : "Permission granted"}
              {" · "}
              {granted?.can_verify ? `can verify claims via ${granted.can_verify}`
                : String(granted?.cannot_verify ?? "no verifier bound")}
            </p>
            <button className="btn btn-primary" type="button" onClick={() => navigate("/connectors/upi-adapter?connected=1")}>
              Back to the adapter
            </button>
          </div>
        )}
      </div>
    </>
  );
}
