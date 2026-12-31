import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../api.js";
import { ErrorState } from "../components.js";
import { UpiRoutingPolicyPanel } from "../components/UpiRoutingPolicyPanel.js";
import { CheckoutThemeBuilder } from "./CheckoutThemeBuilder.js";

/**
 * Checkout Studio — flat, independent customer-facing payment options.
 *
 * Merchants select/deselect each CheckoutOption independently. Method options (UPI, Card,
 * Netbanking) keep using the existing provider routing system internally. Provider-hosted
 * options (e.g. Razorpay) are separate options with their own adapter binding and are shown
 * only when their dedicated flow is genuinely ready. The preview is illustrative only: it
 * never creates a checkout session or payment.
 */

interface StudioBinding {
  adapter: "method_routing" | "provider_hosted";
  method?: string;
  provider?: string;
  providerFlow?: string;
  capabilityKey?: string;
  providerSelection?: string;
}
interface StudioDemoProfile {
  simulated: true;
  connected?: boolean;
  connectionStatus: string;
  environment: string;
  successRatePct: number;
  transactionCount: number;
  feeRateBps?: number;
  feeFixedPaise?: number;
  estimatedFeeMinor?: number;
  effectiveFeePct?: number;
  fees: string;
  settlement: string;
  adapterLabel: string;
  liveStatus: string;
  note: string;
}
interface StudioOption {
  optionKey: string;
  label: string;
  kind: "method" | "provider_hosted";
  logo: string | null;
  iconKey: string;
  description: string;
  displayOrder?: number;
  rank?: number;
  rankScore?: number;
  available?: boolean;
  selectable?: boolean;
  recommended?: boolean;
  reason?: string | null;
  demoOnly?: boolean;
  simulationLabel?: string | null;
  demoProfile?: StudioDemoProfile;
  binding: StudioBinding;
  flowKey: string;
}
interface StudioProviderCombinations {
  methodRoutes: StudioSetupMethodRoute[];
  hostedFlows: StudioSetupHostedFlow[];
  providerRoles: StudioSetupProviderRole[];
}
interface StudioHistoryEntry {
  version: number; appliedAt: string; appliedBy: string; optionKeys: string[]; change: string;
  selectedOptions?: StudioOption[];
  providerCombinations?: StudioProviderCombinations;
}
interface StudioSetupPerformance {
  estimated: boolean;
  simulated: boolean;
  currency: string;
  successRatePct: number;
  failureRatePct: number;
  transactionCount: number;
  decidedCount?: number;
  effectiveFeePct: number;
  estimatedRevenueMinor: number;
  processingCostMinor: number;
  estimatedProfitMinor: number;
  note: string;
}
interface StudioSetupMethodRoute {
  optionKey: string; optionLabel: string; method: string; methodLabel: string; providers: string[]; note: string;
}
interface StudioSetupHostedFlow {
  optionKey: string; optionLabel: string; provider: string; providerLabel: string; flowKey: string; adapterLabel: string; note: string;
}
interface StudioSetupProviderRole {
  providerKey: string; providerName: string; roles: string[];
}
interface StudioSetupCollaboration {
  methodRoutes: StudioSetupMethodRoute[];
  hostedFlows: StudioSetupHostedFlow[];
  providerRoles: StudioSetupProviderRole[];
  summary: string;
}
interface StudioProviderAttribution {
  optionKey: string; optionLabel: string;
  mode: "method_routing" | "provider_hosted";
  flowKey: string; transactionCount: number;
  shareOfOptionPct: number; basis: string;
}
interface StudioProviderContribution {
  volumeSharePct: number;
  successfulSharePct: number;
  processingCostSharePct: number;
  estimatedRevenueSharePct: number;
}
interface StudioProviderUsage {
  providerKey: string; providerName: string; roles: string[];
  transactionCount: number; volumeSharePct: number;
  successRatePct: number; failureRatePct: number;
  estimatedRevenueMinor: number; processingCostMinor: number;
  contribution: StudioProviderContribution;
  handlesMostTransactions: boolean;
  attributions: StudioProviderAttribution[];
}
const PROVIDER_LOGO_SRC: Record<string, string> = {
  razorpay: "/logos/razorpay.png",
  iatapay: "/logos/iata.png",
  paypal: "/logos/paypal.png",
};
function ProviderUsageLogo({ providerKey }: { providerKey: string }) {
  const src = PROVIDER_LOGO_SRC[providerKey];
  return src
    ? <img src={src} alt="" loading="lazy" />
    : <span aria-hidden="true">{providerKey.slice(0, 1).toUpperCase()}</span>;
}
type SetupKind = "ecommerce" | "offline" | "custom";
interface StudioSetup {
  id: string; name: string; version: number; status: string;
  kind?: SetupKind; kindLabel?: string; description?: string;
  isActive?: boolean; active?: boolean; createdAt?: string;
  updatedAt: string; updatedBy: string;
  selectedOptionKeys: string[];
  selectedOptions: StudioOption[];
  optionCount?: number;
  history: StudioHistoryEntry[];
  performance?: StudioSetupPerformance;
  collaboration?: StudioSetupCollaboration;
  providerUsage?: StudioProviderUsage[];
  comparisonTags?: string[];
  comparisonRank?: number | null;
  bestOverall?: boolean;
}
interface StudioPayload {
  source: "demo" | "live";
  available: boolean;
  environment?: "demo";
  simulated?: boolean;
  reason?: string;
  activeSetupKey?: string;
  selectedSetupKey?: string;
  configuration: StudioSetup | null;
  setups?: StudioSetup[];
  bestSetupId?: string | null;
  bestSetupName?: string | null;
  setupComparisonMethodology?: string;
  options: StudioOption[];
  recommendedOptionKeys?: string[];
  note?: string;
}

const money = (minor: number) => `₹${(minor / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
};
const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join(",") === [...b].sort().join(",");
const orderOptions = (options: StudioOption[]) => [...options].sort((a, b) =>
  (a.rank ?? 9999) - (b.rank ?? 9999) || (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.label.localeCompare(b.label));

const SETUP_KIND_META: Record<SetupKind, { label: string; description: string }> = {
  ecommerce: { label: "E-commerce", description: "Online checkout providers and payment methods for your website and payment links." },
  offline: { label: "Offline", description: "In-store payments and supported providers for counters, QR displays and point-of-sale." },
  custom: { label: "Custom", description: "Merchant-defined combination of providers and payment methods." },
};
const fmtPct = (value: number | undefined) => value === undefined ? "Not available" : `${Number(value.toFixed(2))}%`;
const compactInr = (minor: number | undefined) => {
  if (minor === undefined) return "Not available";
  const rupees = minor / 100;
  if (rupees >= 1e7) return `₹${(rupees / 1e7).toFixed(2)} Cr`;
  if (rupees >= 1e5) return `₹${(rupees / 1e5).toFixed(2)} L`;
  if (rupees >= 1e3) return `₹${(rupees / 1e3).toFixed(1)}K`;
  return money(minor);
};

function SetupKindMark({ kind }: { kind?: string }) {
  const common = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (kind === "offline") return <svg {...common}><path d="M4 10 5 4h14l1 6M4 10v10h16V10M4 10h16M9 20v-5h6v5" /></svg>;
  if (kind === "custom") return <svg {...common}><path d="M4 7h10M18 7h2M4 12h3M11 12h9M4 17h7M15 17h5" /><circle cx="16" cy="7" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="13" cy="17" r="1.6" /></svg>;
  return <svg {...common}><path d="M3 5h2l1.5 9h9.8l1.7-6H7M9 19a1 1 0 1 1-2 0M17 19a1 1 0 1 1-2 0" /></svg>;
}

function setupComparisonTags(setup: StudioSetup, setups: StudioSetup[]): string[] {
  const perf = setup.performance;
  const withPerf = setups.filter((s) => s.performance && s.performance.transactionCount > 0);
  if (!perf || perf.transactionCount <= 0 || withPerf.length === 0) return [];
  const maxSuccess = Math.max(...withPerf.map((s) => s.performance!.successRatePct));
  const minCost = Math.min(...withPerf.map((s) => s.performance!.effectiveFeePct));
  const maxProfit = Math.max(...withPerf.map((s) => s.performance!.estimatedProfitMinor));
  const tags: string[] = [];
  if (perf.successRatePct === maxSuccess) tags.push("Highest success");
  if (perf.effectiveFeePct === minCost) tags.push("Lowest cost");
  if (perf.estimatedProfitMinor === maxProfit) tags.push("Highest profit");
  return tags;
}

function ComboIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="6" cy="12" r="2.2" /><circle cx="18" cy="6" r="2.2" /><circle cx="18" cy="18" r="2.2" />
      <path d="m8 11 8-4M8 13l8 4" />
    </svg>
  );
}
function ProviderMiniIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
    </svg>
  );
}
function ComboWalletIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M3 10h18M16 14h2" />
    </svg>
  );
}

function pctShare(part: number, total: number): number | null {
  return total > 0 ? Math.round((part / total) * 10000) / 100 : null;
}
function providerProfit(provider: StudioProviderUsage): number {
  return provider.estimatedRevenueMinor - provider.processingCostMinor;
}
function providerOptionsFor(
  provider: StudioProviderUsage,
  options: StudioOption[],
  collab: StudioSetupCollaboration | undefined,
): Array<{ option: StudioOption; mode: "method_routing" | "provider_hosted" | "both"; routeProviders?: string[] }> {
  return options.flatMap((option) => {
    const hosted = option.kind === "provider_hosted" && String(option.binding.provider ?? "") === provider.providerKey;
    const route = collab?.methodRoutes.find((r) => r.optionKey === option.optionKey);
    const routed = Boolean(route?.providers.some((name) => name.toLowerCase() === provider.providerName.toLowerCase() || name.toLowerCase() === provider.providerKey));
    if (!hosted && !routed) return [];
    return [{
      option,
      mode: hosted && routed ? "both" as const : hosted ? "provider_hosted" as const : "method_routing" as const,
      routeProviders: route?.providers,
    }];
  });
}
function providerFeeProfilesFor(
  provider: StudioProviderUsage,
  options: StudioOption[],
  collab: StudioSetupCollaboration | undefined,
) {
  const linked = providerOptionsFor(provider, options, collab);
  const hosted = linked.filter((x) => x.mode === "provider_hosted" || x.mode === "both");
  const routed = linked.filter((x) => x.mode === "method_routing" || x.mode === "both");
  const pick = (items: typeof linked) => items.filter((x) => Boolean(x.option.demoProfile)).map((x) => ({
    option: x.option,
    profile: x.option.demoProfile!,
    mode: x.mode,
  }));
  const hostedProfiles = pick(hosted);
  return { hosted: hostedProfiles, routed: pick(routed), hasHosted: hostedProfiles.length > 0 };
}
function providerMethodPerformance(provider: StudioProviderUsage) {
  return provider.attributions.map((a) => {
    const estimatedSuccess = Math.round((a.transactionCount * provider.successRatePct) / 100);
    const estimatedFailed = Math.max(0, a.transactionCount - estimatedSuccess);
    const share = provider.transactionCount > 0 ? a.transactionCount / provider.transactionCount : 0;
    return {
      ...a,
      estimatedSuccess,
      estimatedFailed,
      estimatedCost: Math.round(provider.processingCostMinor * share),
      estimatedRevenue: Math.round(provider.estimatedRevenueMinor * share),
    };
  });
}
function setupProviderNames(setup: StudioSetup): string[] {
  const names = new Set<string>();
  for (const p of setup.providerUsage ?? []) names.add(p.providerName);
  for (const r of setup.collaboration?.providerRoles ?? []) names.add(r.providerName);
  return [...names];
}
function setupMethodLabels(setup: StudioSetup): string[] {
  const labels = new Set<string>();
  for (const r of setup.collaboration?.methodRoutes ?? []) labels.add(r.optionLabel);
  for (const f of setup.collaboration?.hostedFlows ?? []) labels.add(f.optionLabel);
  if (labels.size === 0) for (const o of setup.selectedOptions ?? []) labels.add(o.label);
  return [...labels];
}

function FlaskIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 3h6M10 3v6.5L4.5 19a1.5 1.5 0 0 0 1.3 2.2h12.4a1.5 1.5 0 0 0 1.3-2.2L14 9.5V3" />
      <path d="M7.3 15h9.4" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 12.5 4.2 4.2L19 6.8" />
    </svg>
  );
}

/** Customer-facing option mark: each option has its own logo/icon; no provider sublabels. */
function OptionMark({ option }: { option: StudioOption }) {
  if (option.logo) {
    return <span className="studio-method-icon studio-method-upi"><img src={option.logo} alt="" /></span>;
  }
  const common = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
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

function CheckoutPreview({
  options, mode, configLabel, demo,
}: {
  options: StudioOption[];
  mode: "current" | "draft";
  configLabel?: string;
  demo?: boolean;
}) {
  const shown = orderOptions(options);
  return (
    <section className="studio-preview-card" aria-label="Checkout preview">
      <div className="studio-preview-head">
        <div>
          <p className="studio-eyebrow">Checkout preview</p>
          <h2>{configLabel ?? "Customer checkout"}</h2>
        </div>
        <div className="studio-preview-badges">
          <span className="studio-preview-badge">Preview — sample order</span>
          {demo && <span className="studio-preview-badge is-demo">DEMO — simulated checkout</span>}
          {mode === "draft" && <span className="studio-preview-badge is-draft">Draft preview — not applied</span>}
        </div>
      </div>

      <div className="studio-checkout-grid">
        <div className="studio-checkout-pay">
          <h3>Payment options</h3>
          {shown.length === 0 ? (
            <div className="studio-preview-empty" role="status">
              <strong>No payment options configured</strong>
              <span>Customers would not be able to pay until at least one payment option is selected.</span>
            </div>
          ) : (
            <div className="studio-pay-list" role="group" aria-label="Customer payment options preview">
              {shown.map((o, idx) => (
                <div key={o.optionKey} className={`studio-pay-option${idx === 0 ? " is-preview-selected" : ""}`} data-option-key={o.optionKey}>
                  <span className="studio-pay-radio" aria-hidden="true">{idx === 0 && <span />}</span>
                  <OptionMark option={o} />
                  <span className="studio-pay-copy">
                    <strong>{o.label}</strong>
                  </span>
                </div>
              ))}
            </div>
          )}
          {shown.length > 0 && (
            <div className="studio-preview-paycta" aria-hidden="true">Pay {money(149_900)}</div>
          )}
          <p className="studio-preview-foot">
            Shown exactly as the selected payment options — each above is an independent customer choice.
            {demo ? " DEMO preview — simulated options only; no real provider, engine call or payment is created." : " Preview only — no checkout session or payment is created."}
          </p>
        </div>

        <aside className="studio-order" aria-label="Sample order summary">
          <h3>Order summary</h3>
          <div className="studio-order-items">
            <div className="studio-order-item">
              <span className="studio-order-thumb" aria-hidden="true">K</span>
              <span className="studio-order-item-copy"><strong>Handloom cotton kurta</strong><span>Qty 1</span></span>
              <span className="studio-order-price">{money(139_900)}</span>
            </div>
            <div className="studio-order-item">
              <span className="studio-order-thumb is-gift" aria-hidden="true">G</span>
              <span className="studio-order-item-copy"><strong>Gift wrap</strong><span>Qty 1</span></span>
              <span className="studio-order-price">{money(10_000)}</span>
            </div>
          </div>
          <div className="studio-order-totals">
            <div><span>Subtotal</span><span>{money(149_900)}</span></div>
            <div><span>Shipping</span><span>Free</span></div>
            <div><span>Tax</span><span>Included</span></div>
            <div className="studio-order-total"><strong>Total</strong><strong>{money(149_900)}</strong></div>
          </div>
        </aside>
      </div>
    </section>
  );
}

function StudioSkeleton() {
  return (
    <div className="studio-page" role="status" aria-label="Loading Checkout Studio">
      <div className="page-head studio-head">
        <div>
          <p className="crumb"><Link to="/">Home</Link> / Checkout Studio</p>
          <h1>Checkout Studio</h1>
          <p className="sub">Preview your checkout and choose what customers see.</p>
        </div>
      </div>
      <div className="studio-skel-layout">
        <div className="studio-skel-block" aria-hidden="true"><div className="skeleton" style={{ width: "38%", height: 20 }} /><div className="skeleton" style={{ width: "100%", height: 220, marginTop: 16 }} /></div>
        <div className="studio-skel-block" aria-hidden="true"><div className="skeleton" style={{ width: "48%", height: 20 }} /><div className="skeleton" style={{ width: "100%", height: 140, marginTop: 16 }} /></div>
      </div>
      <p className="studio-sr-only">Loading Checkout Studio…</p>
    </div>
  );
}

export function CheckoutStudio() {
  const res = useApi<StudioPayload>("/api/configuration");
  const [payload, setPayload] = useState<StudioPayload | null>(null);
  const [selectedSetupKey, setSelectedSetupKey] = useState<string | null>(null);
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [draftKeys, setDraftKeys] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newKind, setNewKind] = useState<SetupKind>("custom");
  const [newDescription, setNewDescription] = useState("");
  const [newOptionKeys, setNewOptionKeys] = useState<string[]>([]);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [setupNote, setSetupNote] = useState<string | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<"performance" | "providers" | "compare" | "history">("performance");
  const [studioWorkspace, setStudioWorkspace] = useState<"design" | "setup">("setup");
  const [inspectVersion, setInspectVersion] = useState<number | null>(null);
  const [selectedProviderKey, setSelectedProviderKey] = useState<string | null>(null);
  const workspacePanelRef = useRef<HTMLDivElement | null>(null);
  const scrollWorkspaceIntoView = () => {
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") return;
    window.requestAnimationFrame(() => {
      const el = workspacePanelRef.current;
      if (!el || typeof el.scrollIntoView !== "function") return;
      const rect = el.getBoundingClientRect();
      if (rect.top > window.innerHeight - 180 || rect.top < 0) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  };
  const openWorkspaceTab = (next: "performance" | "providers" | "compare" | "history") => {
    setWorkspaceTab(next);
    setInspectVersion(null);
    setSelectedProviderKey(null);
    scrollWorkspaceIntoView();
  };

  useEffect(() => {
    if (!res.data) return;
    setPayload(res.data);
    const next = res.data.selectedSetupKey ?? res.data.activeSetupKey
      ?? res.data.setups?.[0]?.id ?? res.data.configuration?.id ?? null;
    setSelectedSetupKey(next);
  }, [res.data]);

  const setups = useMemo<StudioSetup[]>(
    () => payload?.setups ?? (payload?.configuration ? [payload.configuration] : []),
    [payload],
  );
  const activeSetupKey = payload?.activeSetupKey ?? setups.find((s) => s.isActive)?.id ?? setups[0]?.id ?? null;
  const saved = useMemo<StudioSetup | null>(() => {
    const found = setups.find((s) => s.id === selectedSetupKey);
    if (found) return found;
    return setups.find((s) => s.id === activeSetupKey) ?? payload?.configuration ?? null;
  }, [setups, selectedSetupKey, activeSetupKey, payload]);
  const isActiveSetup = Boolean(saved && (saved.isActive ?? saved.id === activeSetupKey));
  const allOptions = useMemo(() => payload?.options ?? [], [payload]);
  const selectableOptions = useMemo(
    () => orderOptions(allOptions.filter((o) => o.available !== false && o.selectable !== false)),
    [allOptions],
  );
  const optionByKey = useMemo(() => new Map(allOptions.map((o) => [o.optionKey, o])), [allOptions]);
  const savedOptions = useMemo(
    () => orderOptions(saved?.selectedOptions ?? (saved?.selectedOptionKeys ?? []).map((k) => optionByKey.get(k)).filter((o): o is StudioOption => Boolean(o))),
    [saved, optionByKey],
  );
  const recommendedKeys = useMemo(() => {
    if (payload?.recommendedOptionKeys) {
      return selectableOptions.filter((o) => payload.recommendedOptionKeys!.includes(o.optionKey)).map((o) => o.optionKey);
    }
    return selectableOptions.filter((o) => o.recommended).map((o) => o.optionKey);
  }, [payload, selectableOptions]);
  const recommendedOptions = useMemo(
    () => orderOptions(selectableOptions.filter((o) => recommendedKeys.includes(o.optionKey))),
    [selectableOptions, recommendedKeys],
  );
  const draftOptions = useMemo(
    () => orderOptions(selectableOptions.filter((o) => draftKeys.includes(o.optionKey))),
    [selectableOptions, draftKeys],
  );
  const dirty = Boolean(saved) && !sameSet(draftKeys, saved!.selectedOptionKeys);
  const matchesRecommended = sameSet(draftKeys, recommendedKeys);
  const history = useMemo(() => [...(saved?.history ?? [])].sort((a, b) => b.version - a.version), [saved]);
  const previousHistoryEntry = useMemo(() => {
    if (!saved) return null;
    return history.filter((h) => h.version < saved.version).sort((a, b) => b.version - a.version)[0] ?? null;
  }, [history, saved]);
  const setupKind = saved?.kind ?? "custom";
  const setupKindLabel = saved?.kindLabel ?? SETUP_KIND_META[setupKind]?.label ?? "Custom";
  const setupDescription = saved?.description ?? SETUP_KIND_META[setupKind]?.description ?? "";
  const performance = saved?.performance;
  const collaboration = saved?.collaboration;
  const bestSetup = setups.find((s) => s.id === payload?.bestSetupId) ?? setups.find((s) => s.bestOverall) ?? null;
  const inspectedHistory = inspectVersion !== null ? history.find((h) => h.version === inspectVersion) ?? null : null;
  const inspectOptions = inspectedHistory
    ? (inspectedHistory.selectedOptions ?? inspectedHistory.optionKeys.map((k) => optionByKey.get(k)).filter((o): o is StudioOption => Boolean(o)))
    : [];
  const inspectCombinations = inspectedHistory?.providerCombinations ?? { methodRoutes: [], hostedFlows: [], providerRoles: [] };
  const providerUsage = useMemo(
    () => [...(saved?.providerUsage ?? [])].sort((a, b) => b.transactionCount - a.transactionCount || a.providerName.localeCompare(b.providerName)),
    [saved],
  );
  const topProvider = providerUsage.find((p) => p.handlesMostTransactions) ?? providerUsage[0] ?? null;
  const selectedProvider = selectedProviderKey
    ? providerUsage.find((p) => p.providerKey === selectedProviderKey) ?? null
    : null;

  const selectedProviderProfiles = useMemo(
    () => selectedProvider ? providerFeeProfilesFor(selectedProvider, savedOptions, collaboration) : null,
    [selectedProvider, savedOptions, collaboration],
  );
  const selectedProviderOptionRows = useMemo(
    () => selectedProvider ? providerOptionsFor(selectedProvider, savedOptions, collaboration) : [],
    [selectedProvider, savedOptions, collaboration],
  );
  const selectedProviderMethodRows = useMemo(
    () => selectedProvider ? providerMethodPerformance(selectedProvider) : [],
    [selectedProvider],
  );
  const selectedProviderProfit = selectedProvider ? providerProfit(selectedProvider) : null;
  const selectedProviderProfitShare = selectedProvider && selectedProviderProfit !== null && performance?.estimatedProfitMinor
    ? pctShare(selectedProviderProfit, performance.estimatedProfitMinor)
    : null;
  const setupProviderNamesBySetup = useMemo(() => new Map(setups.map((x) => [x.id, setupProviderNames(x)])), [setups]);
  const selectedProviderProfile = selectedProviderProfiles?.hosted[0]?.profile ?? selectedProviderProfiles?.routed[0]?.profile ?? null;

  const openCreateForm = () => {
    setShowCreate(true);
    setInspectVersion(null);
    setSelectedProviderKey(null);
    setNewName("");
    setNewKind("custom");
    setNewDescription("");
    setNewOptionKeys(selectableOptions.map((o) => o.optionKey));
    setSetupError(null);
    setSetupNote(null);
  };
  const closeCreateForm = () => {
    setShowCreate(false);
    setSetupError(null);
  };
  const selectSetup = (id: string) => {
    setSelectedSetupKey(id);
    setWorkspaceTab("performance");
    setSelectedProviderKey(null);
    setInspectVersion(null);
    setSetupNote(null);
    setSetupError(null);
    setNote(null);
  };
  const selectSetupForCombination = (id: string) => {
    setSelectedSetupKey(id);
    setSelectedProviderKey(null);
    setInspectVersion(null);
    setSetupNote(null);
    setSetupError(null);
    setNote(null);
    setWorkspaceTab("providers");
    scrollWorkspaceIntoView();
  };
  const selectProvider = (providerKey: string) => {
    setSelectedProviderKey(providerKey);
    setWorkspaceTab("performance");
    setInspectVersion(null);
    setSetupNote(null);
    setSetupError(null);
    setNote(null);
  };
  const startEditing = () => {
    if (!saved) return;
    setInspectVersion(null);
    setSelectedProviderKey(null);
    setDraftKeys(saved.selectedOptionKeys);
    setNote(null);
    setMode("edit");
  };
  const cancelEditing = () => {
    if (!saved) return;
    setDraftKeys(saved.selectedOptionKeys);
    setNote(null);
    setMode("view");
  };
  const toggleOption = (option: StudioOption) => {
    if (option.available === false || option.selectable === false) return;
    setNote(null);
    setDraftKeys((prev) => prev.includes(option.optionKey) ? prev.filter((k) => k !== option.optionKey) : [...prev, option.optionKey]);
  };
  const toggleNewOption = (key: string) => {
    setSetupError(null);
    setNewOptionKeys((prev) => prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]);
  };
  const useRecommended = () => {
    setDraftKeys(recommendedKeys);
    setNote(null);
  };
  const loadHistory = (entry: StudioHistoryEntry) => {
    setDraftKeys(entry.optionKeys.filter((k) => {
      const option = optionByKey.get(k);
      return Boolean(option && option.available !== false && option.selectable !== false);
    }));
    setNote(null);
  };
  const applyChanges = async () => {
    if (!saved) return;
    setBusy(true);
    setNote(null);
    try {
      const response = await fetch("/api/configuration/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ setup_id: saved.id, option_keys: draftKeys }),
      });
      const body = await response.json() as {
        message?: string; error?: string; view?: StudioPayload; changed?: boolean;
        setup_id?: string; setup_name?: string;
      };
      if (!response.ok) {
        setNote({ kind: "error", text: body.message ?? body.error ?? "Checkout changes could not be applied." });
        return;
      }
      const appliedId = body.setup_id ?? body.view?.selectedSetupKey ?? saved.id;
      if (body.view) {
        setPayload(body.view);
        const appliedSetup = body.view.setups?.find((s) => s.id === appliedId);
        setDraftKeys(appliedSetup?.selectedOptionKeys ?? body.view.configuration?.selectedOptionKeys ?? draftKeys);
      }
      const appliedSetup = body.view?.setups?.find((s) => s.id === appliedId);
      const version = appliedSetup?.version ?? body.view?.configuration?.version;
      const optCount = appliedSetup?.selectedOptions?.length ?? appliedSetup?.optionCount
        ?? body.view?.configuration?.selectedOptions?.length ?? body.view?.configuration?.optionCount ?? 0;
      setSelectedSetupKey(appliedId);
      setNote({
        kind: "ok",
        text: body.changed
          ? `Checkout updated${version ? ` to version ${version}` : ""}. Future checkouts will use ${optCount} configured payment option${optCount === 1 ? "" : "s"}. Existing checkout sessions keep their setup.`
          : "No checkout changes were needed.",
      });
      setMode("view");
    } catch (e) {
      setNote({ kind: "error", text: e instanceof Error ? e.message : "Checkout changes could not be applied." });
    } finally {
      setBusy(false);
    }
  };
  const createSetup = async () => {
    if (setupBusy) return;
    setSetupBusy(true);
    setSetupError(null);
    setSetupNote(null);
    setNote(null);
    try {
      const response = await fetch("/api/configuration/setups", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(), kind: newKind, description: newDescription.trim(), option_keys: newOptionKeys,
        }),
      });
      const body = await response.json() as {
        message?: string; error?: string; view?: StudioPayload; setup_id?: string; setup_name?: string;
      };
      if (!response.ok || !body.view) {
        throw new Error(body.message ?? body.error ?? "The setup could not be created.");
      }
      setPayload(body.view);
      setWorkspaceTab("performance");
      setInspectVersion(null);
      setSelectedProviderKey(null);
      const nextId = body.setup_id ?? body.view.selectedSetupKey ?? null;
      if (nextId) setSelectedSetupKey(nextId);
      setShowCreate(false);
      setSetupNote(payload?.source === "live"
        ? `Setup “${body.setup_name ?? newName.trim()}” created with version 1. It is available for live checkout.`
        : `Setup “${body.setup_name ?? newName.trim()}” created in DEMO with version 1. You can edit its options or use it for checkout.`);
    } catch (e) {
      setSetupError(e instanceof Error ? e.message : "The setup could not be created.");
    } finally {
      setSetupBusy(false);
    }
  };
  const activateSetup = async (id: string) => {
    if (setupBusy) return;
    const target = setups.find((s) => s.id === id);
    setSetupBusy(true);
    setSetupError(null);
    setSetupNote(null);
    setNote(null);
    try {
      const response = await fetch(`/api/configuration/setups/${encodeURIComponent(id)}/activate`, { method: "POST" });
      const body = await response.json() as {
        message?: string; error?: string; view?: StudioPayload; setup_id?: string; setup_name?: string;
      };
      if (!response.ok || !body.view) {
        throw new Error(body.message ?? body.error ?? "The setup could not be activated.");
      }
      setPayload(body.view);
      setInspectVersion(null);
      setSelectedProviderKey(null);
      setSelectedSetupKey(body.setup_id ?? id);
      setSetupNote(payload?.source === "live"
        ? `“${body.setup_name ?? target?.name ?? "Setup"}” is now the active live checkout setup. New payments use this setup; existing payments keep the setup they started with.`
        : `“${body.setup_name ?? target?.name ?? "Setup"}” is now the active DEMO checkout setup. Existing checkout sessions keep their setup.`);
    } catch (e) {
      setSetupError(e instanceof Error ? e.message : "The setup could not be activated.");
    } finally {
      setSetupBusy(false);
    }
  };
  const duplicateSetup = async (id: string) => {
    if (setupBusy) return;
    setSetupBusy(true);
    setSetupError(null);
    setSetupNote(null);
    setNote(null);
    try {
      const response = await fetch(`/api/configuration/setups/${encodeURIComponent(id)}/duplicate`, { method: "POST" });
      const body = await response.json() as {
        message?: string; error?: string; view?: StudioPayload; setup_id?: string; setup_name?: string;
      };
      if (!response.ok || !body.view) {
        throw new Error(body.message ?? body.error ?? "The setup could not be duplicated.");
      }
      setPayload(body.view);
      setInspectVersion(null);
      setSelectedProviderKey(null);
      const nextId = body.setup_id ?? body.view.selectedSetupKey ?? id;
      setSelectedSetupKey(nextId);
      setSetupNote(`Setup duplicated as “${body.setup_name ?? "new setup"}” with version 1.`);
    } catch (e) {
      setSetupError(e instanceof Error ? e.message : "The setup could not be duplicated.");
    } finally {
      setSetupBusy(false);
    }
  };

  const workspaceTabs: Array<{ key: typeof workspaceTab; label: string }> = [
    { key: "performance", label: "Performance overview" },
    { key: "providers", label: "Provider combinations" },
    { key: "compare", label: "Setup comparison" },
    { key: "history", label: "Setup history" },
  ];

  const head = (
    <div className="page-head studio-head">
      <div className="studio-head-copy">
        <p className="crumb"><Link to="/">Home</Link> / <span className="pdir-crumb-current" aria-current="page">Checkout Studio</span></p>
        <h1>Checkout Studio</h1>
        <p className="sub">Preview your checkout and choose what customers see.</p>
      </div>
      {payload && (
        <div className="studio-head-side">
          <span className={`pdir-env-pill ${payload.source === "demo" ? "is-demo" : "is-live"}`}>
            <FlaskIcon />
            {payload.source === "demo" ? "Demo environment" : "Live environment"}
          </span>
        </div>
      )}
    </div>
  );

  if (res.state === "loading") return <StudioSkeleton />;

  if (res.state === "error") {
    return (
      <div className="studio-page">
        {head}
        <div className="card studio-state-card">
          <ErrorState title="We could not load Checkout Studio" message={res.error ?? "Checkout Studio is unavailable right now."} onRetry={() => res.reload()} />
        </div>
      </div>
    );
  }

  if (!payload || !payload.available || !saved) {
    return (
      <div className="studio-page">
        {head}
        <div className="card studio-unavailable">
          <h2>Checkout Studio is not available in live mode yet</h2>
          <p>{payload?.reason ?? "Live checkout configuration is not implemented in this build, so no setup is shown as editable."}</p>
          <p className="hint">Use the Provider directory to inspect connected providers. No live checkout configuration has been changed.</p>
          <div className="studio-unavailable-actions">
            <Link to="/connectors/configuration" className="btn btn-primary">Open Provider directory</Link>
            <Link to="/" className="btn btn-secondary">Back to Home</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="studio-page">
      {head}
      <div className="row" aria-label="Checkout Studio workspace" style={{ gap: 6, marginBottom: 12 }}>
        <button type="button" aria-pressed={studioWorkspace === "design"} className={`btn btn-sm ${studioWorkspace === "design" ? "btn-primary" : "btn-secondary"}`} onClick={() => setStudioWorkspace("design")}>Design</button>
        <button type="button" aria-pressed={studioWorkspace === "setup"} className={`btn btn-sm ${studioWorkspace === "setup" ? "btn-primary" : "btn-secondary"}`} onClick={() => setStudioWorkspace("setup")}>Payment setup</button>
      </div>
      {studioWorkspace === "design" ? (
        <CheckoutThemeBuilder live={payload?.source === "live"} />
      ) : (
      <>
      {note && mode === "view" && (
        <p className={note.kind === "error" ? "studio-note is-error" : "studio-note is-ok"} role={note.kind === "error" ? "alert" : "status"}>
          {note.text}
        </p>
      )}

      {mode === "view" ? (
        <>
          <div className="studio-topbar">
            <div className="studio-active-copy">
              <div className="studio-active-title-row">
                <h2>{saved.name}</h2>
                {isActiveSetup
                  ? <span className="studio-active-pill"><CheckIcon /> Active</span>
                  : <span className="studio-draft-pill">Saved setup</span>}
                <span className="studio-version">Version {saved.version}</span>
              </div>
              <p>
                Last applied {dateTime(saved.updatedAt)} by {saved.updatedBy}. {savedOptions.length} payment option{savedOptions.length === 1 ? "" : "s"} {isActiveSetup ? "active" : "configured"} · {setupKindLabel} setup.
              </p>
            </div>
            <div className="studio-topbar-actions">
              {!isActiveSetup && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void activateSetup(saved.id)}
                  disabled={setupBusy}
                  aria-label={`Activate selected setup ${saved.name}`}
                >Use this setup</button>
              )}
              <Link to="/connectors/configuration" className="btn btn-secondary">Provider directory</Link>
              <button type="button" className="btn btn-primary" onClick={startEditing}>Change options</button>
            </div>
          </div>

          {setupError && !showCreate && <p className="studio-note is-error" role="alert">{setupError}</p>}
          {setupNote && <p className="studio-note is-ok" role="status">{setupNote}</p>}

          <div className="studio-layout studio-layout-preview-first">
            <CheckoutPreview options={savedOptions} mode="current" configLabel={`${saved.name} preview`} demo={payload.source === "demo"} />
            <aside className="studio-side">
              <section className="studio-side-card">
                <h2>Selected setup</h2>
                <p className="setup-side-name">{saved.name}</p>
                <p className="studio-hint">{setupDescription}</p>
                <dl className="setup-side-facts">
                  <div><dt>Type</dt><dd>{setupKindLabel}</dd></div>
                  <div><dt>Version</dt><dd>{saved.version}</dd></div>
                  <div><dt>Status</dt><dd>{isActiveSetup ? "Active" : "Saved"}</dd></div>
                  <div><dt>Payment options</dt><dd>{savedOptions.length}</dd></div>
                  <div><dt>Last applied</dt><dd>{dateTime(saved.updatedAt)}</dd></div>
                </dl>
              </section>
            </aside>
          </div>

          <section className="studio-panel setup-workspace" aria-label="Payment setup">
            <div className="studio-panel-head-row">
              <div>
                <h2>Payment setup</h2>
                <p>Create, open or compare payment setups. Select a setup card to open its performance dashboard; each setup keeps its own providers, routing, performance and version history.</p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm setup-create-cta"
                onClick={() => showCreate ? closeCreateForm() : openCreateForm()}
                aria-expanded={showCreate}
              >{showCreate ? "Close setup form" : <><span aria-hidden="true">+</span> Create New Setup</>}</button>
            </div>

            {showCreate && (
              <form className="setup-create-panel" onSubmit={(e) => { e.preventDefault(); void createSetup(); }}>
                <div className="setup-create-head">
                  <div>
                    <h3>Create New Setup</h3>
                    <p>{payload.source === "live"
                      ? "Choose only options available in live mode. Live options are validated against connected providers and active payment capabilities before saving."
                      : "DEMO environment only — choose connected providers and payment methods for a new E-commerce, Offline or Custom setup. Nothing is sent to real providers."}</p>
                  </div>
                </div>
                {setupError && <p className="studio-note is-error" role="alert">{setupError}</p>}
                <div className="setup-create-fields">
                  <label className="setup-field">
                    <span>Setup name</span>
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => { setNewName(e.target.value); setSetupError(null); }}
                      aria-label="Setup name"
                      placeholder="e.g. Weekend counter checkout"
                      maxLength={64}
                    />
                  </label>
                  <label className="setup-field">
                    <span>Description <em>optional</em></span>
                    <input
                      type="text"
                      value={newDescription}
                      onChange={(e) => setNewDescription(e.target.value)}
                      aria-label="Setup description"
                      placeholder="What is this setup used for?"
                      maxLength={240}
                    />
                  </label>
                </div>
                <fieldset className="setup-create-kind">
                  <legend>Setup type</legend>
                  <div className="setup-kind-options" role="radiogroup" aria-label="Setup type options">
                    {(Object.keys(SETUP_KIND_META) as SetupKind[]).map((kind) => {
                      const meta = SETUP_KIND_META[kind];
                      return (
                        <label key={kind} className={`setup-kind-option${newKind === kind ? " is-selected" : ""}`}>
                          <input
                            type="radio"
                            name="setup-kind"
                            value={kind}
                            checked={newKind === kind}
                            onChange={() => { setNewKind(kind); setSetupError(null); }}
                            aria-label={`Setup type ${meta.label}`}
                          />
                          <span className="setup-kind-option-icon"><SetupKindMark kind={kind} /></span>
                          <span className="setup-kind-option-copy">
                            <strong>{meta.label}</strong>
                            <span>{meta.description}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
                <fieldset className="setup-create-options">
                  <legend>Providers and payment methods</legend>
                  <p>Only connected providers and authorised methods are selectable. Order is ranked by demo success rate and effective fee.</p>
                  <div className="setup-create-option-grid">
                    {selectableOptions.map((o) => (
                      <label key={o.optionKey} className={`setup-create-option${newOptionKeys.includes(o.optionKey) ? " is-checked" : ""}`}>
                        <input
                          type="checkbox"
                          checked={newOptionKeys.includes(o.optionKey)}
                          onChange={() => toggleNewOption(o.optionKey)}
                          aria-label={`Include payment option ${o.label}`}
                        />
                        <OptionMark option={o} />
                        <span>
                          <strong>{o.label}</strong>
                          <small>Rank #{o.rank} · {o.demoProfile ? `${o.demoProfile.successRatePct}% success · ${o.demoProfile.effectiveFeePct}% fee` : "Demo profile"}</small>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="setup-create-actions">
                  <button type="button" className="btn btn-secondary" onClick={closeCreateForm} disabled={setupBusy}>Cancel</button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={setupBusy || newName.trim().length < 2 || newOptionKeys.length === 0}
                  >{setupBusy ? "Creating…" : "Create setup"}</button>
                </div>
              </form>
            )}

            <div className="setup-cards">
              {setups.map((setup) => {
                const kind = setup.kind ?? "custom";
                const selected = setup.id === saved.id;
                const active = setup.id === activeSetupKey;
                const isBest = setup.bestOverall === true || setup.id === payload.bestSetupId;
                return (
                  <article key={setup.id} className={`setup-card${selected ? " is-selected" : ""}${active ? " is-active" : ""}${isBest ? " is-best" : ""}`} data-setup-id={setup.id} title={setup.description ?? SETUP_KIND_META[kind]?.description}>
                    <div
                      className="setup-card-select"
                      role="button"
                      tabIndex={0}
                      aria-label={`Open ${setup.name} performance dashboard`}
                      aria-pressed={selected}
                      onClick={() => selectSetup(setup.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          selectSetup(setup.id);
                        }
                      }}
                    >
                      <div className="setup-card-head">
                        <span className={`setup-kind-badge is-${kind}`}><SetupKindMark kind={kind} /> {setup.kindLabel ?? SETUP_KIND_META[kind]?.label ?? "Custom"}</span>
                        <div className="setup-card-pills">
                          {isBest && <span className="setup-best-pill">Best overall</span>}
                          {active && <span className="setup-active-pill"><CheckIcon /> Active</span>}
                        </div>
                      </div>
                      <h3>{setup.name}</h3>
                      <p className="setup-card-description">{setup.description ?? SETUP_KIND_META[kind]?.description}</p>
                      <p className="setup-card-meta">Version {setup.version} · {setup.selectedOptionKeys.length} payment option{setup.selectedOptionKeys.length === 1 ? "" : "s"}</p>
                      <div className="studio-pair-chips setup-card-chips">
                        {setup.selectedOptions.map((o) => (
                          <span key={o.optionKey} className="studio-pair-chip is-compact">{o.label}</span>
                        ))}
                      </div>
                      <span className="setup-card-open-hint">
                        {selected ? "Performance dashboard open" : "Open performance dashboard"}
                        <span aria-hidden="true">→</span>
                      </span>
                    </div>
                    <div className="setup-card-actions">
                      {selected ? (
                        <span className="setup-viewing-label">Viewing</span>
                      ) : (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => selectSetup(setup.id)} aria-label={`View setup ${setup.name}`}>View setup</button>
                      )}
                      {!active && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm setup-use-btn"
                          onClick={() => void activateSetup(setup.id)}
                          disabled={setupBusy}
                          aria-label={`Activate setup ${setup.name} from cards`}
                        >Use this setup</button>
                      )}
                      <button
                        type="button"
                        className="studio-text-btn"
                        onClick={() => void duplicateSetup(setup.id)}
                        disabled={setupBusy}
                        aria-label={`Duplicate setup ${setup.name}`}
                      >Duplicate</button>
                    </div>
                  </article>
                );
              })}
            </div>
            <div className="setup-tabs" role="tablist" aria-label="Setup workspace tabs">
              {workspaceTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  id={`setup-tab-${tab.key}`}
                  aria-selected={workspaceTab === tab.key}
                  aria-controls={`setup-tabpanel-${tab.key}`}
                  tabIndex={workspaceTab === tab.key ? 0 : -1}
                  className={`setup-tab${workspaceTab === tab.key ? " is-active" : ""}`}
                  onClick={() => openWorkspaceTab(tab.key)}
                >
                  {tab.label}
                  {tab.key === "history" && <span className="setup-tab-count" aria-hidden="true" title={`${setups.length} payment setup${setups.length === 1 ? "" : "s"}`}>{setups.length}</span>}
                  {tab.key === "compare" && <span className="setup-tab-count" aria-hidden="true">{setups.length}</span>}
                </button>
              ))}
            </div>

            <div
              className="setup-tab-panel"
              role="tabpanel"
              id={`setup-tabpanel-${workspaceTab}`}
              aria-labelledby={`setup-tab-${workspaceTab}`}
              ref={workspacePanelRef}
            >
              {workspaceTab === "performance" && (
                selectedProvider ? (
                  <section className="setup-tab-section setup-provider-detail" aria-label={`${selectedProvider.providerName} provider performance`}>
                    <div className="provider-detail-nav">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm provider-back-btn"
                        onClick={() => setSelectedProviderKey(null)}
                        aria-label="Back to combination performance"
                      >← Back to combination performance</button>
                      <div className="provider-breadcrumb" aria-label="Breadcrumb">
                        <span>{saved.name}</span>
                        <span aria-hidden="true">/</span>
                        <span>Combination performance</span>
                        <span aria-hidden="true">/</span>
                        <span className="is-current">{selectedProvider.providerName} details</span>
                      </div>
                    </div>
                    <div className="setup-dashboard-banner">
                      <div className="setup-dashboard-copy">
                        <span className="setup-dashboard-eyebrow">Provider details</span>
                        <h3>{selectedProvider.providerName} performance</h3>
                        <p><strong>{selectedProvider.providerName}</strong> · {selectedProvider.handlesMostTransactions ? "Handles most transactions" : "Connected provider"} · {saved.name} · Version {saved.version}</p>
                      </div>
                      <span className="setup-data-source-pill">{payload.source === "live" ? "Live provider data" : "Simulated DEMO data"}</span>
                    </div>
                    <div className="provider-role-strip">
                      {selectedProvider.roles.map((role) => <span key={role}>{role}</span>)}
                    </div>
                    <div className="setup-data-basis" role="note">
                      <strong>{payload.source === "live" ? "Live provider attribution — attributed payments only." : "Simulated DEMO provider attribution — not live provider performance."}</strong>{" "}
                      {payload.source === "live"
                        ? "Volume, success rate and estimated cost come from live payments attributed to this setup. Provider-hosted options are not available live; method-routed options use recorded live provider outcomes."
                        : "Provider-hosted options attribute 100% of their simulated option volume to the hosting provider. Method-routed options split simulated volume equally across connected eligible providers in DEMO; when only one provider is connected for a method it receives 100%. Contribution shares compare this provider's attributed figures with the selected combination totals."}
                    </div>
                    <section className="provider-identity-panel" aria-label={`${selectedProvider.providerName} connection and capabilities`}>
                      <div className="provider-identity-top">
                        <span className="provider-identity-mark"><ProviderUsageLogo providerKey={selectedProvider.providerKey} /></span>
                        <div className="provider-identity-copy">
                          <h4>{selectedProvider.providerName}</h4>
                          <p>{selectedProvider.providerKey} · Connected provider in this setup</p>
                        </div>
                        <span className="provider-connected-pill"><span className="provider-online-dot" aria-hidden="true" />Connected · {payload.source === "live" ? "LIVE" : "DEMO"}</span>
                      </div>
                      <div className="provider-identity-grid">
                        <div>
                          <span>Environment</span>
                          <strong>{selectedProviderProfile?.environment ?? "Demo — simulated"}</strong>
                          <small>{selectedProviderProfile?.connectionStatus ?? "Connected simulation — no live provider call"}</small>
                        </div>
                        <div>
                          <span>Role in this combination</span>
                          <div className="provider-identity-chips">
                            {selectedProvider.roles.map((role) => <span key={role}>{role}</span>)}
                          </div>
                        </div>
                        <div>
                          <span>Payment options &amp; capabilities</span>
                          <div className="provider-identity-chips">
                            {selectedProviderOptionRows.length === 0 ? <span>No options recorded</span> : selectedProviderOptionRows.map((row) => (
                              <span key={row.option.optionKey}>{row.option.label} · {row.mode === "provider_hosted" ? "Provider-hosted" : row.mode === "both" ? "Routing + hosted" : "Method routing"}</span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <p className="provider-identity-note">Identity and connection details come from the selected demo combination. No live credentials or provider calls are used in Checkout Studio.</p>
                    </section>

                    <div className="setup-metrics provider-metrics">
                      <div className="setup-metric">
                        <span>Transaction volume <span className="setup-simulated-pill">Simulated</span></span>
                        <strong>{selectedProvider.transactionCount.toLocaleString("en-IN")}</strong>
                        <small>{fmtPct(selectedProvider.volumeSharePct)} of combination volume</small>
                      </div>
                      <div className="setup-metric">
                        <span>Success rate <span className="setup-simulated-pill">Simulated</span></span>
                        <strong>{fmtPct(selectedProvider.successRatePct)}</strong>
                        <small>Attributed simulated success rate</small>
                      </div>
                      <div className="setup-metric">
                        <span>Failure rate <span className="setup-simulated-pill">Simulated</span></span>
                        <strong>{fmtPct(selectedProvider.failureRatePct)}</strong>
                        <small>100% − success rate</small>
                      </div>
                      <div className="setup-metric">
                        <span>Processing cost <span className="setup-estimated-pill">Est.</span></span>
                        <strong>{compactInr(selectedProvider.processingCostMinor)}</strong>
                        <small>{fmtPct(selectedProvider.contribution.processingCostSharePct)} of combination cost</small>
                      </div>
                      <div className="setup-metric setup-metric-contribution">
                        <span>Contribution to combination <span className="setup-simulated-pill">Simulated</span></span>
                        <strong>{fmtPct(selectedProvider.contribution.volumeSharePct)}</strong>
                        <small>of combination transaction volume</small>
                      </div>
                    </div>
                    <section className="provider-contribution-panel" aria-label="Contribution to overall combination">
                      <div className="setup-subhead">
                        <div>
                          <h4>Contribution to overall combination</h4>
                          <p>Share of <strong>{saved.name}</strong> attributed to {selectedProvider.providerName} under the simulated DEMO attribution model.</p>
                        </div>
                      </div>
                      <div className="provider-contribution-grid">
                        {[
                          {
                            key: "volume", label: "Transaction volume", value: selectedProvider.contribution.volumeSharePct,
                            detail: `${selectedProvider.transactionCount.toLocaleString("en-IN")} of ${(performance?.transactionCount ?? 0).toLocaleString("en-IN")} simulated payments`,
                          },
                          {
                            key: "success", label: "Successful transactions", value: selectedProvider.contribution.successfulSharePct,
                            detail: "Share of successful simulated payments",
                          },
                          {
                            key: "cost", label: "Processing cost", value: selectedProvider.contribution.processingCostSharePct,
                            detail: `${compactInr(selectedProvider.processingCostMinor)} of ${compactInr(performance?.processingCostMinor)} estimated cost`,
                          },
                          {
                            key: "revenue", label: "Estimated payment value", value: selectedProvider.contribution.estimatedRevenueSharePct,
                            detail: "Share of estimated payment value at ₹1,499 sample ticket",
                          },
                        ].map((item) => (
                          <div key={item.key} className="provider-contribution-item">
                            <div className="provider-contribution-item-head">
                              <span>{item.label}</span>
                              <strong>{fmtPct(item.value)}</strong>
                            </div>
                            <div
                              className="provider-share-bar"
                              role="progressbar"
                              aria-label={`${selectedProvider.providerName} ${item.label} contribution`}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={item.value}
                            >
                              <span style={{ width: `${Math.min(100, Math.max(0, item.value))}%` }} />
                            </div>
                            <small>{item.detail}</small>
                          </div>
                        ))}
                      </div>
                    </section>
                    <div className="provider-profit-impact">
                      <section className="provider-profit-panel" aria-label="Estimated profit contribution">
                        <div className="setup-subhead"><div><h4>Estimated profit contribution</h4><p>Estimated value retained from this provider&apos;s attributed simulated volume after estimated processing cost.</p></div></div>
                        <div className="provider-profit-number">
                          <strong>{selectedProviderProfit === null ? "Not available" : compactInr(Math.max(0, selectedProviderProfit))}</strong>
                          <span>{selectedProviderProfitShare === null ? "Share unavailable" : `${fmtPct(selectedProviderProfitShare)} of combination estimated profit`}</span>
                        </div>
                        <p className="studio-hint">Estimated payment value {compactInr(selectedProvider.estimatedRevenueMinor)} − processing cost {compactInr(selectedProvider.processingCostMinor)} = {compactInr(Math.max(0, selectedProviderProfit ?? 0))}. Simulated DEMO estimate; excludes taxes, refunds and chargebacks.</p>
                      </section>
                      <section className="provider-impact-panel" aria-label="Impact on overall combination">
                        <div className="setup-subhead"><div><h4>How this affects the overall combination</h4><p>What changes for <strong>{saved.name}</strong> when {selectedProvider.providerName}&apos;s share of volume, success or cost changes.</p></div></div>
                        <p className="provider-impact-copy"><strong>{selectedProvider.providerName}</strong> carries {fmtPct(selectedProvider.contribution.volumeSharePct)} of simulated transaction volume, {fmtPct(selectedProvider.contribution.successfulSharePct)} of successful simulated payments and {fmtPct(selectedProvider.contribution.processingCostSharePct)} of estimated processing cost. Its estimated profit contribution is {selectedProviderProfitShare === null ? "not available" : `${fmtPct(selectedProviderProfitShare)} of the combination total`}. Lower success or higher cost for this provider reduces the selected combination&apos;s totals according to its attributed share.</p>
                      </section>
                    </div>

                    <section className="provider-method-panel" aria-label={`${selectedProvider.providerName} performance by payment method`}>
                      <div className="setup-subhead"><div><h4>Performance by payment method</h4><p>Attributed simulated volume by customer payment option. Per-method outcomes are estimated using {selectedProvider.providerName}&apos;s provider-wide simulated rates.</p></div></div>
                      <div className="studio-table-wrap">
                        <table className="provider-method-table">
                          <thead>
                            <tr><th>Customer option</th><th>Route</th><th>Attributed payments</th><th>Share of option</th><th>Est. success</th><th>Est. failed</th><th>Est. cost</th></tr>
                          </thead>
                          <tbody>
                            {selectedProviderMethodRows.map((row) => (
                              <tr key={`${row.optionKey}:${row.mode}`}>
                                <td data-label="Customer option"><strong>{row.optionLabel}</strong></td>
                                <td data-label="Route"><span className={`provider-mode-pill is-${row.mode}`}>{row.mode === "method_routing" ? "Method routing" : "Provider-hosted"}</span></td>
                                <td data-label="Attributed payments">{row.transactionCount.toLocaleString("en-IN")}</td>
                                <td data-label="Share of option">{fmtPct(row.shareOfOptionPct)}</td>
                                <td data-label="Est. success">{row.estimatedSuccess.toLocaleString("en-IN")}</td>
                                <td data-label="Est. failed">{row.estimatedFailed.toLocaleString("en-IN")}</td>
                                <td data-label="Est. cost">{compactInr(row.estimatedCost)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p className="studio-hint">Provider-wide simulated success rate {fmtPct(selectedProvider.successRatePct)} and failure rate {fmtPct(selectedProvider.failureRatePct)} are applied proportionally to each option&apos;s attributed transaction count; estimated cost is allocated the same way. Totals can differ from provider-level figures by rounding. Not live provider performance.</p>
                    </section>

                    <section className="provider-attribution-panel" aria-label="Simulated volume attribution">
                      <div className="setup-subhead">
                        <div>
                          <h4>How simulated volume is attributed</h4>
                          <p>Each customer-facing option contributes once. A provider can serve both method routing and provider-hosted checkout without creating duplicate customer options.</p>
                        </div>
                      </div>
                      <div className="provider-attribution-list">
                        {selectedProvider.attributions.map((a) => (
                          <div key={`${a.optionKey}:${a.mode}`} className="provider-attribution-row">
                            <div className="provider-attribution-row-head">
                              <div className="provider-attribution-option">
                                <strong>{a.optionLabel}</strong>
                                <span className={`provider-mode-pill is-${a.mode}`}>{a.mode === "method_routing" ? "Method routing" : "Provider-hosted"}</span>
                              </div>
                              <div className="provider-attribution-meta">
                                <span>{a.transactionCount.toLocaleString("en-IN")} simulated payments</span>
                                <span>{fmtPct(a.shareOfOptionPct)} of option volume</span>
                              </div>
                            </div>
                            <p>{a.basis}</p>
                          </div>
                        ))}
                      </div>
                    </section>
                    <section className="provider-fees-panel" aria-label={`${selectedProvider.providerName} fees and configuration`}>
                      <div className="setup-subhead"><div><h4>Fees &amp; configuration</h4><p>Fee schedules and adapter notes recorded on demo profiles linked to {selectedProvider.providerName} in this setup.</p></div></div>
                      {selectedProviderProfiles && selectedProviderProfiles.hosted.length > 0 ? (
                        <div className="provider-fee-cards">
                          {selectedProviderProfiles.hosted.map(({ option, profile }) => (
                            <div className="provider-fee-card" key={option.optionKey}>
                              <div className="provider-fee-card-head"><strong>{option.label}</strong><span className="studio-mini-pill">Simulated fee schedule</span></div>
                              <dl>
                                <div><dt>Fees</dt><dd>{profile.fees}</dd></div>
                                <div><dt>Settlement</dt><dd>{profile.settlement}</dd></div>
                                <div><dt>Environment</dt><dd>{profile.environment}</dd></div>
                                <div><dt>Adapter</dt><dd>{profile.adapterLabel}</dd></div>
                                <div><dt>Live status</dt><dd>{profile.liveStatus}</dd></div>
                              </dl>
                              <p>{profile.note}</p>
                            </div>
                          ))}
                        </div>
                      ) : selectedProviderProfiles && selectedProviderProfiles.routed.length > 0 ? (
                        <div className="provider-fee-cards">
                          {selectedProviderProfiles.routed.map(({ option, profile }) => (
                            <div className="provider-fee-card" key={option.optionKey}>
                              <div className="provider-fee-card-head"><strong>{option.label} · shared routing profile</strong><span className="studio-mini-pill">Simulated route profile</span></div>
                              <dl>
                                <div><dt>Fees</dt><dd>{profile.fees}</dd></div>
                                <div><dt>Settlement</dt><dd>{profile.settlement}</dd></div>
                                <div><dt>Adapter</dt><dd>{profile.adapterLabel}</dd></div>
                              </dl>
                              <p>{profile.note} This is the shared {option.label} routing profile, not a provider-specific fee card for {selectedProvider.providerName}.</p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="studio-muted">No fee or adapter profile is recorded for {selectedProvider.providerName} in this demo combination.</p>
                      )}
                      <div className="provider-config-summary">
                        <div><span>Setup</span><strong>{saved.name}</strong><small>Version {saved.version} · {isActiveSetup ? "Active setup" : "Saved setup"}</small></div>
                        <div><span>Options attributed</span><strong>{selectedProvider.attributions.length}</strong><small>{selectedProvider.roles.length} role{selectedProvider.roles.length === 1 ? "" : "s"} in this combination</small></div>
                        <div><span>Data source</span><strong>Simulated DEMO</strong><small>No live provider call or credential</small></div>
                      </div>
                    </section>

                    <div className="provider-detail-footer">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm provider-back-btn"
                        onClick={() => setSelectedProviderKey(null)}
                      >← Back to combination performance</button>
                    </div>
                  </section>
                ) : (
                  <section className="setup-tab-section setup-performance" aria-label="Performance overview">
                    <div className="setup-dashboard-banner">
                      <div className="setup-dashboard-copy">
                        <span className="setup-dashboard-eyebrow">Detailed performance dashboard</span>
                        <h3>Performance overview</h3>
                        <p><strong>{saved.name}</strong> · Version {saved.version} · {isActiveSetup ? "Active setup" : "Saved setup"} · {savedOptions.length} payment option{savedOptions.length === 1 ? "" : "s"}</p>
                      </div>
                      <span className="setup-data-source-pill">{payload.source === "live" ? "Live ledger data" : "Simulated DEMO data"}</span>
                    </div>
                    <div className="setup-data-basis" role="note">
                      {payload.source === "live" ? (
                        <>
                          <strong>Live metrics — attributed payments only.</strong> Success rate and transaction volume come from live payments attributed to this setup. Historical payments created before setup attribution are not counted. Processing cost is estimated from merchant-declared fee schedules; retained value is payment value minus estimated cost, before taxes, refunds, chargebacks and other operating costs.
                        </>
                      ) : (
                        <>
                          <strong>Simulated DEMO metrics — not live performance.</strong> No live performance data is connected for these demo setups. Transaction success rate, failure rate and transaction volume are simulated from DEMO provider profiles. Processing cost and estimated merchant profit are projections using a declared ₹1,499 sample order and simulated fee schedules.
                        </>
                      )}
                    </div>

                    <section className="setup-overview-block" aria-label="Setup overview connected providers">
                      <div className="setup-subhead">
                        <div>
                          <h4>Setup overview</h4>
                          <p>Connected payment providers in this combination. Only connected providers are shown — select a provider card to open its detailed performance.</p>
                        </div>
                        <span className="setup-overview-count">{providerUsage.length} connected provider{providerUsage.length === 1 ? "" : "s"}</span>
                      </div>
                      {providerUsage.length > 0 ? (
                        <div className="provider-usage-grid">
                          {providerUsage.map((provider) => (
                            <button
                              key={provider.providerKey}
                              type="button"
                              className={`provider-usage-card${provider.handlesMostTransactions ? " is-top" : ""}`}
                              onClick={() => selectProvider(provider.providerKey)}
                              aria-label={`Open provider performance for ${provider.providerName}`}
                            >
                              <div className="provider-usage-card-head">
                                <span className="provider-usage-mark"><ProviderUsageLogo providerKey={provider.providerKey} /></span>
                                <div className="provider-usage-identity">
                                  <strong>{provider.providerName}</strong>
                                  <span>{provider.providerKey}</span>
                                </div>
                                {provider.handlesMostTransactions && <span className="provider-top-pill">Most transactions</span>}
                              </div>
                              <div className="provider-usage-role-chips">
                                {provider.roles.map((role) => <span key={role}>{role}</span>)}
                              </div>
                              <div className="provider-usage-stats">
                                <div><span>{payload.source === "live" ? "Attributed payments" : "Simulated volume"}</span><strong>{provider.transactionCount.toLocaleString("en-IN")}</strong></div>
                                <div><span>Usage share</span><strong>{fmtPct(provider.volumeSharePct)}</strong></div>
                                <div><span>Success rate</span><strong>{fmtPct(provider.successRatePct)}</strong></div>
                              </div>
                              <div
                                className="provider-usage-bar"
                                role="progressbar"
                                aria-label={`${provider.providerName} share of combination transaction volume`}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={provider.volumeSharePct}
                              >
                                <span style={{ width: `${Math.min(100, Math.max(0, provider.volumeSharePct))}%` }} />
                              </div>
                              <span className="provider-usage-open">Open provider performance <span aria-hidden="true">→</span></span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="studio-muted">No connected provider usage data is available for this setup.</p>
                      )}
                    </section>

                    <section className="combination-performance-block" aria-label="Combination performance">
                      <div className="setup-subhead">
                        <div>
                          <h4>Combination performance</h4>
                          <p>{payload.source === "live" ? <>Overall live performance for <strong>{saved.name}</strong>. Metrics use payments attributed to this setup and are transaction-volume weighted across its selected options.</> : <>Overall estimated DEMO performance for <strong>{saved.name}</strong>. Metrics are transaction-volume weighted across the selected payment options.</>}</p>
                        </div>
                      </div>
                      <div className="setup-metrics">
                        <div className="setup-metric">
                          <span>Transaction success rate <span className="setup-simulated-pill">{payload.source === "live" ? "Live" : "Simulated"}</span></span>
                          <strong>{payload.source === "live" && performance?.decidedCount === 0 ? "Not available" : fmtPct(performance?.successRatePct)}</strong>
                          <small>{payload.source === "live" ? "Weighted across attributed payments" : "Weighted across selected options · simulated profile data"}</small>
                        </div>
                        <div className="setup-metric">
                          <span>Failure rate <span className="setup-simulated-pill">{payload.source === "live" ? "Live" : "Simulated"}</span></span>
                          <strong>{payload.source === "live" && performance?.decidedCount === 0 ? "Not available" : fmtPct(performance?.failureRatePct)}</strong>
                          <small>{payload.source === "live" ? "100% − success rate · attributed payments" : "100% − success rate · simulated profile data"}</small>
                        </div>
                        <div className="setup-metric">
                          <span>Transaction volume <span className="setup-simulated-pill">{payload.source === "live" ? "Live" : "Simulated"}</span></span>
                          <strong>{performance ? performance.transactionCount.toLocaleString("en-IN") : "Not available"}</strong>
                          <small>{performance ? (payload.source === "live" ? `payments · ${compactInr(performance.estimatedRevenueMinor)} processed value` : `payments · ~${compactInr(performance.estimatedRevenueMinor)} value`) : "Volume unavailable"}</small>
                        </div>
                        <div className="setup-metric">
                          <span>Processing cost <span className="setup-estimated-pill">Est.</span></span>
                          <strong>{compactInr(performance?.processingCostMinor)}</strong>
                          <small>{performance ? `${fmtPct(performance.effectiveFeePct)} effective fee on attributed volume` : "Estimated cost unavailable"}</small>
                        </div>
                        <div className="setup-metric setup-metric-profit">
                          <span>{payload.source === "live" ? "Retained value (estimated)" : "Estimated merchant profit"} <span className="setup-estimated-pill">Est.</span></span>
                          <strong>{compactInr(performance?.estimatedProfitMinor)}</strong>
                          <small>Before taxes, refunds, chargebacks and other operating costs</small>
                        </div>
                      </div>
                      {performance && (
                        <p className="setup-profit-formula">
                          <strong>Calculation:</strong> estimated payment value {compactInr(performance.estimatedRevenueMinor)} − estimated processing cost {compactInr(performance.processingCostMinor)} = estimated merchant profit {compactInr(performance.estimatedProfitMinor)}. Effective fee {fmtPct(performance.effectiveFeePct)} of estimated payment value.
                        </p>
                      )}
                      {topProvider && (
                        <div className="provider-usage-summary" role="status">
                          <div>
                            <span className="provider-usage-summary-label">Provider-wise usage</span>
                            <p>{payload.source === "live" ? (
                              <><strong>{topProvider.providerName}</strong> handles the most attributed payments — {topProvider.transactionCount.toLocaleString("en-IN")} payment{topProvider.transactionCount === 1 ? "" : "s"} ({fmtPct(topProvider.volumeSharePct)} of combination volume).</>
                            ) : (
                              <><strong>{topProvider.providerName}</strong> handles the most transactions — {topProvider.transactionCount.toLocaleString("en-IN")} simulated payments ({fmtPct(topProvider.volumeSharePct)} of combination volume).</>
                            )}</p>
                          </div>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => selectProvider(topProvider.providerKey)}
                            aria-label={`View provider details for ${topProvider.providerName}`}
                          >View {topProvider.providerName} details</button>
                        </div>
                      )}
                      <p className="setup-estimate-note"><strong>{payload.source === "live" ? "Live setup metrics:" : "Estimated DEMO metrics:"}</strong> {performance?.note ?? "Performance data is not available for this setup."}</p>
                    </section>
                  </section>
                )
              )}

              {workspaceTab === "providers" && (
                <section className="setup-tab-section setup-collaboration" aria-label="Provider combinations">
                  <div className="studio-panel-head-row">
                    <div>
                      <h3>Provider combinations</h3>
                      <p>How providers work together for <strong>{saved.name}</strong>. Method-based routing and provider-hosted checkout are internal mappings — each selected customer option appears once, with no duplicate customer-facing options.</p>
                    </div>
                  </div>
                  <div className="combo-overview-strip">
                    <div><span>Providers in this combination</span><strong>{providerUsage.length}</strong><small>Connected in DEMO</small></div>
                    <div><span>Customer options</span><strong>{savedOptions.length}</strong><small>Shown at checkout</small></div>
                    <div><span>Simulated volume</span><strong>{performance ? performance.transactionCount.toLocaleString("en-IN") : "—"}</strong><small>Attributed payments</small></div>
                    <div><span>Est. combination profit</span><strong>{compactInr(performance?.estimatedProfitMinor)}</strong><small>Before taxes &amp; other costs</small></div>
                  </div>

                  <div className="combo-block">
                    <div className="combo-block-head">
                      <div>
                        <h4>How payment options reach providers</h4>
                        <p>Each customer-facing option stays independent. Method-routed options use existing provider routing; provider-hosted options go through their own simulated adapter.</p>
                      </div>
                      <span className="setup-data-source-pill">Simulated DEMO</span>
                    </div>
                    <div className="combo-flow-list">
                      {savedOptions.length === 0 ? (
                        <p className="studio-muted">No customer payment options are selected in this setup.</p>
                      ) : savedOptions.map((option) => {
                        const route = collaboration?.methodRoutes.find((r) => r.optionKey === option.optionKey);
                        const flow = collaboration?.hostedFlows.find((f) => f.optionKey === option.optionKey);
                        const providerButtons = route
                          ? route.providers.map((name) => providerUsage.find((p) => p.providerName.toLowerCase() === name.toLowerCase() || p.providerKey === name.toLowerCase()))
                          : flow
                            ? [providerUsage.find((p) => p.providerKey === flow.provider || p.providerName.toLowerCase() === flow.providerLabel.toLowerCase())]
                            : [];
                        const routeLabel = route ? "Method routing" : flow ? "Provider-hosted checkout" : "Route not recorded";
                        return (
                          <div className="combo-flow-card" key={option.optionKey}>
                            <div className="combo-flow-option">
                              <OptionMark option={option} />
                              <div>
                                <strong>{flow ? `${option.label} checkout page` : option.label}</strong>
                                <span>{route ? `${route.methodLabel} · handled by a connected provider` : flow ? "Customer completes payment on the provider's hosted page" : "Customer option"}</span>
                              </div>
                            </div>
                            <span className={`combo-route-badge ${route ? "is-method" : flow ? "is-hosted" : "is-muted"}`}>{route ? "Provider routing" : flow ? "Hosted page" : routeLabel}</span>
                            <div className="combo-flow-providers">
                              <span className="combo-flow-arrow" aria-hidden="true">→</span>
                              {providerButtons.length > 0 && providerButtons.some(Boolean) ? providerButtons.map((provider, idx) => provider ? (
                                <button
                                  key={`${option.optionKey}:${provider.providerKey}`}
                                  type="button"
                                  className="combo-provider-chip"
                                  onClick={() => selectProvider(provider.providerKey)}
                                  aria-label={`Open ${provider.providerName} details from ${option.label}`}
                                >
                                  <ProviderUsageLogo providerKey={provider.providerKey} />
                                  {provider.providerName}
                                </button>
                              ) : (
                                <span key={`${option.optionKey}:unknown:${idx}`} className="combo-provider-chip is-plain">Connected provider</span>
                              )) : route ? (
                                route.providers.length > 0
                                  ? route.providers.map((name) => <span key={name} className="combo-provider-chip is-plain">{name}</span>)
                                  : <span className="combo-provider-chip is-plain">Existing routing</span>
                              ) : flow ? (
                                <span className="combo-provider-chip is-plain">{flow.providerLabel}</span>
                              ) : (
                                <span className="combo-provider-chip is-plain">No provider mapping</span>
                              )}
                              {route && route.providers.length > 1 && (
                                <span className="combo-split-note" title="In DEMO, simulated method-routed volume is split equally across connected providers.">Equal DEMO split</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="combo-block">
                    <div className="combo-block-head">
                      <div>
                        <h4>Provider contribution</h4>
                        <p>Who handles the most volume, success and failure rates, estimated processing cost and estimated profit contribution in this combination.</p>
                      </div>
                      <span className="setup-data-source-pill">Simulated DEMO</span>
                    </div>
                    {providerUsage.length === 0 ? (
                      <p className="studio-muted">No connected-provider attribution is available for this setup.</p>
                    ) : (
                      <div className="combo-provider-grid">
                        {providerUsage.map((provider) => {
                          const profit = providerProfit(provider);
                          const profitShare = performance && performance.estimatedProfitMinor > 0 ? pctShare(profit, performance.estimatedProfitMinor) : null;
                          return (
                            <article className={`combo-provider-card${provider.handlesMostTransactions ? " is-top" : ""}`} key={provider.providerKey}>
                              <div className="combo-provider-head">
                                <span className="combo-provider-logo"><ProviderUsageLogo providerKey={provider.providerKey} /></span>
                                <div><strong>{provider.providerName}</strong><span>{provider.roles.length} role{provider.roles.length === 1 ? "" : "s"} in this setup</span></div>
                                {provider.handlesMostTransactions && <span className="provider-top-pill">Most transactions</span>}
                              </div>
                              <div className="combo-provider-bars">
                                <div className="combo-provider-bar-row"><span>Volume share</span><strong>{fmtPct(provider.volumeSharePct)}</strong></div>
                                <div className="combo-share-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.max(0, provider.volumeSharePct))}%` }} /></div>
                              </div>
                              <div className="combo-provider-metrics">
                                <div><span>Simulated payments</span><strong>{provider.transactionCount.toLocaleString("en-IN")}</strong></div>
                                <div><span>Success</span><strong>{fmtPct(provider.successRatePct)}</strong></div>
                                <div><span>Failure</span><strong>{fmtPct(provider.failureRatePct)}</strong></div>
                                <div><span>Est. processing cost</span><strong>{compactInr(provider.processingCostMinor)}</strong></div>
                                <div><span>Est. profit contribution</span><strong>{compactInr(profit)}</strong><small>{profitShare === null ? "Share unavailable" : `${fmtPct(profitShare)} of combination profit`}</small></div>
                              </div>
                              <div className="combo-provider-roles">
                                {provider.roles.map((role) => <span key={role}>{role}</span>)}
                              </div>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm combo-provider-open"
                                onClick={() => selectProvider(provider.providerKey)}
                                aria-label={`Open provider details for ${provider.providerName} in combination`}
                              >View provider details <span aria-hidden="true">→</span></button>
                            </article>
                          );
                        })}
                      </div>
                    )}
                    <p className="studio-hint">DEMO attribution: provider-hosted options credit 100% of simulated option volume to the hosting provider; method-routed options split simulated volume equally across connected providers eligible for that method. Estimated profit = estimated payment value − estimated processing cost.</p>
                  </div>

                  <div className="combo-block combo-compare-block">
                    <div className="combo-block-head">
                      <div>
                        <h4>Compare all provider combinations</h4>
                        <p>Every saved setup is a provider combination. Compare estimated success, failure, volume, processing cost and profit to see which performs better — and why.</p>
                      </div>
                      <span className="setup-data-source-pill">Simulated DEMO</span>
                    </div>
                    {bestSetup && (
                      <div className="combo-best-note" role="status">
                        <span className="combo-best-icon" aria-hidden="true">★</span>
                        <div>
                          <strong>{bestSetup.name} performs best overall in DEMO</strong>
                          <p>{payload.setupComparisonMethodology ?? "Best overall ranks setups on success rate (higher), effective processing fee (lower) and estimated merchant profit (higher); the lowest combined rank wins."}</p>
                        </div>
                      </div>
                    )}
                    <div className="combo-compare-grid">
                      {setups.map((setup) => {
                        const perf = setup.performance;
                        const isBest = setup.bestOverall === true || setup.id === payload.bestSetupId;
                        const active = setup.id === activeSetupKey;
                        const selected = setup.id === saved.id;
                        const kind = setup.kind ?? "custom";
                        const tags = [...(isBest ? ["Best overall"] : []), ...(setup.comparisonTags ?? setupComparisonTags(setup, setups))];
                        const providers = setupProviderNamesBySetup.get(setup.id) ?? [];
                        const methods = setupMethodLabels(setup);
                        return (
                          <article className={`combo-compare-card${selected ? " is-selected" : ""}${isBest ? " is-best" : ""}`} key={setup.id} data-combo-setup-id={setup.id}>
                            <div className="combo-compare-head">
                              <div>
                                <span className={`setup-kind-badge is-${kind}`}><SetupKindMark kind={kind} /> {setup.kindLabel ?? SETUP_KIND_META[kind]?.label ?? "Custom"}</span>
                                <h5>{setup.name}</h5>
                                <p>Version {setup.version}{active ? " · Active setup" : " · Saved setup"}</p>
                              </div>
                              <div className="combo-compare-badges">
                                {isBest && <span className="combo-best-badge">Best overall</span>}
                                {active && <span className="studio-active-pill">Active</span>}
                              </div>
                            </div>
                            <div className="combo-compare-chips">
                              <div><span>Providers</span>{providers.length > 0 ? providers.map((name) => <span key={name} className="studio-pair-chip is-compact">{name}</span>) : <span className="studio-pair-chip is-compact is-muted">None</span>}</div>
                              <div><span>Options</span>{methods.length > 0 ? methods.map((label) => <span key={label} className="studio-pair-chip is-compact">{label}</span>) : <span className="studio-pair-chip is-compact is-muted">None</span>}</div>
                            </div>
                            <div className="combo-compare-metrics">
                              <div><span>Success / failure</span><strong>{fmtPct(perf?.successRatePct)} / {fmtPct(perf?.failureRatePct)}</strong></div>
                              <div><span>Simulated volume</span><strong>{perf ? perf.transactionCount.toLocaleString("en-IN") : "—"}</strong></div>
                              <div><span>Est. cost</span><strong>{compactInr(perf?.processingCostMinor)}</strong><small>{perf ? `${fmtPct(perf.effectiveFeePct)} effective fee` : "Not available"}</small></div>
                              <div><span>Est. profit</span><strong>{compactInr(perf?.estimatedProfitMinor)}</strong></div>
                            </div>
                            {tags.length > 0 && <div className="setup-best-tags combo-best-tags">{tags.map((tag) => <span key={tag} className={tag === "Best overall" ? "is-best" : undefined}>{tag}</span>)}</div>}
                            <div className="combo-compare-foot">
                              {selected ? <span className="combo-viewing-label">Viewing this combination</span> : (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => selectSetupForCombination(setup.id)}
                                  aria-label={`View combination ${setup.name}`}
                                >View combination</button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                    <p className="studio-hint">All figures are simulated DEMO estimates. Higher success rate, lower effective cost and higher estimated profit determine the best overall combination; actual live results depend on real traffic, provider pricing, refunds and reconciliation.</p>
                  </div>

                  <details className="setup-routing-details">
                    <summary>Detailed routing map &amp; provider roles</summary>
                    <div className="setup-collab-grid">
                      <div className="setup-collab-column">
                        <h4>Method-based routing</h4>
                        {(collaboration?.methodRoutes ?? []).length === 0 ? (
                          <p className="studio-muted">No method-routed options are selected in this setup.</p>
                        ) : collaboration!.methodRoutes.map((route) => (
                          <div key={route.optionKey} className="setup-collab-item">
                            <div className="setup-collab-item-head"><strong>{route.optionLabel}</strong><span>via {route.providers.length > 0 ? route.providers.join(", ") : "no connected route"}</span></div>
                            <p>{route.note}</p>
                          </div>
                        ))}
                      </div>
                      <div className="setup-collab-column">
                        <h4>Provider-hosted checkout</h4>
                        {(collaboration?.hostedFlows ?? []).length === 0 ? (
                          <p className="studio-muted">No provider-hosted options are selected in this setup.</p>
                        ) : collaboration!.hostedFlows.map((flow) => (
                          <div key={flow.optionKey} className="setup-collab-item">
                            <div className="setup-collab-item-head"><strong>{flow.optionLabel}</strong><span>dedicated hosted-checkout adapter</span></div>
                            <code>{flow.flowKey}</code>
                            <p>{flow.note}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="setup-provider-roles">
                      <h4>Provider roles in this setup</h4>
                      {(collaboration?.providerRoles ?? []).length === 0 ? (
                        <p className="studio-muted">No provider roles are available for this setup.</p>
                      ) : (
                        <div className="setup-role-grid">
                          {collaboration!.providerRoles.map((role) => (
                            <div key={role.providerKey} className="setup-role-item">
                              <strong>{role.providerName}</strong>
                              <div className="setup-role-chips">
                                {role.roles.map((text) => <span key={text}>{text}</span>)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <p className="studio-hint">{collaboration?.summary ?? "Method options use existing provider routing; provider-hosted options use their own dedicated flows."}</p>
                  </details>
                </section>
              )}

              {workspaceTab === "compare" && (
                <section className="setup-tab-section setup-comparison" aria-label="Setup comparison">
                  <div className="studio-panel-head-row">
                    <div>
                      <h3>Setup comparison</h3>
                      <p>Compare E-commerce, Offline and Custom setups on success rate, effective processing cost and estimated profitability. Best overall is identified with a transparent combined rank; you can still choose the setup that best fits your business needs.</p>
                    </div>
                  </div>
                  {bestSetup && (
                    <div className="setup-best-callout" role="status">
                      <div>
                        <span className="setup-best-callout-badge">Best overall · DEMO</span>
                        <h4>{bestSetup.name} <span>· {bestSetup.kindLabel ?? SETUP_KIND_META[bestSetup.kind ?? "custom"]?.label ?? "Custom"} · Version {bestSetup.version}</span></h4>
                        <p>{payload.setupComparisonMethodology ?? "Best overall ranks setups on success rate (higher), effective processing fee (lower) and estimated merchant profit (higher); the lowest combined rank wins."}</p>
                      </div>
                      <div className="setup-best-callout-actions">
                        {bestSetup.id !== saved.id && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => selectSetup(bestSetup.id)}
                            aria-label={`View best setup ${bestSetup.name}`}
                          >View details</button>
                        )}
                        {bestSetup.id !== activeSetupKey ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => void activateSetup(bestSetup.id)}
                            disabled={setupBusy}
                            aria-label={`Activate best setup ${bestSetup.name}`}
                          >Use this setup</button>
                        ) : <span className="setup-active-label">Active setup</span>}
                      </div>
                    </div>
                  )}
                  <div className="setup-compare-wrap">
                    <table className="setup-compare-table">
                      <thead>
                        <tr>
                          <th>Setup</th>
                          <th>Type</th>
                          <th>Success / failure</th>
                          <th>Transaction volume</th>
                          <th>Processing cost (est.)</th>
                          <th>Est. profit</th>
                          <th>Best for</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {setups.map((setup) => {
                          const perf = setup.performance;
                          const isBest = setup.bestOverall === true || setup.id === payload.bestSetupId;
                          const tags = [
                            ...(isBest ? ["Best overall"] : []),
                            ...(setup.comparisonTags ?? setupComparisonTags(setup, setups)),
                          ];
                          const active = setup.id === activeSetupKey;
                          const selected = setup.id === saved.id;
                          const kind = setup.kind ?? "custom";
                          return (
                            <tr key={setup.id} className={`${selected ? "is-selected" : ""}${isBest ? " is-best" : ""}`.trim() || undefined} data-compare-setup-id={setup.id}>
                              <td data-label="Setup">
                                <strong>{setup.name}</strong>
                                <span className="setup-compare-meta">Version {setup.version}{active ? " · Active" : ""}{selected ? " · Viewing" : ""}{setup.comparisonRank ? ` · Overall rank #${setup.comparisonRank}` : ""}</span>
                              </td>
                              <td data-label="Type"><span className={`setup-kind-badge is-${kind}`}><SetupKindMark kind={kind} /> {setup.kindLabel ?? SETUP_KIND_META[kind]?.label ?? "Custom"}</span></td>
                              <td data-label="Success / failure">{fmtPct(perf?.successRatePct)} / {fmtPct(perf?.failureRatePct)}</td>
                              <td data-label="Transaction volume">{perf ? perf.transactionCount.toLocaleString("en-IN") : "—"}</td>
                              <td data-label="Processing cost (est.)">
                                {compactInr(perf?.processingCostMinor)}
                                <span className="setup-compare-meta">{perf ? `${fmtPct(perf.effectiveFeePct)} effective fee` : "Estimated"}</span>
                              </td>
                              <td data-label="Est. profit">{compactInr(perf?.estimatedProfitMinor)}</td>
                              <td data-label="Best for">
                                {tags.length === 0 ? <span className="studio-muted">—</span> : (
                                  <div className="setup-best-tags">
                                    {tags.map((tag) => <span key={tag} className={tag === "Best overall" ? "is-best" : undefined}>{tag}</span>)}
                                  </div>
                                )}
                              </td>
                              <td data-label="Action">
                                <div className="setup-compare-actions">
                                  {active ? <span className="setup-active-label">Active</span> : (
                                    <button
                                      type="button"
                                      className="btn btn-primary btn-sm"
                                      onClick={() => void activateSetup(setup.id)}
                                      disabled={setupBusy}
                                      aria-label={`Activate setup ${setup.name} in comparison`}
                                    >Use setup</button>
                                  )}
                                  {!selected && (
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => selectSetup(setup.id)}
                                      aria-label={`Select setup ${setup.name} in comparison`}
                                    >View</button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="setup-estimate-note"><strong>Estimated DEMO metrics:</strong> Processing cost and profit are estimated from simulated DEMO option volumes and a declared ₹1,499 sample order; they are not live measured results. Best-for tags compare the setups shown above; actual live results depend on traffic, provider pricing, refunds and reconciliation.</p>
                </section>
              )}

              {workspaceTab === "history" && (
                <section className="setup-tab-section setup-history-section" aria-label="Setup history">
                  <div className="studio-panel-head-row">
                    <div>
                      <h3>Setup History</h3>
                      <p>Version-wise records for <strong>{saved.name}</strong>, including dates, owners, enabled payment methods and provider combinations. Inspect any version read-only without changing the active setup.</p>
                    </div>
                    <span className="setup-history-count" title="Payment setups in this workspace">{setups.length} setup{setups.length === 1 ? "" : "s"}</span>
                  </div>
                  <ol className="setup-history-list">
                    {history.map((h) => {
                      const hRoutes = h.providerCombinations?.methodRoutes ?? [];
                      const hHosted = h.providerCombinations?.hostedFlows ?? [];
                      const hOptions = h.selectedOptions ?? h.optionKeys.map((k) => optionByKey.get(k)).filter((o): o is StudioOption => Boolean(o));
                      const inspecting = inspectVersion === h.version;
                      return (
                        <li key={h.version} className={`setup-history-entry${inspecting ? " is-inspected" : ""}${previousHistoryEntry?.version === h.version ? " is-previous" : ""}`}>
                          <span className="setup-history-marker" aria-hidden="true" />
                          <div className="setup-history-entry-body">
                            <div className="setup-history-entry-head">
                              <div className="setup-history-entry-main">
                                <strong>Version {h.version}</strong>
                                {h.version === saved.version && <span className="studio-mini-pill">{isActiveSetup ? "Current · Active" : "Current"}</span>}
                                {previousHistoryEntry?.version === h.version && (
                                  <span className="studio-mini-pill studio-previous-pill" title="Last version used before the current version">Previous · last used</span>
                                )}
                                <span>{dateTime(h.appliedAt)}</span>
                                <span>Owner: {h.appliedBy}</span>
                              </div>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => setInspectVersion(inspecting ? null : h.version)}
                                aria-expanded={inspecting}
                                aria-label={`Inspect version ${h.version}`}
                              >{inspecting ? "Close" : "Inspect version"}</button>
                            </div>
                            <p>{h.change}</p>
                            <div className="studio-pair-chips">
                              {hOptions.map((o) => (
                                <span key={`${h.version}:${o.optionKey}`} className="studio-pair-chip is-compact">{o.label}</span>
                              ))}
                            </div>
                            <div className="setup-history-combos">
                              <span><strong>Method routing:</strong> {hRoutes.length > 0 ? hRoutes.map((r) => `${r.optionLabel} via ${r.providers.length > 0 ? r.providers.join(", ") : "existing routing"}`).join(" · ") : "None"}</span>
                              <span><strong>Provider-hosted:</strong> {hHosted.length > 0 ? hHosted.map((f) => `${f.optionLabel} (${f.flowKey})`).join(" · ") : "None"}</span>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                  {inspectedHistory && (
                    <div className="setup-version-inspector" role="region" aria-label={`Version ${inspectedHistory.version} read-only details`}>
                      <div className="setup-inspector-head">
                        <div>
                          <p className="setup-inspector-eyebrow">Read-only version snapshot</p>
                          <h4>Version {inspectedHistory.version}</h4>
                          <p>Applied {dateTime(inspectedHistory.appliedAt)} · Owner {inspectedHistory.appliedBy}</p>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setInspectVersion(null)}
                          aria-label="Close version inspector"
                        >Close</button>
                      </div>
                      <p className="setup-inspector-change">{inspectedHistory.change}</p>
                      <div className="setup-inspector-grid">
                        <div>
                          <h5>Enabled payment methods and options</h5>
                          <div className="studio-pair-chips">
                            {inspectOptions.length > 0 ? inspectOptions.map((o) => (
                              <span key={`inspect:${o.optionKey}`} className="studio-pair-chip is-compact">{o.label}</span>
                            )) : <span className="studio-muted">{inspectedHistory.optionKeys.join(", ") || "None"}</span>}
                          </div>
                          <p className="studio-muted">{inspectOptions.length} option{inspectOptions.length === 1 ? "" : "s"} configured in this version.</p>
                        </div>
                        <div>
                          <h5>Provider combinations</h5>
                          <ul className="setup-inspector-list">
                            <li>
                              <strong>Method-based routing:</strong> {inspectCombinations.methodRoutes.length > 0
                                ? inspectCombinations.methodRoutes.map((r) => `${r.optionLabel} via ${r.providers.length > 0 ? r.providers.join(", ") : "existing routing"}`).join("; ")
                                : "None"}
                            </li>
                            <li>
                              <strong>Provider-hosted checkout:</strong> {inspectCombinations.hostedFlows.length > 0
                                ? inspectCombinations.hostedFlows.map((f) => `${f.optionLabel} (${f.flowKey})`).join("; ")
                                : "None"}
                            </li>
                            {inspectCombinations.providerRoles.map((role) => (
                              <li key={`inspect-role:${role.providerKey}`}><strong>{role.providerName}:</strong> {role.roles.join(" · ")}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                      <p className="setup-inspector-note">Read-only inspection — viewing this version does not change the active setup, its current version or any draft.</p>
                    </div>
                  )}
                  <p className="studio-hint">{payload.source === "live"
                    ? "Version history is stored with the live setup configuration. New payments use the active setup version; existing payments keep the setup version they started with."
                    : "Version history is stored per setup in DEMO memory and resets when the demo workspace is reset. Existing checkout sessions keep the version they started with."}</p>
                </section>
              )}
            </div>
          </section>
        </>
      ) : (
        <>
          <div className="studio-topbar studio-edit-topbar">
            <div className="studio-active-copy">
              <div className="studio-active-title-row">
                <h2>Change payment options</h2>
                <span className="studio-draft-pill">Draft changes</span>
                <span className="studio-version">Editing {saved.name} · v{saved.version}</span>
              </div>
              <p>Select each customer-facing option independently for {saved.name}. The preview updates as you change the draft; nothing changes on checkout until you apply.</p>
            </div>
            <div className="studio-topbar-actions">
              <button type="button" className="btn btn-secondary" onClick={cancelEditing} disabled={busy}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={() => void applyChanges()} disabled={!dirty || busy || draftOptions.length === 0}>
                {busy ? "Applying…" : "Apply changes"}
              </button>
            </div>
          </div>

          {note && (
            <p className={note.kind === "error" ? "studio-note is-error" : "studio-note is-ok"} role={note.kind === "error" ? "alert" : "status"}>
              {note.text}
            </p>
          )}

          {dirty && (
            <p className="studio-dirty-banner" role="status">Unsaved selection — checkout is unchanged until you apply.</p>
          )}

          <div className="studio-edit-layout">
            <div className="studio-editor">
              <section className="studio-panel">
                <div className="studio-panel-head-row">
                  <div>
                    <h2>Recommended setup</h2>
                    <p>Available options with proven demo performance for their payment method.</p>
                  </div>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={useRecommended} disabled={matchesRecommended || recommendedOptions.length === 0}>
                    {matchesRecommended ? "Using in draft" : "Use recommended"}
                  </button>
                </div>
                <div className="studio-pair-chips">
                  {recommendedOptions.length === 0 ? <span className="studio-muted">No payment option has enough demo history to recommend yet.</span> : recommendedOptions.map((o) => (
                    <span key={o.optionKey} className="studio-pair-chip is-recommended">{o.label}</span>
                  ))}
                </div>
              </section>

              <section className="studio-panel">
                <div className="studio-panel-head-row">
                  <div>
                    <h2>Payment options</h2>
                    <p>Choose each option customers see at checkout for {saved.name}. Only options available in {payload.source === "live" ? "live mode" : "the demo environment"} are selectable; every option is independent.</p>
                  </div>
                </div>
                <div className="studio-option-list">
                  {selectableOptions.map((o) => {
                    const checked = draftKeys.includes(o.optionKey);
                    return (
                      <div key={o.optionKey} className={`studio-option-row${checked ? " is-checked" : ""}`}>
                        <label className="studio-option-check studio-option-choice">
                          <input type="checkbox" checked={checked} onChange={() => toggleOption(o)} aria-label={`Select payment option ${o.label}`} />
                          <OptionMark option={o} />
                          <span className="studio-option-copy">
                            <strong>{o.label}</strong>
                            <span>{o.description}</span>
                            {o.demoProfile && (
                              <span className="studio-option-meta">
                                Rank #{o.rank} · {o.demoProfile.connectionStatus} · {o.demoProfile.successRatePct}% success · {o.demoProfile.transactionCount.toLocaleString("en-IN")} simulated payments · {o.demoProfile.fees}
                                {o.demoProfile.estimatedFeeMinor !== undefined && ` · ~${money(o.demoProfile.estimatedFeeMinor)} on ₹1,499 sample`}
                              </span>
                            )}
                          </span>
                        </label>
                        {o.demoProfile && (
                          <details className="studio-option-profile-details">
                            <summary>Demo profile &amp; adapter details</summary>
                            <dl>
                              <div><dt>Environment</dt><dd>{o.demoProfile.environment}</dd></div>
                              <div><dt>Settlement</dt><dd>{o.demoProfile.settlement}</dd></div>
                              <div><dt>Adapter</dt><dd>{o.demoProfile.adapterLabel}</dd></div>
                              <div><dt>Live status</dt><dd>{o.demoProfile.liveStatus}</dd></div>
                            </dl>
                            <p>{o.demoProfile.note}</p>
                          </details>
                        )}
                      </div>
                    );
                  })}
                </div>
                {selectableOptions.length === 0 && (
                  <p className="studio-warning" role="alert">No payment option is currently authorised for this workspace. Nothing can be applied.</p>
                )}
                <p className="studio-hint">{payload.source === "live"
                  ? "Live options are ordered by availability (UPI first); unavailable options stay hidden. Fees shown are from merchant-declared schedules."
                  : "Options are ordered by demo performance: higher success rate and lower estimated transaction fee on the ₹1,499 sample order rank first (rank score = success rate − effective fee %)."}</p>
                <p className="studio-hint">
                  {payload.source === "live" ? (
                    <>Showing live payment options available in this environment only. Provider-hosted checkout options are not available for live payments in this build; only live-enabled UPI is selectable.</>
                  ) : (
                    <>Showing payment options from connected providers only. To change which providers are available, <Link to="/connectors/payment-processors">connect or disconnect processors</Link> in Payment processors. In this DEMO environment, provider-hosted options use clearly labelled simulated hosted-checkout adapters; their real live integrations are not claimed. Each provider-hosted option has its own flow binding, separate from method routing.</>
                  )}
                </p>
              </section>

              <section className="studio-panel">
                <div className="studio-panel-head-row">
                  <div>
                    <h2>Setup History</h2>
                    <p>Load a previous version of {saved.name} into the draft. Nothing is applied until you press Apply changes.</p>
                  </div>
                </div>
                <div className="studio-history-cards">
                  {history.map((h) => {
                    const activeVersion = h.version === saved.version;
                    return (
                      <div key={h.version} className={`studio-history-card${previousHistoryEntry?.version === h.version ? " is-previous" : ""}`}>
                        <div className="studio-history-head"><strong>Version {h.version}</strong>{activeVersion && <span className="studio-mini-pill">Current</span>}{previousHistoryEntry?.version === h.version && <span className="studio-mini-pill studio-previous-pill" title="Last version used before the current version">Previous · last used</span>}<span>{dateTime(h.appliedAt)}</span></div>
                        <p>{h.change}</p>
                        <div className="studio-history-card-foot">
                          <div className="studio-pair-chips">
                            {h.optionKeys.map((k) => (
                              <span key={`${h.version}:${k}`} className="studio-pair-chip is-compact">{optionByKey.get(k)?.label ?? k}</span>
                            ))}
                          </div>
                          {!activeVersion && (
                            <button type="button" className="studio-text-btn" onClick={() => loadHistory(h)}>Use setup</button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>

            <aside className="studio-edit-preview">
              <CheckoutPreview options={draftOptions} mode="draft" configLabel={`${saved.name} draft preview`} demo={payload.source === "demo"} />
            </aside>
          </div>

          <UpiRoutingPolicyPanel />
        </>
      )}
      </>
      )}
    </div>
  );
}
