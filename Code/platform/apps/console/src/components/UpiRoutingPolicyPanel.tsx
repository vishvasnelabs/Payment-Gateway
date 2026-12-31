import { useEffect, useMemo, useState } from "react";
import { getJson } from "../api.js";

/**
 * UPI Intelligent Routing policy controls for Checkout Studio.
 *
 * Live policies apply to Intelligent UPI routing for UPI Collect payments: merchant-owned UPI
 * IDs (direct UPI, ₹0 fee) and live provider routes compete in the same routing core. If the
 * merchant's own UPI is unavailable, the next best eligible route is selected. Demo policy state
 * is local/simulated. Preview evaluations are shadow decisions and never create a payment.
 */

type Mode = "auto_balanced" | "priority" | "manual";

interface PolicyView {
  mode: Mode;
  priority: string[];
  minimum_sample: number;
  allow_degraded: boolean;
  manual_route_key?: string;
}

interface RouteOption {
  key: string;
  label: string;
  kind: "upi_vpa" | "provider";
  simulated?: boolean;
}

interface PolicyResponse {
  source?: "demo" | "live";
  shadow?: boolean;
  configured?: boolean;
  version?: number;
  updated_by?: string | null;
  updated_at?: string | null;
  policy?: PolicyView;
  route_options?: RouteOption[];
}

interface PreviewEvaluation {
  routeKey: string;
  eligible: boolean;
  health: string;
  excludedReasons: string[];
  verifiedDecided: number;
  verifiedPending: number;
  verifiedSuccessRate: number | null;
  sampleSufficient: boolean;
  estimatedFeeMinor: number | null;
  expectedNetMinor: number | null;
  expectedValue: number | null;
  selected: boolean;
}

interface PreviewResponse {
  source?: "demo" | "live";
  simulated?: boolean;
  shadow?: boolean;
  applied_live?: false;
  label?: string;
  amountMinor?: number;
  route_labels?: Record<string, string>;
  notes?: string[];
  decision?: {
    shadow: true;
    mode: Mode;
    chosen: {
      routeKey: string; health: string; estimatedFeeMinor: number; expectedNetMinor: number;
      verifiedSuccessRate: number | null; verifiedDecided: number; verifiedPending: number;
      expectedValue: number | null; sampleSufficient: boolean;
    } | null;
    selectionReason: string;
    explanation: string;
    coldStart: boolean;
    evaluations: PreviewEvaluation[];
  };
}

function inr(paise: number | null): string {
  if (paise === null) return "—";
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function pct(rate: number | null): string {
  return rate === null ? "No verified decisions" : `${(rate * 100).toFixed(1)}%`;
}

const MODE_LABELS: Record<Mode, string> = {
  auto_balanced: "Auto Balanced (default)",
  priority: "Merchant priority",
  manual: "Manual selection",
};

function applyResponse(res: PolicyResponse, setters: {
  setMode: (m: Mode) => void;
  setPriority: (p: string[]) => void;
  setManualRouteKey: (k: string) => void;
  setMinimumSample: (s: string) => void;
  setAllowDegraded: (b: boolean) => void;
}) {
  const p = res.policy!;
  setters.setMode(p.mode);
  setters.setPriority([...p.priority]);
  setters.setManualRouteKey(p.manual_route_key ?? "");
  setters.setMinimumSample(String(p.minimum_sample));
  setters.setAllowDegraded(p.allow_degraded === true);
}

export function UpiRoutingPolicyPanel() {
  const [data, setData] = useState<PolicyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [mode, setMode] = useState<Mode>("auto_balanced");
  const [priority, setPriority] = useState<string[]>([]);
  const [manualRouteKey, setManualRouteKey] = useState("");
  const [minimumSample, setMinimumSample] = useState("30");
  const [allowDegraded, setAllowDegraded] = useState(false);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    setSavedMessage(null);
    setPreview(null);
    setPreviewError(null);
    try {
      const res = await getJson<PolicyResponse>("/api/upi-routing-policy");
      if (!res || !res.policy) throw new Error("The routing policy response was incomplete.");
      setData(res);
      applyResponse(res, { setMode, setPriority, setManualRouteKey, setMinimumSample, setAllowDegraded });
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "UPI routing policy could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const routeOptions = data?.route_options ?? [];
  const labels = useMemo(() => new Map(routeOptions.map((o) => [o.key, o.label])), [routeOptions]);
  const displayOptions = useMemo(() => {
    const list = [...routeOptions];
    const known = new Set(list.map((o) => o.key));
    for (const key of [...priority, manualRouteKey]) {
      if (key && !known.has(key)) {
        list.push({ key, label: `${key} (not in current option list)`, kind: key.startsWith("upi_vpa:") ? "upi_vpa" : "provider" });
        known.add(key);
      }
    }
    return list;
  }, [routeOptions, priority, manualRouteKey]);
  const addable = routeOptions.filter((o) => !priority.includes(o.key));

  const sampleNumber = Number(minimumSample);
  const formError = !Number.isInteger(sampleNumber) || sampleNumber < 1
    ? "Minimum sample must be a positive integer."
    : mode === "priority" && priority.length === 0
      ? "Add at least one route to the merchant priority order."
      : mode === "manual" && !manualRouteKey
        ? "Select a route for manual selection."
        : null;

  const selectedKey = preview?.decision?.chosen?.routeKey ?? null;
  const previewLabels = useMemo(() => new Map([
    ...labels.entries(),
    ...Object.entries(preview?.route_labels ?? {}),
  ]), [labels, preview]);
  const labelFor = (key: string) => previewLabels.get(key) ?? labels.get(key) ?? key;

  const addPriority = (key: string) => {
    if (!key || priority.includes(key)) return;
    setPriority([...priority, key]);
    setSavedMessage(null);
    setPreview(null);
  };
  const removePriority = (key: string) => {
    setPriority(priority.filter((k) => k !== key));
    setSavedMessage(null);
    setPreview(null);
  };
  const movePriority = (index: number, direction: -1 | 1) => {
    const next = index + direction;
    if (next < 0 || next >= priority.length) return;
    const copy = [...priority];
    const [item] = copy.splice(index, 1);
    if (item) copy.splice(next, 0, item);
    setPriority(copy);
    setSavedMessage(null);
    setPreview(null);
  };

  const draftPayload = () => ({
    mode,
    priority,
    minimumSample: sampleNumber,
    allowDegraded,
    ...(mode === "manual" && manualRouteKey ? { manualRouteKey } : {}),
  });

  const runPreview = async () => {
    if (formError) return;
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const res = await getJson<PreviewResponse>("/api/upi-routing-policy/preview", {
        method: "POST",
        body: JSON.stringify({ amountMinor: 149_900, policy: draftPayload() }),
      });
      if (!res || !res.decision || !Array.isArray(res.decision.evaluations)) {
        throw new Error("The shadow preview response was incomplete.");
      }
      setPreview(res);
    } catch (e) {
      setPreviewError(e instanceof Error ? e.message : "The shadow preview could not be evaluated.");
    } finally {
      setPreviewLoading(false);
    }
  };

  const save = async () => {
    if (formError) return;
    setSaving(true);
    setSaveError(null);
    setSavedMessage(null);
    setPreview(null);
    try {
      const res = await getJson<PolicyResponse>("/api/upi-routing-policy", {
        method: "PUT",
        body: JSON.stringify(draftPayload()),
      });
      if (!res || !res.policy) throw new Error("The routing policy response was incomplete.");
      setData(res);
      applyResponse(res, { setMode, setPriority, setManualRouteKey, setMinimumSample, setAllowDegraded });
      setSavedMessage(res.source === "live"
        ? `Saved version ${res.version ?? "?"} — applies to live Intelligent UPI routing; preview never creates a payment.`
        : `Saved version ${res.version ?? "?"} — demo policy only; live routing is unchanged.`);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "The routing policy could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="studio-panel upi-routing-policy" aria-label="UPI routing policy">
      <div className="studio-panel-head-row">
        <div>
          <h2>UPI routing policy</h2>
          <p>
            Controls Intelligent UPI routing for UPI Collect payments. The routing core compares
            merchant-owned UPI IDs (direct UPI, ₹0 fee) and live provider routes using verified
            success rate, declared fees and route health; if own UPI is unavailable, it picks the
            next best eligible route.
          </p>
        </div>
        <span className="studio-mini-pill">{data?.source === "live" ? "Live UPI policy" : "Demo policy only"}</span>
      </div>

      <div className="studio-warning" role="note">
        {data?.source === "live" ? (
          <>
            <strong>Live Intelligent UPI routing:</strong> this policy applies to live UPI Collect
            payments whenever the merchant has an own UPI ID or a live provider connection. Own UPI
            is modelled at ₹0 fee and wins when eligible; if it is unavailable, the next best
            eligible provider route is selected. Provider fees use declared schedules only; only
            verified outcomes count. Preview never creates a payment.
          </>
        ) : (
          <>
            <strong>Demo policy only:</strong> saving this policy does not change live payment
            routing, checkout execution, provider priority or engine default routing. Direct UPI
            is modelled at ₹0 fee; provider fees use declared schedules only; only verified outcomes count.
          </>
        )}
      </div>

      {loading && <p className="studio-hint" role="status">Loading UPI routing policy…</p>}

      {!loading && loadError && (
        <div className="studio-warning" role="alert">
          <p>UPI routing policy could not be loaded: {loadError}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>Retry</button>
        </div>
      )}

      {!loading && !loadError && data?.policy && (
        <>
          <p className="studio-hint">
            {data.source === "live" ? "Source: Live" : "Source: Demo"} ·{" "}
            {data.configured ? `Saved version ${data.version}` : "Using default policy (not saved yet)"}
            {" · "}Approved default: Auto Balanced · minimum 30 verified decided payments · merchant
            priority as cold-start fallback.
          </p>

          <div className="upi-policy-grid">
            <label className="upi-policy-field" htmlFor="upi-routing-mode">
              <span>Routing mode</span>
              <select
                id="upi-routing-mode"
                value={mode}
                onChange={(e) => { setMode(e.target.value as Mode); setSavedMessage(null); setPreview(null); }}
              >
                {(Object.keys(MODE_LABELS) as Mode[]).map((m) => (
                  <option key={m} value={m}>{MODE_LABELS[m]}</option>
                ))}
              </select>
              <small>
                {mode === "auto_balanced"
                  ? "Ranks proven healthy routes by (amount − declared fee) × verified success. If no route has 30 verified decided payments, falls back to merchant priority without claiming performance."
                  : mode === "priority"
                    ? "Uses the first eligible route in the merchant priority order; skips unavailable routes."
                    : "Forces one selected route. It still must pass permission, health, evidence and fee gates."}
              </small>
            </label>

            <label className="upi-policy-field" htmlFor="upi-minimum-sample">
              <span>Minimum verified decided payments</span>
              <input
                id="upi-minimum-sample"
                type="number"
                min={1}
                step={1}
                value={minimumSample}
                onChange={(e) => { setMinimumSample(e.target.value); setSavedMessage(null); setPreview(null); }}
              />
              <small>Minimum 30 by default; pending or unverified outcomes never count.</small>
            </label>
          </div>

          {mode === "manual" && (
            <label className="upi-policy-field" htmlFor="upi-manual-route">
              <span>Manual route</span>
              <select
                id="upi-manual-route"
                value={manualRouteKey}
                onChange={(e) => { setManualRouteKey(e.target.value); setSavedMessage(null); setPreview(null); }}
              >
                <option value="">Select a route…</option>
                {displayOptions.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
              <small>Manual selection does not bypass eligibility, permission, health or fee rules.</small>
            </label>
          )}

          <div className="upi-policy-field">
            <span>Merchant priority / cold-start fallback order</span>
            {priority.length === 0 ? (
              <p className="studio-muted">No merchant priority set. Auto Balanced cold start will use the lowest declared-fee eligible route.</p>
            ) : (
              <ol className="upi-policy-priority-list" aria-label="Merchant priority order">
                {priority.map((key, index) => (
                  <li key={key}>
                    <span className="upi-policy-priority-label">{labels.get(key) ?? key}</span>
                    <span className="upi-policy-priority-actions">
                      <button type="button" className="studio-text-btn" disabled={index === 0}
                        aria-label={`Move ${labels.get(key) ?? key} up`} onClick={() => movePriority(index, -1)}>Up</button>
                      <button type="button" className="studio-text-btn" disabled={index === priority.length - 1}
                        aria-label={`Move ${labels.get(key) ?? key} down`} onClick={() => movePriority(index, 1)}>Down</button>
                      <button type="button" className="studio-text-btn"
                        aria-label={`Remove ${labels.get(key) ?? key} from priority`} onClick={() => removePriority(key)}>Remove</button>
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {addable.length > 0 && (
              <label className="upi-policy-add" htmlFor="upi-priority-add">
                <span>Add route to priority</span>
                <select
                  id="upi-priority-add"
                  value=""
                  onChange={(e) => { addPriority(e.target.value); }}
                >
                  <option value="">Choose a route…</option>
                  {addable.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              </label>
            )}
            {routeOptions.length === 0 && (
              <p className="studio-hint">No active own UPI IDs or connected UPI providers were found for this workspace. Add them before building a priority list.</p>
            )}
          </div>

          <label className="upi-policy-check">
            <input
              type="checkbox"
              checked={allowDegraded}
              onChange={(e) => { setAllowDegraded(e.target.checked); setSavedMessage(null); setPreview(null); }}
            />
            <span>Allow degraded routes as cold-start fallback (unknown/degraded routes never outrank proven healthy routes)</span>
          </label>

          {formError && <p className="studio-warning" role="alert">{formError}</p>}
          {saveError && <p className="studio-warning" role="alert">{saveError}</p>}
          {savedMessage && <p className="studio-hint" role="status">{savedMessage}</p>}

          <div className="upi-policy-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={saving || Boolean(formError)}>
              {saving ? "Saving…" : "Save policy"}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void runPreview()}
              disabled={previewLoading || Boolean(formError)}
            >
              {previewLoading ? "Evaluating…" : (data.source === "live" ? "Preview shadow decision (LIVE · saved policy)" : "Preview shadow decision (DEMO)")}
            </button>
            <span className="studio-muted">Preview never creates a payment.</span>
          </div>

          {data.source === "live" && (
            <p className="studio-hint">
              Live preview evaluates the saved policy against actual platform data. Save draft
              changes first; previewing records a shadow decision and never creates a payment or
              changes checkout.
            </p>
          )}
          {previewError && <p className="studio-warning" role="alert">{previewError}</p>}
          {preview?.decision && (
            <div className="upi-policy-preview" role="region" aria-label="Shadow routing preview">
              <div className="studio-panel-head-row">
                <div>
                  <h3>Shadow preview result</h3>
                  <p>{preview.label ?? "DEMO shadow preview — simulated route data; live routing is unchanged."}</p>
                </div>
                <span className="studio-mini-pill">
                  {preview.simulated === false ? "REAL data · preview only" : "DEMO simulated · no live effect"}
                </span>
              </div>
              <p className="studio-hint">
                Mode: <strong>{MODE_LABELS[preview.decision.mode]}</strong> · Reason: {preview.decision.selectionReason}
                {preview.decision.coldStart ? " · cold start (no performance claim)" : ""} · Sample order: {inr(preview.amountMinor ?? null)}
              </p>
              {preview.decision.chosen ? (
                <div className="upi-policy-chosen">
                  <p><strong>Chosen route:</strong> {labelFor(preview.decision.chosen.routeKey)}</p>
                  <p>
                    Expected net after declared fee: <strong>{inr(preview.decision.chosen.expectedNetMinor)}</strong> ·
                    Verified success: <strong>{pct(preview.decision.chosen.verifiedSuccessRate)}</strong> over {preview.decision.chosen.verifiedDecided} decided
                    {preview.decision.chosen.verifiedPending > 0 ? ` (${preview.decision.chosen.verifiedPending} pending excluded)` : ""} ·
                    Expected value: <strong>{inr(preview.decision.chosen.expectedValue)}</strong>
                  </p>
                  <p className="studio-muted">{preview.decision.explanation}</p>
                </div>
              ) : (
                <p className="studio-warning" role="alert">No eligible route: {preview.decision.explanation}</p>
              )}
              <div className="upi-policy-table-wrap">
                <table className="upi-policy-table">
                  <thead>
                    <tr>
                      <th>Route</th>
                      <th>Status</th>
                      <th>Estimated fee</th>
                      <th>Verified success</th>
                      <th>Expected net</th>
                      <th>Expected value</th>
                      <th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.decision.evaluations.map((e) => (
                      <tr key={e.routeKey} className={e.routeKey === selectedKey ? "is-selected" : undefined}>
                        <td data-label="Route">{labelFor(e.routeKey)}</td>
                        <td data-label="Status">
                          {e.routeKey === selectedKey ? "Selected" : e.eligible ? "Eligible" : "Excluded"}
                        </td>
                        <td data-label="Estimated fee">{inr(e.estimatedFeeMinor)}</td>
                        <td data-label="Verified success">
                          {pct(e.verifiedSuccessRate)}
                          {e.verifiedSuccessRate !== null ? ` (${e.verifiedDecided} decided)` : ""}
                          {!e.sampleSufficient && e.eligible ? " · insufficient history" : ""}
                        </td>
                        <td data-label="Expected net">{inr(e.expectedNetMinor)}</td>
                        <td data-label="Expected value">{inr(e.expectedValue)}</td>
                        <td data-label="Reason">{e.excludedReasons.length > 0 ? e.excludedReasons.join(", ") : e.eligible ? (e.sampleSufficient ? "Proven healthy" : "Eligible · cold start") : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {preview.simulated === false ? (
                <>
                  {preview.notes && preview.notes.length > 0 && (
                    <ul className="upi-policy-notes">
                      {preview.notes.map((note) => <li key={note}>{note}</li>)}
                    </ul>
                  )}
                  <p className="studio-hint"><strong>REAL data preview:</strong> uses actual platform permissions, declared fees and verified ledger outcomes. This preview record is <strong>applied_live = false</strong> and does not create a payment or change checkout.</p>
                </>
              ) : (
                <p className="studio-hint"><strong>DEMO simulated preview:</strong> route fees, outcomes, permissions and health are simulated fixtures. It is not live provider data and does not alter checkout or routing.</p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
