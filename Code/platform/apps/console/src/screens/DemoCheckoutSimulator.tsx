import { useCallback, useEffect, useMemo, useState } from "react";

/**
 * DEMO-ONLY interactive checkout simulator.
 *
 * Lets a merchant choose one of the currently applied customer options, simulate a payment
 * success/failure/pending outcome, resolve pending simulations and inspect the simulated
 * transaction history. All data stays in demo server memory; nothing here calls a real
 * provider or the payment engine, and every label/record is marked DEMO.
 */

interface SimProfile {
  simulated: true;
  connectionStatus: string;
  environment: string;
  successRatePct: number;
  transactionCount: number;
  fees: string;
  settlement: string;
  adapterLabel: string;
  liveStatus: string;
  note: string;
}

export interface SimulatorOption {
  optionKey: string;
  label: string;
  kind: "method" | "provider_hosted";
  logo: string | null;
  iconKey: string;
  description: string;
  flowKey: string;
  simulationLabel?: string | null;
  demoOnly?: boolean;
  demoProfile?: SimProfile;
  binding: { adapter: "method_routing" | "provider_hosted"; provider?: string; method?: string };
}

interface SimEvent { at: string; status: "SUCCEEDED" | "FAILED" | "PENDING"; note: string }
interface SimPayment {
  id: string;
  simulated: true;
  environment: "demo";
  demoLabel: "DEMO";
  optionKey: string;
  optionLabel: string;
  optionKind: "method" | "provider_hosted";
  flowKey: string;
  adapterType: "method_routing" | "provider_hosted";
  adapterLabel: string;
  amountMinor: number;
  currency: "INR";
  status: "SUCCEEDED" | "FAILED" | "PENDING";
  statusLabel: string;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
  events: SimEvent[];
}

const money = (minor: number) => `₹${(minor / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", second: "2-digit" });
};

function SimMark({ option }: { option: Pick<SimulatorOption, "logo" | "iconKey" | "label"> }) {
  if (option.logo) {
    return <span className="studio-method-icon studio-method-upi"><img src={option.logo} alt="" /></span>;
  }
  const common = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (option.iconKey) {
    case "card":
      return <span className="studio-method-icon studio-method-card"><svg {...common}><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 9.5h19M6.5 15h4" /></svg></span>;
    case "bank":
      return <span className="studio-method-icon studio-method-bank"><svg {...common}><path d="M3 9.5 12 4l9 5.5M5 10.5v7M9.5 10.5v7M14.5 10.5v7M19 10.5v7M3 19h18" /></svg></span>;
    case "alipay":
      return <span className="studio-method-icon studio-method-alipay" aria-hidden="true">支</span>;
    case "wechat":
      return <span className="studio-method-icon studio-method-wechat"><svg {...common}><path d="M4 11.5c0-3.3 3-5.8 6.5-5.8s6.5 2.5 6.5 5.8-3 5.8-6.5 5.8c-.8 0-1.7-.1-2.4-.4L5.4 18l.7-2.7C4.7 14 4 12.9 4 11.5Z" /></svg></span>;
    case "link":
      return <span className="studio-method-icon studio-method-link"><svg {...common}><path d="M10 14a4 4 0 0 1 0-5.7l2.2-2.2a4 4 0 0 1 5.7 5.7L16.6 13" /><path d="M14 10a4 4 0 0 1 0 5.7l-2.2 2.2a4 4 0 0 1-5.7-5.7L7.4 11" /></svg></span>;
    default:
      return <span className="studio-method-icon studio-method-other"><svg {...common}><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M3 10h18M7 15h4" /></svg></span>;
  }
}

function newIdempotencyKey(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return `sim-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function DemoCheckoutSimulator({ options, source }: { options: SimulatorOption[]; source: "demo" | "live" }) {
  const [payments, setPayments] = useState<SimPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState(options[0]?.optionKey ?? "");
  const [outcome, setOutcome] = useState<"auto" | "success" | "failure" | "pending">("auto");
  const [busy, setBusy] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<SimPayment | null>(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.optionKey === selectedKey) ?? options[0],
    [options, selectedKey],
  );

  useEffect(() => {
    if (options.length === 0) { setSelectedKey(""); return; }
    if (!options.some((o) => o.optionKey === selectedKey)) {
      setSelectedKey(options[0]!.optionKey);
    }
  }, [options, selectedKey]);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch("/api/checkout-studio/demo/payments");
      const body = await response.json() as { payments?: SimPayment[]; message?: string; error?: string };
      if (!response.ok) throw new Error(body.message ?? body.error ?? "Demo simulated payment history could not be loaded.");
      setPayments(Array.isArray(body.payments) ? body.payments : []);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Demo simulated payment history could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadPayments(); }, [loadPayments]);

  const simulate = async () => {
    if (!selectedOption) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/checkout-studio/demo/payments/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          option_key: selectedOption.optionKey,
          outcome,
          idempotency_key: newIdempotencyKey(),
        }),
      });
      const body = await response.json() as { payment?: SimPayment; message?: string; error?: string };
      if (!response.ok || !body.payment) {
        throw new Error(body.message ?? body.error ?? "The simulated payment could not be created.");
      }
      const payment = body.payment;
      setPayments((prev) => [payment, ...prev.filter((p) => p.id !== payment.id)]);
      setLastResult(payment);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The simulated payment could not be created.");
    } finally {
      setBusy(false);
    }
  };

  const resolvePayment = async (payment: SimPayment, target: "success" | "failure") => {
    setResolvingId(payment.id);
    setError(null);
    try {
      const response = await fetch(`/api/checkout-studio/demo/payments/${encodeURIComponent(payment.id)}/resolve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ outcome: target }),
      });
      const body = await response.json() as { payment?: SimPayment; message?: string; error?: string };
      if (!response.ok || !body.payment) {
        throw new Error(body.message ?? body.error ?? "The simulated pending payment could not be resolved.");
      }
      const updated = body.payment;
      setPayments((prev) => prev.map((p) => p.id === updated.id ? updated : p));
      setLastResult((prev) => prev && prev.id === updated.id ? updated : prev);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The simulated pending payment could not be resolved.");
    } finally {
      setResolvingId(null);
    }
  };

  if (source !== "demo") return null;

  return (
    <section className="studio-panel studio-simulator" aria-label="Demo checkout simulator" data-testid="demo-checkout-simulator">
      <div className="studio-panel-head-row">
        <div>
          <div className="studio-sim-title-row">
            <h2>Demo checkout simulator</h2>
            <span className="studio-demo-tag is-solid">DEMO</span>
          </div>
          <p>Choose one of the applied customer options and simulate a payment outcome. Runs only in demo memory — no real provider, engine or payment request is made.</p>
        </div>
      </div>

      {options.length === 0 ? (
        <p className="studio-warning" role="alert">No payment options are active in this demo configuration, so there is nothing to simulate.</p>
      ) : (
        <>
          <div className="studio-sim-controls">
            <div className="studio-sim-field">
              <span className="studio-sim-label">1 · Customer selects a payment option (DEMO)</span>
              <div className="studio-sim-options" role="radiogroup" aria-label="Demo checkout payment options">
                {options.map((o) => {
                  const checked = selectedOption?.optionKey === o.optionKey;
                  return (
                    <label key={o.optionKey} className={`studio-sim-option${checked ? " is-selected" : ""}`}>
                      <input
                        type="radio"
                        name="demo-sim-option"
                        value={o.optionKey}
                        checked={checked}
                        onChange={() => { setSelectedKey(o.optionKey); setError(null); }}
                        aria-label={`Choose simulated option ${o.label}`}
                      />
                      <SimMark option={o} />
                      <span className="studio-sim-option-copy">
                        <strong>{o.label}</strong>
                        <span className="studio-demo-tag">DEMO</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="studio-sim-field studio-sim-outcome">
              <label htmlFor="demo-sim-outcome" className="studio-sim-label">2 · Simulated outcome (DEMO)</label>
              <select
                id="demo-sim-outcome"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value as "auto" | "success" | "failure" | "pending")}
              >
                <option value="auto">Auto (realistic cycle)</option>
                <option value="success">Simulate success</option>
                <option value="failure">Simulate failure</option>
                <option value="pending">Simulate pending</option>
              </select>
              <p className="studio-hint">
                Sample order total {money(149_900)}. Execution path: <strong>{selectedOption?.demoProfile?.adapterLabel ?? selectedOption?.simulationLabel ?? "DEMO simulated adapter"}</strong>.
              </p>
              {selectedOption?.demoProfile && (
                <p className="studio-hint">
                  Customer sees “{selectedOption.label}” — {selectedOption.demoProfile.liveStatus}
                </p>
              )}
              <button
                type="button"
                className="btn btn-primary studio-sim-run"
                onClick={() => void simulate()}
                disabled={busy || !selectedOption}
              >
                {busy ? "Simulating…" : "Simulate DEMO payment"}
              </button>
            </div>
          </div>

          {error && <p className="studio-note is-error" role="alert">{error}</p>}

          {lastResult && (
            <div className={`studio-sim-result is-${lastResult.status.toLowerCase()}`} role="status" aria-label="Latest simulated payment result">
              <div className="studio-sim-result-head">
                <span className="studio-demo-tag is-solid">DEMO</span>
                <strong>{lastResult.statusLabel}</strong>
                <span>{lastResult.optionLabel} · {money(lastResult.amountMinor)}</span>
                <code>{lastResult.id}</code>
              </div>
              <p>{lastResult.failureReason ?? lastResult.events[lastResult.events.length - 1]?.note}</p>
              <p className="studio-sim-adapter">{lastResult.adapterLabel} · {lastResult.flowKey}</p>
            </div>
          )}
        </>
      )}

      <div className="studio-sim-history">
        <div className="studio-sim-title-row">
          <h3>Demo simulated payment history</h3>
          <span className="studio-demo-tag is-solid">DEMO</span>
        </div>
        {loading ? (
          <p className="studio-muted" role="status">Loading demo simulated payments…</p>
        ) : loadError ? (
          <div className="studio-sim-error" role="alert">
            <p>{loadError}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadPayments()}>Retry</button>
          </div>
        ) : payments.length === 0 ? (
          <p className="studio-muted">No simulated demo payments yet. Run a simulated payment above to see the status and history.</p>
        ) : (
          <div className="studio-sim-table-wrap">
            <table className="studio-sim-table">
              <thead>
                <tr>
                  <th>Simulated payment</th>
                  <th>Option</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Latest update</th>
                  <th>DEMO actions</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} data-payment-id={p.id}>
                    <td data-label="Simulated payment">
                      <code className="studio-sim-id">{p.id}</code>
                      <span className="studio-demo-tag">DEMO · simulated</span>
                      <span className="studio-sim-time">{dateTime(p.createdAt)}</span>
                    </td>
                    <td data-label="Option">
                      <strong>{p.optionLabel}</strong>
                      <span className="studio-sim-adapter">{p.adapterLabel}</span>
                    </td>
                    <td data-label="Amount">{money(p.amountMinor)}</td>
                    <td data-label="Status">
                      <span className={`studio-sim-status is-${p.status.toLowerCase()}`}>{p.statusLabel}</span>
                    </td>
                    <td data-label="Latest update">
                      <span>{p.events[p.events.length - 1]?.note ?? p.failureReason ?? "—"}</span>
                      <span className="studio-sim-time">Updated {dateTime(p.updatedAt)} · {p.events.length} event{p.events.length === 1 ? "" : "s"}</span>
                    </td>
                    <td data-label="DEMO actions">
                      {p.status === "PENDING" ? (
                        <div className="studio-sim-actions">
                          <button
                            type="button"
                            className="studio-text-btn"
                            onClick={() => void resolvePayment(p, "success")}
                            disabled={resolvingId === p.id}
                          >Simulate success</button>
                          <button
                            type="button"
                            className="studio-text-btn is-danger"
                            onClick={() => void resolvePayment(p, "failure")}
                            disabled={resolvingId === p.id}
                          >Simulate failure</button>
                        </div>
                      ) : (
                        <span className="studio-muted">Simulated final</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="studio-hint">All rows are simulated DEMO payments stored only in this demo session. They are not real transactions, were never sent to a provider or Hyperswitch and do not appear in live reporting.</p>
      </div>
    </section>
  );
}
