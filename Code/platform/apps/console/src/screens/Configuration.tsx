import { useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useApi } from "../api.js";
import { ErrorState } from "../components.js";
import { ProviderLogo } from "../ProviderBrand.js";

/**
 * Configuration → Payment Provider Intelligence Centre.
 *
 * Read-only view of connected payment providers and collection services. The layout is
 * merchant-first: compact summary, scannable provider cards, plain-language method
 * recommendations and collection services kept separate. Calculations and payloads come
 * from the existing intelligence endpoints; nothing on this page mutates configuration.
 */

interface ProviderCapabilityState { id: string; label: string; state: "supported" | "not_supported" | "not_verified" | "not_configured"; }
interface ProviderMethodPriority { method: string; methodLabel: string; rank: number | null; state: "recommended" | "not_ranked" | "not_supported"; }
interface DirectoryCard {
  key: string;
  name: string;
  logo: string | null;
  logoTone: "blue" | "purple" | "green" | "slate";
  category: "payment_provider" | "collection_service";
  categoryLabel: string;
  connectionStatus: "connected";
  connectionLabel: "Connected";
  environment: "test" | "live" | "mixed" | "not_recorded";
  environmentLabel: string;
  description: string;
  detailPath: string;
  activeUpiAccounts?: number;
  usageStatus?: "used_for_transactions" | "active_in_setup" | "connected_no_traffic" | "connected_not_in_setup";
  usageLabel?: string;
  activeInCheckout?: boolean;
  activeSetupNames?: string[];
  setupNames?: string[];
  transactionCount?: number;
  decidedCount?: number;
  succeededCount?: number;
  failedCount?: number;
  processedAmountMinor?: number;
  successRatePct?: number | null;
  sampleStatus?: "sufficient" | "thin" | "none";
  estimatedCostMinor?: number | null;
  feeConfigured?: boolean;
  feeLabelText?: string;
  methods?: ProviderCapabilityState[];
  priority?: ProviderMethodPriority[];
  priorityLabel?: string;
  recommendationSummary?: string;
}
interface MethodProviderComparison {
  providerKey: string; providerName: string;
  state: "supported" | "not_supported" | "not_verified" | "not_configured"; eligible: boolean;
  transactionCount: number; decided: number; succeeded: number; failed: number;
  successRatePct: number | null; sampleStatus: "sufficient" | "thin" | "none";
  estimatedCostMinor: number | null; costPer100CollectedPaise: number | null;
  feeConfigured: boolean; rank: number | null; note: string;
}
interface MethodRecommendation {
  method: string; methodLabel: string;
  providers: MethodProviderComparison[];
  recommendedOrder: string[]; recommendedOrderNames: string[];
  rationale: string; insufficientEvidence: boolean; hasSingleEligible: boolean;
}
interface DirectoryPayload {
  source: "demo" | "live";
  generatedAt: string;
  cards: DirectoryCard[];
  demoEnvironment: boolean;
  warning?: string;
  note: string;
  windowDays?: number;
  windowLabel?: string;
  context?: { windowDays: number; windowLabel: string };
  summary?: {
    connectedPaymentProviders: number;
    collectionServices: number;
    usedForTransactions: number;
    activeInCheckout: number;
    methodsCovered: string[];
    estimatedProcessingCostMinor: number | null;
    costedProviderCount: number;
    unconfiguredFeeProviders: number;
  };
  recommendations?: MethodRecommendation[];
  definitions?: {
    successRate: string; transactionCount: string; processingCost: string;
    sampleThreshold: number; recommendation: string;
  };
}

const PERIODS = [7, 30, 90] as const;

function FlaskIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 3h6M10 3v6.5L4.5 19a1.5 1.5 0 0 0 1.3 2.2h12.4a1.5 1.5 0 0 0 1.3-2.2L14 9.5V3" />
      <path d="M7.3 15h9.4" />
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
function CheckCircleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.7 7.7-5.4 5.4a1 1 0 0 1-1.4 0L7.3 12.5a1 1 0 1 1 1.4-1.4l1.9 1.9 4.7-4.7a1 1 0 1 1 1.4 1.4Z" />
    </svg>
  );
}
function LayersIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 12 9 5 9-5M3 16l9 5 9-5" />
    </svg>
  );
}
function TrendIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 18V6M4 18h16M7 14l4-4 3 3 5-6" />
    </svg>
  );
}
function PlugIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 3v5M15 3v5M6 8h12v4a6 6 0 0 1-12 0V8ZM12 18v3" />
    </svg>
  );
}
function ActivityIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12h4l2.5-7 5 14 2.5-7h4" />
    </svg>
  );
}
function CheckoutIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="3" /><path d="m8 12 2.5 2.5L16 9" />
    </svg>
  );
}
function GridIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="6" height="6" rx="1.5" /><rect x="14" y="4" width="6" height="6" rx="1.5" />
      <rect x="4" y="14" width="6" height="6" rx="1.5" /><rect x="14" y="14" width="6" height="6" rx="1.5" />
    </svg>
  );
}
function CostIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 5h10M7 9h10M8 13h8M6 17h12M12 3v18" opacity=".2" />
      <path d="M7 5h10M7 9h10M12 5v14M8 14l4 5 4-5" />
    </svg>
  );
}
function RouteIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="6" cy="6" r="2" /><circle cx="18" cy="18" r="2" />
      <path d="M8 6h5a3 3 0 0 1 3 3v2a3 3 0 0 0 3 3h-1M16 18h-5a3 3 0 0 1-3-3v-2a3 3 0 0 0-3-3h1" />
    </svg>
  );
}
function SlidersIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M8 14v6" />
    </svg>
  );
}
function PhoneIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="7" y="3" width="10" height="18" rx="2.5" /><path d="M11 18h2" />
    </svg>
  );
}
function CardIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M3 10h18M7 15h3" />
    </svg>
  );
}
function BankIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m3 9 9-5 9 5M5 9v8M9 9v8M15 9v8M19 9v8M4 20h16" />
    </svg>
  );
}
function WalletIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z" /><path d="M16 12h4v4h-4a2 2 0 0 1 0-4Z" />
    </svg>
  );
}

function money(minor: number | null | undefined, opts: { compact?: boolean; decimals?: boolean } = {}): string {
  if (minor === null || minor === undefined) return "—";
  const rupees = minor / 100;
  if (opts.compact) {
    if (rupees >= 1_00_00_000) return `₹${(rupees / 1_00_00_000).toFixed(2)} Cr`;
    if (rupees >= 1_00_000) return `₹${(rupees / 1_00_000).toFixed(2)} L`;
    if (rupees >= 1_000) return `₹${(rupees / 1_000).toFixed(1)}K`;
  }
  return `₹${rupees.toLocaleString("en-IN", {
    minimumFractionDigits: opts.decimals ? 2 : 0,
    maximumFractionDigits: opts.decimals ? 2 : 0,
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
function displayLabel(label: string): string {
  return label === "UPI Collect" ? "UPI collect" : label;
}
function methodIcon(method: string) {
  if (method === "card") return <CardIcon />;
  if (method === "netbanking") return <BankIcon />;
  return <PhoneIcon />;
}
function simpleRecommendationReason(rec: MethodRecommendation): string {
  const eligible = rec.providers.filter((p) => p.eligible);
  if (eligible.length === 0) return `No connected provider currently supports ${rec.methodLabel}.`;
  if (rec.recommendedOrderNames.length === 0) {
    return "At least 30 completed payments are needed before a provider can be recommended.";
  }
  if (rec.hasSingleEligible) return `The only connected provider that supports ${rec.methodLabel}.`;
  const top = rec.providers.find((p) => p.rank === 1);
  const runnerUp = rec.providers.find((p) => p.rank === 2);
  if (!top) return "No recommendation is available yet.";
  if (!runnerUp) return "Best performance supported by the current payment history and declared costs.";
  const cheaper = top.costPer100CollectedPaise !== null && runnerUp.costPer100CollectedPaise !== null && top.costPer100CollectedPaise < runnerUp.costPer100CollectedPaise;
  const moreReliable = top.successRatePct !== null && runnerUp.successRatePct !== null && top.successRatePct > runnerUp.successRatePct;
  if (cheaper && moreReliable) return "Lower estimated cost and a higher success rate than the alternative.";
  if (cheaper) return "Lower estimated cost than the alternative, with reliable success.";
  if (moreReliable) return "Higher success rate than the alternative at a competitive estimated cost.";
  return "Best overall balance of success rate and estimated cost.";
}

function sampleDetail(card: DirectoryCard): string {
  if (card.decidedCount === undefined) return "Not measured";
  if (card.sampleStatus === "thin") return `${numberLabel(card.decidedCount)} payments · thin sample`;
  return `${numberLabel(card.decidedCount)} payments`;
}

function StateBadge({ state }: { state: string }) {
  const label = state === "supported" ? "Supported"
    : state === "not_supported" ? "Not Supported"
      : state === "not_configured" ? "Not Configured" : "Not Verified";
  return <span className={`pintel-state is-${state.replace(/_/g, "-")}`}>{label}</span>;
}

function DirectorySkeleton() {
  return (
    <div className="pcfg-skeleton" role="status" aria-label="Loading connected providers">
      <div className="pcfg-skel-summary" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => <div className="pcfg-skel pcfg-skel-stat" key={i} />)}
      </div>
      <div className="pcfg-provider-grid" aria-hidden="true">
        {[0, 1].map((i) => (
          <div className="pcfg-provider-card pcfg-skel-card" key={i}>
            <div className="pcfg-skel pcfg-skel-logo" />
            <div className="pcfg-skel pcfg-skel-line pcfg-skel-short" />
            <div className="pcfg-skel pcfg-skel-line" />
            <div className="pcfg-skel pcfg-skel-metrics" />
            <div className="pcfg-skel pcfg-skel-line pcfg-skel-short" />
          </div>
        ))}
      </div>
      <span className="pdir-sr-only">Loading connected providers…</span>
    </div>
  );
}

function SummaryStat({ tone, icon, label, value, sub }: { tone: string; icon: React.ReactNode; label: string; value: string; sub: React.ReactNode }) {
  return (
    <div className="pcfg-stat-card">
      <div className="pcfg-stat-top">
        <span className={`pcfg-stat-icon is-${tone}`}>{icon}</span>
        <span className="pcfg-stat-label">{label}</span>
      </div>
      <strong className="pcfg-stat-value">{value}</strong>
      <small className="pcfg-stat-sub">{sub}</small>
    </div>
  );
}

function ProviderCard({ card, from }: { card: DirectoryCard; from?: string }) {
  const supportedMethods = (card.methods ?? []).filter((m) => m.state === "supported");
  const unverifiedMethods = (card.methods ?? []).filter((m) => m.state === "not_verified");
  const methods = supportedMethods.length > 0 ? supportedMethods : unverifiedMethods;
  const hasPriority = Boolean(card.priorityLabel);
  return (
    <Link to={card.detailPath} state={from ? { fromConfiguration: from } : undefined} className="pcfg-provider-card" aria-label={`View details for ${card.name}`} data-provider={card.key}>
      <div className="pcfg-provider-top">
        <div className={`pcfg-logo pdir-tone-${card.logoTone}`}>
          <ProviderLogo name={card.name} logo={card.logo} logoTone={card.logoTone} variant="card" />
        </div>
        <div className="pcfg-provider-title">
          <h3>{card.name}</h3>
          <div className="pcfg-provider-meta">
            <span className="pcfg-cat">{card.categoryLabel}</span>
            <span className="pcfg-sep" aria-hidden="true">·</span>
            <span className="pcfg-env">{card.environmentLabel}</span>
          </div>
        </div>
        <div className="pcfg-provider-status">
          <span className="pdir-status-pill is-connected"><CheckCircleIcon />{card.connectionLabel}</span>
          {card.usageStatus && card.usageLabel && (
            <span className={`pcfg-usage is-${card.usageStatus}`}>
              <span className="pcfg-dot" aria-hidden="true" />{card.usageLabel}
            </span>
          )}
        </div>
      </div>

      <div className="pcfg-methods" aria-label={`Supported payment methods for ${card.name}`}>
        {methods.length > 0 ? methods.map((m) => (
          <span key={m.id} className={`pcfg-method-chip${m.state !== "supported" ? " is-unverified" : ""}`}>{displayLabel(m.label)}</span>
        )) : <span className="pcfg-method-chip is-muted">No verified methods</span>}
      </div>

      <div className="pcfg-metrics">
        <div className="pcfg-metric">
          <span>Transactions</span>
          <strong>{card.transactionCount === undefined ? "—" : numberLabel(card.transactionCount)}</strong>
          <small>{card.processedAmountMinor !== undefined ? `${money(card.processedAmountMinor, { compact: true })} processed` : "No ledger data"}</small>
        </div>
        <div className="pcfg-metric">
          <span>Success rate</span>
          <strong>{card.successRatePct === null || card.successRatePct === undefined ? "—" : `${card.successRatePct.toFixed(1)}%`}</strong>
          <small>{sampleDetail(card)}</small>
        </div>
        <div className="pcfg-metric">
          <span>Est. processing cost</span>
          <strong>{money(card.estimatedCostMinor, { compact: true })}</strong>
          <small>{card.feeLabelText ?? (card.feeConfigured ? "Declared fee" : "Fee not configured")}</small>
        </div>
      </div>

      <div className="pcfg-provider-foot">
        {hasPriority ? (
          <div className="pcfg-priority">
            <TrendIcon />
            <span>Recommended priority</span>
            <strong>{card.priorityLabel}</strong>
          </div>
        ) : (
          <div className="pcfg-priority is-empty">
            <TrendIcon />
            <span>{card.feeConfigured === false ? "Fee not configured" : "No routing priority yet"}</span>
          </div>
        )}
        <span className="pcfg-view-btn">View details <ArrowRightIcon /></span>
      </div>
    </Link>
  );
}

function CollectionCard({ card, from }: { card: DirectoryCard; from?: string }) {
  return (
    <Link to={card.detailPath} state={from ? { fromConfiguration: from } : undefined} className="pcfg-collection-card" aria-label={`View details for ${card.name}`} data-provider={card.key}>
      <div className="pcfg-collection-main">
        <div className={`pcfg-logo pdir-tone-${card.logoTone}`}>
          <ProviderLogo name={card.name} logo={card.logo} logoTone={card.logoTone} variant="card" />
        </div>
        <div className="pcfg-collection-copy">
          <div className="pcfg-collection-title">
            <h3>{card.name}</h3>
            <span className="pdir-status-pill is-connected"><CheckCircleIcon />{card.connectionLabel}</span>
            <span className="pcfg-collection-meta">
              <span className="pcfg-cat">{card.categoryLabel}</span>
              <span className="pcfg-sep" aria-hidden="true">·</span>
              <span className="pcfg-env">{card.environmentLabel}</span>
            </span>
          </div>
          <p className="pcfg-collection-desc">{card.description}</p>
          {card.activeUpiAccounts !== undefined && (
            <span className="pcfg-collection-accounts"><WalletIcon /> {card.activeUpiAccounts} active UPI account{card.activeUpiAccounts === 1 ? "" : "s"}</span>
          )}
        </div>
      </div>
      <span className="pcfg-view-btn">View details <ArrowRightIcon /></span>
    </Link>
  );
}

export function Configuration() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const requestedDays = Number(searchParams.get("days"));
  const days: number = (PERIODS as readonly number[]).includes(requestedDays) ? requestedDays : 30;
  const fromPath = `${location.pathname}${location.search}`;
  const setDays = (next: number) => {
    const params = new URLSearchParams(searchParams);
    if (next === 30) params.delete("days"); else params.set("days", String(next));
    setSearchParams(params, { replace: true });
  };
  const res = useApi<DirectoryPayload>(`/api/configuration/directory?days=${days}`);
  const payload = res.data;
  const source = payload?.source ?? "demo";
  const isDemo = source === "demo";
  const cards = payload?.cards ?? [];
  const paymentCards = cards.filter((c) => c.category === "payment_provider");
  const collectionCards = cards.filter((c) => c.category === "collection_service");
  const recommendations = payload?.recommendations ?? [];
  const summary = payload?.summary;

  const head = (
    <div className="page-head pdir-head pcfg-head">
      <div className="pdir-head-copy">
        <p className="crumb">
          <Link to="/">Home</Link> / <Link to="/connectors">Connectors</Link> /{" "}
          <span className="pdir-crumb-current" aria-current="page">Configuration</span>
        </p>
        <h1>Configuration</h1>
        <p className="sub">Connected providers and services in this workspace.</p>
      </div>
      {payload && (
        <div className="pcfg-head-controls">
          <div className="pcfg-period" role="group" aria-label="Reporting period">
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                className={`pcfg-period-btn${days === p ? " is-active" : ""}`}
                aria-pressed={days === p}
                onClick={() => setDays(p)}
              >
                last {p} days
              </button>
            ))}
          </div>
          <span
            className={`pdir-env-pill ${isDemo ? "is-demo" : "is-live"}`}
            title={isDemo
              ? "Demo environment — connected demo providers and simulated demo data. Not a live workspace."
              : "Live environment — connected live provider accounts and real workspace data."}
          >
            <FlaskIcon />
            <span>{isDemo ? "Demo environment" : "Live environment"}</span>
            <InfoIcon />
          </span>
        </div>
      )}
    </div>
  );

  if (res.state === "loading" && !payload) {
    return (
      <div className="pdir-page pintel-page pcfg-page">
        {head}
        <DirectorySkeleton />
      </div>
    );
  }

  if (res.state === "error") {
    return (
      <div className="pdir-page pintel-page pcfg-page">
        {head}
        <div className="card pdir-state-card">
          <ErrorState
            title="We could not load connected providers"
            message={res.error ?? "The provider directory is unavailable right now."}
            onRetry={() => res.reload()}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="pdir-page pintel-page pcfg-page">
      {head}

      {payload?.warning && (
        <div className="pdir-warning pcfg-warning" role="status">
          <InfoIcon size={16} />
          <span>{payload.warning}</span>
        </div>
      )}

      {isDemo && (
        <div className="pcfg-demo-strip" role="note">
          <InfoIcon size={14} />
          <span>Simulated DEMO data — figures are for demonstration, not live payment performance.</span>
        </div>
      )}

      {cards.length === 0 ? (
        <div className="card pdir-empty">
          <div className="pdir-empty-icon" aria-hidden="true"><LayersIcon size={22} /></div>
          <h2>No providers connected yet</h2>
          <p>
            Connected payment providers and verified UPI collection accounts will appear here once they are set up.
            Unsupported or unconnected providers are never shown as connected.
          </p>
          <div className="pdir-empty-actions">
            <Link to="/connectors/payment-processors" className="btn btn-primary">Go to Payment processors</Link>
            <Link to="/connectors/upi-adapter" className="btn btn-secondary">Go to UPI collections</Link>
          </div>
        </div>
      ) : (
        <>
          {summary && (
            <section className="pcfg-summary" aria-label="Connected provider summary">
              <SummaryStat
                tone="blue" icon={<PlugIcon />} label="Connected providers"
                value={String(summary.connectedPaymentProviders)}
                sub={`${summary.collectionServices} collection service${summary.collectionServices === 1 ? "" : "s"} connected`}
              />
              <SummaryStat
                tone="green" icon={<ActivityIcon />} label="Used for transactions"
                value={String(summary.usedForTransactions)}
                sub="in the selected period"
              />
              <SummaryStat
                tone="purple" icon={<CheckoutIcon />} label="Active in checkout"
                value={String(summary.activeInCheckout)}
                sub={isDemo ? "in the current demo setup" : "in active checkout setups"}
              />
              <SummaryStat
                tone="slate" icon={<GridIcon />} label="Methods covered"
                value={String(summary.methodsCovered.length)}
                sub={summary.methodsCovered.length > 0 ? summary.methodsCovered.map(displayLabel).join(", ") : "None verified"}
              />
              <SummaryStat
                tone="amber" icon={<CostIcon />} label="Est. processing cost"
                value={summary.estimatedProcessingCostMinor === null ? "—" : money(summary.estimatedProcessingCostMinor, { compact: true })}
                sub={`at declared rates${summary.unconfiguredFeeProviders > 0 ? ` · ${summary.unconfiguredFeeProviders} without a fee schedule` : ""}`}
              />
            </section>
          )}

          <section className="pcfg-section" aria-labelledby="pcfg-payment-providers">
            <div className="pcfg-section-head">
              <div>
                <h2 id="pcfg-payment-providers">Payment providers</h2>
                <p>Performance and estimated costs over the last {days} days.</p>
              </div>
              <span className="pcfg-count">{paymentCards.length} connected</span>
            </div>
            {paymentCards.length === 0 ? (
              <div className="pcfg-empty-section">
                <p>No payment providers are connected in this workspace. Collection services, if connected, are shown below.</p>
              </div>
            ) : (
              <div className="pcfg-provider-grid" aria-label="Connected payment providers">
                {paymentCards.map((card) => <ProviderCard key={card.key} card={card} from={fromPath} />)}
              </div>
            )}
          </section>

          <section className="pcfg-section pcfg-recommend-section" aria-labelledby="pcfg-recommendations">
            <div className="pcfg-section-head">
              <div>
                <h2 id="pcfg-recommendations">Best provider by payment method</h2>
                <p>Read-only guidance based on the last {days} days of payments and declared fees.</p>
              </div>
              <div className="pcfg-actions">
                <Link to="/orchestration/routing-rules" className="pcfg-action-btn" aria-label="Review in Routing rules">
                  <RouteIcon /> Routing Rules
                </Link>
                <Link to="/checkout-studio" className="pcfg-action-btn is-primary" aria-label="Open Checkout Studio">
                  <SlidersIcon /> Checkout Studio
                </Link>
              </div>
            </div>

            {recommendations.length === 0 ? (
              <p className="pcfg-empty-note">No method recommendations are available for this workspace yet.</p>
            ) : (
              <div className="pcfg-method-grid">
                {recommendations.map((rec) => {
                  const top = rec.providers.find((p) => p.rank === 1);
                  const hasBest = rec.recommendedOrderNames.length > 0;
                  return (
                    <article className={`pcfg-method-card${hasBest ? "" : " is-empty"}`} key={rec.method}>
                      <div className="pcfg-method-head">
                        <span className="pcfg-method-icon">{methodIcon(rec.method)}</span>
                        <h3>{rec.methodLabel}</h3>
                      </div>

                      {hasBest ? (
                        <>
                          <div className="pcfg-best-provider">
                            <span className="pcfg-best-label">Best choice</span>
                            <strong>{rec.recommendedOrderNames[0]}</strong>
                            {rec.hasSingleEligible && <span className="pcfg-best-tag">Only eligible</span>}
                          </div>
                          {rec.recommendedOrderNames.length > 1 && (
                            <div className="pcfg-order-line pintel-rec-order" aria-label={`Recommended order for ${rec.methodLabel}`}>
                              {rec.recommendedOrderNames.map((name, idx) => (
                                <span className="pcfg-order-item" key={name}>
                                  <em>{idx + 1}</em>{name}
                                  {idx < rec.recommendedOrderNames.length - 1 && <ArrowRightIcon />}
                                </span>
                              ))}
                            </div>
                          )}
                          <p className="pcfg-method-why">{simpleRecommendationReason(rec)}</p>
                          {top && top.eligible && (
                            <div className="pcfg-best-metrics">
                              <span><strong>{top.successRatePct === null ? "—" : `${top.successRatePct.toFixed(1)}%`}</strong> success</span>
                              <span><strong>{numberLabel(top.decided)}</strong> payments</span>
                              <span><strong>{per100(top.costPer100CollectedPaise)}</strong> per ₹100 collected</span>
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          <div className="pcfg-best-provider is-empty">
                            <span className="pcfg-best-label">Recommendation</span>
                            <strong>{rec.insufficientEvidence ? "Not enough data yet" : "Not available"}</strong>
                          </div>
                          <p className="pcfg-method-why">{simpleRecommendationReason(rec)}</p>
                        </>
                      )}

                      <details className="pcfg-compare">
                        <summary>Compare providers</summary>
                        <div className="pcfg-compare-list">
                          {rec.providers.length === 0 ? (
                            <p className="pcfg-compare-empty">No connected provider supports this method.</p>
                          ) : rec.providers.map((p) => (
                            <div className={`pcfg-compare-row${p.eligible ? "" : " is-ineligible"}`} key={p.providerKey}>
                              <div className="pcfg-compare-head">
                                <strong>{p.providerName}</strong>
                                {p.rank !== null && p.eligible
                                  ? <span className="pintel-rank-pill">Recommended #{p.rank}</span>
                                  : <StateBadge state={p.state} />}
                              </div>
                              {p.eligible ? (
                                <>
                                  <div className="pcfg-compare-stats">
                                    <span>{p.successRatePct === null ? "No decided outcomes" : `${p.successRatePct.toFixed(1)}% success`}</span>
                                    <span>{numberLabel(p.decided)} decided</span>
                                    <span>{p.costPer100CollectedPaise === null ? "Cost unavailable" : `${per100(p.costPer100CollectedPaise)} per ₹100 collected`}</span>
                                  </div>
                                  <small>{p.note}</small>
                                </>
                              ) : <small>{p.note}</small>}
                            </div>
                          ))}
                        </div>
                        <p className="pcfg-rationale-full"><strong>Full basis:</strong> {rec.rationale}</p>
                      </details>
                    </article>
                  );
                })}
              </div>
            )}
            <p className="pcfg-rec-note">
              <InfoIcon size={14} />
              <span>Recommendations are advisory and read-only. A provider needs a declared fee and at least {payload?.definitions?.sampleThreshold ?? 30} completed payments before it is ranked. Update routing in Routing Rules or checkout choices in Checkout Studio.</span>
            </p>
          </section>

          {collectionCards.length > 0 && (
            <section className="pcfg-section pcfg-collections" aria-labelledby="pcfg-collection-services">
              <div className="pcfg-section-head">
                <div>
                  <h2 id="pcfg-collection-services">Collection services</h2>
                  <p>Direct UPI collection accounts. These are separate from payment routing recommendations.</p>
                </div>
                <span className="pcfg-count">{collectionCards.length} connected</span>
              </div>
              <div className="pcfg-collection-grid" aria-label="Connected collection services">
                {collectionCards.map((card) => <CollectionCard key={card.key} card={card} from={fromPath} />)}
              </div>
            </section>
          )}

          {payload?.definitions && (
            <details className="pcfg-definitions">
              <summary>How these figures are calculated</summary>
              <dl>
                <div><dt>Success rate</dt><dd>{payload.definitions.successRate}</dd></div>
                <div><dt>Transactions</dt><dd>{payload.definitions.transactionCount}</dd></div>
                <div><dt>Processing cost</dt><dd>{payload.definitions.processingCost}</dd></div>
                <div><dt>Recommendations</dt><dd>{payload.definitions.recommendation}</dd></div>
              </dl>
            </details>
          )}
        </>
      )}

      {payload?.note && <p className="pdir-source-note">{payload.note}</p>}
    </div>
  );
}
