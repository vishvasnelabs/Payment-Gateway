import { useMemo, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { useApi } from "../api.js";
import { ErrorState } from "../components.js";
import { ProviderLogo } from "../ProviderBrand.js";

/**
 * Dedicated connected-provider detail page opened from Configuration.
 * Read-only: five tabs for Overview, Performance, Payment Methods & Capabilities,
 * Fees & Settlement and Technical Details & Governance. Every missing capability,
 * fee or verification is shown with an explicit state instead of an invented value.
 */

type CapabilityState = "supported" | "not_supported" | "not_verified" | "not_configured";
interface ProviderCapability { id: string; label: string; state: CapabilityState; note: string; source: string; }
interface ProviderPerformanceSummary {
  windowDays: number; transactionCount: number; decided: number; succeeded: number; failed: number;
  successRatePct: number | null; sampleStatus: "sufficient" | "thin" | "none";
  processedAmountMinor: number; succeededAmountMinor: number;
  estimatedCostMinor: number | null; costPer100CollectedPaise: number | null;
  lastTransactionAt: string | null;
}
interface ProviderTrendPoint {
  date: string; transactions: number; succeeded: number; failed: number;
  processedAmountMinor: number; successRatePct: number | null;
}
interface ProviderMethodPerformance {
  id: string; label: string; state: CapabilityState;
  transactionCount: number; decided: number; succeeded: number; failed: number;
  successRatePct: number | null; sampleStatus: "sufficient" | "thin" | "none";
  processedAmountMinor: number; succeededAmountMinor: number;
  estimatedCostMinor: number | null; note: string;
}
interface ProviderSetupRole {
  setupId: string; setupName: string; kindLabel: string; isActive: boolean; roles: string[];
}
interface ProviderSetupPerformance extends ProviderSetupRole {
  transactionCount: number | null; successRatePct: number | null; estimatedCostMinor: number | null; note: string;
}
interface ProviderFeesDetail {
  status: "configured" | "not_configured" | "unavailable";
  rateBps: number | null; fixedPaise: number | null;
  ratePctLabel: string | null; fixedLabel: string; feeLabel: string;
  source: string; declaredBy: string; declaredAt: string;
  methodRates: Array<{ method: string; label: string; state: "not_configured" | "configured"; note: string }>;
  taxes: { state: CapabilityState; label: string; note: string };
  estimatedCostMinor: number | null; costPer100CollectedPaise: number | null;
  margin: { sampleAmount: string; estimatedFee: string; estimatedNet: string; marginPercent: string; note: string } | null;
  settlement: { state: "verified" | "not_verified"; label: string; value: string; note: string };
  refundFee: { state: CapabilityState; label: string; note: string };
  chargebackFee: { state: CapabilityState; label: string; note: string };
  calculator: { configured: boolean; rateBps: number | null; fixedPaise: number | null; note: string };
}
interface ProviderRecommendationDetail {
  bestFor: Array<{ method: string; methodLabel: string; reason: string; rank: number; costPer100CollectedPaise: number | null; successRatePct: number | null; decided: number; soleEligible: boolean }>;
  considerOthers: Array<{ method: string; methodLabel: string; reason: string }>;
  notSupported: Array<{ method: string; methodLabel: string; reason: string }>;
  rationale: string; evidenceNote: string;
}
interface ProviderIntelDetail {
  windowDays: number; windowLabel: string; providerRole: string;
  performance: ProviderPerformanceSummary;
  trend: ProviderTrendPoint[];
  byMethod: ProviderMethodPerformance[];
  bySetup: ProviderSetupPerformance[];
  setupAttributionRecorded: boolean;
  capabilities: { items: ProviderCapability[]; note: string };
  fees: ProviderFeesDetail;
  governance: {
    credentials: { state: CapabilityState; label: string; note: string; items: Array<{ id: string; label: string; hint: string; state: "configured" | "not_configured" }> };
    integration: { connector: string; api: string; webhooks: string; capabilities: string[] };
    permissions: ProviderDetailPayload["permissions"];
    environment: { label: string; connectionStatus: string; connectedAt: string; verifiedAt: string; expiresOn: string; evidenceRef: string; connectorAccountId: string; connectorLabel: string; note: string };
    limitations: string[];
  };
  recommendation: ProviderRecommendationDetail;
  activeSetups: ProviderSetupRole[];
  setupsAvailable: boolean;
  definitions: { successRate: string; processingCost: string; sampleThreshold: number };
}
interface ProviderDetailPayload {
  source: "demo" | "live";
  providerKey: string;
  header: {
    key: string; name: string; logo: string | null;
    logoTone: "blue" | "purple" | "green" | "slate";
    category: "payment_provider" | "collection_service";
    categoryLabel: string; description: string;
    connectionStatusLabel: string;
    environment: "test" | "live" | "mixed" | "not_recorded";
    environmentLabel: string;
  };
  basic: { region: string; note: string; sourceNote: string };
  connection: Array<{ label: string; value: string }>;
  coverage: { countries: string; currencies: string; note: string };
  methods: Array<{ id: string; label: string; statusNote: string }>;
  performance: {
    status: "measured" | "insufficient" | "no_history" | "not_measured" | "unavailable";
    label: string; successRate: string; sample: string; window: string; note: string;
  };
  fees: {
    status: "configured" | "not_configured" | "unavailable";
    label: string; declaredBy: string; declaredAt: string; sourceNote: string;
    margin: { sampleAmount: string; estimatedFee: string; estimatedNet: string; marginPercent: string; note: string } | null;
  };
  settlement: { label: string; value: string };
  refunds: { label: string; value: string };
  chargebacks: { label: string; value: string };
  integration: { capabilities: string[]; apiSupport: string; webhookSupport: string };
  permissions: {
    status: "available" | "unavailable" | "not_applicable";
    items: Array<{
      id: string; method: string; flow: string; action: string; status: string;
      evidenceKind: string | null; evidenceRef: string | null;
      effectiveFrom: string | null; expiresOn: string | null; mode: string | null;
    }>;
    note: string;
  };
  requirements: {
    credentials: Array<{ id: string; label: string; hint: string }>;
    dashboard: { label: string; url: string } | null;
    configuration: Array<{ label: string; value: string }>;
    note: string;
  };
  limitations: string[];
  upi?: {
    activeCount: number;
    accounts: Array<{
      id: string; vpa: string; label: string; holderName: string;
      statusLabel: string; acceptingLabel: string; defaultLabel: string;
      evidenceLabel: string; evidenceRef: string; verifier: string;
      createdAtLabel: string; revokedAtLabel: string;
      limitLabel: string; usedTodayLabel: string;
    }>;
    autoSwitchLabel: string;
    verificationNote: string;
    managePath: string;
  };
  intel?: ProviderIntelDetail;
  related?: { recommendation: ProviderRecommendationDetail; activeSetups: ProviderSetupRole[] };
}

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "performance", label: "Performance" },
  { id: "methods", label: "Payment Methods & Capabilities" },
  { id: "fees", label: "Fees & Settlement" },
  { id: "technical", label: "Technical Details & Governance" },
] as const;
type TabId = typeof TABS[number]["id"];
const PERIODS = [7, 30, 90] as const;

function FlaskIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 3h6M10 3v6.5L4.5 19a1.5 1.5 0 0 0 1.3 2.2h12.4a1.5 1.5 0 0 0 1.3-2.2L14 9.5V3" />
      <path d="M7.3 15h9.4" />
    </svg>
  );
}
function CheckCircleIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.7 7.7-5.4 5.4a1 1 0 0 1-1.4 0L7.3 12.5a1 1 0 1 1 1.4-1.4l1.9 1.9 4.7-4.7a1 1 0 1 1 1.4 1.4Z" />
    </svg>
  );
}
function LayersIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 12 9 5 9-5M3 16l9 5 9-5" />
    </svg>
  );
}
function BackArrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </svg>
  );
}
function InfoIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  );
}
function ArrowRightIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function money(minor: number | null | undefined, decimals = true): string {
  if (minor === null || minor === undefined) return "—";
  return `₹${(minor / 100).toLocaleString("en-IN", {
    minimumFractionDigits: decimals ? 2 : 0,
    maximumFractionDigits: decimals ? 2 : 0,
  })}`;
}
function numberLabel(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("en-IN");
}
function per100(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "—";
  return `₹${(paise / 100).toFixed(2)}`;
}
function dateTime(value: string | null | undefined, fallback = "Not recorded"): string {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}
function shortDate(value: string | null | undefined, fallback = "Not recorded"): string {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
function sampleLabel(status: "sufficient" | "thin" | "none"): string {
  return status === "sufficient" ? "Sufficient sample" : status === "thin" ? "Thin sample — insight only" : "No decided payments";
}

function StateBadge({ state }: { state: CapabilityState }) {
  const label = state === "supported" ? "Supported" : state === "not_supported" ? "Not Supported" : state === "not_configured" ? "Not Configured" : "Not Verified";
  return <span className={`pintel-state is-${state.replace(/_/g, "-")}`}>{label}</span>;
}

function InfoRows({ rows }: { rows: Array<{ label: string; value: string }> }) {
  return (
    <dl className="pdir-info-rows">
      {rows.map((r) => (
        <div key={r.label}>
          <dt>{r.label}</dt>
          <dd>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function DetailSkeleton() {
  return (
    <div className="pdir-detail-page" role="status" aria-label="Loading provider details">
      <div className="pdir-detail-skel-head">
        <div className="pdir-skel pdir-skel-detail-logo" />
        <div className="pdir-detail-skel-copy">
          <div className="pdir-skel pdir-skel-line pdir-skel-short" />
          <div className="pdir-skel pdir-skel-title" />
          <div className="pdir-skel pdir-skel-line" />
          <div className="pdir-skel pdir-skel-line pdir-skel-short" />
        </div>
      </div>
      <div className="pdir-sections">
        {[0, 1, 2, 3].map((i) => (
          <div className="pdir-section pdir-skel-section" key={i} aria-hidden="true">
            <div className="pdir-skel pdir-skel-line pdir-skel-short" />
            <div className="pdir-skel pdir-skel-line" />
            <div className="pdir-skel pdir-skel-line" />
            <div className="pdir-skel pdir-skel-line pdir-skel-short" />
          </div>
        ))}
      </div>
      <span className="pdir-sr-only">Loading provider details…</span>
    </div>
  );
}

function TrendChart({ points }: { points: ProviderTrendPoint[] }) {
  const hasData = points.some((p) => p.transactions > 0);
  if (!hasData) {
    return (
      <div className="pintel-chart-empty">
        <InfoIcon />
        <span>No transactions in this window, so there is no trend to chart.</span>
      </div>
    );
  }
  const W = 720, H = 196, left = 38, right = 16, top = 14, bottom = 38;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const maxCount = Math.max(1, ...points.map((p) => p.transactions));
  const slot = plotW / Math.max(1, points.length);
  const barW = Math.max(2, slot * 0.58);
  const yCount = (v: number) => top + plotH - (v / maxCount) * plotH;
  const yRate = (v: number) => top + plotH - (v / 100) * plotH;
  const linePoints = points.map((p, i) => p.successRatePct === null ? null : `${(left + slot * i + slot / 2).toFixed(1)},${yRate(p.successRatePct).toFixed(1)}`).filter(Boolean).join(" ");
  const ticks = [0, 0.5, 1].map((f) => Math.round(maxCount * f));
  const indexLabels = [0, Math.floor((points.length - 1) / 2), points.length - 1];
  return (
    <div className="pintel-trend-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Daily succeeded and failed payments with success-rate trend">
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={left} x2={W - right} y1={yCount(t)} y2={yCount(t)} stroke="#EAECF0" strokeDasharray="3 4" />
            <text x={left - 8} y={yCount(t) + 3} textAnchor="end" fontSize="9" fill="#667085">{t}</text>
          </g>
        ))}
        <text x={left - 8} y={top - 4} textAnchor="end" fontSize="9" fill="#667085">0%</text>
        <text x={left - 8} y={yRate(100) + 3} textAnchor="end" fontSize="9" fill="#667085">100%</text>
        {points.map((p, i) => {
          const x = left + slot * i + (slot - barW) / 2;
          const succH = (p.succeeded / maxCount) * plotH;
          const failH = (p.failed / maxCount) * plotH;
          const totalH = (p.transactions / maxCount) * plotH;
          return (
            <g key={p.date}>
              <title>{`${p.date}: ${p.transactions} transactions, ${p.succeeded} succeeded, ${p.failed} failed, ${money(p.processedAmountMinor, false)} processed${p.successRatePct === null ? "" : `, ${p.successRatePct}% success`}`}</title>
              <rect x={x} y={top + plotH - succH} width={barW} height={Math.max(0, succH)} rx={Math.max(1, Math.min(2, barW / 4))} fill="#12B76A" opacity="0.82" />
              <rect x={x} y={top + plotH - totalH} width={barW} height={Math.max(0, failH)} rx={Math.max(1, Math.min(2, barW / 4))} fill="#F97066" opacity="0.75" />
            </g>
          );
        })}
        {linePoints && <polyline points={linePoints} fill="none" stroke="#1570EF" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
        {points.map((p, i) => p.successRatePct === null ? null : (
          <circle key={p.date} cx={left + slot * i + slot / 2} cy={yRate(p.successRatePct)} r="2.2" fill="#1570EF" stroke="#fff" strokeWidth="1" />
        ))}
        <line x1={left} x2={W - right} y1={top + plotH} y2={top + plotH} stroke="#D0D5DD" />
        {indexLabels.map((idx, n) => {
          const p = points[idx];
          if (!p) return null;
          const pos = left + slot * idx + slot / 2;
          const anchor = n === 0 ? "start" : n === 2 ? "end" : "middle";
          return <text key={idx} x={pos} y={H - 14} textAnchor={anchor} fontSize="9.5" fill="#667085">{p.date === "Undated" ? "Undated" : p.date.slice(5)}</text>;
        })}
      </svg>
      <div className="pintel-chart-legend">
        <span><i className="is-succeeded" /> Succeeded</span>
        <span><i className="is-failed" /> Failed</span>
        <span><i className="is-rate" /> Success rate</span>
      </div>
    </div>
  );
}

function FeeCalculator({ fees }: { fees: ProviderFeesDetail }) {
  const [amount, setAmount] = useState("1499");
  const [method, setMethod] = useState(fees.methodRates[0]?.method ?? "default");
  const parsed = Number(amount);
  const amountMinor = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : null;
  const configured = fees.calculator.configured && fees.calculator.rateBps !== null && fees.calculator.fixedPaise !== null;
  const feeMinor = configured && amountMinor !== null
    ? Math.round((amountMinor * fees.calculator.rateBps!) / 10_000) + fees.calculator.fixedPaise!
    : null;
  const netMinor = feeMinor !== null && amountMinor !== null ? amountMinor - feeMinor : null;
  const effectivePct = feeMinor !== null && amountMinor ? (feeMinor / amountMinor) * 100 : null;
  return (
    <div className="pintel-calculator">
      <div className="pintel-calculator-head">
        <div>
          <h3>Transaction fee calculator</h3>
          <p>Estimate the declared provider fee on an order. Estimates only — not an invoice.</p>
        </div>
        <span className="pintel-readonly-tag">Estimate</span>
      </div>
      {!configured ? (
        <div className="pintel-empty-inline">
          <StateBadge state="not_configured" />
          <span>{fees.calculator.note}</span>
        </div>
      ) : (
        <>
          <div className="pintel-calc-controls">
            <label>
              <span>Order amount (₹)</span>
              <input
                type="number"
                min="1"
                step="1"
                inputMode="decimal"
                value={amount}
                aria-label="Order amount in rupees"
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <label>
              <span>Payment method</span>
              <select aria-label="Calculation payment method" value={method} onChange={(e) => setMethod(e.target.value)}>
                {fees.methodRates.length === 0 ? <option value="default">All supported methods</option> : fees.methodRates.map((m) => (
                  <option key={m.method} value={m.method}>{m.label}</option>
                ))}
              </select>
            </label>
          </div>
          {amountMinor === null || feeMinor === null || netMinor === null ? (
            <p className="pintel-muted">Enter a valid order amount to calculate the estimated fee.</p>
          ) : (
            <div className="pintel-calc-results" aria-live="polite">
              <div><span>Order amount</span><strong>{money(amountMinor)}</strong></div>
              <div><span>Estimated fee</span><strong>{money(feeMinor)}</strong></div>
              <div><span>Estimated net</span><strong>{money(netMinor)}</strong></div>
              <div><span>Effective rate</span><strong>{effectivePct?.toFixed(2)}%</strong></div>
            </div>
          )}
          <p className="pintel-section-note">{fees.calculator.note}</p>
        </>
      )}
    </div>
  );
}

function LegacySections({ d }: { d: ProviderDetailPayload }) {
  const p = d.performance;
  const perfTone = p.status === "measured" ? "is-good" : p.status === "insufficient" || p.status === "unavailable" ? "is-muted" : "is-neutral";
  return (
    <div className="pdir-sections">
      <section className="pdir-section" aria-labelledby="pdir-section-info">
        <h2 id="pdir-section-info">Provider information</h2>
        <InfoRows rows={[
          { label: "Provider", value: d.header.name },
          { label: "Category", value: d.header.categoryLabel },
          { label: "Region", value: d.basic.region },
          { label: "Catalogue note", value: d.basic.note },
        ]} />
        <p className="pdir-section-note">{d.basic.sourceNote}</p>
      </section>
      <section className="pdir-section" aria-labelledby="pdir-section-connection">
        <h2 id="pdir-section-connection">Connection and account status</h2>
        <InfoRows rows={d.connection} />
      </section>
      {d.upi && (
        <section className="pdir-section pdir-section-wide" aria-labelledby="pdir-section-upi-accounts">
          <div className="pdir-section-head-row">
            <div>
              <h2 id="pdir-section-upi-accounts">Connected UPI accounts</h2>
              <p className="pdir-section-note">{d.upi.activeCount} active accepting account{d.upi.activeCount === 1 ? "" : "s"} · Auto-switch: {d.upi.autoSwitchLabel}</p>
            </div>
            <Link to={d.upi.managePath} className="btn btn-secondary">Manage UPI collections</Link>
          </div>
          <div className="pdir-table-wrap">
            <table className="pdir-table pdir-upi-table">
              <thead>
                <tr>
                  <th>UPI ID</th><th>Label / holder</th><th>Status</th><th>Accepting</th>
                  <th>Evidence</th><th>Verifier</th><th>Daily limit</th><th>Used today</th>
                </tr>
              </thead>
              <tbody>
                {d.upi.accounts.map((a) => (
                  <tr key={a.id}>
                    <td data-label="UPI ID"><span className="pdir-mono">{a.vpa}</span>{a.defaultLabel && <span className="pdir-mini-badge">{a.defaultLabel}</span>}</td>
                    <td data-label="Label / holder">{a.label}<span className="pdir-cell-sub">{a.holderName}</span></td>
                    <td data-label="Status"><span className={`pdir-small-pill ${a.statusLabel === "Active" ? "is-good" : "is-muted"}`}>{a.statusLabel}</span><span className="pdir-cell-sub">Created {a.createdAtLabel}{a.revokedAtLabel !== "—" ? ` · Revoked ${a.revokedAtLabel}` : ""}</span></td>
                    <td data-label="Accepting">{a.acceptingLabel}</td>
                    <td data-label="Evidence">{a.evidenceLabel}<span className="pdir-cell-sub">{a.evidenceRef}</span></td>
                    <td data-label="Verifier">{a.verifier}</td>
                    <td data-label="Daily limit">{a.limitLabel}</td>
                    <td data-label="Used today">{a.usedTodayLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="pdir-section-note">{d.upi.verificationNote}</p>
        </section>
      )}
      <section className="pdir-section" aria-labelledby="pdir-section-coverage">
        <h2 id="pdir-section-coverage">Supported countries and currencies</h2>
        <InfoRows rows={[
          { label: "Supported countries", value: d.coverage.countries || "Not available" },
          { label: "Supported currencies", value: d.coverage.currencies || "Not available" },
        ]} />
        <p className="pdir-section-note">{d.coverage.note}</p>
      </section>
      <section className="pdir-section" aria-labelledby="pdir-section-methods">
        <h2 id="pdir-section-methods">Supported payment methods</h2>
        {d.methods.length === 0 ? (
          <p className="pdir-empty-value">Not available — no connected payment method is recorded.</p>
        ) : (
          <ul className="pdir-method-list">
            {d.methods.map((m) => (
              <li key={m.id}>
                <div className="pdir-method-name"><strong>{m.label}</strong><span className="pdir-small-pill is-good">Supported</span></div>
                <p className="pdir-method-note">{m.statusNote}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="pdir-section" aria-labelledby="pdir-section-performance">
        <h2 id="pdir-section-performance">Transaction performance</h2>
        <div className="pdir-stat-grid">
          <div><span className="pdir-stat-label">Status</span><strong className={`pdir-status-text ${perfTone}`}>{p.label}</strong></div>
          <div><span className="pdir-stat-label">Success rate</span><strong>{p.successRate}</strong></div>
          <div><span className="pdir-stat-label">Decided payments</span><strong>{p.sample}</strong></div>
          <div><span className="pdir-stat-label">Window</span><strong>{p.window}</strong></div>
        </div>
        <p className="pdir-section-note">{p.note}</p>
      </section>
      <section className="pdir-section" aria-labelledby="pdir-section-fees">
        <h2 id="pdir-section-fees">Transaction fees and estimated margin</h2>
        <InfoRows rows={[
          { label: "Fee structure", value: d.fees.label },
          { label: "Declared by", value: d.fees.declaredBy },
          { label: "Declared at", value: d.fees.declaredAt },
        ]} />
        {d.fees.margin ? (
          <div className="pdir-margin-card">
            <div className="pdir-margin-head">Estimated merchant margin <span>Sample order {d.fees.margin.sampleAmount}</span></div>
            <div className="pdir-stat-grid pdir-stat-grid-3">
              <div><span className="pdir-stat-label">Estimated fee</span><strong>{d.fees.margin.estimatedFee}</strong></div>
              <div><span className="pdir-stat-label">Estimated net</span><strong>{d.fees.margin.estimatedNet}</strong></div>
              <div><span className="pdir-stat-label">Margin</span><strong>{d.fees.margin.marginPercent}</strong></div>
            </div>
            <p className="pdir-section-note">{d.fees.margin.note}</p>
          </div>
        ) : (
          <p className="pdir-empty-value">Estimated margin: Not available — fee is not configured or could not be loaded.</p>
        )}
        <p className="pdir-section-note">{d.fees.sourceNote}</p>
      </section>
      <section className="pdir-section" aria-labelledby="pdir-section-settlement">
        <h2 id="pdir-section-settlement">Settlement information</h2>
        <p className="pdir-body-copy">{d.settlement.value}</p>
      </section>
      <section className="pdir-section" aria-labelledby="pdir-section-refunds">
        <h2 id="pdir-section-refunds">Refunds and chargebacks</h2>
        <InfoRows rows={[
          { label: d.refunds.label, value: d.refunds.value },
          { label: d.chargebacks.label, value: d.chargebacks.value },
        ]} />
      </section>
      <section className="pdir-section" aria-labelledby="pdir-section-api">
        <h2 id="pdir-section-api">API and webhook capabilities</h2>
        <div className="pdir-chip-list">
          {d.integration.capabilities.map((c) => <span className="pdir-info-chip" key={c}>{c}</span>)}
        </div>
        <InfoRows rows={[
          { label: "API support", value: d.integration.apiSupport },
          { label: "Webhook support", value: d.integration.webhookSupport },
        ]} />
      </section>
      <section className="pdir-section pdir-section-wide" aria-labelledby="pdir-section-permissions">
        <h2 id="pdir-section-permissions">Provider permissions and status</h2>
        {d.permissions.status === "available" && d.permissions.items.length > 0 ? (
          <>
            <div className="pdir-table-wrap">
              <table className="pdir-table">
                <thead>
                  <tr><th>Method</th><th>Flow</th><th>Action</th><th>Status</th><th>Environment</th><th>Evidence</th><th>Effective</th><th>Expires</th></tr>
                </thead>
                <tbody>
                  {d.permissions.items.map((item) => (
                    <tr key={item.id}>
                      <td data-label="Method">{item.method}</td>
                      <td data-label="Flow">{item.flow}</td>
                      <td data-label="Action">{item.action}</td>
                      <td data-label="Status"><span className="pdir-small-pill is-good">{item.status}</span></td>
                      <td data-label="Environment">{item.mode ?? "Not recorded"}</td>
                      <td data-label="Evidence">{item.evidenceKind ?? "Not recorded"}<span className="pdir-cell-sub">{item.evidenceRef ?? "Not recorded"}</span></td>
                      <td data-label="Effective">{item.effectiveFrom ?? "Not recorded"}</td>
                      <td data-label="Expires">{item.expiresOn ?? "Not recorded"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="pdir-section-note">{d.permissions.note}</p>
          </>
        ) : (
          <p className="pdir-body-copy">{d.permissions.status === "unavailable" ? "Not available — " : d.permissions.status === "not_applicable" ? "Not applicable — " : "No active permission recorded — "}{d.permissions.note}</p>
        )}
      </section>
      <section className="pdir-section" aria-labelledby="pdir-section-requirements">
        <h2 id="pdir-section-requirements">Required credentials and connection configuration</h2>
        {d.requirements.credentials.length > 0 ? (
          <ul className="pdir-cred-list">
            {d.requirements.credentials.map((c) => (
              <li key={c.id}>
                <span className="pdir-cred-label">{c.label}{c.id !== c.label ? <code>{c.id}</code> : null}</span>
                <span className="pdir-cred-hint">{c.hint}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pdir-empty-value">No API credentials are required for this connection.</p>
        )}
        {d.requirements.dashboard && (
          <p className="pdir-dashboard-link">
            <a href={d.requirements.dashboard.url} target="_blank" rel="noreferrer noopener">{d.requirements.dashboard.label} ↗</a>
          </p>
        )}
        <InfoRows rows={d.requirements.configuration} />
        <p className="pdir-section-note">{d.requirements.note} Secret values are never shown on this page.</p>
      </section>
      <section className="pdir-section" aria-labelledby="pdir-section-limitations">
        <h2 id="pdir-section-limitations">Limitations and unavailable capabilities</h2>
        <ul className="pdir-limit-list">
          {d.limitations.map((l) => <li key={l}>{l}</li>)}
        </ul>
      </section>
    </div>
  );
}

export function ProviderDetail() {
  const { providerKey } = useParams<{ providerKey: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const requestedTab = searchParams.get("tab");
  const initialTab: TabId = TABS.some((t) => t.id === requestedTab) ? requestedTab as TabId : "overview";
  const [tab, setTab] = useState<TabId>(initialTab);
  const requestedDays = Number(searchParams.get("days"));
  const days: number = (PERIODS as readonly number[]).includes(requestedDays) ? requestedDays : 30;
  const res = useApi<ProviderDetailPayload>(`/api/configuration/providers/${encodeURIComponent(providerKey ?? "")}?days=${days}`);
  const d = res.data;
  const isDemo = (d?.source ?? "demo") === "demo";
  const stateFrom = (location.state as { fromConfiguration?: unknown } | null)?.fromConfiguration;
  const backTo = typeof stateFrom === "string" && /^\/connectors\/configuration(\?|$)/.test(stateFrom)
    ? stateFrom
    : "/connectors/configuration";
  const setDays = (next: number) => {
    const params = new URLSearchParams(searchParams);
    if (next === 30) params.delete("days"); else params.set("days", String(next));
    setSearchParams(params, { replace: true });
  };
  const changeTab = (next: TabId) => {
    setTab(next);
    const params = new URLSearchParams(searchParams);
    params.set("tab", next);
    setSearchParams(params, { replace: true });
  };
  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, current: TabId) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const idx = TABS.findIndex((t) => t.id === current);
    const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : event.key === "ArrowRight" ? (idx + 1) % TABS.length : (idx - 1 + TABS.length) % TABS.length;
    changeTab(TABS[nextIndex]!.id);
  };

  const crumb = (
    <p className="crumb">
      <Link to="/">Home</Link> / <Link to="/connectors">Connectors</Link> /{" "}
      <Link to={backTo}>Configuration</Link> /{" "}
      <span className="pdir-crumb-current" aria-current={d ? "page" : undefined}>{d?.header.name ?? "Provider details"}</span>
    </p>
  );

  const topBar = (
    <div className="pdir-detail-top">
      <Link to={backTo} className="pdir-back-link">
        <BackArrow /> Back to Configuration
      </Link>
      {d && (
        <div className="pintel-detail-top-side">
          <div className="pintel-period" role="group" aria-label="Reporting period">
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                className={`pintel-period-btn${days === p ? " is-active" : ""}`}
                aria-pressed={days === p}
                onClick={() => setDays(p)}
              >
                last {p} days
              </button>
            ))}
          </div>
          <span
            className={`pdir-env-pill ${isDemo ? "is-demo" : "is-live"}`}
            title={isDemo ? "Demo environment — demo provider data." : "Live environment — live workspace data."}
          >
            <FlaskIcon />
            {isDemo ? "Demo environment" : "Live environment"}
          </span>
        </div>
      )}
    </div>
  );

  if (res.state === "loading" && !d) {
    return (
      <div className="pdir-page pdir-detail-page-wrap">
        <div className="page-head pdir-detail-crumb-only">{crumb}</div>
        {topBar}
        <DetailSkeleton />
      </div>
    );
  }

  if (res.state === "error" || !d) {
    return (
      <div className="pdir-page pdir-detail-page-wrap">
        <div className="page-head pdir-detail-crumb-only">{crumb}</div>
        {topBar}
        <div className="card pdir-state-card">
          <ErrorState
            title="Provider details are not available"
            message={res.error ?? "This provider is not connected in this workspace or could not be loaded."}
            onRetry={() => res.reload()}
          />
        </div>
      </div>
    );
  }

  const h = d.header;
  const intel = d.intel;

  const header = (
    <header className="pdir-detail-head pintel-detail-header">
      <div className={`pdir-detail-hero pdir-tone-${h.logoTone}`}>
        <ProviderLogo name={h.name} logo={h.logo} logoTone={h.logoTone} variant="detail" />
      </div>
      <div className="pdir-detail-head-body">
        <div className="pdir-detail-title-row">
          <h1>{h.name}</h1>
          <span className="pdir-status-pill is-connected"><CheckCircleIcon /> {h.connectionStatusLabel}</span>
        </div>
        <div className="pdir-detail-badges">
          <span className={`pdir-category-pill ${h.category === "collection_service" ? "is-collection" : "is-payment"}`}>{h.categoryLabel}</span>
          <span className="pdir-detail-env"><LayersIcon /> {h.environmentLabel}</span>
          {intel && <span className="pintel-role-pill">{intel.providerRole}</span>}
        </div>
        <p className="pdir-detail-desc">{h.description}</p>
      </div>
    </header>
  );

  if (!intel) {
    return (
      <div className="pdir-page pdir-detail-page-wrap">
        <div className="page-head pdir-detail-crumb-only">{crumb}</div>
        {topBar}
        {header}
        <LegacySections d={d} />
      </div>
    );
  }

  const perf = intel.performance;
  const fees = intel.fees;
  const rec = intel.recommendation;
  const gov = intel.governance;

  const overviewConnectionLabels = ["Connection status", "Environment", "Connector account ID", "Connector label", "Connected at", "Evidence reference"];
  const overviewConnectionRows = d.connection.length > 0
    ? d.connection.filter((r) => overviewConnectionLabels.includes(r.label)).slice(0, 6)
    : [{ label: "Connection status", value: h.connectionStatusLabel }, { label: "Environment", value: h.environmentLabel }];

  const overviewTab = (
    <div className="pintel-tab-body">
      <section className="pintel-detail-card">
        <div className="pintel-detail-card-head"><h2>Overview</h2><span className="pintel-readonly-tag">Read-only</span></div>
        <div className="pintel-overview-grid">
          <div>
            <h3>Provider information</h3>
            <InfoRows rows={[
              { label: "Provider", value: h.name },
              { label: "Category", value: h.categoryLabel },
              { label: "Region", value: d.basic.region },
              { label: "Environment", value: h.environmentLabel },
              { label: "Catalogue note", value: d.basic.note },
            ]} />
          </div>
          <div>
            <h3>Connection and account status</h3>
            <InfoRows rows={overviewConnectionRows} />
            {d.connection.length > overviewConnectionRows.length && (
              <p className="pdir-section-note">Full verification metadata is available in Technical Details &amp; Governance.</p>
            )}
          </div>
        </div>
        <p className="pdir-section-note">{d.basic.sourceNote}</p>
      </section>

      <section className="pintel-detail-card">
        <div className="pintel-detail-card-head">
          <h2>Transaction volume and outcomes</h2>
          <span className="pintel-window-note">{intel.windowLabel}</span>
        </div>
        <div className="pintel-metric-grid">
          <div className="pintel-metric-box"><span>Transaction volume</span><strong>{numberLabel(perf.transactionCount)}</strong><small>{money(perf.processedAmountMinor)} processed</small></div>
          <div className="pintel-metric-box"><span>Succeeded / failed</span><strong>{numberLabel(perf.succeeded)} / {numberLabel(perf.failed)}</strong><small>{numberLabel(perf.decided)} decided</small></div>
          <div className="pintel-metric-box"><span>Success rate</span><strong>{perf.successRatePct === null ? "—" : `${perf.successRatePct.toFixed(1)}%`}</strong><small>{sampleLabel(perf.sampleStatus)}</small></div>
          <div className="pintel-metric-box"><span>Est. processing cost</span><strong>{money(perf.estimatedCostMinor)}</strong><small>at declared rates</small></div>
          <div className="pintel-metric-box"><span>Cost per ₹100 collected</span><strong>{per100(perf.costPer100CollectedPaise)}</strong><small>estimates only</small></div>
          <div className="pintel-metric-box"><span>Active checkout setups</span><strong>{intel.setupsAvailable ? intel.activeSetups.length : "—"}</strong><small>{intel.setupsAvailable ? (intel.activeSetups.length > 0 ? intel.activeSetups.map((s) => s.setupName).join(", ") : "None active") : "Not available in live mode"}</small></div>
        </div>
        <p className="pdir-section-note">{intel.definitions.successRate} {intel.definitions.processingCost}</p>
      </section>

      <div className="pintel-overview-two">
        <section className="pintel-detail-card">
          <div className="pintel-detail-card-head"><h2>Provider's role in Nelabs</h2></div>
          <p className="pintel-body-copy">{intel.providerRole}. {h.description}</p>
          <div className="pintel-active-setups">
            <h3>Active checkout setups</h3>
            {!intel.setupsAvailable ? (
              <p className="pintel-muted">Checkout setup configuration is not available in live mode yet, so active setup membership is not shown.</p>
            ) : intel.activeSetups.length === 0 ? (
              <p className="pintel-muted">No active checkout setup currently uses {h.name}.</p>
            ) : intel.activeSetups.map((s) => (
              <div className="pintel-setup-row" key={s.setupId}>
                <div><strong>{s.setupName}</strong><span>{s.kindLabel} · Active</span></div>
                <ul>{s.roles.map((r) => <li key={r}>{r}</li>)}</ul>
              </div>
            ))}
          </div>
          <p className="pintel-section-note">
            {d.methods.length > 0 ? `Connected method records: ${d.methods.map((m) => m.label).join(", ")}.` : "No connected payment methods are recorded."}
          </p>
        </section>

        <section className="pintel-detail-card pintel-recommend-card" aria-labelledby="pintel-provider-recommendation">
          <div className="pintel-detail-card-head">
            <h2 id="pintel-provider-recommendation">Nelabs Recommendation</h2>
            <span className="pintel-recommend-badge"><InfoIcon size={13} /> Informational</span>
          </div>
          {rec.bestFor.length > 0 ? (
            <div className="pintel-best-for">
              <h3>Best suited for</h3>
              {rec.bestFor.map((b) => (
                <div className="pintel-best-item" key={b.method}>
                  <div><strong>{b.methodLabel}</strong><span className="pintel-rank-pill">Recommended #{b.rank}</span>{b.soleEligible && <span className="pintel-sole-pill">Sole eligible provider</span>}</div>
                  <p>{b.reason}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="pintel-muted">No payment method currently has enough evidence to recommend {h.name} first.</p>
          )}
          {rec.considerOthers.length > 0 && (
            <div className="pintel-rec-list-compact">
              <h3>Consider other providers for</h3>
              <ul>{rec.considerOthers.map((c) => <li key={c.method}><strong>{c.methodLabel}:</strong> {c.reason}</li>)}</ul>
            </div>
          )}
          {rec.notSupported.length > 0 && (
            <div className="pintel-rec-list-compact">
              <h3>Not supported / not eligible for</h3>
              <ul>{rec.notSupported.map((c) => <li key={c.method}><strong>{c.methodLabel}:</strong> {c.reason}</li>)}</ul>
            </div>
          )}
          <p className="pintel-rec-summary">{rec.rationale}</p>
          <p className="pintel-section-note">{rec.evidenceNote}</p>
          <Link to="/orchestration/routing-rules" className="pintel-text-link">Review routing priority in Routing rules <ArrowRightIcon /></Link>
        </section>
      </div>
    </div>
  );

  const performanceTab = (
    <div className="pintel-tab-body">
      <section className="pintel-detail-card">
        <div className="pintel-detail-card-head">
          <h2>Transaction performance</h2>
          <span className="pintel-window-note">{intel.windowLabel}</span>
        </div>
        <div className="pintel-metric-grid">
          <div className="pintel-metric-box"><span>Transactions</span><strong>{numberLabel(perf.transactionCount)}</strong><small>all attempts in window</small></div>
          <div className="pintel-metric-box"><span>Processed amount</span><strong>{money(perf.processedAmountMinor)}</strong><small>includes failed attempts</small></div>
          <div className="pintel-metric-box"><span>Succeeded</span><strong>{numberLabel(perf.succeeded)}</strong><small>{money(perf.succeededAmountMinor)} collected</small></div>
          <div className="pintel-metric-box"><span>Failed</span><strong>{numberLabel(perf.failed)}</strong><small>{numberLabel(perf.decided)} decided payments</small></div>
          <div className="pintel-metric-box"><span>Success rate</span><strong>{perf.successRatePct === null ? "—" : `${perf.successRatePct.toFixed(1)}%`}</strong><small>{sampleLabel(perf.sampleStatus)}</small></div>
          <div className="pintel-metric-box"><span>Last transaction</span><strong className="is-date">{dateTime(perf.lastTransactionAt, "No transactions")}</strong><small>latest in ledger</small></div>
        </div>
        <p className="pdir-section-note">
          {intel.definitions.successRate} {numberLabel(perf.decided)} decided payments in the window; at least {intel.definitions.sampleThreshold} decided payments are needed before a rate is used for ranking.
        </p>
      </section>

      <section className="pintel-detail-card">
        <div className="pintel-detail-card-head"><h2>Success and failure trends</h2><span className="pintel-window-note">Daily · {intel.windowLabel.toLowerCase()}</span></div>
        <TrendChart points={intel.trend} />
      </section>

      <section className="pintel-detail-card">
        <div className="pintel-detail-card-head"><h2>Performance by payment method</h2></div>
        {intel.byMethod.length === 0 ? (
          <p className="pintel-muted">No payment-method activity is available in this window.</p>
        ) : (
          <div className="pdir-table-wrap">
            <table className="pdir-table pintel-table">
              <thead><tr><th>Method</th><th>Capability</th><th>Transactions</th><th>Success rate</th><th>Processed amount</th><th>Est. cost</th></tr></thead>
              <tbody>
                {intel.byMethod.map((m) => (
                  <tr key={m.id}>
                    <td data-label="Method"><strong>{m.label}</strong><span className="pdir-cell-sub">{m.note}</span></td>
                    <td data-label="Capability"><StateBadge state={m.state} /></td>
                    <td data-label="Transactions">{numberLabel(m.transactionCount)}<span className="pdir-cell-sub">{numberLabel(m.decided)} decided</span></td>
                    <td data-label="Success rate">{m.successRatePct === null ? "—" : `${m.successRatePct.toFixed(1)}%`}<span className="pdir-cell-sub">{sampleLabel(m.sampleStatus)}</span></td>
                    <td data-label="Processed amount">{money(m.processedAmountMinor)}</td>
                    <td data-label="Est. cost">{money(m.estimatedCostMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="pintel-detail-card">
        <div className="pintel-detail-card-head"><h2>Performance by checkout setup</h2></div>
        {!intel.setupsAvailable ? (
          <p className="pintel-muted">Checkout setup configuration is not available in live mode yet, so performance by setup cannot be attributed.</p>
        ) : intel.bySetup.length === 0 ? (
          <p className="pintel-muted">No checkout setup currently includes {h.name}.</p>
        ) : (
          <>
            <div className="pdir-table-wrap">
              <table className="pdir-table pintel-table">
                <thead><tr><th>Checkout setup</th><th>Type</th><th>Provider role</th><th>Transactions</th><th>Success rate</th><th>Note</th></tr></thead>
                <tbody>
                  {intel.bySetup.map((s) => (
                    <tr key={s.setupId}>
                      <td data-label="Checkout setup"><strong>{s.setupName}</strong>{s.isActive && <span className="pintel-active-tag">Active</span>}</td>
                      <td data-label="Type">{s.kindLabel}</td>
                      <td data-label="Provider role">{s.roles.join(", ")}</td>
                      <td data-label="Transactions">Not recorded</td>
                      <td data-label="Success rate">Not recorded</td>
                      <td data-label="Note">{s.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="pintel-section-note">Setup participation is read from the current demo checkout configuration. Per-setup transaction attribution is not recorded in the ledger yet, so no setup-level metrics are invented.</p>
          </>
        )}
      </section>
    </div>
  );

  const methodCaps = intel.capabilities.items.filter((c) => ["upi_collect", "upi_intent", "upi_qr", "card", "netbanking", "hosted_checkout"].includes(c.id));
  const otherCaps = intel.capabilities.items.filter((c) => !["upi_collect", "upi_intent", "upi_qr", "card", "netbanking", "hosted_checkout"].includes(c.id));
  const methodsTab = (
    <div className="pintel-tab-body">
      <section className="pintel-detail-card">
        <div className="pintel-detail-card-head">
          <h2>Payment Methods &amp; Capabilities</h2>
          <span className="pintel-readonly-tag">Metadata-backed</span>
        </div>
        <div className="pintel-state-legend">
          <StateBadge state="supported" /><StateBadge state="not_supported" /><StateBadge state="not_verified" /><StateBadge state="not_configured" />
        </div>
        <p className="pdir-section-note">{intel.capabilities.note}</p>
        <h3 className="pintel-subhead">Supported payment methods</h3>
        {d.methods.length > 0 ? (
          <ul className="pdir-method-list">
            {d.methods.map((m) => (
              <li key={m.id}>
                <div className="pdir-method-name"><strong>{m.label}</strong><StateBadge state="supported" /></div>
                <p className="pdir-method-note">Connected method record. See Performance for outcomes in this window.</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pdir-empty-value">Not available — no connected payment method is recorded.</p>
        )}
        <h3 className="pintel-subhead">UPI flows, methods and hosted checkout</h3>
        <div className="pintel-capability-list">
          {methodCaps.map((c) => (
            <div className="pintel-capability-row" key={c.id}>
              <div className="pintel-capability-name"><strong>{c.label}</strong><StateBadge state={c.state} /></div>
              <p>{c.note}</p>
              <small>Source: {c.source}</small>
            </div>
          ))}
        </div>
      </section>

      <section className="pintel-detail-card">
        <div className="pintel-detail-card-head"><h2>Refunds, chargebacks, API and webhooks</h2></div>
        <div className="pintel-capability-list">
          {otherCaps.map((c) => (
            <div className="pintel-capability-row" key={c.id}>
              <div className="pintel-capability-name"><strong>{c.label}</strong><StateBadge state={c.state} /></div>
              <p>{c.note}</p>
              <small>Source: {c.source}</small>
            </div>
          ))}
        </div>
        <h3 className="pintel-subhead">Supported countries and currencies</h3>
        <InfoRows rows={[
          { label: "Supported countries", value: d.coverage.countries || "Not available" },
          { label: "Supported currencies", value: d.coverage.currencies || "Not available" },
        ]} />
        <p className="pdir-section-note">{d.coverage.note}</p>
        {intel.governance.limitations.length > 0 && (
          <>
            <h3 className="pintel-subhead">Limitations and unavailable capabilities</h3>
            <ul className="pdir-limit-list">
              {intel.governance.limitations.map((l) => <li key={l}>{l}</li>)}
            </ul>
          </>
        )}
      </section>
    </div>
  );

  const feesTab = (
    <div className="pintel-tab-body">
      <section className="pintel-detail-card">
        <div className="pintel-detail-card-head">
          <h2>Fees &amp; Settlement</h2>
          <StateBadge state={fees.status === "configured" ? "supported" : fees.status === "unavailable" ? "not_verified" : "not_configured"} />
        </div>
        {fees.status !== "configured" && (
          <div className="pintel-empty-inline">
            <StateBadge state="not_configured" />
            <span>{fees.status === "unavailable" ? "Fee schedule could not be loaded; no fee or cost estimate is shown." : "No declared fee schedule is recorded for this provider, so no fee estimate is shown."}</span>
          </div>
        )}
        <div className="pintel-metric-grid pintel-metric-grid-4">
          <div className="pintel-metric-box"><span>Estimated processing cost</span><strong>{money(fees.estimatedCostMinor)}</strong><small>{intel.windowLabel}</small></div>
          <div className="pintel-metric-box"><span>Cost per ₹100 collected</span><strong>{per100(fees.costPer100CollectedPaise)}</strong><small>estimate only</small></div>
          <div className="pintel-metric-box"><span>Percentage fee</span><strong>{fees.ratePctLabel ?? "Not Configured"}</strong><small>declared schedule</small></div>
          <div className="pintel-metric-box"><span>Fixed fee</span><strong>{fees.fixedLabel}</strong><small>per successful transaction</small></div>
        </div>
        <div className="pintel-fee-meta">
          <InfoRows rows={[
            { label: "Fee structure", value: fees.feeLabel },
            { label: "Declared by", value: fees.declaredBy },
            { label: "Declared at", value: fees.declaredAt },
            { label: "Source", value: fees.source },
          ]} />
        </div>
        <p className="pdir-section-note">{fees.source}. Estimated cost applies the declared fee to successful payments in the window. Estimate only — not an invoice; taxes and other charges are excluded.</p>
      </section>

      <div className="pintel-fees-two">
        <section className="pintel-detail-card">
          <div className="pintel-detail-card-head"><h2>Method-specific charges and taxes</h2></div>
          <h3 className="pintel-subhead">Method-specific charges</h3>
          {fees.methodRates.length === 0 ? (
            <p className="pintel-muted">No method-specific fee data is recorded.</p>
          ) : (
            <>
              <div className="pintel-fee-list">
                {fees.methodRates.map((m) => (
                  <div className="pintel-fee-row pintel-fee-row-compact" key={m.method}>
                    <div><strong>{m.label}</strong><StateBadge state="not_configured" /></div>
                  </div>
                ))}
              </div>
              <p className="pintel-section-note">No method-specific fee override is recorded; the provider-level declared schedule applies.</p>
            </>
          )}
          <h3 className="pintel-subhead">Applicable taxes</h3>
          <div className="pintel-fee-row">
            <div><strong>Taxes</strong><StateBadge state={fees.taxes.state} /></div>
            <p>{fees.taxes.note}</p>
          </div>
          <h3 className="pintel-subhead">Refund and chargeback fees</h3>
          <div className="pintel-fee-list">
            <div className="pintel-fee-row"><div><strong>Refund fee</strong><StateBadge state={fees.refundFee.state} /></div><p>{fees.refundFee.note}</p></div>
            <div className="pintel-fee-row"><div><strong>Chargeback fee</strong><StateBadge state={fees.chargebackFee.state} /></div><p>{fees.chargebackFee.note}</p></div>
          </div>
        </section>

        <section className="pintel-detail-card">
          <div className="pintel-detail-card-head"><h2>Estimated margin and settlement</h2></div>
          {fees.margin ? (
            <div className="pdir-margin-card">
              <div className="pdir-margin-head">Estimated merchant margin <span>Sample order {fees.margin.sampleAmount}</span></div>
              <div className="pdir-stat-grid pdir-stat-grid-3">
                <div><span className="pdir-stat-label">Estimated fee</span><strong>{fees.margin.estimatedFee}</strong></div>
                <div><span className="pdir-stat-label">Estimated net</span><strong>{fees.margin.estimatedNet}</strong></div>
                <div><span className="pdir-stat-label">Margin</span><strong>{fees.margin.marginPercent}</strong></div>
              </div>
              <p className="pdir-section-note">{fees.margin.note}</p>
            </div>
          ) : (
            <p className="pdir-empty-value">Estimated margin: Not available — fee is not configured or could not be loaded.</p>
          )}
          <h3 className="pintel-subhead">Settlement schedule</h3>
          <div className="pintel-fee-row">
            <div><strong>{fees.settlement.label}</strong><StateBadge state={fees.settlement.state === "verified" ? "supported" : "not_verified"} /></div>
            <p className="pintel-settlement-value">{fees.settlement.value}</p>
            <small>{fees.settlement.note}</small>
          </div>
        </section>
      </div>

      <section className="pintel-detail-card">
        <FeeCalculator fees={fees} />
      </section>
    </div>
  );

  const technicalTab = (
    <div className="pintel-tab-body">
      <div className="pintel-fees-two">
        <section className="pintel-detail-card">
          <div className="pintel-detail-card-head"><h2>API, webhook and integration status</h2></div>
          <div className="pdir-chip-list">
            {gov.integration.capabilities.map((c) => <span className="pdir-info-chip" key={c}>{c}</span>)}
          </div>
          <InfoRows rows={[
            { label: "Connector integration", value: gov.integration.connector },
            { label: "API support", value: gov.integration.api },
            { label: "Webhook support", value: gov.integration.webhooks },
          ]} />
        </section>
        <section className="pintel-detail-card">
          <div className="pintel-detail-card-head"><h2>Environment and connection verification</h2></div>
          <InfoRows rows={[
            { label: "Environment", value: gov.environment.label },
            { label: "Connection status", value: gov.environment.connectionStatus },
            { label: "Connected at", value: gov.environment.connectedAt },
            { label: "Verified at", value: gov.environment.verifiedAt },
            { label: "Permission expires", value: gov.environment.expiresOn },
            { label: "Evidence reference", value: gov.environment.evidenceRef },
            { label: "Connector account ID", value: gov.environment.connectorAccountId },
            { label: "Connector label", value: gov.environment.connectorLabel },
          ]} />
          <p className="pdir-section-note">{gov.environment.note}</p>
        </section>
      </div>

      <section className="pintel-detail-card">
        <div className="pintel-detail-card-head">
          <h2>Required credentials and connection configuration</h2>
          <StateBadge state={gov.credentials.state} />
        </div>
        {gov.credentials.items.length > 0 ? (
          <ul className="pdir-cred-list">
            {gov.credentials.items.map((c) => (
              <li key={c.id}>
                <span className="pdir-cred-label">{c.label}{c.id !== c.label ? <code>{c.id}</code> : null}</span>
                <span className="pdir-cred-hint">{c.hint}</span>
                <StateBadge state={c.state === "configured" ? "supported" : "not_configured"} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="pdir-empty-value">No API credentials are required for this connection.</p>
        )}
        {d.requirements.dashboard && (
          <p className="pdir-dashboard-link">
            <a href={d.requirements.dashboard.url} target="_blank" rel="noreferrer noopener">{d.requirements.dashboard.label} ↗</a>
          </p>
        )}
        <InfoRows rows={d.requirements.configuration} />
        <p className="pdir-section-note">{gov.credentials.note} Secret values are never shown on this page.</p>
      </section>

      <section className="pintel-detail-card">
        <div className="pintel-detail-card-head"><h2>Provider permissions and status</h2></div>
        {gov.permissions.status === "available" && gov.permissions.items.length > 0 ? (
          <>
            <div className="pdir-table-wrap">
              <table className="pdir-table pintel-table">
                <thead>
                  <tr><th>Method</th><th>Flow</th><th>Action</th><th>Status</th><th>Environment</th><th>Evidence</th><th>Effective</th><th>Expires</th></tr>
                </thead>
                <tbody>
                  {gov.permissions.items.map((item) => (
                    <tr key={item.id}>
                      <td data-label="Method">{item.method}</td>
                      <td data-label="Flow">{item.flow}</td>
                      <td data-label="Action">{item.action}</td>
                      <td data-label="Status"><span className="pdir-small-pill is-good">{item.status}</span></td>
                      <td data-label="Environment">{item.mode ?? "Not recorded"}</td>
                      <td data-label="Evidence">{item.evidenceKind ?? "Not recorded"}<span className="pdir-cell-sub">{item.evidenceRef ?? "Not recorded"}</span></td>
                      <td data-label="Effective">{item.effectiveFrom ?? "Not recorded"}</td>
                      <td data-label="Expires">{item.expiresOn ?? "Not recorded"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="pdir-section-note">{gov.permissions.note}</p>
          </>
        ) : (
          <p className="pdir-body-copy">{gov.permissions.status === "unavailable" ? "Not available — " : gov.permissions.status === "not_applicable" ? "Not applicable — " : "No active permission recorded — "}{gov.permissions.note}</p>
        )}
      </section>

      <section className="pintel-detail-card">
        <div className="pintel-detail-card-head"><h2>Limitations and verification notes</h2></div>
        {gov.limitations.length > 0 ? (
          <ul className="pdir-limit-list">{gov.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
        ) : <p className="pintel-muted">No limitations are recorded in the provider metadata.</p>}
        <p className="pdir-section-note">Read-only provider detail. Capabilities, fees and permissions are shown only where recorded; unverified items are explicitly labelled. No credential values are displayed.</p>
      </section>
    </div>
  );

  const panel = tab === "overview" ? overviewTab
    : tab === "performance" ? performanceTab
      : tab === "methods" ? methodsTab
        : tab === "fees" ? feesTab : technicalTab;

  return (
    <div className="pdir-page pdir-detail-page-wrap pintel-detail-page">
      <div className="page-head pdir-detail-crumb-only">{crumb}</div>
      {topBar}
      {header}

      {isDemo && (
        <div className="pintel-demo-note" role="note">
          <InfoIcon size={15} />
          <span>Simulated DEMO data — performance, capability and fee information comes from demo profiles and the simulator, not real payment processing.</span>
        </div>
      )}

      <div className="pintel-tabs" role="tablist" aria-label="Provider detail sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`pintel-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`pintel-panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className={`pintel-tab${tab === t.id ? " is-active" : ""}`}
            onClick={() => changeTab(t.id)}
            onKeyDown={(e) => onTabKeyDown(e, t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`pintel-panel-${tab}`} aria-labelledby={`pintel-tab-${tab}`} className="pintel-tab-panel">
        {panel}
      </div>
    </div>
  );
}
