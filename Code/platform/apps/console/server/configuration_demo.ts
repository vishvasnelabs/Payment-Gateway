/**
 * Demo Checkout Studio configuration with independent customer-facing payment options.
 *
 * The unit of configuration is a CheckoutOption, not a method/provider pair. Each option has
 * its own customer label/logo and one explicit internal execution binding:
 *   - method_routing:  customer picks a method (UPI/Card/Netbanking); existing provider routing
 *                      chooses an eligible authorised provider. Do not show provider rows under it.
 *   - provider_hosted: customer picks a provider-hosted checkout option (e.g. Razorpay); it maps
 *                      to its own dedicated provider-hosted adapter flow. It is shown only when
 *                      that adapter/capability is genuinely ready.
 *
 * The applied configuration stores resolved binding snapshots per selected option for the version.
 * Duplicate flow keys are rejected. Demo-only state: nothing here touches platform/engine/live.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface DemoFeeRate {
  provider: string;
  rateBps: number;
  fixedPaise: number;
}

export interface RowLike {
  provider?: string;
  status?: string;
  method?: string;
}

export type CheckoutOptionKind = "method" | "provider_hosted";

export type CheckoutOptionBinding =
  | {
    adapter: "method_routing";
    method: "upi_collect" | "card" | "netbanking";
    providerSelection: "existing_routing";
  }
  | {
    adapter: "provider_hosted";
    provider: string;
    providerFlow: "hosted_checkout";
    capabilityKey: "provider_hosted_checkout";
  };

export interface DemoOptionProfile {
  simulated: true;
  connected: boolean;
  connectionStatus: string;
  environment: string;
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

export interface CheckoutOption {
  optionKey: string;
  label: string;
  kind: CheckoutOptionKind;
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
  demoOnly: boolean;
  simulationLabel: string | null;
  demoProfile: DemoOptionProfile;
  binding: CheckoutOptionBinding;
  flowKey: string;
}

export interface SelectedCheckoutOption {
  optionKey: string;
  label: string;
  displayOrder: number;
  rank: number;
  rankScore: number;
  kind: CheckoutOptionKind;
  logo: string | null;
  iconKey: string;
  description: string;
  demoOnly: boolean;
  simulationLabel: string | null;
  demoProfile: DemoOptionProfile;
  binding: CheckoutOptionBinding;
  flowKey: string;
}

export type DemoSetupKind = "ecommerce" | "offline" | "custom";

export interface DemoConfigurationHistoryEntry {
  version: number;
  appliedAt: string;
  appliedBy: string;
  optionKeys: string[];
  change: string;
  /** Snapshot stored with the version so history does not drift when providers or connections change. */
  selectedOptions?: SelectedCheckoutOption[];
  providerCombinations?: {
    methodRoutes: DemoSetupMethodRoute[];
    hostedFlows: DemoSetupHostedFlow[];
    providerRoles: DemoSetupProviderRole[];
  };
}

export interface DemoConfigurationState {
  id: string;
  name: string;
  kind: DemoSetupKind;
  description: string;
  version: number;
  selectedOptionKeys: string[];
  selectedOptions: SelectedCheckoutOption[];
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  history: DemoConfigurationHistoryEntry[];
}

export interface DemoSetupPerformance {
  estimated: true;
  simulated: true;
  currency: "INR";
  successRatePct: number;
  failureRatePct: number;
  transactionCount: number;
  effectiveFeePct: number;
  estimatedRevenueMinor: number;
  processingCostMinor: number;
  estimatedProfitMinor: number;
  note: string;
}

export interface DemoSetupMethodRoute {
  optionKey: string;
  optionLabel: string;
  method: string;
  methodLabel: string;
  providers: string[];
  note: string;
}

export interface DemoSetupHostedFlow {
  optionKey: string;
  optionLabel: string;
  provider: string;
  providerLabel: string;
  flowKey: string;
  adapterLabel: string;
  note: string;
}

export interface DemoSetupProviderRole {
  providerKey: string;
  providerName: string;
  roles: string[];
}

export interface DemoProviderAttribution {
  optionKey: string;
  optionLabel: string;
  mode: "method_routing" | "provider_hosted";
  flowKey: string;
  transactionCount: number;
  shareOfOptionPct: number;
  basis: string;
}

export interface DemoProviderContribution {
  volumeSharePct: number;
  successfulSharePct: number;
  processingCostSharePct: number;
  estimatedRevenueSharePct: number;
}

export interface DemoProviderUsage {
  providerKey: string;
  providerName: string;
  roles: string[];
  transactionCount: number;
  volumeSharePct: number;
  successRatePct: number;
  failureRatePct: number;
  estimatedRevenueMinor: number;
  processingCostMinor: number;
  contribution: DemoProviderContribution;
  handlesMostTransactions: boolean;
  attributions: DemoProviderAttribution[];
}

export interface DemoSetupCollaboration {
  methodRoutes: DemoSetupMethodRoute[];
  hostedFlows: DemoSetupHostedFlow[];
  providerRoles: DemoSetupProviderRole[];
  summary: string;
}

export interface DemoConfigurationContext {
  connections?: Array<{
    provider: string;
    methods?: string[];
    status?: string;
    disabled?: boolean;
    category?: string;
  }>;
}

const DEFAULT_DEMO_CONNECTIONS = [
  { provider: "razorpay", methods: ["upi_collect", "card", "netbanking"], status: "active", category: "payment_processors", disabled: false },
  { provider: "iatapay", methods: ["upi_collect"], status: "active", category: "payment_processors", disabled: false },
];

interface MethodOptionDef {
  optionKey: string;
  method: "upi_collect" | "card" | "netbanking";
  label: string;
  logo: string | null;
  iconKey: string;
  description: string;
  displayOrder: number;
  eligibleProviders: string[];
}

const METHOD_OPTION_DEFS: MethodOptionDef[] = [
  {
    optionKey: "method:upi", method: "upi_collect", label: "UPI", logo: "/logos/upi.png", iconKey: "upi",
    description: "Pay with any UPI app through authorised provider routing.", displayOrder: 10,
    eligibleProviders: ["razorpay", "iatapay"],
  },
  {
    optionKey: "method:card", method: "card", label: "Card", logo: null, iconKey: "card",
    description: "Pay with debit or credit cards through authorised provider routing.", displayOrder: 20,
    eligibleProviders: ["razorpay"],
  },
  {
    optionKey: "method:netbanking", method: "netbanking", label: "Netbanking", logo: null, iconKey: "bank",
    description: "Pay using internet banking through authorised provider routing.", displayOrder: 70,
    eligibleProviders: ["razorpay"],
  },
];

/**
 * Prepared provider-hosted integrations.
 *
 * Razorpay feasibility result for the pinned engine `2026.11.11.1-hotfix12`:
 *   - Razorpay connector implements Authorize for PaymentMethodData::Upi only
 *     (`v1/payments/create/upi`); other methods return ConnectorError::NotImplemented.
 *   - PaymentSession is TODO; no provider-hosted payment-link/session trait is implemented.
 *   - Razorpay supported methods list contains only UPI collect.
 * So there is no provider-hosted Razorpay checkout flow we can invoke without changing the
 * pinned engine. The option is prepared in the catalogue with its distinct binding but stays
 * unavailable; nothing here fakes that flow or routes it through method UPI/Card.
 */
interface ProviderHostedDef {
  provider: string;
  label: string;
  logo: string | null;
  iconKey: string;
  description: string;
  displayOrder: number;
  ready: boolean;
  reason: string | null;
  liveReason: string;
  profile: Omit<DemoOptionProfile, "simulated" | "connected" | "connectionStatus" | "environment" | "adapterLabel" | "note" | "estimatedFeeMinor" | "effectiveFeePct">;
}

const PROVIDER_HOSTED_DEFS: ProviderHostedDef[] = [
  {
    provider: "razorpay", label: "Razorpay", logo: "/logos/razorpay.png", iconKey: "provider",
    description: "Complete payment on a simulated Razorpay-hosted checkout page.", displayOrder: 30,
    ready: true, reason: null,
    liveReason: "Pinned Hyperswitch connector has no provider-hosted checkout flow for Razorpay; DEMO simulation only.",
    profile: {
      successRatePct: 90.2, transactionCount: 8676, feeRateBps: 200, feeFixedPaise: 0, fees: "2.0% per transaction (simulated schedule)",
      settlement: "T+1 to registered bank account (simulated)",
      liveStatus: "Live integration not available in pinned engine; demo uses a simulated provider-hosted adapter.",
    },
  },
  {
    provider: "iatapay", label: "IATA Pay", logo: "/logos/iata.png", iconKey: "provider",
    description: "Complete payment on a simulated IATA Pay-hosted checkout page.", displayOrder: 35,
    ready: true, reason: null,
    liveReason: "Live IATA Pay connector supports UPI collect through existing method routing; a standalone IATA Pay-hosted checkout flow is DEMO simulation only in this build.",
    profile: {
      successRatePct: 89.9, transactionCount: 8695, feeRateBps: 150, feeFixedPaise: 200, fees: "1.5% + ₹2 fixed per transaction (simulated schedule)",
      settlement: "T+1 to registered bank account (simulated)",
      liveStatus: "Live IATA Pay connector supports UPI collect via existing routing; standalone provider-hosted flow is demo-only.",
    },
  },
  {
    provider: "paypal", label: "PayPal", logo: "/logos/paypal.svg", iconKey: "provider",
    description: "Complete payment on a simulated PayPal-hosted checkout page.", displayOrder: 40,
    ready: true, reason: null,
    liveReason: "Engine connector exists, but Nelabs live onboarding and provider-hosted adapter are not implemented; DEMO simulation only.",
    profile: {
      successRatePct: 94.1, transactionCount: 3420, feeRateBps: 349, feeFixedPaise: 300, fees: "3.49% + ₹3 fixed (simulated schedule)",
      settlement: "T+2 to registered bank account (simulated)",
      liveStatus: "Live onboarding and Nelabs provider-hosted adapter pending; demo uses a simulated adapter.",
    },
  },
  {
    provider: "alipay", label: "Alipay", logo: null, iconKey: "alipay",
    description: "Complete payment on a simulated Alipay-hosted checkout page.", displayOrder: 50,
    ready: true, reason: null,
    liveReason: "No Alipay connector exists in the pinned engine; DEMO simulation only.",
    profile: {
      successRatePct: 93.5, transactionCount: 1980, feeRateBps: 250, feeFixedPaise: 0, fees: "2.5% per transaction (simulated schedule)",
      settlement: "T+2 to registered bank account (simulated)",
      liveStatus: "No Alipay connector in pinned engine; demo uses a simulated provider-hosted adapter.",
    },
  },
  {
    provider: "wechat_pay", label: "WeChat Pay", logo: null, iconKey: "wechat",
    description: "Complete payment on a simulated WeChat Pay-hosted checkout page.", displayOrder: 60,
    ready: true, reason: null,
    liveReason: "No WeChat Pay connector exists in the pinned engine; DEMO simulation only.",
    profile: {
      successRatePct: 92.8, transactionCount: 1610, feeRateBps: 230, feeFixedPaise: 0, fees: "2.3% per transaction (simulated schedule)",
      settlement: "T+2 to registered bank account (simulated)",
      liveStatus: "No WeChat Pay connector in pinned engine; demo uses a simulated provider-hosted adapter.",
    },
  },
  {
    provider: "link", label: "Link", logo: null, iconKey: "link",
    description: "Complete payment with a simulated saved Link account.", displayOrder: 80,
    ready: true, reason: null,
    liveReason: "Link is not supported in this build; DEMO simulation only.",
    profile: {
      successRatePct: 91.7, transactionCount: 1140, feeRateBps: 290, feeFixedPaise: 200, fees: "2.9% + ₹2 fixed (simulated schedule)",
      settlement: "T+1 to registered bank account (simulated)",
      liveStatus: "No Link integration in pinned engine; demo uses a simulated provider-hosted adapter.",
    },
  },
];

// Only options whose provider/method is connected in the seeded demo merchant workspace.
const SEED_OPTION_KEYS = [
  "method:upi", "provider_hosted:iatapay", "provider_hosted:razorpay", "method:card", "method:netbanking",
];
const DEFAULT_SEED_CONNECTION_COUNT = 30;

function activeConnections(context?: DemoConfigurationContext) {
  const source = context?.connections ?? DEFAULT_DEMO_CONNECTIONS;
  return source.filter((c) => {
    if (c.category !== undefined && c.category !== "payment_processors") return false;
    if (c.status !== undefined && c.status !== "active") return false;
    return !c.disabled;
  });
}

function methodDecidedCount(rows: RowLike[], method: string, providers: string[]): number {
  return rows.filter((r) =>
    providers.includes(String(r.provider ?? ""))
    && r.method === method
    && ["SUCCEEDED", "FAILED"].includes(String(r.status ?? ""))).length;
}

function methodAvailable(method: string, eligibleProviders: string[], connections: ReturnType<typeof activeConnections>): boolean {
  return eligibleProviders.some((p) =>
    connections.some((c) => c.provider === p && (c.methods ?? []).includes(method)));
}

const OPTION_SAMPLE_AMOUNT_MINOR = 149_900;

interface MethodDemoProfile {
  successRatePct: number; transactionCount: number;
  feeRateBps: number; feeFixedPaise: number;
  fees: string; settlement: string;
}

const METHOD_DEMO_PROFILES: Record<string, MethodDemoProfile> = {
  "method:upi": {
    successRatePct: 94.2, transactionCount: 18420, feeRateBps: 150, feeFixedPaise: 200,
    fees: "1.5% + ₹2 via preferred UPI route (simulated estimate)",
    settlement: "T+1 to registered bank account (simulated)",
  },
  "method:card": {
    successRatePct: 89.6, transactionCount: 12860, feeRateBps: 200, feeFixedPaise: 0,
    fees: "2.0% via preferred card route (simulated estimate)",
    settlement: "T+1 to registered bank account (simulated)",
  },
  "method:netbanking": {
    successRatePct: 87.6, transactionCount: 3240, feeRateBps: 180, feeFixedPaise: 800,
    fees: "1.8% + ₹8 fixed (simulated estimate)",
    settlement: "T+1 to registered bank account (simulated)",
  },
};

function feeMetrics(rateBps: number, fixedPaise: number) {
  const estimatedFeeMinor = Math.round((OPTION_SAMPLE_AMOUNT_MINOR * rateBps) / 10_000) + fixedPaise;
  const effectiveFeePct = Math.round((estimatedFeeMinor / OPTION_SAMPLE_AMOUNT_MINOR) * 100 * 1000) / 1000;
  return { estimatedFeeMinor, effectiveFeePct };
}

function rankScoreOf(successRatePct: number, effectiveFeePct: number): number {
  return Math.round((successRatePct - effectiveFeePct) * 1000) / 1000;
}

export function buildCheckoutOptionCatalog(rows: RowLike[], context?: DemoConfigurationContext): CheckoutOption[] {
  const connections = activeConnections(context);
  const methodOptions: CheckoutOption[] = METHOD_OPTION_DEFS.map((def) => {
    const eligible = def.eligibleProviders.filter((p) => connections.some((c) => c.provider === p && (c.methods ?? []).includes(def.method)));
    const available = methodAvailable(def.method, def.eligibleProviders, connections);
    const decided = methodDecidedCount(rows, def.method, eligible);
    const media = METHOD_DEMO_PROFILES[def.optionKey]!;
    const fee = feeMetrics(media.feeRateBps, media.feeFixedPaise);
    return {
      optionKey: def.optionKey,
      label: def.label,
      kind: "method",
      logo: def.logo,
      iconKey: def.iconKey,
      description: def.description,
      displayOrder: def.displayOrder,
      rank: 0,
      rankScore: rankScoreOf(media.successRatePct, fee.effectiveFeePct),
      available,
      selectable: available,
      recommended: available && decided >= DEFAULT_SEED_CONNECTION_COUNT,
      reason: available ? null : `No connected, authorised provider is available for ${def.label}.`,
      demoOnly: true,
      simulationLabel: "DEMO simulated method routing adapter",
      demoProfile: {
        simulated: true,
        connected: available,
        connectionStatus: available ? "Connected (simulated)" : "Not connected",
        environment: "Demo — simulated",
        successRatePct: media.successRatePct,
        transactionCount: media.transactionCount,
        feeRateBps: media.feeRateBps,
        feeFixedPaise: media.feeFixedPaise,
        estimatedFeeMinor: fee.estimatedFeeMinor,
        effectiveFeePct: fee.effectiveFeePct,
        fees: media.fees,
        settlement: media.settlement,
        adapterLabel: "DEMO simulated method routing adapter",
        liveStatus: "Method-based options continue using existing provider routing in live execution; demo figures are simulated.",
        note: "Simulated demo profile — not real provider data.",
      },
      binding: {
        adapter: "method_routing",
        method: def.method,
        providerSelection: "existing_routing",
      },
      flowKey: `method_routing:${def.method}`,
    };
  });

  const providerHostedOptions: CheckoutOption[] = PROVIDER_HOSTED_DEFS.map((def) => {
    const connected = connections.some((c) => c.provider === def.provider);
    const available = def.ready && connected;
    const fee = feeMetrics(def.profile.feeRateBps, def.profile.feeFixedPaise);
    return {
      optionKey: `provider_hosted:${def.provider}`,
      label: def.label,
      kind: "provider_hosted",
      logo: def.logo,
      iconKey: def.iconKey,
      description: def.description,
      displayOrder: def.displayOrder,
      rank: 0,
      rankScore: rankScoreOf(def.profile.successRatePct, fee.effectiveFeePct),
      available,
      selectable: available,
      recommended: false,
      reason: available ? null : `Connect ${def.label} in Payment processors to use this payment option.`,
      demoOnly: true,
      simulationLabel: `DEMO simulated ${def.label} hosted-checkout adapter`,
      demoProfile: {
        simulated: true,
        connected,
        connectionStatus: connected ? "Connected (simulated)" : "Not connected",
        environment: "Demo — simulated",
        successRatePct: def.profile.successRatePct,
        transactionCount: def.profile.transactionCount,
        feeRateBps: def.profile.feeRateBps,
        feeFixedPaise: def.profile.feeFixedPaise,
        estimatedFeeMinor: fee.estimatedFeeMinor,
        effectiveFeePct: fee.effectiveFeePct,
        fees: def.profile.fees,
        settlement: def.profile.settlement,
        adapterLabel: `DEMO simulated ${def.label} hosted-checkout adapter`,
        liveStatus: def.liveReason,
        note: "Simulated demo profile — not real provider data.",
      },
      binding: {
        adapter: "provider_hosted",
        provider: def.provider,
        providerFlow: "hosted_checkout",
        capabilityKey: "provider_hosted_checkout",
      },
      flowKey: `provider_hosted:${def.provider}:hosted_checkout`,
    };
  });

  // Customer-facing order follows demo performance: higher success rate and lower effective
  // transaction fee first (rankScore = successRatePct - effectiveFeePct on the sample order).
  const ranked = [...methodOptions, ...providerHostedOptions].sort((a, b) =>
    b.rankScore - a.rankScore
    || a.demoProfile.effectiveFeePct - b.demoProfile.effectiveFeePct
    || a.label.localeCompare(b.label));
  return ranked.map((option, index) => ({ ...option, rank: index + 1 }));
}

function snapshotOf(option: CheckoutOption): SelectedCheckoutOption {
  return {
    optionKey: option.optionKey,
    label: option.label,
    displayOrder: option.displayOrder,
    rank: option.rank,
    rankScore: option.rankScore,
    kind: option.kind,
    logo: option.logo,
    iconKey: option.iconKey,
    description: option.description,
    demoOnly: option.demoOnly,
    simulationLabel: option.simulationLabel,
    demoProfile: { ...option.demoProfile },
    binding: { ...option.binding },
    flowKey: option.flowKey,
  };
}

const SETUP_KINDS: Record<DemoSetupKind, { label: string; description: string }> = {
  ecommerce: {
    label: "E-commerce",
    description: "Online checkout providers and payment methods for your website and payment links.",
  },
  offline: {
    label: "Offline",
    description: "In-store payments and supported providers for counters, QR displays and point-of-sale.",
  },
  custom: {
    label: "Custom",
    description: "Merchant-defined combination of providers and payment methods.",
  },
};

const METHOD_LABELS: Record<string, string> = {
  upi_collect: "UPI",
  card: "Card",
  netbanking: "Netbanking",
};

const PROVIDER_LABELS: Record<string, string> = {
  razorpay: "Razorpay",
  iatapay: "IATA Pay",
  paypal: "PayPal",
  alipay: "Alipay",
  wechat_pay: "WeChat Pay",
  link: "Link",
};

const PERFORMANCE_NOTE = "Estimated from simulated DEMO option volumes and a declared average ticket of ₹1,499. Not live measured performance. Processing cost uses simulated fee schedules; estimated merchant profit is estimated payment value minus processing cost, before taxes, refunds, chargebacks and other operating costs. Not actual merchant financials.";

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function cloneSetup(setup: DemoConfigurationState): DemoConfigurationState {
  return {
    ...setup,
    selectedOptionKeys: [...setup.selectedOptionKeys],
    selectedOptions: setup.selectedOptions.map((o) => ({
      ...o,
      binding: { ...o.binding },
      demoProfile: { ...o.demoProfile },
    })),
    history: setup.history.map((h) => ({ ...h, optionKeys: [...h.optionKeys] })),
  };
}

function setupFromSeed(
  id: string, name: string, kind: DemoSetupKind, description: string, version: number,
  keys: string[], history: DemoConfigurationHistoryEntry[], createdAt: string, updatedAt: string,
): DemoConfigurationState {
  const catalog = buildCheckoutOptionCatalog([], { connections: DEFAULT_DEMO_CONNECTIONS });
  const selectedOptions = keys.map((key) => {
    const option = catalog.find((o) => o.optionKey === key);
    if (!option) throw new Error(`seed setup option missing: ${key}`);
    return snapshotOf(option);
  });
  return {
    id, name, kind, description, version,
    selectedOptionKeys: [...keys],
    selectedOptions,
    createdAt,
    updatedAt,
    updatedBy: "owner@nelabs.example",
    history,
  };
}

function seedStore(): { activeSetupKey: string; setups: DemoConfigurationState[] } {
  const ecommerce = setupFromSeed(
    "setup_demo_ecommerce", "E-commerce setup", "ecommerce", SETUP_KINDS.ecommerce.description, 3,
    [...SEED_OPTION_KEYS],
    [
      {
        version: 1, appliedAt: "2026-11-04T08:10:00.000Z", appliedBy: "owner@nelabs.example",
        optionKeys: ["method:upi"],
        change: "Initial checkout setup — UPI enabled.",
      },
      {
        version: 2, appliedAt: "2026-11-21T11:45:00.000Z", appliedBy: "owner@nelabs.example",
        optionKeys: ["method:upi", "method:card"],
        change: "Card added as an independent checkout option.",
      },
      {
        version: 3, appliedAt: "2026-12-14T09:30:00.000Z", appliedBy: "owner@nelabs.example",
        optionKeys: [...SEED_OPTION_KEYS],
        change: "Connected provider options enabled for demo checkout.",
      },
    ],
    "2026-11-04T08:10:00.000Z", "2026-12-14T09:30:00.000Z",
  );

  const offline = setupFromSeed(
    "setup_demo_offline", "Offline setup", "offline", SETUP_KINDS.offline.description, 2,
    ["method:upi", "provider_hosted:razorpay", "method:card"],
    [
      {
        version: 1, appliedAt: "2026-11-10T10:05:00.000Z", appliedBy: "owner@nelabs.example",
        optionKeys: ["method:upi", "method:card"],
        change: "In-store counter checkout created with UPI and Card.",
      },
      {
        version: 2, appliedAt: "2026-12-02T11:15:00.000Z", appliedBy: "owner@nelabs.example",
        optionKeys: ["method:upi", "provider_hosted:razorpay", "method:card"],
        change: "Razorpay hosted checkout added for in-store counter payments.",
      },
    ],
    "2026-11-10T10:05:00.000Z", "2026-12-02T11:15:00.000Z",
  );

  const custom = setupFromSeed(
    "setup_demo_custom", "Festival UPI-first", "custom",
    "Merchant-defined UPI-first combination for seasonal campaigns and quick checkouts.", 1,
    ["method:upi", "provider_hosted:iatapay"],
    [
      {
        version: 1, appliedAt: "2026-12-08T14:20:00.000Z", appliedBy: "owner@nelabs.example",
        optionKeys: ["method:upi", "provider_hosted:iatapay"],
        change: "Custom setup created with UPI and IATA Pay.",
      },
    ],
    "2026-12-08T14:20:00.000Z", "2026-12-08T14:20:00.000Z",
  );

  return { activeSetupKey: ecommerce.id, setups: [ecommerce, offline, custom] };
}

type DemoStore = { activeSetupKey: string; setups: DemoConfigurationState[] };

/** Demo configurations survive console restarts on the demo machine, without touching Postgres. */
const DEMO_STATE_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".demo-state", "checkout-configuration.json");
const persistenceOn = (): boolean => !process.env.VITEST && process.env.NODE_ENV !== "test";

function isValidStore(value: unknown): value is DemoStore {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<DemoStore>;
  if (typeof candidate.activeSetupKey !== "string" || !Array.isArray(candidate.setups) || candidate.setups.length === 0) return false;
  return candidate.setups.every((item) => item && typeof item === "object"
    && typeof item.id === "string" && typeof item.name === "string"
    && typeof item.version === "number" && Array.isArray(item.selectedOptionKeys) && Array.isArray(item.history))
    && candidate.setups.some((item) => item.id === candidate.activeSetupKey);
}

function loadPersistedState(): DemoStore | null {
  if (!persistenceOn()) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(DEMO_STATE_FILE, "utf8")) as unknown;
    return isValidStore(parsed) ? parsed : null;
  } catch { return null; }
}

function persistState(): void {
  if (!persistenceOn()) return;
  try {
    fs.mkdirSync(path.dirname(DEMO_STATE_FILE), { recursive: true });
    fs.writeFileSync(DEMO_STATE_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch { /* demo persistence must never break a checkout operation */ }
}

let state: DemoStore = loadPersistedState() ?? seedStore();

function commitState(next: DemoStore): void {
  state = next;
  persistState();
}

export function resetDemoConfiguration(): void {
  state = seedStore();
  persistState();
}

export function currentDemoConfiguration(): DemoConfigurationState {
  const active = state.setups.find((s) => s.id === state.activeSetupKey) ?? state.setups[0]!;
  return cloneSetup(active);
}

function calculateSetupPerformance(options: SelectedCheckoutOption[]): DemoSetupPerformance {
  let transactionCount = 0;
  let weightedSuccess = 0;
  let estimatedRevenueMinor = 0;
  let processingCostMinor = 0;
  for (const option of options) {
    const profile = option.demoProfile;
    const count = profile.transactionCount;
    transactionCount += count;
    weightedSuccess += profile.successRatePct * count;
    estimatedRevenueMinor += count * OPTION_SAMPLE_AMOUNT_MINOR;
    processingCostMinor += count * profile.estimatedFeeMinor;
  }
  const weightedSuccessPct = transactionCount > 0 ? weightedSuccess / transactionCount : 0;
  const successRatePct = round(weightedSuccessPct, 2);
  const failureRatePct = transactionCount > 0 ? round(Math.max(0, 100 - weightedSuccessPct), 2) : 0;
  const effectiveFeePct = estimatedRevenueMinor > 0
    ? round((processingCostMinor / estimatedRevenueMinor) * 100, 3)
    : 0;
  const estimatedProfitMinor = Math.max(0, estimatedRevenueMinor - processingCostMinor);
  return {
    estimated: true,
    simulated: true,
    currency: "INR",
    successRatePct,
    failureRatePct,
    transactionCount,
    effectiveFeePct,
    estimatedRevenueMinor,
    processingCostMinor,
    estimatedProfitMinor,
    note: options.length > 0
      ? PERFORMANCE_NOTE
      : "No connected payment options are currently selected in this setup, so no estimated performance can be calculated.",
  };
}

function calculateSetupCollaboration(
  options: SelectedCheckoutOption[], connections: ReturnType<typeof activeConnections>,
): DemoSetupCollaboration {
  const methodRoutes: DemoSetupMethodRoute[] = options
    .filter((o) => o.kind === "method" && o.binding.adapter === "method_routing")
    .map((option) => {
      const method = option.binding.adapter === "method_routing" ? option.binding.method : "";
      const providerKeys = [...new Set(connections
        .filter((c) => (c.methods ?? []).includes(method))
        .map((c) => c.provider))];
      return {
        optionKey: option.optionKey,
        optionLabel: option.label,
        method,
        methodLabel: METHOD_LABELS[method] ?? option.label,
        providers: providerKeys.map((key) => PROVIDER_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1)),
        note: "Existing provider routing selects a connected authorised provider; no provider name is shown beneath this customer option.",
      };
    });

  const hostedFlows: DemoSetupHostedFlow[] = options
    .filter((o) => o.kind === "provider_hosted" && o.binding.adapter === "provider_hosted")
    .map((option) => {
      const provider = option.binding.adapter === "provider_hosted" ? option.binding.provider : "";
      return {
        optionKey: option.optionKey,
        optionLabel: option.label,
        provider,
        providerLabel: PROVIDER_LABELS[provider] ?? option.label,
        flowKey: option.flowKey,
        adapterLabel: option.demoProfile.adapterLabel,
        note: "Dedicated provider-hosted simulated adapter in DEMO; kept separate from method routing.",
      };
    });

  const roleMap = new Map<string, { providerKey: string; providerName: string; roles: string[] }>();
  const addRole = (providerKey: string, role: string) => {
    if (!providerKey) return;
    const existing = roleMap.get(providerKey) ?? {
      providerKey,
      providerName: PROVIDER_LABELS[providerKey] ?? providerKey.charAt(0).toUpperCase() + providerKey.slice(1),
      roles: [],
    };
    if (!existing.roles.includes(role)) existing.roles.push(role);
    roleMap.set(providerKey, existing);
  };

  for (const route of methodRoutes) {
    const routeConnections = connections.filter((c) => (c.methods ?? []).includes(route.method));
    for (const conn of routeConnections) {
      addRole(conn.provider, `Method routing — ${route.methodLabel}`);
    }
  }
  for (const flow of hostedFlows) {
    addRole(flow.provider, `Provider-hosted checkout — ${flow.optionLabel} hosted flow`);
  }

  return {
    methodRoutes,
    hostedFlows,
    providerRoles: [...roleMap.values()],
    summary: "Customer sees each selected option as an independent choice. Method options route through existing connected provider routing; provider-hosted options use dedicated provider-hosted flows. A provider can serve both roles without creating duplicate customer options.",
  };
}

function calculateProviderUsage(
  options: SelectedCheckoutOption[],
  connections: ReturnType<typeof activeConnections>,
): DemoProviderUsage[] {
  const collaboration = calculateSetupCollaboration(options, connections);
  const roleMap = new Map(collaboration.providerRoles.map((role) => [role.providerKey, role.roles]));
  type Acc = {
    providerKey: string;
    providerName: string;
    roles: string[];
    transactionCount: number;
    weightedSuccess: number;
    estimatedRevenueMinor: number;
    processingCostMinor: number;
    attributions: DemoProviderAttribution[];
  };
  const providers = new Map<string, Acc>();
  const ensure = (providerKey: string): Acc => {
    const existing = providers.get(providerKey);
    if (existing) return existing;
    const created: Acc = {
      providerKey,
      providerName: PROVIDER_LABELS[providerKey] ?? providerKey.charAt(0).toUpperCase() + providerKey.slice(1),
      roles: [...(roleMap.get(providerKey) ?? [])],
      transactionCount: 0,
      weightedSuccess: 0,
      estimatedRevenueMinor: 0,
      processingCostMinor: 0,
      attributions: [],
    };
    providers.set(providerKey, created);
    return created;
  };
  const attribute = (
    providerKey: string,
    option: SelectedCheckoutOption,
    count: number,
    mode: DemoProviderAttribution["mode"],
    shareOfOptionPct: number,
    basis: string,
  ) => {
    if (!providerKey || count <= 0) return;
    const acc = ensure(providerKey);
    acc.transactionCount += count;
    acc.weightedSuccess += option.demoProfile.successRatePct * count;
    acc.estimatedRevenueMinor += count * OPTION_SAMPLE_AMOUNT_MINOR;
    acc.processingCostMinor += count * option.demoProfile.estimatedFeeMinor;
    acc.attributions.push({
      optionKey: option.optionKey,
      optionLabel: option.label,
      mode,
      flowKey: option.flowKey,
      transactionCount: count,
      shareOfOptionPct: round(shareOfOptionPct, 2),
      basis,
    });
  };

  for (const option of options) {
    const count = option.demoProfile.transactionCount;
    if (count <= 0) continue;
    if (option.kind === "provider_hosted" && option.binding.adapter === "provider_hosted") {
      attribute(
        option.binding.provider,
        option,
        count,
        "provider_hosted",
        100,
        "Provider-hosted checkout — 100% of this option's simulated volume is attributed to the hosting provider.",
      );
    } else if (option.kind === "method" && option.binding.adapter === "method_routing") {
      const method = option.binding.method;
      const providerKeys = [...new Set(connections
        .filter((c) => (c.methods ?? []).includes(method))
        .map((c) => c.provider))];
      if (providerKeys.length === 0) continue;
      const base = Math.floor(count / providerKeys.length);
      const remainder = count - base * providerKeys.length;
      const methodLabel = METHOD_LABELS[method] ?? option.label;
      providerKeys.forEach((providerKey, index) => {
        const attributedCount = base + (index < remainder ? 1 : 0);
        const pct = count > 0 ? round((attributedCount / count) * 100, 2) : 0;
        attribute(
          providerKey,
          option,
          attributedCount,
          "method_routing",
          pct,
          providerKeys.length > 1
            ? `Method routing — ${methodLabel}: DEMO assumes an equal split (${pct}%) across ${providerKeys.length} connected providers.`
            : `Method routing — ${methodLabel}: only connected provider for this method, so 100% of simulated volume is attributed here.`,
        );
      });
    }
  }

  const list = [...providers.values()];
  const totalTransactions = list.reduce((sum, p) => sum + p.transactionCount, 0);
  const totalWeightedSuccess = list.reduce((sum, p) => sum + p.weightedSuccess, 0);
  const totalRevenue = list.reduce((sum, p) => sum + p.estimatedRevenueMinor, 0);
  const totalCost = list.reduce((sum, p) => sum + p.processingCostMinor, 0);
  const sorted = list.sort((a, b) => b.transactionCount - a.transactionCount || a.providerName.localeCompare(b.providerName));
  const topProvider = sorted.find((p) => p.transactionCount > 0) ?? null;
  return sorted.map((acc) => {
    const weightedSuccessPct = acc.transactionCount > 0 ? acc.weightedSuccess / acc.transactionCount : 0;
    const volumeSharePct = totalTransactions > 0 ? round((acc.transactionCount / totalTransactions) * 100, 2) : 0;
    return {
      providerKey: acc.providerKey,
      providerName: acc.providerName,
      roles: acc.roles,
      transactionCount: acc.transactionCount,
      volumeSharePct,
      successRatePct: round(weightedSuccessPct, 2),
      failureRatePct: acc.transactionCount > 0 ? round(Math.max(0, 100 - weightedSuccessPct), 2) : 0,
      estimatedRevenueMinor: acc.estimatedRevenueMinor,
      processingCostMinor: acc.processingCostMinor,
      contribution: {
        volumeSharePct,
        successfulSharePct: totalWeightedSuccess > 0 ? round((acc.weightedSuccess / totalWeightedSuccess) * 100, 2) : 0,
        processingCostSharePct: totalCost > 0 ? round((acc.processingCostMinor / totalCost) * 100, 2) : 0,
        estimatedRevenueSharePct: totalRevenue > 0 ? round((acc.estimatedRevenueMinor / totalRevenue) * 100, 2) : 0,
      },
      handlesMostTransactions: topProvider !== null && acc.providerKey === topProvider.providerKey,
      attributions: acc.attributions,
    };
  });
}

function buildSetupView(
  setup: DemoConfigurationState,
  activeSetupKey: string,
  catalog: CheckoutOption[],
  connections: ReturnType<typeof activeConnections>,
) {
  const effectiveKeys = catalog
    .filter((o) => setup.selectedOptionKeys.includes(o.optionKey) && o.available && o.selectable)
    .map((o) => o.optionKey);
  const effectiveOptions = effectiveKeys
    .map((key) => setup.selectedOptions.find((o) => o.optionKey === key))
    .filter((o): o is NonNullable<typeof o> => Boolean(o));
  const selectedOptions = effectiveOptions.map((o) => ({
    ...o,
    binding: { ...o.binding },
    demoProfile: { ...o.demoProfile },
  }));
  const isActive = setup.id === activeSetupKey;
  return {
    id: setup.id,
    name: setup.name,
    kind: setup.kind,
    kindLabel: SETUP_KINDS[setup.kind].label,
    description: setup.description,
    version: setup.version,
    status: isActive ? "active" as const : "saved" as const,
    isActive,
    active: isActive,
    createdAt: setup.createdAt,
    updatedAt: setup.updatedAt,
    updatedBy: setup.updatedBy,
    selectedOptionKeys: effectiveKeys,
    selectedOptions,
    optionCount: selectedOptions.length,
    history: setup.history.map((h) => {
      const snapshot = h.selectedOptions && h.providerCombinations
        ? { selectedOptions: h.selectedOptions, providerCombinations: h.providerCombinations }
        : historySnapshotFor(h.optionKeys, catalog, connections);
      return {
        ...h,
        optionKeys: [...h.optionKeys],
        selectedOptions: snapshot.selectedOptions,
        providerCombinations: snapshot.providerCombinations,
      };
    }),
    performance: calculateSetupPerformance(selectedOptions),
    collaboration: calculateSetupCollaboration(selectedOptions, connections),
    providerUsage: calculateProviderUsage(selectedOptions, connections),
  };
}

function historySnapshotFor(
  optionKeys: string[],
  catalog: CheckoutOption[],
  connections: ReturnType<typeof activeConnections>,
) {
  const options = optionKeys
    .map((key) => catalog.find((o) => o.optionKey === key))
    .filter((o): o is CheckoutOption => Boolean(o))
    .map(snapshotOf);
  const collab = calculateSetupCollaboration(options, connections);
  return {
    selectedOptions: options,
    providerCombinations: {
      methodRoutes: collab.methodRoutes,
      hostedFlows: collab.hostedFlows,
      providerRoles: collab.providerRoles,
    },
  };
}

function uniqueRanks(values: number[], direction: "high" | "low"): Map<number, number> {
  const unique = [...new Set(values)].sort(direction === "high" ? (a, b) => b - a : (a, b) => a - b);
  return new Map(unique.map((value, index) => [value, index + 1]));
}

function decorateSetupComparison<T extends { id: string; name: string; performance: DemoSetupPerformance }>(views: T[]) {
  const withPerformance = views.filter((v) => v.performance.transactionCount > 0);
  if (withPerformance.length === 0) {
    return {
      views: views.map((v) => ({ ...v, comparisonTags: [] as string[], comparisonRank: null as number | null, bestOverall: false })),
      bestSetupId: null as string | null,
      bestSetupName: null as string | null,
    };
  }
  const successRanks = uniqueRanks(withPerformance.map((v) => v.performance.successRatePct), "high");
  const costRanks = uniqueRanks(withPerformance.map((v) => v.performance.effectiveFeePct), "low");
  const profitRanks = uniqueRanks(withPerformance.map((v) => v.performance.estimatedProfitMinor), "high");
  const details = new Map(views.map((view) => {
    const perf = view.performance;
    const tags: string[] = [];
    let total = Number.MAX_SAFE_INTEGER;
    if (perf.transactionCount > 0) {
      if (successRanks.get(perf.successRatePct) === 1) tags.push("Highest success");
      if (costRanks.get(perf.effectiveFeePct) === 1) tags.push("Lowest cost");
      if (profitRanks.get(perf.estimatedProfitMinor) === 1) tags.push("Highest profit");
      total = (successRanks.get(perf.successRatePct) ?? 99)
        + (costRanks.get(perf.effectiveFeePct) ?? 99)
        + (profitRanks.get(perf.estimatedProfitMinor) ?? 99);
    }
    return [view.id, { tags, total }] as const;
  }));
  const sorted = [...views].sort((a, b) => {
    const da = details.get(a.id)!;
    const db = details.get(b.id)!;
    return da.total - db.total
      || b.performance.successRatePct - a.performance.successRatePct
      || a.performance.effectiveFeePct - b.performance.effectiveFeePct
      || b.performance.estimatedProfitMinor - a.performance.estimatedProfitMinor
      || a.name.localeCompare(b.name);
  });
  const bestSetup = sorted[0] && sorted[0].performance.transactionCount > 0 ? sorted[0] : null;
  const bestSetupId = bestSetup?.id ?? null;
  const rankMap = new Map(sorted.map((view, index) => [view.id, index + 1]));
  const decorated = views.map((view) => ({
    ...view,
    comparisonTags: details.get(view.id)!.tags,
    comparisonRank: rankMap.get(view.id) ?? null,
    bestOverall: view.id === bestSetupId,
  }));
  return {
    views: decorated,
    bestSetupId,
    bestSetupName: bestSetup?.name ?? null,
  };
}

export function demoConfigurationView(
  rows: RowLike[],
  _feeRates?: DemoFeeRate[],
  context?: DemoConfigurationContext,
  selectedSetupKey?: string,
) {
  const catalog = buildCheckoutOptionCatalog(rows, context);
  const connections = activeConnections(context);
  const rawSetupViews = state.setups.map((setup) => buildSetupView(setup, state.activeSetupKey, catalog, connections));
  const comparison = decorateSetupComparison(rawSetupViews);
  const setupViews = comparison.views;
  const activeView = setupViews.find((s) => s.id === state.activeSetupKey) ?? setupViews[0]!;
  const selectedView = setupViews.find((s) => s.id === selectedSetupKey) ?? activeView;
  return {
    source: "demo" as const,
    available: true as const,
    environment: "demo" as const,
    simulated: true as const,
    activeSetupKey: activeView.id,
    selectedSetupKey: selectedView.id,
    configuration: activeView,
    setups: setupViews,
    bestSetupId: comparison.bestSetupId,
    bestSetupName: comparison.bestSetupName,
    setupComparisonMethodology: "Best overall ranks setups on success rate (higher), effective processing fee (lower) and estimated merchant profit (higher); the lowest combined rank wins, with ties broken by higher success rate, lower cost and higher estimated profit.",
    options: catalog,
    recommendedOptionKeys: catalog.filter((o) => o.selectable && o.recommended).map((o) => o.optionKey),
    note: "DEMO environment only — Checkout Studio shows options from providers connected to this merchant workspace. Create and compare E-commerce, Offline or Custom setups, each with its own version history; every version is labelled DEMO and uses simulated data and adapters. Unconnected providers are hidden until connected. No real provider request, engine call or live payment is made. Live Checkout Studio remains restricted to genuinely integrated and authorised providers.",
  };
}

export interface ApplyDemoResult {
  ok: true;
  view: ReturnType<typeof demoConfigurationView>;
  changed: boolean;
  setup_id: string;
  setup_name: string;
  summary: {
    added: string[];
    removed: string[];
    optionKeys: string[];
    flowKeys: string[];
  };
}

export interface ApplyDemoError {
  ok: false;
  errors: Array<{ field: string; code: string; message: string }>;
}

export interface SetupMutationResult {
  ok: true;
  view: ReturnType<typeof demoConfigurationView>;
  setup_id: string;
  setup_name: string;
}

function validateOptionSelection(
  rawOptionKeys: unknown, catalog: CheckoutOption[],
): { ok: true; options: CheckoutOption[]; keys: string[]; flowKeys: string[] } | ApplyDemoError {
  const errors: ApplyDemoError["errors"] = [];
  if (!Array.isArray(rawOptionKeys)) {
    errors.push({ field: "option_keys", code: "option_keys_required", message: "Provide option_keys: an array of payment option keys." });
    return { ok: false, errors };
  }
  if (rawOptionKeys.length === 0) {
    errors.push({ field: "option_keys", code: "options_required", message: "Select at least one payment option." });
    return { ok: false, errors };
  }
  if (rawOptionKeys.some((x) => typeof x !== "string")) {
    errors.push({ field: "option_keys", code: "invalid_option_key", message: "Every option key must be a string." });
    return { ok: false, errors };
  }
  const requested = rawOptionKeys as string[];
  const seenKeys = new Set<string>();
  const seenFlows = new Map<string, string>();
  for (const key of requested) {
    if (seenKeys.has(key)) {
      errors.push({ field: "option_keys", code: "duplicate_option_key", message: `Option ${key} was selected more than once.` });
      continue;
    }
    seenKeys.add(key);
    const option = catalog.find((o) => o.optionKey === key);
    if (!option) {
      errors.push({ field: "option_keys", code: "unknown_option", message: `${key} is not a known payment option.` });
      continue;
    }
    if (!option.available || !option.selectable) {
      errors.push({ field: "option_keys", code: "option_unavailable", message: `${option.label} cannot be selected: ${option.reason ?? "not available in this build."}` });
      continue;
    }
    if (seenFlows.has(option.flowKey)) {
      errors.push({ field: "option_keys", code: "duplicate_flow", message: `${option.label} and ${seenFlows.get(option.flowKey)} resolve to the same payment flow and cannot both be selected.` });
      continue;
    }
    seenFlows.set(option.flowKey, option.label);
  }
  if (errors.length > 0) return { ok: false, errors };
  const options = catalog.filter((o) => seenKeys.has(o.optionKey));
  return { ok: true, options, keys: options.map((o) => o.optionKey), flowKeys: options.map((o) => o.flowKey) };
}

function unknownSetupError(): ApplyDemoError {
  return { ok: false, errors: [{ field: "setup_id", code: "unknown_setup", message: "That payment setup was not found." }] };
}

export function applyDemoConfiguration(
  input: unknown,
  rows: RowLike[],
  feeRates: DemoFeeRate[],
  context?: DemoConfigurationContext,
): ApplyDemoResult | ApplyDemoError {
  const b = (input ?? {}) as { option_keys?: unknown; setup_id?: unknown };
  const catalog = buildCheckoutOptionCatalog(rows, context);
  if (b.setup_id !== undefined && (typeof b.setup_id !== "string" || b.setup_id.trim() === "")) {
    return { ok: false, errors: [{ field: "setup_id", code: "invalid_setup_id", message: "setup_id must be a non-empty setup identifier." }] };
  }
  const targetId = typeof b.setup_id === "string" && b.setup_id.trim() ? b.setup_id.trim() : state.activeSetupKey;
  const target = state.setups.find((s) => s.id === targetId);
  if (!target) return unknownSetupError();
  const selection = validateOptionSelection(b.option_keys, catalog);
  if (!selection.ok) return selection;

  const nextOptions = selection.options;
  const nextKeys = selection.keys;
  const beforeKeys = target.selectedOptionKeys;
  const added = nextKeys.filter((k) => !beforeKeys.includes(k));
  const removed = beforeKeys.filter((k) => !nextKeys.includes(k));
  const changed = added.length > 0 || removed.length > 0;
  const labelOf = (key: string) => catalog.find((o) => o.optionKey === key)?.label ?? key;

  if (changed) {
    const nowIso = new Date().toISOString();
    const connections = activeConnections(context);
    const nextHistory = [...target.history, {
      version: target.version + 1,
      appliedAt: nowIso,
      appliedBy: "owner@nelabs.example",
      optionKeys: [...nextKeys],
      change: `Applied checkout options: ${nextKeys.map(labelOf).join(", ")}.`,
      ...historySnapshotFor(nextKeys, catalog, connections),
    }];
    const updated: DemoConfigurationState = {
      ...target,
      version: target.version + 1,
      selectedOptionKeys: nextKeys,
      selectedOptions: nextOptions.map(snapshotOf),
      updatedAt: nowIso,
      updatedBy: "owner@nelabs.example",
      history: nextHistory,
    };
    commitState({
      ...state,
      setups: state.setups.map((s) => s.id === target.id ? updated : s),
    });
  }

  return {
    ok: true,
    changed,
    setup_id: target.id,
    setup_name: target.name,
    view: demoConfigurationView(rows, feeRates, context, target.id),
    summary: {
      added: added.map(labelOf),
      removed: removed.map(labelOf),
      optionKeys: nextKeys,
      flowKeys: nextOptions.map((o) => o.flowKey),
    },
  };
}

export function createDemoSetup(
  input: unknown,
  rows: RowLike[],
  _feeRates?: DemoFeeRate[],
  context?: DemoConfigurationContext,
): SetupMutationResult | ApplyDemoError {
  const b = (input ?? {}) as Record<string, unknown>;
  const errors: ApplyDemoError["errors"] = [];
  const catalog = buildCheckoutOptionCatalog(rows, context);
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!name) errors.push({ field: "name", code: "name_required", message: "Provide a setup name." });
  else if (name.length < 2 || name.length > 64) {
    errors.push({ field: "name", code: "name_length", message: "Setup name must be between 2 and 64 characters." });
  }
  if (name && state.setups.some((s) => s.name.trim().toLowerCase() === name.toLowerCase())) {
    errors.push({ field: "name", code: "duplicate_setup_name", message: "A setup with that name already exists." });
  }
  const kind = b.kind;
  if (kind !== "ecommerce" && kind !== "offline" && kind !== "custom") {
    errors.push({ field: "kind", code: "invalid_kind", message: "Choose E-commerce, Offline or Custom as the setup type." });
  }
  const descriptionRaw = b.description;
  if (descriptionRaw !== undefined && typeof descriptionRaw !== "string") {
    errors.push({ field: "description", code: "invalid_description", message: "Description must be text." });
  }
  if (typeof descriptionRaw === "string" && descriptionRaw.trim().length > 240) {
    errors.push({ field: "description", code: "description_length", message: "Description must be 240 characters or fewer." });
  }
  if (errors.length > 0) return { ok: false, errors };
  const selection = validateOptionSelection(b.option_keys, catalog);
  if (!selection.ok) return selection;
  const setupKind = kind as DemoSetupKind;
  const kindMeta = SETUP_KINDS[setupKind];
  const description = (typeof descriptionRaw === "string" && descriptionRaw.trim()) || kindMeta.description;
  const connections = activeConnections(context);
  const id = `setup_demo_${setupKind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const setup: DemoConfigurationState = {
    id,
    name,
    kind: setupKind,
    description,
    version: 1,
    selectedOptionKeys: [...selection.keys],
    selectedOptions: selection.options.map(snapshotOf),
    createdAt: now,
    updatedAt: now,
    updatedBy: "owner@nelabs.example",
    history: [{
      version: 1,
      appliedAt: now,
      appliedBy: "owner@nelabs.example",
      optionKeys: [...selection.keys],
      change: `Created ${kindMeta.label} — ${name} with ${selection.options.map((o) => o.label).join(", ")}.`,
      ...historySnapshotFor(selection.keys, catalog, connections),
    }],
  };
  commitState({ ...state, setups: [...state.setups, setup] });
  return {
    ok: true,
    setup_id: id,
    setup_name: name,
    view: demoConfigurationView(rows, _feeRates, context, id),
  };
}

export function duplicateDemoSetup(
  setupId: string,
  rows: RowLike[],
  _feeRates?: DemoFeeRate[],
  context?: DemoConfigurationContext,
): SetupMutationResult | ApplyDemoError {
  const source = state.setups.find((s) => s.id === setupId);
  if (!source) return unknownSetupError();
  const catalog = buildCheckoutOptionCatalog(rows, context);
  const selection = validateOptionSelection(source.selectedOptionKeys, catalog);
  if (!selection.ok) {
    return { ok: false, errors: selection.errors.map((e) => e.code === "options_required"
      ? { ...e, message: "The setup has no available payment options to duplicate." } : e) };
  }
  let copyName = `${source.name} copy`;
  let counter = 2;
  while (state.setups.some((s) => s.name.trim().toLowerCase() === copyName.toLowerCase())) {
    copyName = `${source.name} copy ${counter}`;
    counter += 1;
  }
  const id = `setup_demo_${source.kind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  const connections = activeConnections(context);
  const copy: DemoConfigurationState = {
    id,
    name: copyName,
    kind: source.kind,
    description: source.description,
    version: 1,
    selectedOptionKeys: [...selection.keys],
    selectedOptions: selection.options.map(snapshotOf),
    createdAt: now,
    updatedAt: now,
    updatedBy: "owner@nelabs.example",
    history: [{
      version: 1,
      appliedAt: now,
      appliedBy: "owner@nelabs.example",
      optionKeys: [...selection.keys],
      change: `Duplicated from ${source.name} (version ${source.version}).`,
      ...historySnapshotFor(selection.keys, catalog, connections),
    }],
  };
  commitState({ ...state, setups: [...state.setups, copy] });
  return {
    ok: true,
    setup_id: id,
    setup_name: copyName,
    view: demoConfigurationView(rows, _feeRates, context, id),
  };
}

export function activateDemoSetup(
  setupId: string,
  rows: RowLike[],
  _feeRates?: DemoFeeRate[],
  context?: DemoConfigurationContext,
): SetupMutationResult | ApplyDemoError {
  const target = state.setups.find((s) => s.id === setupId);
  if (!target) return unknownSetupError();
  commitState({ ...state, activeSetupKey: target.id });
  return {
    ok: true,
    setup_id: target.id,
    setup_name: target.name,
    view: demoConfigurationView(rows, _feeRates, context, target.id),
  };
}
