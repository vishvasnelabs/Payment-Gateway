/**
 * Provider Intelligence — read-only calculations layered over the existing connected provider
 * directory and provider-detail payloads. This module adds summary, card metrics, method-level
 * recommendations, provider performance detail, capabilities, fees and governance without
 * mutating connections, checkout configuration or the routing engine.
 */
import {
  feeLabel, methodLabel, moneyLabel,
  type DirectoryCard, type DirectoryInfo, type DirectoryPayload, type LedgerRowLike,
  type ProfileLike, type ProviderDetailPayload,
} from "./provider_directory.js";

export type CapabilityState = "supported" | "not_supported" | "not_verified" | "not_configured";
export type SampleStatus = "sufficient" | "thin" | "none";
export const MIN_DECIDED_SAMPLE = 30;

export interface ProviderSetupRole {
  setupId: string;
  setupName: string;
  kindLabel: string;
  isActive: boolean;
  roles: string[];
}

export interface ProviderFeeInput {
  rateBps: number;
  fixedPaise: number;
  declaredBy?: string | null;
  declaredAt?: string | null;
  source?: string;
}

export interface ProviderFlowState { flow: string; state: string; }

export interface ProviderIntelInput {
  info: DirectoryInfo;
  providerKey: string;
  name: string;
  source: "demo" | "live";
  connection: { methods?: string[]; connectorAccountId?: string; connectorLabel?: string; connectedAt?: string; evidenceRef?: string; status?: string; } | null;
  profile: ProfileLike | null;
  rows: LedgerRowLike[] | null;
  fee: ProviderFeeInput | null;
  feeUnavailable?: boolean;
  ledgerUnavailable?: boolean;
  flows: ProviderFlowState[];
  setupRoles: ProviderSetupRole[];
  setupsAvailable: boolean;
  permissions?: ProviderDetailPayload["permissions"] | null;
}

export interface ProviderCapability {
  id: string; label: string; state: CapabilityState; note: string; source: string;
}

export interface ProviderMethodPerformance {
  id: string; label: string; state: CapabilityState;
  transactionCount: number; decided: number; succeeded: number; failed: number;
  successRatePct: number | null; sampleStatus: SampleStatus;
  processedAmountMinor: number; succeededAmountMinor: number;
  estimatedCostMinor: number | null; note: string;
}

export interface ProviderTrendPoint {
  date: string; transactions: number; succeeded: number; failed: number;
  processedAmountMinor: number; successRatePct: number | null;
}

export interface ProviderPerformanceSummary {
  windowDays: number; transactionCount: number; decided: number; succeeded: number; failed: number;
  successRatePct: number | null; sampleStatus: SampleStatus;
  processedAmountMinor: number; succeededAmountMinor: number;
  estimatedCostMinor: number | null; costPer100CollectedPaise: number | null;
  lastTransactionAt: string | null;
}

export interface ProviderSetupPerformance extends ProviderSetupRole {
  transactionCount: number | null; successRatePct: number | null; estimatedCostMinor: number | null; note: string;
}

export interface ProviderFeesDetail {
  status: "configured" | "not_configured" | "unavailable";
  rateBps: number | null; fixedPaise: number | null;
  ratePctLabel: string | null; fixedLabel: string; feeLabel: string;
  source: string; declaredBy: string; declaredAt: string;
  methodRates: Array<{ method: string; label: string; state: "not_configured" | "configured"; note: string }>;
  taxes: { state: CapabilityState; label: string; note: string };
  estimatedCostMinor: number | null; costPer100CollectedPaise: number | null;
  margin: ProviderDetailPayload["fees"]["margin"];
  settlement: { state: "verified" | "not_verified"; label: string; value: string; note: string };
  refundFee: { state: CapabilityState; label: string; note: string };
  chargebackFee: { state: CapabilityState; label: string; note: string };
  calculator: { configured: boolean; rateBps: number | null; fixedPaise: number | null; note: string };
}

export interface ProviderRecommendationDetail {
  bestFor: Array<{ method: string; methodLabel: string; reason: string; rank: number; costPer100CollectedPaise: number | null; successRatePct: number | null; decided: number; soleEligible: boolean; }>;
  considerOthers: Array<{ method: string; methodLabel: string; reason: string }>;
  notSupported: Array<{ method: string; methodLabel: string; reason: string }>;
  rationale: string;
  evidenceNote: string;
}

export interface ProviderCapabilitiesDetail {
  items: ProviderCapability[];
  note: string;
}

export interface ProviderGovernanceDetail {
  credentials: { state: CapabilityState; label: string; note: string; items: Array<{ id: string; label: string; hint: string; state: "configured" | "not_configured" }> };
  integration: { connector: string; api: string; webhooks: string; capabilities: string[] };
  permissions: ProviderDetailPayload["permissions"];
  environment: { label: string; connectionStatus: string; connectedAt: string; verifiedAt: string; expiresOn: string; evidenceRef: string; connectorAccountId: string; connectorLabel: string; note: string };
  limitations: string[];
}

export interface ProviderIntelDetail {
  windowDays: number; windowLabel: string;
  providerRole: string;
  performance: ProviderPerformanceSummary;
  trend: ProviderTrendPoint[];
  byMethod: ProviderMethodPerformance[];
  bySetup: ProviderSetupPerformance[];
  setupAttributionRecorded: boolean;
  capabilities: ProviderCapabilitiesDetail;
  fees: ProviderFeesDetail;
  governance: ProviderGovernanceDetail;
  recommendation: ProviderRecommendationDetail;
  activeSetups: ProviderSetupRole[];
  setupsAvailable: boolean;
  definitions: { successRate: string; processingCost: string; sampleThreshold: number };
}

export interface ProviderSummaryCard extends DirectoryCard {
  usageStatus: "used_for_transactions" | "active_in_setup" | "connected_no_traffic" | "connected_not_in_setup";
  usageLabel: string;
  activeInCheckout: boolean;
  activeSetupNames: string[];
  setupNames: string[];
  transactionCount: number;
  decidedCount: number;
  succeededCount: number;
  failedCount: number;
  processedAmountMinor: number;
  successRatePct: number | null;
  sampleStatus: SampleStatus;
  estimatedCostMinor: number | null;
  feeConfigured: boolean;
  feeLabelText: string;
  methods: Array<{ id: string; label: string; state: CapabilityState }>;
  priority: Array<{ method: string; methodLabel: string; rank: number | null; state: "recommended" | "not_ranked" | "not_supported" }>;
  priorityLabel: string;
  recommendationSummary: string;
}

export interface MethodProviderComparison {
  providerKey: string; providerName: string;
  state: CapabilityState; eligible: boolean;
  transactionCount: number; decided: number; succeeded: number; failed: number;
  successRatePct: number | null; sampleStatus: SampleStatus;
  estimatedCostMinor: number | null; costPer100CollectedPaise: number | null;
  netYieldPaisePer100: number | null;
  feeConfigured: boolean; rank: number | null; note: string;
}

export interface MethodRecommendation {
  method: string; methodLabel: string;
  providers: MethodProviderComparison[];
  recommendedOrder: string[]; recommendedOrderNames: string[];
  rationale: string; insufficientEvidence: boolean; hasSingleEligible: boolean;
}

export interface ProviderIntelligenceDirectoryPayload extends DirectoryPayload {
  cards: ProviderSummaryCard[];
  windowDays: number;
  windowLabel: string;
  context: { windowDays: number; windowLabel: string };
  summary: {
    connectedPaymentProviders: number;
    collectionServices: number;
    usedForTransactions: number;
    activeInCheckout: number;
    methodsCovered: string[];
    estimatedProcessingCostMinor: number | null;
    costedProviderCount: number;
    unconfiguredFeeProviders: number;
  };
  recommendations: MethodRecommendation[];
  definitions: { successRate: string; transactionCount: string; processingCost: string; sampleThreshold: number; recommendation: string };
}

export interface ProviderIntelligenceDetailPayload extends ProviderDetailPayload {
  intel: ProviderIntelDetail;
  related: { recommendation: ProviderRecommendationDetail; activeSetups: ProviderSetupRole[] };
}

const PAY_METHODS = [
  { id: "upi_collect", label: "UPI Collect" },
  { id: "upi_intent", label: "UPI Intent" },
  { id: "upi_qr", label: "UPI QR" },
  { id: "card", label: "Cards" },
  { id: "netbanking", label: "Netbanking" },
] as const;

export const RECOMMENDATION_METHODS = [
  { id: "upi_collect", label: "UPI collect" },
  { id: "card", label: "Cards" },
  { id: "netbanking", label: "Netbanking" },
] as const;

function round1(v: number) { return Math.round(v * 10) / 10; }
function round2(v: number) { return Math.round(v * 100) / 100; }

function sampleStatus(decided: number): SampleStatus {
  if (decided === 0) return "none";
  return decided >= MIN_DECIDED_SAMPLE ? "sufficient" : "thin";
}

function rowDate(row: LedgerRowLike): string | null {
  if (!row.createdAt) return null;
  return Number.isNaN(Date.parse(row.createdAt)) ? null : row.createdAt;
}

function rowsInWindow(rows: LedgerRowLike[] | null, providerKey: string, days: number, nowIso: string): LedgerRowLike[] {
  if (!rows) return [];
  const now = Date.parse(nowIso);
  const from = now - days * 86_400_000;
  return rows.filter((r) => {
    if (r.provider !== providerKey) return false;
    const t = rowDate(r);
    return t === null ? true : (Date.parse(t) >= from && Date.parse(t) <= now + 86_400_000);
  });
}

function feeCost(rows: LedgerRowLike[], fee: ProviderFeeInput | null): { estimatedCostMinor: number | null; succeededAmountMinor: number; costPer100CollectedPaise: number | null } {
  const succeeded = rows.filter((r) => r.status === "SUCCEEDED");
  const succeededAmountMinor = succeeded.reduce((n, r) => n + Math.max(0, Number(r.amount ?? 0)), 0);
  if (!fee || fee.rateBps === null || !Number.isFinite(fee.rateBps)) {
    return { estimatedCostMinor: null, succeededAmountMinor, costPer100CollectedPaise: null };
  }
  if (succeededAmountMinor <= 0) {
    return { estimatedCostMinor: null, succeededAmountMinor, costPer100CollectedPaise: null };
  }
  const estimatedCostMinor = succeeded.reduce((sum, r) => {
    const amount = Math.max(0, Number(r.amount ?? 0));
    return sum + Math.round((amount * fee.rateBps) / 10_000) + fee.fixedPaise;
  }, 0);
  return {
    estimatedCostMinor,
    succeededAmountMinor,
    costPer100CollectedPaise: Math.round((estimatedCostMinor / succeededAmountMinor) * 10_000),
  };
}

function buildPerformance(input: ProviderIntelInput, days: number, nowIso: string): { summary: ProviderPerformanceSummary; trend: ProviderTrendPoint[]; rows: LedgerRowLike[] } {
  const rows = input.rows ? rowsInWindow(input.rows, input.providerKey, days, nowIso) : [];
  const succeededRows = rows.filter((r) => r.status === "SUCCEEDED");
  const failedRows = rows.filter((r) => r.status === "FAILED");
  const decided = succeededRows.length + failedRows.length;
  const status = sampleStatus(decided);
  const successRatePct = decided > 0 ? round1((succeededRows.length / decided) * 100) : null;
  const processedAmountMinor = rows.reduce((n, r) => n + Math.max(0, Number(r.amount ?? 0)), 0);
  const costs = feeCost(rows, input.fee);
  const dates = rows.map(rowDate).filter((v): v is string => Boolean(v)).sort();
  const invalidDates = rows.map(rowDate).filter((v) => !v);
  const lastTransactionAt = dates.length > 0 ? dates[dates.length - 1]! : (rows.length > 0 && invalidDates.length > 0 ? null : null);

  const dayMap = new Map<string, { transactions: number; succeeded: number; failed: number; amount: number }>();
  for (const r of rows) {
    const t = rowDate(r);
    const day = t ? t.slice(0, 10) : "Undated";
    const cell = dayMap.get(day) ?? { transactions: 0, succeeded: 0, failed: 0, amount: 0 };
    cell.transactions += 1;
    if (r.status === "SUCCEEDED") cell.succeeded += 1;
    if (r.status === "FAILED") cell.failed += 1;
    cell.amount += Math.max(0, Number(r.amount ?? 0));
    dayMap.set(day, cell);
  }
  const now = new Date(nowIso);
  const trend: ProviderTrendPoint[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now.getTime() - i * 86_400_000);
    const date = d.toISOString().slice(0, 10);
    const cell = dayMap.get(date) ?? { transactions: 0, succeeded: 0, failed: 0, amount: 0 };
    const dec = cell.succeeded + cell.failed;
    trend.push({
      date, transactions: cell.transactions, succeeded: cell.succeeded, failed: cell.failed,
      processedAmountMinor: cell.amount,
      successRatePct: dec > 0 ? round1((cell.succeeded / dec) * 100) : null,
    });
  }
  if (dayMap.has("Undated")) {
    const cell = dayMap.get("Undated")!;
    const dec = cell.succeeded + cell.failed;
    trend.push({ date: "Undated", transactions: cell.transactions, succeeded: cell.succeeded, failed: cell.failed,
      processedAmountMinor: cell.amount, successRatePct: dec > 0 ? round1((cell.succeeded / dec) * 100) : null });
  }

  return {
    summary: {
      windowDays: days, transactionCount: rows.length, decided, succeeded: succeededRows.length, failed: failedRows.length,
      successRatePct, sampleStatus: status,
      processedAmountMinor, succeededAmountMinor: costs.succeededAmountMinor,
      estimatedCostMinor: costs.estimatedCostMinor, costPer100CollectedPaise: costs.costPer100CollectedPaise,
      lastTransactionAt,
    },
    trend,
    rows,
  };
}

function flowStateFor(flows: ProviderFlowState[], names: string[]): { state: CapabilityState | null; note: string } {
  for (const name of names) {
    const found = flows.find((f) => f.flow.toLowerCase() === name.toLowerCase());
    if (!found) continue;
    const s = found.state.toLowerCase();
    if (s === "usable" || s === "available" || s === "enabled" || s === "supported") {
      return { state: "supported", note: `Capability metadata marks ${name} usable.` };
    }
    if (s === "unavailable" || s === "disabled" || s === "not_supported") {
      return { state: "not_supported", note: `Capability metadata marks ${name} unavailable.` };
    }
    if (s === "blocked") {
      return { state: "not_configured", note: `Capability metadata marks ${name} blocked — provider authorisation or configuration is required.` };
    }
    return { state: "not_verified", note: `Capability metadata reports ${name} as "${found.state}".` };
  }
  return { state: null, note: "" };
}

function declaredMethodIds(input: ProviderIntelInput): string[] {
  const methods = new Set<string>();
  for (const m of input.connection?.methods ?? []) methods.add(m);
  for (const m of input.profile?.methods ?? []) methods.add(m.id);
  return [...methods];
}

function profileHasHostedCheckout(input: ProviderIntelInput): boolean {
  return Boolean(input.profile?.integration?.some((v) => /hosted checkout/i.test(v)));
}

function capabilityRows(input: ProviderIntelInput): ProviderCapability[] {
  const declared = declaredMethodIds(input);
  const hasDeclared = declared.length > 0;
  const hasProfile = Boolean(input.profile);
  const flowKnown = input.flows.length > 0;
  const cap = (id: string, label: string, state: CapabilityState, note: string, source: string): ProviderCapability => ({ id, label, state, note, source });

  const upiMethod = (flowId: string, names: string[], methodId: string): ProviderCapability => {
    const fromFlow = flowKnown ? flowStateFor(input.flows, names) : { state: null as CapabilityState | null, note: "" };
    if (fromFlow.state) return cap(methodId, names[0]!.toUpperCase().includes("UPI") ? names[0]!.replace(/^./, (c) => c.toUpperCase()) : names[0]!, fromFlow.state, fromFlow.note, "Connection capability flows");
    if (declared.includes(methodId)) return cap(methodId, names[0]!.replace(/^./, (c) => c.toUpperCase()), "supported", "Listed in the connected provider's usable methods.", "Connected methods");
    if (flowKnown || hasProfile) return cap(methodId, names[0]!.replace(/^./, (c) => c.toUpperCase()), "not_supported", "Not listed as a supported method in the available provider metadata.", "Provider profile / connection metadata");
    return cap(methodId, names[0]!.replace(/^./, (c) => c.toUpperCase()), "not_verified", "No verified capability metadata is recorded.", "Not verified");
  };

  const method = (id: string, label: string): ProviderCapability => {
    if (declared.includes(id)) return cap(id, label, "supported", "Listed in the connected provider's usable methods.", input.source === "demo" ? "Demo connection metadata" : "Live connection metadata");
    if (hasDeclared || hasProfile) return cap(id, label, "not_supported", "Not supported according to the available provider metadata.", input.source === "demo" ? "Demo profile / connection metadata" : "Connection metadata");
    return cap(id, label, "not_verified", "No verified capability metadata is recorded.", "Not verified");
  };

  const hosted = profileHasHostedCheckout(input)
    ? cap("hosted_checkout", "Hosted checkout", "supported", "Hosted checkout is listed in provider integration capabilities.", "Provider integration metadata")
    : hasProfile ? cap("hosted_checkout", "Hosted checkout", "not_supported", "Hosted checkout is not listed in provider integration capabilities.", "Provider integration metadata")
      : cap("hosted_checkout", "Hosted checkout", "not_verified", "No verified hosted-checkout metadata is recorded.", "Not verified");

  const refundsText = input.profile?.refunds ?? "";
  const refunds: ProviderCapability = !refundsText
    ? cap("refunds", "Refunds", "not_verified", "Refund capability is not recorded or verified for this provider.", "Not verified")
    : /not verified|not supported|unavailable/i.test(refundsText)
      ? cap("refunds", "Refunds", "not_verified", refundsText, "Provider profile note")
      : /support/i.test(refundsText)
        ? cap("refunds", "Refunds", "supported", refundsText, "Provider profile note")
        : cap("refunds", "Refunds", "not_verified", refundsText, "Provider profile note");

  const chargebacksText = input.profile?.chargebacks ?? "";
  const chargebacks: ProviderCapability = !chargebacksText
    ? cap("chargebacks", "Chargebacks", "not_verified", "Chargeback policy is not recorded or verified for this provider.", "Not verified")
    : /not verified|provider policy is not verified/i.test(chargebacksText)
      ? cap("chargebacks", "Chargebacks", "not_verified", chargebacksText, "Provider profile note")
      : /handled|supported/i.test(chargebacksText)
        ? cap("chargebacks", "Chargebacks", "supported", chargebacksText, "Provider profile note")
        : cap("chargebacks", "Chargebacks", "not_verified", chargebacksText, "Provider profile note");

  const api = input.profile
    ? input.profile.integration.some((v) => /direct api/i.test(v))
      ? cap("api", "API access", "supported", input.profile.apiSupport || "Direct API is listed in provider integration metadata.", "Provider integration metadata")
      : cap("api", "API access", "not_supported", input.profile.apiSupport || "Direct API is not listed in provider integration metadata.", "Provider integration metadata")
    : input.connection
      ? cap("api", "API access", "not_verified", "Connected through the engine connector; provider-specific API support is not verified.", "Connection status")
      : cap("api", "API access", "not_verified", "No verified API capability metadata is recorded.", "Not verified");

  const webhooks = input.profile
    ? input.profile.integration.some((v) => /webhook/i.test(v))
      ? cap("webhooks", "Webhooks", "supported", input.profile.webhookSupport || "Webhooks are listed in provider integration metadata.", "Provider integration metadata")
      : cap("webhooks", "Webhooks", "not_supported", input.profile.webhookSupport || "Webhooks are not listed in provider integration metadata.", "Provider integration metadata")
    : cap("webhooks", "Webhooks", "not_verified", "Engine webhooks may be available, but provider-specific webhook support is not verified.", "Not verified");

  const upiLabels: Record<string, string> = { upi_collect: "UPI Collect", upi_intent: "UPI Intent", upi_qr: "UPI QR" };
  return [
    upiMethod("collect", ["collect"], "upi_collect"),
    upiMethod("intent", ["intent"], "upi_intent"),
    upiMethod("qr", ["qr"], "upi_qr"),
    method("card", "Cards"),
    method("netbanking", "Netbanking"),
    hosted,
    refunds,
    chargebacks,
    api,
    webhooks,
  ].map((item) => item.id.startsWith("upi_") ? { ...item, label: upiLabels[item.id] ?? item.label } : item);
}

function methodCapabilitySummary(input: ProviderIntelInput): Array<{ id: string; label: string; state: CapabilityState }> {
  const caps = capabilityRows(input);
  const find = (id: string) => caps.find((c) => c.id === id)?.state ?? "not_verified";
  return PAY_METHODS.map((m) => ({ id: m.id, label: m.label, state: find(m.id) }));
}

function buildByMethod(input: ProviderIntelInput, rows: LedgerRowLike[], days: number, nowIso: string): ProviderMethodPerformance[] {
  const caps = capabilityRows(input);
  const observed = new Set(rows.map((r) => String(r.method ?? "")));
  const declared = declaredMethodIds(input);
  const methodIds = [...new Set([...declared, ...observed])].filter(Boolean);
  const order = ["upi_collect", "upi_intent", "upi_qr", "card", "netbanking"];
  const sortedIds = methodIds.sort((a, b) => {
    const ai = order.indexOf(a); const bi = order.indexOf(b);
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a.localeCompare(b);
  });
  return sortedIds.map((id) => {
    const mrows = rows.filter((r) => String(r.method ?? "") === id);
    const succeeded = mrows.filter((r) => r.status === "SUCCEEDED").length;
    const failed = mrows.filter((r) => r.status === "FAILED").length;
    const decided = succeeded + failed;
    const st = sampleStatus(decided);
    const capState = caps.find((c) => c.id === id)?.state ?? "not_verified";
    const costs = feeCost(mrows, input.fee);
    return {
      id, label: methodLabel(id), state: capState,
      transactionCount: mrows.length, decided, succeeded, failed,
      successRatePct: decided > 0 ? round1((succeeded / decided) * 100) : null,
      sampleStatus: st,
      processedAmountMinor: mrows.reduce((n, r) => n + Math.max(0, Number(r.amount ?? 0)), 0),
      succeededAmountMinor: costs.succeededAmountMinor,
      estimatedCostMinor: costs.estimatedCostMinor,
      note: capState === "not_supported" && mrows.length > 0
        ? `Observed in the demo ledger, but the provider capability metadata does not list ${methodLabel(id)}.`
        : decided === 0
          ? (mrows.length > 0 ? `${mrows.length} transaction${mrows.length === 1 ? "" : "s"} without a decided outcome in this window.` : "No transactions in this window.")
          : st === "thin" ? "Insight only — thin sample; needs 30 decided payments for a reliable rate." : `${succeeded} succeeded and ${failed} failed of ${mrows.length} transactions.`,
    };
  });
}

function buildCapabilitiesDetail(input: ProviderIntelInput): ProviderCapabilitiesDetail {
  return {
    items: capabilityRows(input),
    note: input.source === "demo"
      ? "Demo capability metadata. Supported means confirmed by the demo profile or connection flows; Not Supported means the available metadata does not list it; Not Verified means no evidence is recorded."
      : "Capabilities are shown only where verified by the connection, provider metadata or permission records. Unsupported or unverified capabilities are never assumed.",
  };
}

function buildGovernance(input: ProviderIntelInput, base: ProviderDetailPayload): ProviderGovernanceDetail {
  const connected = base.header.connectionStatusLabel === "Connected";
  const items = base.requirements.credentials.map((c) => ({
    id: c.id, label: c.label, hint: c.hint,
    state: connected ? "configured" as const : "not_configured" as const,
  }));
  return {
    credentials: {
      state: items.length === 0 ? "not_verified" : connected ? "supported" : "not_configured",
      label: items.length === 0 ? "No credential fields recorded" : connected ? "Configured" : "Not Configured",
      note: "Credential values and secrets are never displayed. Status reflects the active connection; it does not verify the secret value.",
      items,
    },
    integration: {
      connector: connected ? "Connected through engine connector" : "Not verified",
      api: base.integration.apiSupport,
      webhooks: base.integration.webhookSupport,
      capabilities: base.integration.capabilities,
    },
    permissions: base.permissions,
    environment: {
      label: base.header.environmentLabel,
      connectionStatus: base.header.connectionStatusLabel,
      connectedAt: base.connection.find((r) => r.label === "Connected at")?.value ?? "Not recorded",
      verifiedAt: base.connection.find((r) => r.label === "Verified at")?.value ?? "Not recorded",
      expiresOn: base.permissions.items.find((i) => i.expiresOn)?.expiresOn ?? "Not recorded",
      evidenceRef: base.connection.find((r) => r.label === "Evidence reference")?.value ?? "Not recorded",
      connectorAccountId: base.connection.find((r) => r.label === "Connector account ID")?.value ?? "Not recorded",
      connectorLabel: base.connection.find((r) => r.label === "Connector label")?.value ?? "Not recorded",
      note: input.source === "demo"
        ? "Demo connection metadata. No live credentials or secret values are exposed."
        : "Live connection metadata. Unrecorded verification fields are shown as Not recorded.",
    },
    limitations: base.limitations,
  };
}

function buildFees(input: ProviderIntelInput, perf: ProviderPerformanceSummary, base: ProviderDetailPayload, caps: ProviderCapability[]): ProviderFeesDetail {
  const fee = input.fee;
  const configured = Boolean(fee && fee.rateBps !== null && Number.isFinite(fee.rateBps));
  const supported = caps.filter((c) => c.state === "supported" && PAY_METHODS.some((m) => m.id === c.id));
  const rateBps = configured ? fee!.rateBps : null;
  const fixedPaise = configured ? fee!.fixedPaise : null;
  const rateLabel = rateBps !== null ? `${rateBps / 100}%` : "Not Configured";
  const fixedLabel = fixedPaise === null ? "Not Configured" : fixedPaise > 0 ? `${moneyLabel(fixedPaise)} per transaction` : "₹0.00";
  const feeLabelText = configured ? feeLabel(rateBps!, fixedPaise!) : "Fee not configured";
  const settlementValue = base.settlement.value || "Not recorded";
  return {
    status: configured ? "configured" : input.feeUnavailable ? "unavailable" : "not_configured",
    rateBps, fixedPaise, ratePctLabel: rateBps !== null ? `${(rateBps / 100).toFixed(2)}%` : null, fixedLabel,
    feeLabel: feeLabelText,
    source: fee?.source ?? (input.source === "demo" ? "Demo declared fee schedule" : "Merchant-declared fee schedule"),
    declaredBy: fee?.declaredBy ?? (configured ? (input.source === "demo" ? "Demo declared fee schedule" : "Merchant declaration") : "Not recorded"),
    declaredAt: fee?.declaredAt ?? "Not recorded",
    methodRates: supported.map((c) => ({
      method: c.id, label: c.label, state: "not_configured" as const,
      note: "No method-specific fee override is recorded; the provider-level declared schedule applies.",
    })),
    taxes: {
      state: "not_configured", label: "Not Configured",
      note: "Tax treatment (including GST) is not recorded for this provider; the fee calculator shows a pre-tax estimate and excludes taxes.",
    },
    estimatedCostMinor: perf.estimatedCostMinor, costPer100CollectedPaise: perf.costPer100CollectedPaise,
    margin: base.fees.margin,
    settlement: {
      state: /not verified|not recorded/i.test(settlementValue) ? "not_verified" : "verified",
      label: "Settlement schedule", value: settlementValue,
      note: input.source === "demo" ? "Demo profile note — verify the actual settlement schedule with the provider before relying on it." : "Declared or configured settlement information; confirm with the provider agreement.",
    },
    refundFee: { state: "not_configured", label: "Not Configured", note: "No refund fee schedule is recorded for this provider." },
    chargebackFee: { state: "not_configured", label: "Not Configured", note: "No chargeback fee schedule is recorded for this provider." },
    calculator: {
      configured: Boolean(configured), rateBps, fixedPaise,
      note: configured
        ? "Calculates the declared percentage plus fixed fee only. Taxes and other provider charges are excluded; this is an estimate, not an invoice."
        : "A fee calculator needs a declared provider fee schedule. No rate is configured, so no estimate is shown.",
    },
  };
}

function buildMethodMetrics(input: ProviderIntelInput, method: string, days: number, nowIso: string) {
  const rows = input.rows ? rowsInWindow(input.rows, input.providerKey, days, nowIso) : [];
  const mrows = rows.filter((r) => String(r.method ?? "") === method);
  const succeeded = mrows.filter((r) => r.status === "SUCCEEDED").length;
  const failed = mrows.filter((r) => r.status === "FAILED").length;
  const decided = succeeded + failed;
  const st = sampleStatus(decided);
  const costs = feeCost(mrows, input.fee);
  return {
    transactionCount: mrows.length, decided, succeeded, failed,
    successRatePct: decided > 0 ? round1((succeeded / decided) * 100) : null,
    sampleStatus: st, estimatedCostMinor: costs.estimatedCostMinor,
    costPer100CollectedPaise: costs.costPer100CollectedPaise,
  };
}

function formatPer100(paise: number | null): string {
  return paise === null ? "unavailable" : `₹${(paise / 100).toFixed(2)}`;
}

export function buildRecommendations(inputs: ProviderIntelInput[], days: number, nowIso: string): MethodRecommendation[] {
  return RECOMMENDATION_METHODS.map((method) => {
    const comparisons: MethodProviderComparison[] = inputs.map((input) => {
      const caps = capabilityRows(input);
      const capability = caps.find((c) => c.id === method.id);
      const state = capability?.state ?? "not_verified";
      const eligible = state === "supported" && Boolean(input.connection);
      const metrics = buildMethodMetrics(input, method.id, days, nowIso);
      const feeConfigured = Boolean(input.fee && input.fee.rateBps !== null && Number.isFinite(input.fee.rateBps));
      const netYieldPaisePer100 = metrics.successRatePct !== null && metrics.costPer100CollectedPaise !== null
        ? Math.round((metrics.successRatePct / 100) * (10_000 - metrics.costPer100CollectedPaise))
        : null;
      const rankable = eligible && feeConfigured && metrics.sampleStatus === "sufficient"
        && metrics.successRatePct !== null && metrics.costPer100CollectedPaise !== null && netYieldPaisePer100 !== null;
      return {
        providerKey: input.providerKey, providerName: input.name, state, eligible,
        transactionCount: metrics.transactionCount, decided: metrics.decided, succeeded: metrics.succeeded, failed: metrics.failed,
        successRatePct: metrics.successRatePct, sampleStatus: metrics.sampleStatus,
        estimatedCostMinor: metrics.estimatedCostMinor, costPer100CollectedPaise: metrics.costPer100CollectedPaise,
        netYieldPaisePer100, feeConfigured, rank: null,
        note: !eligible
          ? state === "supported" ? "No active connection is available." : capability?.note ?? "Method not supported by available provider metadata."
          : !feeConfigured ? "No declared fee schedule — cost comparison is not available."
            : metrics.sampleStatus !== "sufficient" ? `Not ranked — ${metrics.decided} decided payment${metrics.decided === 1 ? "" : "s"}; ${MIN_DECIDED_SAMPLE} needed.`
              : "Ranked by projected net collection per ₹100 attempted, using observed success and declared cost.",
      };
    });
    const rankable = comparisons
      .filter((c) => c.eligible && c.feeConfigured && c.sampleStatus === "sufficient" && c.costPer100CollectedPaise !== null && c.netYieldPaisePer100 !== null)
      .sort((a, b) => (b.netYieldPaisePer100! - a.netYieldPaisePer100!)
        || (a.costPer100CollectedPaise! - b.costPer100CollectedPaise!)
        || ((b.successRatePct ?? 0) - (a.successRatePct ?? 0))
        || (b.decided - a.decided)
        || a.providerName.localeCompare(b.providerName));
    rankable.forEach((c, index) => { c.rank = index + 1; });
    const recommendedOrder = rankable.map((c) => c.providerKey);
    const recommendedOrderNames = rankable.map((c) => c.providerName);
    const eligibleCount = comparisons.filter((c) => c.eligible).length;
    const hasSingleEligible = eligibleCount === 1 && rankable.length === 1;
    let rationale: string;
    if (eligibleCount === 0) {
      rationale = `No connected provider supports ${method.label} in this workspace.`;
    } else if (rankable.length === 0) {
      rationale = `Not enough evidence to recommend a provider for ${method.label}. Add a declared fee schedule and at least ${MIN_DECIDED_SAMPLE} decided payments before ranking.`;
    } else if (hasSingleEligible) {
      rationale = `${rankable[0]!.providerName} is the only connected provider supporting ${method.label} in this workspace; no performance comparison is available.`;
    } else {
      const top = rankable[0]!;
      const runnerUp = rankable[1];
      rationale = runnerUp
        ? `${top.providerName} is recommended for ${method.label}: projected net collection of ${formatPer100(top.netYieldPaisePer100)} per ₹100 attempted versus ${formatPer100(runnerUp.netYieldPaisePer100)} for ${runnerUp.providerName}, using ${top.successRatePct?.toFixed(1)}% success and ${formatPer100(top.costPer100CollectedPaise)} declared cost per ₹100 collected.`
        : `${top.providerName} is recommended for ${method.label} based on observed success and the declared fee schedule.`;
    }
    return {
      method: method.id, methodLabel: method.label, providers: comparisons,
      recommendedOrder, recommendedOrderNames, rationale,
      insufficientEvidence: eligibleCount > 0 && rankable.length === 0,
      hasSingleEligible,
    };
  });
}

function usageStatusFor(input: ProviderIntelInput, perf: ProviderSummaryCardMetrics, setupRoles: ProviderSetupRole[]): { status: ProviderSummaryCard["usageStatus"]; label: string; activeInCheckout: boolean; activeSetupNames: string[] } {
  const activeSetups = setupRoles.filter((s) => s.isActive).map((s) => s.setupName);
  const activeInCheckout = activeSetups.length > 0;
  if (perf.transactionCount > 0 || perf.decidedCount > 0) {
    return { status: "used_for_transactions", label: "Used for transactions", activeInCheckout, activeSetupNames: activeSetups };
  }
  if (activeInCheckout) return { status: "active_in_setup", label: "Active in checkout setup", activeInCheckout, activeSetupNames: activeSetups };
  return { status: "connected_not_in_setup", label: "Connected · not in active checkout", activeInCheckout, activeSetupNames: activeSetups };
}

interface ProviderSummaryCardMetrics {
  transactionCount: number; decidedCount: number; succeededCount: number; failedCount: number;
  processedAmountMinor: number; successRatePct: number | null; sampleStatus: SampleStatus;
  estimatedCostMinor: number | null;
}

export function enrichDirectoryPayload(
  base: DirectoryPayload,
  inputs: ProviderIntelInput[],
  opts: { windowDays: number; nowIso: string },
): ProviderIntelligenceDirectoryPayload {
  const { windowDays, nowIso } = opts;
  const inputByKey = new Map(inputs.map((i) => [i.providerKey, i]));
  const recommendations = buildRecommendations(inputs, windowDays, nowIso);
  const recByProviderMethod = new Map<string, Map<string, { rank: number | null; state: "recommended" | "not_ranked" | "not_supported" }>>();
  for (const rec of recommendations) {
    for (const p of rec.providers) {
      const map = recByProviderMethod.get(p.providerKey) ?? new Map();
      map.set(rec.method, { rank: p.rank, state: !p.eligible ? "not_supported" : p.rank !== null ? "recommended" : "not_ranked" });
      recByProviderMethod.set(p.providerKey, map);
    }
  }

  const enrichedCards: ProviderSummaryCard[] = base.cards.map((card) => {
    if (card.category !== "payment_provider") {
      return {
        ...card,
        usageStatus: "active_in_setup", usageLabel: "Collection service", activeInCheckout: false, activeSetupNames: [], setupNames: [],
        transactionCount: 0, decidedCount: 0, succeededCount: 0, failedCount: 0, processedAmountMinor: 0,
        successRatePct: null, sampleStatus: "none", estimatedCostMinor: null, feeConfigured: false, feeLabelText: "Not applicable",
        methods: [], priority: [], priorityLabel: "Not ranked as a payment provider", recommendationSummary: "Collection service — not part of payment provider routing recommendations.",
      };
    }
    const input = inputByKey.get(card.key);
    if (!input) {
      return {
        ...card,
        usageStatus: "connected_no_traffic", usageLabel: "Connected · usage data unavailable", activeInCheckout: false, activeSetupNames: [], setupNames: [],
        transactionCount: 0, decidedCount: 0, succeededCount: 0, failedCount: 0, processedAmountMinor: 0,
        successRatePct: null, sampleStatus: "none", estimatedCostMinor: null, feeConfigured: false, feeLabelText: "Fee not configured",
        methods: [], priority: [], priorityLabel: "No priority recommendation", recommendationSummary: "Usage and recommendation data could not be loaded for this provider.",
      };
    }
    const perf = buildPerformance(input, windowDays, nowIso).summary;
    const metrics: ProviderSummaryCardMetrics = {
      transactionCount: perf.transactionCount, decidedCount: perf.decided, succeededCount: perf.succeeded, failedCount: perf.failed,
      processedAmountMinor: perf.processedAmountMinor, successRatePct: perf.successRatePct, sampleStatus: perf.sampleStatus,
      estimatedCostMinor: perf.estimatedCostMinor,
    };
    const usage = usageStatusFor(input, metrics, input.setupRoles);
    const caps = capabilityRows(input);
    const methodSummaries = PAY_METHODS.map((m) => ({ id: m.id, label: m.label, state: caps.find((c) => c.id === m.id)?.state ?? "not_verified" }));
    const priorityMethods = (["upi_collect", "card", "netbanking"] as const).map((id) => {
      const r = recByProviderMethod.get(input.providerKey)?.get(id);
      return {
        method: id, methodLabel: methodLabel(id),
        rank: r?.rank ?? null,
        state: r?.state ?? "not_supported",
      };
    });
    const recommended = priorityMethods.filter((p) => p.state === "recommended");
    const priorityLabel = recommended.length === 0
      ? (priorityMethods.every((p) => p.state === "not_supported") ? "Not eligible for method recommendations" : "Not ranked — evidence or fee needed")
      : recommended.map((p) => `${p.methodLabel} #${p.rank}`).join(" · ");
    const supported = methodSummaries.filter((m) => m.state === "supported");
    return {
      ...card,
      usageStatus: usage.status, usageLabel: usage.label, activeInCheckout: usage.activeInCheckout,
      activeSetupNames: usage.activeSetupNames, setupNames: input.setupRoles.map((s) => s.setupName),
      transactionCount: metrics.transactionCount, decidedCount: metrics.decidedCount,
      succeededCount: metrics.succeededCount, failedCount: metrics.failedCount,
      processedAmountMinor: metrics.processedAmountMinor,
      successRatePct: metrics.successRatePct, sampleStatus: metrics.sampleStatus,
      estimatedCostMinor: metrics.estimatedCostMinor,
      feeConfigured: Boolean(input.fee && input.fee.rateBps !== null && Number.isFinite(input.fee.rateBps)),
      feeLabelText: input.fee && input.fee.rateBps !== null ? feeLabel(input.fee.rateBps, input.fee.fixedPaise) : "Fee not configured",
      methods: methodSummaries,
      priority: priorityMethods,
      priorityLabel,
      recommendationSummary: supported.length > 0
        ? `Supports ${supported.map((m) => m.label).join(", ")}.`
        : "No supported payment method is verified.",
    };
  });

  const providerCards = enrichedCards.filter((c) => c.category === "payment_provider");
  const paymentInputs = inputs.filter((i) => providerCards.some((c) => c.key === i.providerKey));
  const methodsCovered = new Set<string>();
  for (const input of paymentInputs) {
    for (const m of methodCapabilitySummary(input)) if (m.state === "supported" && RECOMMENDATION_METHODS.some((x) => x.id === m.id)) methodsCovered.add(m.label);
  }
  const costs = providerCards.map((c) => c.estimatedCostMinor).filter((v): v is number => v !== null);
  const cardByKey = new Map(providerCards.map((c) => [c.key, c]));
  return {
    ...base,
    windowDays,
    windowLabel: `Last ${windowDays} days`,
    cards: enrichedCards,
    context: { windowDays, windowLabel: `Last ${windowDays} days` },
    summary: {
      connectedPaymentProviders: providerCards.length,
      collectionServices: enrichedCards.filter((c) => c.category === "collection_service").length,
      usedForTransactions: paymentInputs.filter((i) => {
        const perf = buildPerformance(i, windowDays, nowIso).summary;
        return perf.transactionCount > 0 || perf.decided > 0;
      }).length,
      activeInCheckout: paymentInputs.filter((i) => i.setupRoles.some((s) => s.isActive)).length,
      methodsCovered: [...methodsCovered],
      estimatedProcessingCostMinor: costs.length > 0 ? costs.reduce((a, b) => a + b, 0) : null,
      costedProviderCount: costs.length,
      unconfiguredFeeProviders: providerCards.filter((c) => !c.feeConfigured).length,
    },
    recommendations,
    definitions: {
      successRate: "Succeeded payments divided by succeeded + failed payments. Pending and other non-final statuses are excluded.",
      transactionCount: "All payment attempts for the provider in the selected window, including payments that later failed.",
      processingCost: "Estimated processing cost = declared fee rate applied to successful payments. Estimate only — not an invoice; taxes and other charges are excluded.",
      sampleThreshold: MIN_DECIDED_SAMPLE,
      recommendation: "Per method: connected and supported eligibility, a declared fee and at least 30 decided payments are required. Ranked by projected net collection per ₹100 attempted = success rate × (₹100 − estimated cost per ₹100 collected); read-only advisory.",
    },
  };
}

export function enrichProviderDetail(
  base: ProviderDetailPayload,
  input: ProviderIntelInput,
  allInputs: ProviderIntelInput[],
  opts: { windowDays: number; nowIso: string },
): ProviderIntelligenceDetailPayload {
  const { windowDays, nowIso } = opts;
  const { summary, trend, rows } = buildPerformance(input, windowDays, nowIso);
  const caps = capabilityRows(input);
  const capabilities = buildCapabilitiesDetail(input);
  const fees = buildFees(input, summary, base, caps);
  const byMethod = buildByMethod(input, rows, windowDays, nowIso);
  const activeSetups = input.setupRoles.filter((s) => s.isActive);
  const bySetup: ProviderSetupPerformance[] = input.setupRoles.map((s) => {
    if (!input.setupsAvailable || input.source !== "live") {
      return {
        ...s, transactionCount: null, successRatePct: null, estimatedCostMinor: null,
        note: "Transaction attribution by checkout setup is not recorded in the ledger yet.",
      };
    }
    const setupRows = (input.rows ?? []).filter((r) => r.checkoutSetupId === s.setupId);
    if (setupRows.length === 0) {
      return {
        ...s, transactionCount: 0, successRatePct: null, estimatedCostMinor: null,
        note: "No live payments attributed to this setup yet. Historical payments created before setup attribution are not counted.",
      };
    }
    const perf = buildPerformance({ ...input, rows: setupRows }, windowDays, nowIso).summary;
    return {
      ...s,
      transactionCount: perf.transactionCount,
      successRatePct: perf.successRatePct,
      estimatedCostMinor: perf.estimatedCostMinor,
      note: "Live payments attributed to this setup for this provider in the selected window. Historical payments created before setup attribution are not counted.",
    };
  });
  const allRecs = buildRecommendations(allInputs, windowDays, nowIso);
  const bestFor: ProviderRecommendationDetail["bestFor"] = [];
  const considerOthers: ProviderRecommendationDetail["considerOthers"] = [];
  const notSupported: ProviderRecommendationDetail["notSupported"] = [];
  for (const rec of allRecs) {
    const me = rec.providers.find((p) => p.providerKey === input.providerKey);
    if (!me) continue;
    if (!me.eligible) {
      notSupported.push({ method: rec.method, methodLabel: rec.methodLabel, reason: me.note });
    } else if (me.rank === 1) {
      const sole = rec.hasSingleEligible;
      bestFor.push({
        method: rec.method, methodLabel: rec.methodLabel, reason: sole
          ? `${input.name} is the only connected provider supporting ${rec.methodLabel}; no performance comparison is available.`
          : `Recommended #1 for ${rec.methodLabel}: projected net collection of ₹${((me.netYieldPaisePer100 ?? 0) / 100).toFixed(2)} per ₹100 attempted, using ${me.successRatePct?.toFixed(1)}% success and ${formatPer100(me.costPer100CollectedPaise)} declared cost per ₹100 collected over ${me.decided.toLocaleString("en-IN")} decided payments.`,
        rank: me.rank, costPer100CollectedPaise: me.costPer100CollectedPaise, successRatePct: me.successRatePct, decided: me.decided, soleEligible: sole,
      });
    } else if (me.rank !== null && me.rank > 1) {
      considerOthers.push({ method: rec.method, methodLabel: rec.methodLabel, reason: `Ranked #${me.rank} for ${rec.methodLabel}. ${rec.recommendedOrderNames[0] ? `${rec.recommendedOrderNames[0]} is currently recommended first.` : ""}` });
    } else {
      considerOthers.push({ method: rec.method, methodLabel: rec.methodLabel, reason: me.note });
    }
  }
  const rationale = bestFor.length > 0
    ? `${input.name} is best suited for ${bestFor.map((b) => b.methodLabel).join(", ")} based on the current demo performance evidence and declared fees.`
    : `No payment method currently has enough evidence to recommend ${input.name} first.`;
  const providerRole = input.info.id === "upi_collections"
    ? "Collection service"
    : input.profile?.integration?.some((v) => /hosted checkout/i.test(v))
      ? "Method routing and provider-hosted checkout"
      : input.connection ? "Method routing" : "Not verified";
  const recommendation: ProviderRecommendationDetail = {
    bestFor, considerOthers, notSupported, rationale,
    evidenceNote: input.source === "demo"
      ? "Based on simulated DEMO ledger payments, demo fee declarations and demo capability metadata. Not actual provider performance."
      : "Based on recorded ledger outcomes and declared fees. Pending payments are excluded; insufficient samples are not ranked.",
  };
  const governance = buildGovernance(input, base);
  const intel: ProviderIntelDetail = {
    windowDays, windowLabel: `Last ${windowDays} days`,
    providerRole,
    performance: summary, trend, byMethod, bySetup,
    setupAttributionRecorded: input.source === "live" && input.setupsAvailable,
    capabilities, fees, governance, recommendation,
    activeSetups,
    setupsAvailable: input.setupsAvailable,
    definitions: {
      successRate: "Succeeded payments divided by succeeded + failed payments. Pending and other non-final statuses are excluded.",
      processingCost: "Estimated from the declared fee schedule applied to successful payments in this window. Estimate only — not an invoice.",
      sampleThreshold: MIN_DECIDED_SAMPLE,
    },
  };
  return { ...base, intel, related: { recommendation, activeSetups } };
}
