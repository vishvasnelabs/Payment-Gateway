/**
 * Live Checkout Studio configuration.
 *
 * This is the live counterpart of `configuration_demo.ts`: it stores the merchant's real
 * setups through the platform (`checkout_configuration`), validates options against live
 * connectivity and builds the same UI view from real ledger outcomes. Options that the
 * current live build cannot execute (card/netbanking hosting, provider-hosted checkout)
 * stay unavailable with an explicit reason; no demo profile or simulated performance is
 * ever returned as live data.
 */
import type { RowLike } from "./configuration_demo.js";

export type LiveSetupKind = "ecommerce" | "offline" | "custom";

export interface LiveProfile {
  simulated: false;
  connected: boolean;
  connectionStatus: string;
  environment: "Live";
  successRatePct: number;
  transactionCount: number;
  feeRateBps: number;
  feeFixedPaise: number;
  estimatedFeeMinor: number;
  effectiveFeePct: number;
  fees: string;
  settlement: string;
  adapterLabel: string;
  liveStatus: string;
  note: string;
}

export interface LiveOption {
  optionKey: string;
  label: string;
  kind: "method" | "provider_hosted";
  logo: string | null;
  iconKey: string;
  description: string;
  displayOrder: number;
  rank: number;
  rankScore: number;
  available: boolean;
  selectable: boolean;
  recommended: boolean;
  reason: string | null;
  demoOnly: false;
  simulationLabel: null;
  demoProfile: LiveProfile;
  binding:
    | { adapter: "method_routing"; method: "upi_collect" | "card" | "netbanking"; providerSelection: "existing_routing" }
    | { adapter: "provider_hosted"; provider: string; providerFlow: "hosted_checkout"; capabilityKey: "provider_hosted_checkout" };
  flowKey: string;
}

export interface LiveHistoryEntry {
  version: number;
  appliedAt: string;
  appliedBy: string;
  optionKeys: string[];
  change: string;
  selectedOptions?: LiveOption[];
  providerCombinations?: {
    methodRoutes: LiveMethodRoute[];
    hostedFlows: LiveHostedFlow[];
    providerRoles: LiveProviderRole[];
  };
}

export interface LiveSetup {
  id: string;
  name: string;
  kind: LiveSetupKind;
  description: string;
  version: number;
  selectedOptionKeys: string[];
  selectedOptions: LiveOption[];
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  history: LiveHistoryEntry[];
  archived?: boolean;
  archivedAt?: string;
}

export interface LiveBranding {
  brandName: string;
  accentColor: string;
  headerNote: string;
  footerNote: string;
}

export const DEFAULT_LIVE_BRANDING: Readonly<LiveBranding> = Object.freeze({
  brandName: "", accentColor: "#0F172A", headerNote: "", footerNote: "",
});

export interface LiveStore {
  activeSetupKey: string;
  setups: LiveSetup[];
  branding?: LiveBranding;
}

export interface LiveMethodRoute {
  optionKey: string; optionLabel: string; method: string; methodLabel: string; providers: string[]; note: string;
}
export interface LiveHostedFlow {
  optionKey: string; optionLabel: string; provider: string; providerLabel: string; flowKey: string; adapterLabel: string; note: string;
}
export interface LiveProviderRole {
  providerKey: string; providerName: string; roles: string[];
}
export interface LiveProviderUsage {
  providerKey: string; providerName: string; roles: string[];
  transactionCount: number; volumeSharePct: number;
  successRatePct: number; failureRatePct: number;
  estimatedRevenueMinor: number; processingCostMinor: number;
  contribution: { volumeSharePct: number; successfulSharePct: number; processingCostSharePct: number; estimatedRevenueSharePct: number };
  handlesMostTransactions: boolean;
  attributions: Array<{ optionKey: string; optionLabel: string; mode: "method_routing" | "provider_hosted"; flowKey: string; transactionCount: number; shareOfOptionPct: number; basis: string }>;
}
export interface LivePerformance {
  estimated: true;
  simulated: false;
  currency: "INR";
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

export interface LiveSetupView extends Omit<LiveSetup, "history"> {
  kindLabel: string;
  status: "active" | "saved";
  isActive: boolean;
  active: boolean;
  optionCount: number;
  history: LiveHistoryEntry[];
  performance: LivePerformance;
  archived?: boolean;
  archivedAt?: string;
  collaboration: {
    methodRoutes: LiveMethodRoute[]; hostedFlows: LiveHostedFlow[]; providerRoles: LiveProviderRole[]; summary: string;
  };
  providerUsage: LiveProviderUsage[];
  comparisonTags?: string[];
  comparisonRank?: number | null;
  bestOverall?: boolean;
}

export interface LiveConfigurationView {
  source: "live";
  available: true;
  activeSetupKey: string;
  selectedSetupKey: string;
  configuration: LiveSetupView;
  setups: LiveSetupView[];
  bestSetupId: string | null;
  bestSetupName: string | null;
  setupComparisonMethodology: string;
  options: LiveOption[];
  recommendedOptionKeys: string[];
  note: string;
  branding?: LiveBranding;
}

export interface LiveContext {
  vpas: Array<{ id: string; vpa: string; label: string; status?: string; accepting?: boolean }>;
  connections: Array<{ provider: string; methods: string[] }>;
  fees: Map<string, { rateBps: number; fixedPaise: number }>;
}

export interface LiveDeps {
  platform: (path: string, init?: RequestInit) => Promise<unknown>;
  loadState: () => Promise<Record<string, unknown> | null>;
  saveState: (state: Record<string, unknown>, actor: string) => Promise<void>;
  rows: RowLike[];
  actor: string;
  now?: () => Date;
}

interface LiveRow extends RowLike {
  amount?: number;
  checkoutSetupId?: string;
  provider?: string;
  method?: string;
  status?: string;
}

const KIND_LABELS: Record<LiveSetupKind, string> = {
  ecommerce: "E-commerce", offline: "Offline", custom: "Custom",
};
const KIND_DESCRIPTIONS: Record<LiveSetupKind, string> = {
  ecommerce: "Online checkout providers and payment methods for your website and payment links.",
  offline: "In-store payments and supported providers for counters, QR displays and point-of-sale.",
  custom: "Merchant-defined combination of providers and payment methods.",
};
const OPTION_CATALOG_META = [
  { key: "method:upi", method: "upi_collect", label: "UPI", logo: "/logos/upi.png", icon: "upi", order: 10, desc: "Pay with any UPI app through the merchant's live UPI routing." },
  { key: "method:card", method: "card", label: "Card", logo: null, icon: "card", order: 20, desc: "Pay with debit or credit cards." },
  { key: "method:netbanking", method: "netbanking", label: "Netbanking", logo: null, icon: "bank", order: 70, desc: "Pay using internet banking." },
];
const HOSTED_META = [
  { provider: "razorpay", label: "Razorpay", logo: "/logos/razorpay.png", order: 30 },
  { provider: "iatapay", label: "IATA Pay", logo: "/logos/iata.png", order: 35 },
  { provider: "paypal", label: "PayPal", logo: "/logos/paypal.svg", order: 40 },
];

function round(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function feeMetrics(rateBps: number, fixedPaise: number, sample: number) {
  const estimatedFeeMinor = Math.round((sample * rateBps) / 10_000) + fixedPaise;
  return { estimatedFeeMinor, effectiveFeePct: sample > 0 ? round((estimatedFeeMinor / sample) * 100, 3) : 0 };
}

function rowDecided(rows: LiveRow[]): { succeeded: number; failed: number; decided: number } {
  const succeeded = rows.filter((r) => r.status === "SUCCEEDED").length;
  const failed = rows.filter((r) => r.status === "FAILED" || r.status === "REVERSED").length;
  return { succeeded, failed, decided: succeeded + failed };
}

function rowsForOption(rows: LiveRow[], optionKey: string, method?: string): LiveRow[] {
  if (optionKey === "method:upi") return rows.filter((r) => r.method === "upi_collect");
  if (optionKey === "method:card") return rows.filter((r) => r.method === "card");
  if (optionKey === "method:netbanking") return rows.filter((r) => r.method === "netbanking");
  if (method) return rows.filter((r) => r.method === method);
  return [];
}

function deliveryFeeFor(provider: string | undefined, context: LiveContext): number {
  if (!provider || provider === "upi_vpa") return 0;
  return context.fees.get(provider)?.fixedPaise ?? 0;
}

export async function loadLiveContext(deps: LiveDeps): Promise<LiveContext> {
  const [vpasResult, providersResult, feeResult] = await Promise.allSettled([
    deps.platform("/v1/upi/vpas") as Promise<{ data?: Array<{ id?: string; vpa?: string; label?: string; status?: string; accepting?: boolean }> }>,
    deps.platform("/v1/providers") as Promise<{ data?: Array<{ provider?: string; status?: string; disabled?: boolean; methods?: unknown[] }> }>,
    deps.platform("/v1/fee-schedule") as Promise<{ rates?: Array<{ provider?: string; rateBps?: number; rate_bps?: number; fixedPaise?: number; fixed_paise?: number }> }>,
  ]);
  const vpas = vpasResult.status === "fulfilled"
    ? (vpasResult.value.data ?? []).filter((v): v is { id: string; vpa: string; label: string; status?: string; accepting?: boolean } =>
      Boolean(v && typeof v.id === "string" && typeof v.vpa === "string"))
      .map((v) => ({ id: v.id, vpa: v.vpa, label: v.label ?? "", status: v.status, accepting: v.accepting }))
    : [];
  const connections = providersResult.status === "fulfilled"
    ? (providersResult.value.data ?? []).flatMap((p) => {
      if (!p || typeof p.provider !== "string" || p.disabled || p.status !== "active") return [];
      const methods = Array.isArray(p.methods) ? p.methods.filter((m): m is string => typeof m === "string") : [];
      return [{ provider: p.provider.toLowerCase(), methods }];
    })
    : [];
  const fees = new Map<string, { rateBps: number; fixedPaise: number }>();
  if (feeResult.status === "fulfilled") {
    for (const rate of feeResult.value.rates ?? []) {
      if (typeof rate.provider !== "string") continue;
      const bps = Number(rate.rateBps ?? rate.rate_bps ?? 0);
      const fixed = Number(rate.fixedPaise ?? rate.fixed_paise ?? 0);
      if (Number.isFinite(bps) && Number.isFinite(fixed)) fees.set(rate.provider.toLowerCase(), { rateBps: bps, fixedPaise: fixed });
    }
  }
  return { vpas, connections, fees };
}

function activeVpas(context: LiveContext) {
  return context.vpas.filter((v) => (v.status ?? "active") === "active" && v.accepting !== false);
}

export function buildLiveCatalog(rows: RowLike[], context: LiveContext): LiveOption[] {
  const liveRows = rows as LiveRow[];
  const vpaActive = activeVpas(context).length > 0;
  const upiProvider = context.connections.some((c) => c.methods.includes("upi_collect"));
  const upiAvailable = vpaActive || upiProvider;
  const upiRows = rowsForOption(liveRows, "method:upi");
  const upiDecided = rowDecided(upiRows);
  const upiSuccess = upiDecided.decided > 0 ? round((upiDecided.succeeded / upiDecided.decided) * 100, 2) : 0;
  const upiSucceededAmount = upiRows.filter((r) => r.status === "SUCCEEDED")
    .reduce((sum, r) => sum + (typeof r.amount === "number" ? r.amount : 0), 0);

  const options: LiveOption[] = OPTION_CATALOG_META.map((meta) => {
    const isUpi = meta.key === "method:upi";
    const available = isUpi ? upiAvailable : false;
    const reason = isUpi
      ? (available ? null : "Add an active own UPI ID or connect a live UPI provider first.")
      : "Hosted checkout for this method is not wired for live payments in this build; only UPI is available.";
    const fee = feeMetrics(0, 0, 149_900);
    const rowsFor = rowsForOption(liveRows, meta.key, meta.method);
    const decided = rowDecided(rowsFor);
    const success = decided.decided > 0 ? round((decided.succeeded / decided.decided) * 100, 2) : 0;
    const succeededAmount = rowsFor.filter((r) => r.status === "SUCCEEDED")
      .reduce((sum, r) => sum + (typeof r.amount === "number" ? r.amount : 0), 0);
    return {
      optionKey: meta.key,
      label: meta.label,
      kind: "method" as const,
      logo: meta.logo,
      iconKey: meta.icon,
      description: meta.desc,
      displayOrder: meta.order,
      rank: 0,
      rankScore: isUpi ? 100 : 0,
      available,
      selectable: available,
      recommended: isUpi && available,
      reason,
      demoOnly: false as const,
      simulationLabel: null,
      demoProfile: {
        simulated: false as const,
        connected: available,
        connectionStatus: available ? "Connected (live)" : "Not connected",
        environment: "Live" as const,
        successRatePct: success,
        transactionCount: rowsFor.length,
        feeRateBps: 0,
        feeFixedPaise: 0,
        estimatedFeeMinor: isUpi ? 0 : fee.estimatedFeeMinor,
        effectiveFeePct: isUpi ? 0 : fee.effectiveFeePct,
        fees: isUpi ? "Own UPI: ₹0 platform fee; provider routes use merchant-declared fees." : "Fees not configured for live hosted checkout.",
        settlement: "Settlement goes provider/bank directly to the merchant; Nelabs holds no funds.",
        adapterLabel: "Live Nelabs payment routing",
        liveStatus: available ? "Live execution enabled for this method." : "Not available in live hosted checkout.",
        note: isUpi
          ? `Live ledger: ${rowsFor.length} payment${rowsFor.length === 1 ? "" : "s"}, ${decided.decided} decided.`
          : "Option retained for transparency; it cannot be selected in live mode.",
      },
      binding: {
        adapter: "method_routing" as const,
        method: meta.method as "upi_collect" | "card" | "netbanking",
        providerSelection: "existing_routing" as const,
      },
      flowKey: `method_routing:${meta.method}`,
      ...(isUpi && rowsFor.length > 0 ? { _liveSucceededAmount: succeededAmount } : {}),
    } as LiveOption;
  });

  for (const hosted of HOSTED_META) {
    const fee = feeMetrics(0, 0, 149_900);
    options.push({
      optionKey: `provider_hosted:${hosted.provider}`,
      label: hosted.label,
      kind: "provider_hosted",
      logo: hosted.logo,
      iconKey: "provider",
      description: `Complete payment on ${hosted.label}'s hosted checkout page.`,
      displayOrder: hosted.order,
      rank: 0,
      rankScore: 0,
      available: false,
      selectable: false,
      recommended: false,
      reason: "Provider-hosted checkout is not wired for live payments in this build.",
      demoOnly: false,
      simulationLabel: null,
      demoProfile: {
        simulated: false,
        connected: context.connections.some((c) => c.provider === hosted.provider),
        connectionStatus: context.connections.some((c) => c.provider === hosted.provider) ? "Connected (live)" : "Not connected",
        environment: "Live",
        successRatePct: 0,
        transactionCount: 0,
        feeRateBps: 0,
        feeFixedPaise: 0,
        estimatedFeeMinor: fee.estimatedFeeMinor,
        effectiveFeePct: 0,
        fees: "Not available for live hosted checkout.",
        settlement: "Settlement goes provider/bank directly to the merchant; Nelabs holds no funds.",
        adapterLabel: "Provider-hosted flow not available live",
        liveStatus: "Provider-hosted checkout is not implemented in live mode.",
        note: "Unavailable in live mode; nothing is simulated as live.",
      },
      binding: {
        adapter: "provider_hosted",
        provider: hosted.provider,
        providerFlow: "hosted_checkout",
        capabilityKey: "provider_hosted_checkout",
      },
      flowKey: `provider_hosted:${hosted.provider}:hosted_checkout`,
    });
  }
  return options.map((option, index) => ({ ...option, rank: index + 1 }));
}

function snapshotOf(option: LiveOption): LiveOption {
  return {
    ...option,
    demoProfile: { ...option.demoProfile },
    binding: { ...option.binding },
  };
}

function seedState(catalog: LiveOption[], actor: string, nowIso: string): LiveStore {
  const upi = catalog.find((o) => o.optionKey === "method:upi" && o.selectable);
  const keys = upi ? [upi.optionKey] : [];
  const selectedOptions = keys.map((key) => snapshotOf(catalog.find((o) => o.optionKey === key)!));
  const setup: LiveSetup = {
    id: "setup_live_default",
    name: "Default checkout",
    kind: "ecommerce",
    description: KIND_DESCRIPTIONS.ecommerce,
    version: 1,
    selectedOptionKeys: keys,
    selectedOptions,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: actor,
    history: [{
      version: 1,
      appliedAt: nowIso,
      appliedBy: actor,
      optionKeys: keys,
      change: keys.length ? "Initial live checkout setup — UPI enabled." : "Initial live checkout setup created.",
    }],
  };
  return { activeSetupKey: setup.id, setups: [setup], branding: { ...DEFAULT_LIVE_BRANDING } };
}

export function normalizeLiveBranding(raw: unknown): LiveBranding {
  const b = (raw ?? {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";
  const accent = typeof b.accentColor === "string" && /^#[0-9a-fA-F]{6}$/.test(b.accentColor.trim())
    ? b.accentColor.trim() : DEFAULT_LIVE_BRANDING.accentColor;
  return {
    brandName: text(b.brandName, 60),
    accentColor: accent,
    headerNote: text(b.headerNote, 140),
    footerNote: text(b.footerNote, 140),
  };
}

function isLiveStore(value: unknown): value is LiveStore {
  if (!value || typeof value !== "object") return false;
  const store = value as Partial<LiveStore>;
  if (typeof store.activeSetupKey !== "string" || !Array.isArray(store.setups) || store.setups.length === 0) return false;
  return store.setups.every((setup) => setup && typeof setup === "object"
    && typeof setup.id === "string" && typeof setup.name === "string"
    && typeof setup.version === "number" && Array.isArray(setup.selectedOptionKeys) && Array.isArray(setup.history))
    && store.setups.some((setup) => setup.id === store.activeSetupKey);
}

function normalizeStore(raw: Record<string, unknown> | null): LiveStore | null {
  return raw && isLiveStore(raw) ? raw : null;
}

function cloneSetup(setup: LiveSetup): LiveSetup {
  return {
    ...setup,
    selectedOptionKeys: [...setup.selectedOptionKeys],
    selectedOptions: setup.selectedOptions.map((o) => snapshotOf(o)),
    history: setup.history.map((h) => ({ ...h, optionKeys: [...h.optionKeys] })),
  };
}

function liveConnections(context: LiveContext) {
  return context.connections.filter((c) => c.methods.includes("upi_collect"));
}

function methodRoutesFor(options: LiveOption[], context: LiveContext): LiveMethodRoute[] {
  return options.filter((o) => o.kind === "method" && o.binding.adapter === "method_routing").map((option) => {
    const method = option.binding.adapter === "method_routing" ? option.binding.method : "";
    const providers: string[] = [];
    if (method === "upi_collect" && activeVpas(context).length > 0) providers.push("Own UPI");
    for (const c of context.connections) {
      if (c.methods.includes(method)) {
        const label = c.provider.charAt(0).toUpperCase() + c.provider.slice(1);
        if (!providers.includes(label)) providers.push(label);
      }
    }
    return {
      optionKey: option.optionKey,
      optionLabel: option.label,
      method,
      methodLabel: option.label,
      providers,
      note: "Live provider routing chooses an eligible connected route; Own UPI routes directly to the merchant's bank account.",
    };
  });
}

function collaborationFor(options: LiveOption[], context: LiveContext) {
  const methodRoutes = methodRoutesFor(options, context);
  const hostedFlows: LiveHostedFlow[] = options
    .filter((o) => o.kind === "provider_hosted" && o.binding.adapter === "provider_hosted")
    .map((option) => {
      const provider = option.binding.adapter === "provider_hosted" ? option.binding.provider : "";
      return {
        optionKey: option.optionKey, optionLabel: option.label, provider,
        providerLabel: option.label, flowKey: option.flowKey,
        adapterLabel: option.demoProfile.adapterLabel,
        note: "Provider-hosted options are not available live in this build.",
      };
    });
  const roles = new Map<string, LiveProviderRole>();
  const addRole = (key: string, name: string, role: string) => {
    const existing = roles.get(key) ?? { providerKey: key, providerName: name, roles: [] };
    if (!existing.roles.includes(role)) existing.roles.push(role);
    roles.set(key, existing);
  };
  for (const route of methodRoutes) {
    if (route.providers.includes("Own UPI")) addRole("upi_vpa", "Own UPI", "Method routing — UPI (own UPI ID)");
    for (const c of liveConnections(context)) addRole(c.provider, c.provider.charAt(0).toUpperCase() + c.provider.slice(1), "Method routing — UPI");
  }
  for (const flow of hostedFlows) addRole(flow.provider, flow.providerLabel, "Provider-hosted checkout (unavailable live)");
  return { methodRoutes, hostedFlows, providerRoles: [...roles.values()] };
}

function buildLivePerformance(
  setup: LiveSetup,
  options: LiveOption[],
  rows: LiveRow[],
  context: LiveContext,
): LivePerformance {
  const attributed = rows.filter((r) => r.checkoutSetupId === setup.id);
  const allDecided = rowDecided(attributed);
  const revenue = attributed.filter((r) => r.status === "SUCCEEDED")
    .reduce((sum, r) => sum + (typeof r.amount === "number" ? r.amount : 0), 0);
  let cost = 0;
  for (const row of attributed) {
    const methodOption = options.find((o) => o.kind === "method" && o.binding.adapter === "method_routing"
      && ((o.binding.method === "upi_collect" && row.method === "upi_collect") || (o.binding.method === row.method)));
    if (!methodOption) continue;
    if (row.provider && row.provider !== "upi_vpa") {
      const fee = context.fees.get(row.provider);
      if (fee && typeof row.amount === "number") cost += Math.round((row.amount * fee.rateBps) / 10_000) + fee.fixedPaise;
    }
  }
  const successRatePct = allDecided.decided > 0 ? round((allDecided.succeeded / allDecided.decided) * 100, 2) : 0;
  const effectiveFeePct = revenue > 0 ? round((cost / revenue) * 100, 3) : 0;
  const note = options.length === 0
    ? "No live payment option is selected in this setup."
    : `Live ledger outcomes for payments attributed to this setup (${attributed.length} payment${attributed.length === 1 ? "" : "s"}). Historical payments created before setup attribution are not included. Processing cost is estimated from merchant-declared fee schedules; profit is before taxes, refunds, chargebacks and other operating costs.`;
  return {
    estimated: true,
    simulated: false,
    currency: "INR",
    successRatePct,
    failureRatePct: allDecided.decided > 0 ? round(Math.max(0, 100 - successRatePct), 2) : 0,
    transactionCount: attributed.length,
    decidedCount: allDecided.decided,
    effectiveFeePct,
    estimatedRevenueMinor: revenue,
    processingCostMinor: cost,
    estimatedProfitMinor: Math.max(0, revenue - cost),
    note,
  };
}

function buildProviderUsage(setup: LiveSetup, options: LiveOption[], rows: LiveRow[], context: LiveContext): LiveProviderUsage[] {
  const collab = collaborationFor(options, context);
  const attributed = rows.filter((r) => r.checkoutSetupId === setup.id);
  const acc = new Map<string, {
    providerKey: string; providerName: string; roles: string[];
    rows: LiveRow[]; succeeded: number; revenue: number; cost: number;
    attributions: Map<string, { optionKey: string; optionLabel: string; mode: "method_routing" | "provider_hosted"; flowKey: string; transactionCount: number; basis: string }>;
  }>();
  const ensure = (key: string, name: string) => {
    const existing = acc.get(key);
    if (existing) return existing;
    const created = {
      providerKey: key, providerName: name,
      roles: collab.providerRoles.find((r) => r.providerKey === key)?.roles ?? [],
      rows: [] as LiveRow[], succeeded: 0, revenue: 0, cost: 0,
      attributions: new Map(),
    };
    acc.set(key, created);
    return created;
  };
  for (const role of collab.providerRoles) ensure(role.providerKey, role.providerName);
  for (const row of attributed) {
    const key = row.provider && row.provider !== "unrouted" ? row.provider : "unrouted";
    if (key === "unrouted") continue;
    const name = key === "upi_vpa" ? "Own UPI" : key.charAt(0).toUpperCase() + key.slice(1);
    const a = ensure(key, name);
    a.rows.push(row);
    if (row.status === "SUCCEEDED") {
      a.succeeded += 1;
      const amount = typeof row.amount === "number" ? row.amount : 0;
      a.revenue += amount;
      const fee = key === "upi_vpa" ? undefined : context.fees.get(key);
      if (fee) a.cost += Math.round((amount * fee.rateBps) / 10_000) + fee.fixedPaise;
    }
    const optionKey = row.method === "upi_collect" ? "method:upi" : row.method === "card" ? "method:card" : `method:${row.method ?? "other"}`;
    const option = options.find((o) => o.optionKey === optionKey) ?? options[0];
    if (option) {
      const sub = a.attributions.get(option.optionKey) ?? {
        optionKey: option.optionKey, optionLabel: option.label, mode: "method_routing" as const,
        flowKey: option.flowKey, transactionCount: 0,
        basis: "Attributed from the payment's recorded provider and method for this setup.",
      };
      sub.transactionCount += 1;
      a.attributions.set(option.optionKey, sub);
    }
  }
  const list = [...acc.values()];
  const totalTransactions = list.reduce((sum, p) => sum + p.rows.length, 0);
  const totalSucceeded = list.reduce((sum, p) => sum + p.succeeded, 0);
  const totalRevenue = list.reduce((sum, p) => sum + p.revenue, 0);
  const totalCost = list.reduce((sum, p) => sum + p.cost, 0);
  const sorted = list.sort((a, b) => b.rows.length - a.rows.length || a.providerName.localeCompare(b.providerName));
  const top = sorted.find((p) => p.rows.length > 0) ?? null;
  return sorted.map((p) => {
    const decided = rowDecided(p.rows);
    const success = decided.decided > 0 ? round((decided.succeeded / decided.decided) * 100, 2) : 0;
    const volumeSharePct = totalTransactions > 0 ? round((p.rows.length / totalTransactions) * 100, 2) : 0;
    return {
      providerKey: p.providerKey,
      providerName: p.providerName,
      roles: p.roles,
      transactionCount: p.rows.length,
      volumeSharePct,
      successRatePct: success,
      failureRatePct: decided.decided > 0 ? round(Math.max(0, 100 - success), 2) : 0,
      estimatedRevenueMinor: p.revenue,
      processingCostMinor: p.cost,
      contribution: {
        volumeSharePct,
        successfulSharePct: totalSucceeded > 0 ? round((p.succeeded / totalSucceeded) * 100, 2) : 0,
        processingCostSharePct: totalCost > 0 ? round((p.cost / totalCost) * 100, 2) : 0,
        estimatedRevenueSharePct: totalRevenue > 0 ? round((p.revenue / totalRevenue) * 100, 2) : 0,
      },
      handlesMostTransactions: top !== null && p.providerKey === top.providerKey,
      attributions: [...p.attributions.values()].map((a) => ({
        ...a,
        shareOfOptionPct: p.rows.length > 0 ? round((a.transactionCount / p.rows.length) * 100, 2) : 0,
      })),
    };
  });
}

function buildSetupView(setup: LiveSetup, activeKey: string, catalog: LiveOption[], rows: LiveRow[], context: LiveContext): LiveSetupView {
  const effectiveKeys = catalog
    .filter((o) => setup.selectedOptionKeys.includes(o.optionKey) && o.available && o.selectable)
    .map((o) => o.optionKey);
  const selectedOptions = effectiveKeys
    .map((key) => setup.selectedOptions.find((o) => o.optionKey === key) ?? catalog.find((o) => o.optionKey === key))
    .filter((o): o is LiveOption => Boolean(o))
    .map(snapshotOf);
  const isActive = setup.id === activeKey;
  const collaboration = collaborationFor(selectedOptions, context);
  return {
    id: setup.id,
    name: setup.name,
    kind: setup.kind,
    kindLabel: KIND_LABELS[setup.kind] ?? "Custom",
    description: setup.description,
    ...(setup.archived ? { archived: true, archivedAt: setup.archivedAt } : {}),
    version: setup.version,
    status: isActive ? "active" : "saved",
    isActive,
    active: isActive,
    createdAt: setup.createdAt,
    updatedAt: setup.updatedAt,
    updatedBy: setup.updatedBy,
    selectedOptionKeys: effectiveKeys,
    selectedOptions,
    optionCount: selectedOptions.length,
    history: setup.history.map((h) => ({ ...h, optionKeys: [...h.optionKeys] })),
    performance: buildLivePerformance(setup, selectedOptions, rows, context),
    collaboration: {
      ...collaboration,
      summary: "Live options route through existing live provider routing; own UPI routes directly to the merchant's bank account. No provider-hosted live flow is available in this build.",
    },
    providerUsage: buildProviderUsage(setup, selectedOptions, rows, context),
  };
}

export function buildLiveView(
  store: LiveStore,
  rows: RowLike[],
  context: LiveContext,
  selectedSetupKey?: string,
): LiveConfigurationView {
  const catalog = buildLiveCatalog(rows, context);
  const allViews = store.setups.map((setup) => buildSetupView(setup, store.activeSetupKey, catalog, rows as LiveRow[], context));
  const archivedViews = allViews.filter((v) => v.archived);
  const views = allViews.filter((v) => !v.archived);
  const withPerf = views.filter((v) => v.performance.transactionCount > 0);
  const ranks = (values: number[], high: boolean) => {
    const unique = [...new Set(values)].sort((a, b) => high ? b - a : a - b);
    return new Map(unique.map((value, i) => [value, i + 1]));
  };
  const decorated = withPerf.length === 0 ? views.map((v) => ({ ...v, comparisonTags: [], comparisonRank: null, bestOverall: false }))
    : (() => {
      const successRanks = ranks(withPerf.map((v) => v.performance.successRatePct), true);
      const costRanks = ranks(withPerf.map((v) => v.performance.effectiveFeePct), false);
      const profitRanks = ranks(withPerf.map((v) => v.performance.estimatedProfitMinor), true);
      const scored = views.map((v) => {
        if (v.performance.transactionCount <= 0) return { id: v.id, tags: [] as string[], total: Number.MAX_SAFE_INTEGER };
        const tags: string[] = [];
        if (successRanks.get(v.performance.successRatePct) === 1) tags.push("Highest success");
        if (costRanks.get(v.performance.effectiveFeePct) === 1) tags.push("Lowest cost");
        if (profitRanks.get(v.performance.estimatedProfitMinor) === 1) tags.push("Highest profit");
        const total = (successRanks.get(v.performance.successRatePct) ?? 99)
          + (costRanks.get(v.performance.effectiveFeePct) ?? 99)
          + (profitRanks.get(v.performance.estimatedProfitMinor) ?? 99);
        return { id: v.id, tags, total };
      });
      const sorted = [...scored].sort((a, b) => a.total - b.total
        || (successRanks.get(views.find((v) => v.id === a.id)?.performance.successRatePct ?? 0) ?? 99)
          - (successRanks.get(views.find((v) => v.id === b.id)?.performance.successRatePct ?? 0) ?? 99));
      const best = sorted.find((s) => s.total !== Number.MAX_SAFE_INTEGER);
      const rankMap = new Map(sorted.map((s, i) => [s.id, i + 1]));
      return views.map((v) => ({
        ...v,
        comparisonTags: scored.find((s) => s.id === v.id)?.tags ?? [],
        comparisonRank: rankMap.get(v.id) ?? null,
        bestOverall: best?.id === v.id,
      }));
    })();
  const active = decorated.find((s) => s.id === store.activeSetupKey) ?? decorated[0] ?? archivedViews[0]!;
  const selected = decorated.find((s) => s.id === selectedSetupKey) ?? active;
  const bestSetup = decorated.find((s) => s.bestOverall) ?? null;
  return {
    source: "live",
    available: true,
    activeSetupKey: active.id,
    selectedSetupKey: selected.id,
    configuration: active,
    setups: [...decorated, ...archivedViews],
    bestSetupId: bestSetup?.id ?? null,
    bestSetupName: bestSetup?.name ?? null,
    setupComparisonMethodology: "Best overall ranks setups on live success rate (higher), effective processing cost (lower) and retained value (higher); only payments attributed to a setup are counted.",
    options: catalog,
    recommendedOptionKeys: catalog.filter((o) => o.selectable && o.recommended).map((o) => o.optionKey),
    note: "Live Checkout Studio — options are limited to payment methods and providers genuinely available in live mode. Performance uses live payments attributed to each setup; historical payments created before setup attribution are not included. Fees come from merchant-declared schedules.",
    branding: normalizeLiveBranding(store.branding),
  };
}

function validateSelection(rawKeys: unknown, catalog: LiveOption[]): { ok: true; options: LiveOption[]; keys: string[] } | { ok: false; errors: Array<{ field: string; code: string; message: string }> } {
  const errors: Array<{ field: string; code: string; message: string }> = [];
  if (!Array.isArray(rawKeys)) {
    return { ok: false, errors: [{ field: "option_keys", code: "option_keys_required", message: "Provide option_keys: an array of payment option keys." }] };
  }
  if (rawKeys.length === 0) {
    return { ok: false, errors: [{ field: "option_keys", code: "options_required", message: "Select at least one payment option." }] };
  }
  const seen = new Set<string>();
  for (const key of rawKeys) {
    if (typeof key !== "string") {
      errors.push({ field: "option_keys", code: "invalid_option_key", message: "Every option key must be a string." });
      continue;
    }
    if (seen.has(key)) {
      errors.push({ field: "option_keys", code: "duplicate_option_key", message: `Option ${key} was selected more than once.` });
      continue;
    }
    seen.add(key);
    const option = catalog.find((o) => o.optionKey === key);
    if (!option) {
      errors.push({ field: "option_keys", code: "unknown_option", message: `${key} is not a known payment option.` });
      continue;
    }
    if (!option.available || !option.selectable) {
      errors.push({ field: "option_keys", code: "option_unavailable", message: `${option.label} cannot be selected: ${option.reason ?? "not available in live mode."}` });
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  const options = catalog.filter((o) => o.optionKey && seen.has(o.optionKey));
  return { ok: true, options, keys: options.map((o) => o.optionKey) };
}

function snapshotForHistory(keys: string[], catalog: LiveOption[], context: LiveContext) {
  const selectedOptions = keys.map((key) => catalog.find((o) => o.optionKey === key))
    .filter((o): o is LiveOption => Boolean(o)).map(snapshotOf);
  const collab = collaborationFor(selectedOptions, context);
  return { selectedOptions, providerCombinations: collab };
}

async function storeOrSeed(deps: LiveDeps, catalog: LiveOption[]): Promise<{ store: LiveStore; persisted: boolean }> {
  const raw = await deps.loadState();
  const normalized = normalizeStore(raw);
  if (normalized) return { store: normalized, persisted: true };
  const nowIso = (deps.now?.() ?? new Date()).toISOString();
  return { store: seedState(catalog, deps.actor, nowIso), persisted: false };
}

export async function liveConfigurationView(deps: LiveDeps, selectedSetupKey?: string) {
  const context = await loadLiveContext(deps);
  const catalog = buildLiveCatalog(deps.rows, context);
  const { store, persisted } = await storeOrSeed(deps, catalog);
  const view = buildLiveView(store, deps.rows, context, selectedSetupKey);
  return {
    ...view,
    ...(!persisted ? { note: `${view.note} This default setup is shown before your first saved change.` } : {}),
  };
}

export async function liveApplyConfiguration(deps: LiveDeps, input: unknown) {
  const context = await loadLiveContext(deps);
  const catalog = buildLiveCatalog(deps.rows, context);
  const { store, persisted } = await storeOrSeed(deps, catalog);
  const b = (input ?? {}) as { option_keys?: unknown; setup_id?: unknown };
  if (b.setup_id !== undefined && (typeof b.setup_id !== "string" || !b.setup_id.trim())) {
    return { ok: false as const, errors: [{ field: "setup_id", code: "invalid_setup_id", message: "setup_id must be a non-empty setup identifier." }] };
  }
  const targetId = typeof b.setup_id === "string" && b.setup_id.trim() ? b.setup_id.trim() : store.activeSetupKey;
  const target = store.setups.find((s) => s.id === targetId);
  if (!target) return { ok: false as const, errors: [{ field: "setup_id", code: "unknown_setup", message: "That payment setup was not found." }] };
  const selection = validateSelection(b.option_keys, catalog);
  if (!selection.ok) return selection;
  const beforeKeys = target.selectedOptionKeys;
  const added = selection.keys.filter((k) => !beforeKeys.includes(k));
  const removed = beforeKeys.filter((k) => !selection.keys.includes(k));
  const changed = added.length > 0 || removed.length > 0;
  if (changed) {
    const nowIso = (deps.now?.() ?? new Date()).toISOString();
    const labelOf = (key: string) => catalog.find((o) => o.optionKey === key)?.label ?? key;
    const snapshot = snapshotForHistory(selection.keys, catalog, context);
    const updated: LiveSetup = {
      ...target,
      version: target.version + 1,
      selectedOptionKeys: [...selection.keys],
      selectedOptions: selection.options.map(snapshotOf),
      updatedAt: nowIso,
      updatedBy: deps.actor,
      history: [...target.history, {
        version: target.version + 1,
        appliedAt: nowIso,
        appliedBy: deps.actor,
        optionKeys: [...selection.keys],
        change: `Applied checkout options: ${selection.keys.map(labelOf).join(", ")}.`,
        ...snapshot,
      }],
    };
    const next = { ...store, setups: store.setups.map((s) => s.id === targetId ? updated : s) };
    await deps.saveState(next as unknown as Record<string, unknown>, deps.actor);
  } else if (!persisted) {
    await deps.saveState(store as unknown as Record<string, unknown>, deps.actor);
  }
  const latest = changed ? { ...store, setups: store.setups.map((s) => s.id === targetId ? { ...s, selectedOptionKeys: selection.keys } : s) } : store;
  // Re-read persisted state so the response is exactly what was saved.
  const view = buildLiveView((await storeOrSeed(deps, catalog)).store, deps.rows, context, targetId);
  void latest;
  return {
    ok: true as const,
    changed,
    setup_id: target.id,
    setup_name: target.name,
    view,
    summary: { added: added.map((k) => catalog.find((o) => o.optionKey === k)?.label ?? k), removed: removed.map((k) => catalog.find((o) => o.optionKey === k)?.label ?? k), optionKeys: selection.keys, flowKeys: selection.options.map((o) => o.flowKey) },
  };
}

export async function liveCreateSetup(deps: LiveDeps, input: unknown) {
  const context = await loadLiveContext(deps);
  const catalog = buildLiveCatalog(deps.rows, context);
  const { store } = await storeOrSeed(deps, catalog);
  const b = (input ?? {}) as Record<string, unknown>;
  const errors: Array<{ field: string; code: string; message: string }> = [];
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!name) errors.push({ field: "name", code: "name_required", message: "Provide a setup name." });
  else if (name.length < 2 || name.length > 64) errors.push({ field: "name", code: "name_length", message: "Setup name must be between 2 and 64 characters." });
  if (name && store.setups.some((s) => s.name.trim().toLowerCase() === name.toLowerCase())) errors.push({ field: "name", code: "duplicate_setup_name", message: "A setup with that name already exists." });
  const kind = b.kind;
  if (kind !== "ecommerce" && kind !== "offline" && kind !== "custom") errors.push({ field: "kind", code: "invalid_kind", message: "Choose E-commerce, Offline or Custom as the setup type." });
  const descRaw = b.description;
  if (descRaw !== undefined && typeof descRaw !== "string") errors.push({ field: "description", code: "invalid_description", message: "Description must be text." });
  if (typeof descRaw === "string" && descRaw.trim().length > 240) errors.push({ field: "description", code: "description_length", message: "Description must be 240 characters or fewer." });
  if (errors.length > 0) return { ok: false as const, errors };
  const selection = validateSelection(b.option_keys, catalog);
  if (!selection.ok) return selection;
  const setupKind = kind as LiveSetupKind;
  const nowIso = (deps.now?.() ?? new Date()).toISOString();
  const id = `setup_live_${setupKind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const setup: LiveSetup = {
    id, name, kind: setupKind,
    description: (typeof descRaw === "string" && descRaw.trim()) || KIND_DESCRIPTIONS[setupKind],
    version: 1,
    selectedOptionKeys: [...selection.keys],
    selectedOptions: selection.options.map(snapshotOf),
    createdAt: nowIso, updatedAt: nowIso, updatedBy: deps.actor,
    history: [{
      version: 1, appliedAt: nowIso, appliedBy: deps.actor, optionKeys: [...selection.keys],
      change: `Created ${KIND_LABELS[setupKind]} — ${name} with ${selection.options.map((o) => o.label).join(", ")}.`,
      ...snapshotForHistory(selection.keys, catalog, context),
    }],
  };
  const next = { ...store, setups: [...store.setups, setup] };
  await deps.saveState(next as unknown as Record<string, unknown>, deps.actor);
  return { ok: true as const, setup_id: id, setup_name: name, view: buildLiveView(next, deps.rows, context, id) };
}

export async function liveDuplicateSetup(deps: LiveDeps, setupId: string) {
  const context = await loadLiveContext(deps);
  const catalog = buildLiveCatalog(deps.rows, context);
  const { store } = await storeOrSeed(deps, catalog);
  const source = store.setups.find((s) => s.id === setupId);
  if (!source) return { ok: false as const, errors: [{ field: "setup_id", code: "unknown_setup", message: "That payment setup was not found." }] };
  const selection = validateSelection(source.selectedOptionKeys, catalog);
  if (!selection.ok) return selection;
  let copyName = `${source.name} copy`;
  let counter = 2;
  while (store.setups.some((s) => s.name.trim().toLowerCase() === copyName.toLowerCase())) {
    copyName = `${source.name} copy ${counter}`;
    counter += 1;
  }
  const nowIso = (deps.now?.() ?? new Date()).toISOString();
  const id = `setup_live_${source.kind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const copy: LiveSetup = {
    id, name: copyName, kind: source.kind, description: source.description, version: 1,
    selectedOptionKeys: [...selection.keys],
    selectedOptions: selection.options.map(snapshotOf),
    createdAt: nowIso, updatedAt: nowIso, updatedBy: deps.actor,
    history: [{
      version: 1, appliedAt: nowIso, appliedBy: deps.actor, optionKeys: [...selection.keys],
      change: `Duplicated from ${source.name} (version ${source.version}).`,
      ...snapshotForHistory(selection.keys, catalog, context),
    }],
  };
  const next = { ...store, setups: [...store.setups, copy] };
  await deps.saveState(next as unknown as Record<string, unknown>, deps.actor);
  return { ok: true as const, setup_id: id, setup_name: copyName, view: buildLiveView(next, deps.rows, context, id) };
}

export async function liveActivateSetup(deps: LiveDeps, setupId: string) {
  const context = await loadLiveContext(deps);
  const catalog = buildLiveCatalog(deps.rows, context);
  const { store } = await storeOrSeed(deps, catalog);
  const target = store.setups.find((s) => s.id === setupId);
  if (!target) return { ok: false as const, errors: [{ field: "setup_id", code: "unknown_setup", message: "That payment setup was not found." }] };
  if (target.archived) {
    return { ok: false as const, errors: [{ field: "setup_id", code: "setup_archived", message: "Restore this archived setup before activating it." }] };
  }
  const next = { ...store, activeSetupKey: target.id };
  await deps.saveState(next as unknown as Record<string, unknown>, deps.actor);
  return { ok: true as const, setup_id: target.id, setup_name: target.name, view: buildLiveView(next, deps.rows, context, target.id) };
}

export async function liveRenameSetup(deps: LiveDeps, setupId: string, input: unknown) {
  const context = await loadLiveContext(deps);
  const catalog = buildLiveCatalog(deps.rows, context);
  const { store } = await storeOrSeed(deps, catalog);
  const target = store.setups.find((s) => s.id === setupId);
  if (!target) return { ok: false as const, errors: [{ field: "setup_id", code: "unknown_setup", message: "That payment setup was not found." }] };
  const b = (input ?? {}) as { name?: unknown };
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!name) return { ok: false as const, errors: [{ field: "name", code: "name_required", message: "Provide a setup name." }] };
  if (name.length < 2 || name.length > 64) return { ok: false as const, errors: [{ field: "name", code: "name_length", message: "Setup name must be between 2 and 64 characters." }] };
  if (store.setups.some((s) => s.id !== target.id && s.name.trim().toLowerCase() === name.toLowerCase())) {
    return { ok: false as const, errors: [{ field: "name", code: "duplicate_setup_name", message: "A setup with that name already exists." }] };
  }
  const nowIso = (deps.now?.() ?? new Date()).toISOString();
  const next = {
    ...store,
    setups: store.setups.map((s) => s.id === target.id ? { ...s, name, updatedAt: nowIso, updatedBy: deps.actor } : s),
  };
  await deps.saveState(next as unknown as Record<string, unknown>, deps.actor);
  return { ok: true as const, setup_id: target.id, setup_name: name, view: buildLiveView(next, deps.rows, context, target.id) };
}

export async function liveArchiveSetup(deps: LiveDeps, setupId: string) {
  const context = await loadLiveContext(deps);
  const catalog = buildLiveCatalog(deps.rows, context);
  const { store } = await storeOrSeed(deps, catalog);
  const target = store.setups.find((s) => s.id === setupId);
  if (!target) return { ok: false as const, errors: [{ field: "setup_id", code: "unknown_setup", message: "That payment setup was not found." }] };
  if (target.id === store.activeSetupKey) {
    return { ok: false as const, errors: [{ field: "setup_id", code: "active_setup", message: "Activate another setup before archiving the active one." }] };
  }
  const liveNonArchived = store.setups.filter((s) => !s.archived);
  if (liveNonArchived.length <= 1) {
    return { ok: false as const, errors: [{ field: "setup_id", code: "last_setup", message: "At least one active or saved setup must remain." }] };
  }
  const nowIso = (deps.now?.() ?? new Date()).toISOString();
  const next = {
    ...store,
    setups: store.setups.map((s) => s.id === target.id ? { ...s, archived: true, archivedAt: nowIso, updatedAt: nowIso, updatedBy: deps.actor } : s),
  };
  await deps.saveState(next as unknown as Record<string, unknown>, deps.actor);
  return { ok: true as const, setup_id: target.id, setup_name: target.name, view: buildLiveView(next, deps.rows, context, store.activeSetupKey) };
}

export async function liveRestoreSetup(deps: LiveDeps, setupId: string) {
  const context = await loadLiveContext(deps);
  const catalog = buildLiveCatalog(deps.rows, context);
  const { store } = await storeOrSeed(deps, catalog);
  const target = store.setups.find((s) => s.id === setupId);
  if (!target) return { ok: false as const, errors: [{ field: "setup_id", code: "unknown_setup", message: "That payment setup was not found." }] };
  const nowIso = (deps.now?.() ?? new Date()).toISOString();
  const next = {
    ...store,
    setups: store.setups.map((s) => s.id === target.id
      ? { ...s, archived: false, archivedAt: undefined, updatedAt: nowIso, updatedBy: deps.actor } : s),
  };
  await deps.saveState(next as unknown as Record<string, unknown>, deps.actor);
  return { ok: true as const, setup_id: target.id, setup_name: target.name, view: buildLiveView(next, deps.rows, context, target.id) };
}

export async function liveRestoreVersion(deps: LiveDeps, setupId: string, input: unknown) {
  const context = await loadLiveContext(deps);
  const catalog = buildLiveCatalog(deps.rows, context);
  const { store } = await storeOrSeed(deps, catalog);
  const target = store.setups.find((s) => s.id === setupId);
  if (!target) return { ok: false as const, errors: [{ field: "setup_id", code: "unknown_setup", message: "That payment setup was not found." }] };
  if (target.archived) return { ok: false as const, errors: [{ field: "setup_id", code: "setup_archived", message: "Restore this archived setup before changing its version." }] };
  const rawVersion = (input as { version?: unknown } | null)?.version;
  if (typeof rawVersion !== "number" || !Number.isInteger(rawVersion)) {
    return { ok: false as const, errors: [{ field: "version", code: "invalid_version", message: "version must be a whole number." }] };
  }
  const historic = target.history.find((h) => h.version === rawVersion);
  if (!historic) return { ok: false as const, errors: [{ field: "version", code: "unknown_version", message: "That version was not found in this setup's history." }] };
  const rawKeys = historic.selectedOptions?.map((o) => o.optionKey)
    ?? (Array.isArray(historic.optionKeys) ? historic.optionKeys : []);
  const selection = validateSelection(rawKeys, catalog);
  if (!selection.ok) {
    return {
      ok: false as const,
      errors: selection.errors.map((e) => e.code === "option_unavailable"
        ? { ...e, message: `${e.message} Restore may not be possible while an old option is unavailable in live mode.` } : e),
    };
  }
  const nowIso = (deps.now?.() ?? new Date()).toISOString();
  const snapshot = snapshotForHistory(selection.keys, catalog, context);
  const updated: LiveSetup = {
    ...target,
    version: target.version + 1,
    selectedOptionKeys: [...selection.keys],
    selectedOptions: selection.options.map(snapshotOf),
    updatedAt: nowIso,
    updatedBy: deps.actor,
    history: [...target.history, {
      version: target.version + 1,
      appliedAt: nowIso,
      appliedBy: deps.actor,
      optionKeys: [...selection.keys],
      change: `Restored version ${rawVersion}.`,
      ...snapshot,
    }],
  };
  const next = { ...store, setups: store.setups.map((s) => s.id === target.id ? updated : s) };
  await deps.saveState(next as unknown as Record<string, unknown>, deps.actor);
  return { ok: true as const, setup_id: target.id, setup_name: target.name, restored_version: rawVersion, view: buildLiveView(next, deps.rows, context, target.id) };
}

export async function liveSaveBranding(deps: LiveDeps, input: unknown) {
  const context = await loadLiveContext(deps);
  const catalog = buildLiveCatalog(deps.rows, context);
  const { store } = await storeOrSeed(deps, catalog);
  const b = (input ?? {}) as Record<string, unknown>;
  if (typeof b.accentColor === "string" && b.accentColor.trim() && !/^#[0-9a-fA-F]{6}$/.test(b.accentColor.trim())) {
    return { ok: false as const, errors: [{ field: "accentColor", code: "invalid_accent_color", message: "Accent colour must be a 6-digit hex colour such as #0F172A." }] };
  }
  if (typeof b.brandName === "string" && b.brandName.trim().length > 60) {
    return { ok: false as const, errors: [{ field: "brandName", code: "brand_name_length", message: "Brand name must be 60 characters or fewer." }] };
  }
  if (typeof b.headerNote === "string" && b.headerNote.trim().length > 140) {
    return { ok: false as const, errors: [{ field: "headerNote", code: "header_note_length", message: "Header note must be 140 characters or fewer." }] };
  }
  if (typeof b.footerNote === "string" && b.footerNote.trim().length > 140) {
    return { ok: false as const, errors: [{ field: "footerNote", code: "footer_note_length", message: "Footer note must be 140 characters or fewer." }] };
  }
  const branding = normalizeLiveBranding(b);
  const next = { ...store, branding };
  await deps.saveState(next as unknown as Record<string, unknown>, deps.actor);
  return { ok: true as const, branding, view: buildLiveView(next, deps.rows, context, store.activeSetupKey) };
}

/** Provider detail: which live setups use this provider (from saved live configuration). */
export async function liveSetupRolesForProvider(deps: LiveDeps, providerKey: string): Promise<{ setupsAvailable: boolean; roles: Array<{ setupId: string; setupName: string; kindLabel: string; isActive: boolean; roles: string[] }> }> {
  const context = await loadLiveContext(deps);
  const catalog = buildLiveCatalog(deps.rows, context);
  let raw: Record<string, unknown> | null = null;
  try { raw = await deps.loadState(); } catch { raw = null; }
  const normalized = normalizeStore(raw);
  const store = normalized ?? seedState(catalog, deps.actor, (deps.now?.() ?? new Date()).toISOString());
  const key = providerKey.toLowerCase();
  const roles = store.setups.flatMap((setup) => {
    const options = setup.selectedOptionKeys
      .map((optionKey) => setup.selectedOptions.find((o) => o.optionKey === optionKey) ?? catalog.find((o) => o.optionKey === optionKey))
      .filter((o): o is LiveOption => Boolean(o));
    const collab = collaborationFor(options, context);
    const hits = new Set<string>();
    if (key === "upi_vpa" || key === "own_upi") {
      if (collab.methodRoutes.some((r) => r.providers.includes("Own UPI"))) hits.add("Method routing — UPI (own UPI ID)");
    }
    for (const role of collab.providerRoles) {
      if (role.providerKey.toLowerCase() === key) for (const r of role.roles) hits.add(r);
    }
    for (const option of options) {
      if (option.kind === "provider_hosted" && option.binding.adapter === "provider_hosted" && option.binding.provider.toLowerCase() === key) {
        hits.add(`Provider-hosted checkout — ${option.label}`);
      }
    }
    if (hits.size === 0) return [];
    return [{
      setupId: setup.id, setupName: setup.name, kindLabel: KIND_LABELS[setup.kind] ?? "Custom",
      isActive: setup.id === store.activeSetupKey, roles: [...hits],
    }];
  });
  return { setupsAvailable: true, roles };
}
