/**
 * Connected Provider Directory — read-only aggregation for the Configuration page.
 *
 * Two responsibilities:
 *   1. Directory cards for genuinely connected + supported payment providers and UPI collections.
 *   2. A dedicated provider detail payload built from real connections, fees, permissions,
 *      ledger outcomes, setup requirements and capability notes.
 *
 * Nothing here mutates configuration, connects providers or invents provider metadata. When a
 * field is not available from configuration/metadata/ledger it is returned as an explicit
 * "Not available" / "Not verified" / "Not recorded" value.
 */

export type DirectorySource = "demo" | "live";
export type DirectoryEnvironment = "test" | "live" | "mixed" | "not_recorded";
export type DirectoryCategory = "payment_provider" | "collection_service";
export type LogoTone = "blue" | "purple" | "green" | "slate";

export interface DirectoryInfo {
  id: string;
  name: string;
  logo: string | null;
  logoTone: LogoTone;
  region: string | null;
  note: string | null;
  limitations: string[];
  requirements: Array<{ id: string; label: string; hint: string }>;
  dashboard: { label: string; url: string } | null;
}

export interface DirectoryCard {
  key: string;
  name: string;
  logo: string | null;
  logoTone: LogoTone;
  category: DirectoryCategory;
  categoryLabel: string;
  connectionStatus: "connected";
  connectionLabel: "Connected";
  environment: DirectoryEnvironment;
  environmentLabel: string;
  description: string;
  detailPath: string;
  activeUpiAccounts?: number;
}

export interface DirectoryPayload {
  source: DirectorySource;
  generatedAt: string;
  cards: DirectoryCard[];
  demoEnvironment: boolean;
  warning?: string;
  note: string;
}

export interface DemoConnectionLike {
  provider: string;
  methods?: string[];
  status?: string;
  category?: string;
  disabled?: boolean;
  connectorAccountId?: string;
  connectorLabel?: string;
  connectedAt?: string;
  evidenceRef?: string;
}

export interface UpiVpaLike {
  id: string;
  vpa: string;
  label?: string;
  holderName?: string;
  holder_name?: string;
  evidenceKind?: string;
  evidence_kind?: string;
  evidenceRef?: string;
  evidence_ref?: string;
  status?: string;
  verifier?: string;
  createdAt?: string;
  created_at?: string;
  revokedAt?: string | null;
  revoked_at?: string | null;
  accepting?: boolean;
  isDefault?: boolean;
  is_default?: boolean;
  dailyLimitMinor?: number | null;
  daily_limit_minor?: number | null;
  usedTodayMinor?: number;
  used_today_minor?: number;
}

export interface LedgerRowLike {
  provider?: string;
  status?: string;
  method?: string;
  createdAt?: string;
  amount?: number;
  /** Active live Checkout Studio setup attributed at payment creation. */
  checkoutSetupId?: string;
}

export interface FeeRateLike {
  provider: string;
  rateBps: number;
  fixedPaise: number;
  declaredBy?: string | null;
  declaredAt?: string | null;
}

export interface ProfileLike {
  name: string;
  countries: string[];
  currencies: string[];
  methods: Array<{ id: string; label: string; sample: number; sufficient: boolean; successRate: number | null; note: string }>;
  fee: {
    rateBps: number; fixedPaise: number; label: string; sampleAmountMinor: number;
    estimatedFeeMinor: number; estimatedNetMinor: number; sampleAmountLabel: string;
  } | null;
  performance: { sample: number; successRate: number | null; sufficient: boolean; note: string; windowDays: number };
  settlement: string;
  refunds: string;
  chargebacks: string;
  integration: string[];
  apiSupport: string;
  webhookSupport: string;
  requirements: Array<{ field: string; label: string; hint: string }>;
}

export interface PermissionRowLike {
  id?: string;
  provider?: string;
  method?: string;
  flow?: string;
  action?: string;
  status?: string;
  evidenceKind?: string;
  evidenceRef?: string;
  effectiveFrom?: string;
  expiresOn?: string;
  mode?: string;
}

export interface LiveConnectionLike {
  id?: string;
  provider?: string;
  accountRef?: string;
  env?: string;
  keyFingerprint?: string;
  evidenceRef?: string;
  verifierId?: string | null;
  methods?: string[];
  flows?: string[];
  verifiedAt?: string;
  expiresOn?: string;
  state?: string;
  revokedAt?: string | null;
  createdAt?: string;
  usable?: boolean;
}

export interface LiveProviderAccountLike {
  provider: string;
  status?: string;
  connectorAccountId?: string | null;
  connectorLabel?: string | null;
  disabled?: boolean;
  credentialVersion?: number | null;
  createdAt?: string | null;
  methods?: string[];
}

export interface PermissionItem {
  id: string;
  method: string;
  flow: string;
  action: string;
  status: string;
  evidenceKind: string | null;
  evidenceRef: string | null;
  effectiveFrom: string | null;
  expiresOn: string | null;
  mode: string | null;
}

export interface UpiAccountItem {
  id: string;
  vpa: string;
  label: string;
  holderName: string;
  statusLabel: string;
  acceptingLabel: string;
  defaultLabel: string;
  evidenceLabel: string;
  evidenceRef: string;
  verifier: string;
  createdAtLabel: string;
  revokedAtLabel: string;
  limitLabel: string;
  usedTodayLabel: string;
}

export interface ProviderDetailPayload {
  source: DirectorySource;
  providerKey: string;
  header: {
    key: string;
    name: string;
    logo: string | null;
    logoTone: LogoTone;
    category: DirectoryCategory;
    categoryLabel: string;
    description: string;
    connectionStatusLabel: string;
    environment: DirectoryEnvironment;
    environmentLabel: string;
  };
  basic: {
    region: string;
    note: string;
    sourceNote: string;
  };
  connection: Array<{ label: string; value: string }>;
  coverage: { countries: string; currencies: string; note: string };
  methods: Array<{ id: string; label: string; statusNote: string }>;
  performance: {
    status: "measured" | "insufficient" | "no_history" | "not_measured" | "unavailable";
    label: string;
    successRate: string;
    sample: string;
    window: string;
    note: string;
  };
  fees: {
    status: "configured" | "not_configured" | "unavailable";
    label: string;
    declaredBy: string;
    declaredAt: string;
    sourceNote: string;
    margin: {
      sampleAmount: string;
      estimatedFee: string;
      estimatedNet: string;
      marginPercent: string;
      note: string;
    } | null;
  };
  settlement: { label: string; value: string };
  refunds: { label: string; value: string };
  chargebacks: { label: string; value: string };
  integration: { capabilities: string[]; apiSupport: string; webhookSupport: string };
  permissions: {
    status: "available" | "unavailable" | "not_applicable";
    items: PermissionItem[];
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
    accounts: UpiAccountItem[];
    autoSwitchLabel: string;
    verificationNote: string;
    managePath: string;
  };
}

export const UPI_COLLECTIONS_KEY = "upi_collections";
export const SAMPLE_AMOUNT_MINOR = 149_900;
const MIN_SUCCESS_SAMPLE = 30;

export function providerDetailPath(key: string): string {
  return `/connectors/configuration/providers/${encodeURIComponent(key)}`;
}

export function environmentLabel(env: DirectoryEnvironment): string {
  if (env === "test") return "Test environment";
  if (env === "live") return "Live environment";
  if (env === "mixed") return "Test & Live environments";
  return "Environment not recorded";
}

export function directorySourceLabel(source: DirectorySource): string {
  return source === "demo" ? "Demo environment" : "Live environment";
}

export function joinMethodsPhrase(methods: string[]): string {
  const phrases = methods.map((m) => methodPhrase(m)).filter(Boolean);
  if (phrases.length === 0) return "";
  if (phrases.length === 1) return phrases[0]!;
  if (phrases.length === 2) return `${phrases[0]} and ${phrases[1]}`;
  return `${phrases.slice(0, -1).join(", ")} and ${phrases[phrases.length - 1]}`;
}

export function methodPhrase(id: string): string {
  const map: Record<string, string> = {
    upi_collect: "UPI collect",
    upi_intent: "UPI intent",
    upi_qr: "UPI QR",
    card: "cards",
    netbanking: "netbanking",
    wallet: "wallet",
  };
  return map[id] ?? id.replace(/_/g, " ");
}

export function methodLabel(id: string): string {
  const map: Record<string, string> = {
    upi_collect: "UPI collect",
    upi_intent: "UPI intent",
    upi_qr: "UPI QR",
    card: "Cards",
    netbanking: "Netbanking",
    wallet: "Wallet",
  };
  return map[id] ?? id.replace(/_/g, " ");
}

export function providerDescription(name: string, methods: string[]): string {
  const phrase = joinMethodsPhrase(methods);
  return phrase ? `${phrase} via ${name} account.` : `Connected ${name} account.`;
}

export function moneyLabel(minor: number): string {
  return `₹${(minor / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function feeLabel(rateBps: number, fixedPaise: number): string {
  const pct = rateBps / 100;
  return fixedPaise > 0 ? `${pct}% + ${moneyLabel(fixedPaise)} per transaction` : `${pct}% per transaction`;
}

export function dateTimeLabel(value: string | null | undefined, fallback = "Not recorded"): string {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export function dateLabel(value: string | null | undefined, fallback = "Not recorded"): string {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function computePerformance(rows: LedgerRowLike[], provider: string, methods?: string[]) {
  const decided = rows.filter((r) =>
    r.provider === provider
    && ["SUCCEEDED", "FAILED"].includes(String(r.status ?? ""))
    && (!methods || methods.includes(String(r.method ?? ""))));
  const succeeded = decided.filter((r) => r.status === "SUCCEEDED").length;
  const sample = decided.length;
  const successRate = sample > 0 ? succeeded / sample : null;
  const sufficient = sample >= MIN_SUCCESS_SAMPLE && successRate !== null;
  return {
    sample,
    succeeded,
    successRate,
    sufficient,
    windowDays: 90,
    note: sample === 0
      ? "No transaction history in the ledger."
      : sufficient
        ? `${(Math.round((successRate! * 1000)) / 10)}% success over ${sample.toLocaleString("en-IN")} decided payments.`
        : `Insufficient data — ${sample} decided payment${sample === 1 ? "" : "s"} (needs 30).`,
  };
}

export function methodNoteFor(rows: LedgerRowLike[], provider: string, method: string): string {
  const perf = computePerformance(rows, provider, [method]);
  if (perf.sample === 0) return "No transaction history for this method.";
  if (!perf.sufficient) return perf.note;
  return `${(Math.round(perf.successRate! * 1000) / 10)}% success over ${perf.sample.toLocaleString("en-IN")} decided payments.`;
}

export function activeUpiAccounts(vpas: UpiVpaLike[]): UpiVpaLike[] {
  return vpas.filter((v) => {
    const status = String(v.status ?? "");
    const evidenceRef = v.evidenceRef ?? v.evidence_ref ?? "";
    return status === "active" && v.accepting !== false && Boolean(evidenceRef);
  });
}

function detailCardBase(info: DirectoryInfo, name: string, description: string, env: DirectoryEnvironment) {
  return {
    key: info.id,
    name,
    logo: info.logo,
    logoTone: info.logoTone,
    category: "payment_provider" as const,
    categoryLabel: "Payment Provider",
    description,
    connectionStatusLabel: "Connected",
    environment: env,
    environmentLabel: environmentLabel(env),
  };
}

function profileMethods(profile: ProfileLike | null | undefined) {
  return (profile?.methods ?? []).map((m) => ({
    id: m.id,
    label: m.label,
    statusNote: m.sample === 0
      ? "No transaction history for this method."
      : m.sufficient
        ? `${m.successRate === null ? "—" : `${(m.successRate * 100).toFixed(1)}%`} success over ${m.sample.toLocaleString("en-IN")} decided demo payments.`
        : `Insufficient data — ${m.sample} decided demo payment${m.sample === 1 ? "" : "s"} (needs 30).`,
  }));
}

function requirementsBlock(info: DirectoryInfo, configuration: Array<{ label: string; value: string }>, credentialsOverride?: Array<{ id: string; label: string; hint: string }>) {
  return {
    credentials: credentialsOverride ?? info.requirements,
    dashboard: info.dashboard,
    configuration,
    note: (credentialsOverride ?? info.requirements).length > 0
      ? "Credential values are never displayed here — only the fields required to connect the provider."
      : "No API credentials are required for this connection.",
  };
}

function limitationsFor(info: DirectoryInfo): string[] {
  const out: string[] = [];
  for (const l of info.limitations) if (l && !out.includes(l)) out.push(l);
  if (info.note && !out.includes(info.note)) out.push(info.note);
  if (out.length === 0) out.push("No additional limitations were recorded for this provider in the current catalogue.");
  return out;
}

export function buildDemoDirectoryPayload(
  connections: DemoConnectionLike[],
  vpas: UpiVpaLike[],
  infoOf: (provider: string) => DirectoryInfo | null,
): DirectoryPayload {
  const cards: DirectoryCard[] = [];
  for (const c of connections) {
    if (c.category !== "payment_processors") continue;
    if (c.status !== "active" || c.disabled) continue;
    const info = infoOf(c.provider);
    if (!info) continue;
    const methods = c.methods ?? [];
    cards.push({
      key: c.provider,
      name: info.name,
      logo: info.logo,
      logoTone: info.logoTone,
      category: "payment_provider",
      categoryLabel: "Payment Provider",
      connectionStatus: "connected",
      connectionLabel: "Connected",
      environment: "test",
      environmentLabel: environmentLabel("test"),
      description: providerDescription(info.name, methods),
      detailPath: providerDetailPath(c.provider),
    });
  }
  const active = activeUpiAccounts(vpas);
  if (active.length > 0) {
    cards.push({
      key: UPI_COLLECTIONS_KEY,
      name: "UPI Collections",
      logo: "/logos/upi.png",
      logoTone: "green",
      category: "collection_service",
      categoryLabel: "Collection Service",
      connectionStatus: "connected",
      connectionLabel: "Connected",
      environment: "test",
      environmentLabel: environmentLabel("test"),
      description: "Direct UPI collections to your verified UPI accounts.",
      detailPath: providerDetailPath(UPI_COLLECTIONS_KEY),
      activeUpiAccounts: active.length,
    });
  }
  return {
    source: "demo", generatedAt: new Date().toISOString(), cards,
    demoEnvironment: true,
    note: "Demo directory — connected demo providers and demo UPI accounts. Connection state comes from the demo workspace; unsupported providers are not listed.",
  };
}

export interface LiveDirectoryProvider {
  provider: string;
  methods: string[];
  environment: DirectoryEnvironment;
}

export function buildLiveDirectoryPayload(
  providers: LiveDirectoryProvider[],
  upiVpaCount: number,
  infoOf: (provider: string) => DirectoryInfo | null,
  options?: { upiUnavailable?: boolean; upiWarning?: string },
): DirectoryPayload {
  const cards: DirectoryCard[] = [];
  for (const p of providers) {
    const info = infoOf(p.provider);
    if (!info) continue;
    cards.push({
      key: p.provider,
      name: info.name,
      logo: info.logo,
      logoTone: info.logoTone,
      category: "payment_provider",
      categoryLabel: "Payment Provider",
      connectionStatus: "connected",
      connectionLabel: "Connected",
      environment: p.environment,
      environmentLabel: environmentLabel(p.environment),
      description: providerDescription(info.name, p.methods),
      detailPath: providerDetailPath(p.provider),
    });
  }
  if (upiVpaCount > 0) {
    cards.push({
      key: UPI_COLLECTIONS_KEY,
      name: "UPI Collections",
      logo: "/logos/upi.png",
      logoTone: "green",
      category: "collection_service",
      categoryLabel: "Collection Service",
      connectionStatus: "connected",
      connectionLabel: "Connected",
      environment: "live",
      environmentLabel: environmentLabel("live"),
      description: "Direct UPI collections to your verified UPI accounts.",
      detailPath: providerDetailPath(UPI_COLLECTIONS_KEY),
      activeUpiAccounts: upiVpaCount,
    });
  }
  return {
    source: "live", generatedAt: new Date().toISOString(), cards,
    demoEnvironment: false,
    ...(options?.upiUnavailable ? { warning: options.upiWarning ?? "UPI Collections could not be checked; its card may be missing." } : {}),
    note: "Live directory — only connected, supported providers and active UPI collection accounts are listed.",
  };
}

export function buildDemoProviderDetail(args: {
  info: DirectoryInfo;
  connection: DemoConnectionLike;
  profile: ProfileLike | null;
  ledgerRows: LedgerRowLike[];
}): ProviderDetailPayload {
  const { info, connection, profile, ledgerRows } = args;
  const name = profile?.name ?? info.name;
  const methods = connection.methods ?? [];
  const perf = computePerformance(ledgerRows, info.id);
  const fee = profile?.fee ?? null;
  const win = profile?.performance?.windowDays ?? 90;
  const perfStatus: ProviderDetailPayload["performance"]["status"] = perf.sample === 0
    ? "no_history" : perf.sufficient ? "measured" : "insufficient";
  const connectionEnv: DirectoryEnvironment = "test";
  const header = detailCardBase(
    { ...info, logo: info.logo, logoTone: info.logoTone },
    name,
    profile ? providerDescription(name, methods) : providerDescription(name, methods),
    connectionEnv,
  );
  const methodRows = profile && profile.methods.length > 0
    ? profileMethods(profile)
    : methods.map((id) => ({ id, label: methodLabel(id), statusNote: methodNoteFor(ledgerRows, info.id, id) }));
  const requirements = requirementsBlock(info, [
    { label: "Connection", value: `${name} demo provider account` },
    { label: "Connector label", value: connection.connectorLabel ?? "Not recorded" },
    { label: "Merchant connector ID", value: connection.connectorAccountId ?? "Not recorded" },
    { label: "Environment", value: environmentLabel(connectionEnv) },
  ]);
  const margin = fee
    ? {
      sampleAmount: fee.sampleAmountLabel,
      estimatedFee: moneyLabel(fee.estimatedFeeMinor),
      estimatedNet: moneyLabel(fee.estimatedNetMinor),
      marginPercent: fee.sampleAmountMinor > 0 ? `${((fee.estimatedNetMinor / fee.sampleAmountMinor) * 100).toFixed(1)}%` : "—",
      note: `Estimate from the declared demo fee at a ${fee.sampleAmountLabel} sample order — not a provider invoice.`,
    }
    : null;
  return {
    source: "demo",
    providerKey: info.id,
    header,
    basic: {
      region: info.region ?? "Not recorded",
      note: info.note ?? "No additional provider note is recorded.",
      sourceNote: profile
        ? "Demo profile — countries, currencies, settlement and capability notes are illustrative demo metadata; performance is computed from demo ledger rows."
        : "Connected demo provider. No illustrative profile metadata is available; missing values are shown as not verified.",
    },
    connection: [
      { label: "Connection status", value: "Connected" },
      { label: "Environment", value: environmentLabel(connectionEnv) },
      { label: "Connector account ID", value: connection.connectorAccountId ?? "Not recorded" },
      { label: "Connector label", value: connection.connectorLabel ?? "Not recorded" },
      { label: "Account reference", value: "Not recorded" },
      { label: "Key fingerprint", value: "Not recorded" },
      { label: "Connected at", value: dateTimeLabel(connection.connectedAt) },
      { label: "Verified at", value: "Not recorded" },
      { label: "Evidence reference", value: connection.evidenceRef ?? "Not recorded" },
      { label: "Credential version", value: "Not recorded" },
    ],
    coverage: {
      countries: profile?.countries?.length ? profile.countries.join(", ") : "Not verified",
      currencies: profile?.currencies?.length ? profile.currencies.join(", ") : "Not verified",
      note: profile ? "Demo profile metadata — illustrative." : "No verified country/currency metadata is available for this provider.",
    },
    methods: methodRows.length > 0 ? methodRows : [{ id: "not_recorded", label: "Payment methods", statusNote: "Not available — no connected method is recorded." }],
    performance: {
      status: perfStatus,
      label: perf.sample === 0 ? "No transaction history" : perf.sufficient ? "Measured" : "Insufficient data",
      successRate: perf.sufficient ? `${(perf.successRate! * 100).toFixed(1)}%` : "—",
      sample: `${perf.sample.toLocaleString("en-IN")} decided demo payments`,
      window: `Last ${win} days`,
      note: perf.note,
    },
    fees: {
      status: fee ? "configured" : "not_configured",
      label: fee ? feeLabel(fee.rateBps, fee.fixedPaise) : "Fee not configured",
      declaredBy: fee ? "Demo declared fee schedule" : "Not recorded",
      declaredAt: fee ? "Not recorded" : "Not recorded",
      sourceNote: fee
        ? "Declared demo rate — estimate, not a provider invoice."
        : "No declared fee schedule is recorded for this provider; margin cannot be estimated.",
      margin,
    },
    settlement: {
      label: "Settlement details",
      value: profile?.settlement ?? "Not verified in demo profile.",
    },
    refunds: {
      label: "Refund capability",
      value: profile?.refunds ?? "Platform refund flow applies where enabled; provider-specific refund capability is not verified.",
    },
    chargebacks: {
      label: "Chargeback / dispute capability",
      value: profile?.chargebacks ?? "Not verified in demo profile.",
    },
    integration: {
      capabilities: profile?.integration ?? ["Connected via engine connector"],
      apiSupport: profile?.apiSupport ?? "Provider operations run through the engine connector; provider-specific API support is not verified.",
      webhookSupport: profile?.webhookSupport ?? "Engine webhooks are used where configured; provider-specific webhook details are not verified.",
    },
    permissions: {
      status: "available",
      items: methods.map((method) => ({
        id: `demo_perm_${info.id}_${method}`,
        method,
        flow: "one_time",
        action: "create",
        status: "active",
        evidenceKind: "merchant_authorisation",
        evidenceRef: connection.evidenceRef ?? null,
        effectiveFrom: connection.connectedAt ?? null,
        expiresOn: "2027-12-01",
        mode: "test",
      })),
      note: "Demo permission rows — simulated for this demo workspace.",
    },
    requirements: {
      ...requirements,
      configuration: [
        { label: "Connection", value: `${name} demo provider account` },
        { label: "Connector type", value: "payment_processor" },
        { label: "Connector label", value: connection.connectorLabel ?? "Not recorded" },
        { label: "Merchant connector ID", value: connection.connectorAccountId ?? "Not recorded" },
        { label: "Environment", value: environmentLabel(connectionEnv) },
      ],
    },
    limitations: limitationsFor(info),
  };
}

export function buildLiveProviderDetail(args: {
  info: DirectoryInfo;
  account: LiveProviderAccountLike;
  connections: LiveConnectionLike[];
  permissions: { available: boolean; rows: PermissionRowLike[]; note?: string };
  feeRate: { available: boolean; rate: FeeRateLike | null };
  ledgerRows: LedgerRowLike[] | null;
  environment: DirectoryEnvironment;
}): ProviderDetailPayload {
  const { info, account, connections, permissions, feeRate, ledgerRows, environment } = args;
  const name = info.name;
  const usableConnection = connections.find((c) => c.state === "connected") ?? connections[0] ?? null;
  const methodsFromConnections = new Set<string>();
  for (const c of connections) for (const m of c.methods ?? []) methodsFromConnections.add(m);
  for (const m of account.methods ?? []) methodsFromConnections.add(m);
  const methods = [...methodsFromConnections];
  const rows = ledgerRows ?? [];
  const perf = computePerformance(rows, info.id);
  const perfStatus: ProviderDetailPayload["performance"]["status"] = ledgerRows === null
    ? "unavailable" : perf.sample === 0 ? "no_history" : perf.sufficient ? "measured" : "insufficient";
  const fee = feeRate.rate;
  const feeStatus: ProviderDetailPayload["fees"]["status"] = !feeRate.available
    ? "unavailable" : fee ? "configured" : "not_configured";
  const margin = fee ? (() => {
    const feeMinor = Math.round((SAMPLE_AMOUNT_MINOR * fee.rateBps) / 10_000) + fee.fixedPaise;
    return {
      sampleAmount: moneyLabel(SAMPLE_AMOUNT_MINOR),
      estimatedFee: moneyLabel(feeMinor),
      estimatedNet: moneyLabel(SAMPLE_AMOUNT_MINOR - feeMinor),
      marginPercent: `${(((SAMPLE_AMOUNT_MINOR - feeMinor) / SAMPLE_AMOUNT_MINOR) * 100).toFixed(1)}%`,
      note: `Estimate from the declared fee at a ${moneyLabel(SAMPLE_AMOUNT_MINOR)} sample order — not a provider invoice.`,
    };
  })() : null;
  const methodRows = methods.map((id) => ({
    id, label: methodLabel(id),
    statusNote: ledgerRows === null ? "Performance unavailable — ledger could not be read." : methodNoteFor(rows, info.id, id),
  }));
  const permissionItems: PermissionItem[] = permissions.rows
    .filter((p) => !p.provider || p.provider === info.id)
    .map((p, i) => ({
      id: p.id ?? `${info.id}_${p.method ?? "permission"}_${i}`,
      method: p.method ?? "Not recorded",
      flow: p.flow ?? "Not recorded",
      action: p.action ?? "Not recorded",
      status: p.status ?? "Not recorded",
      evidenceKind: p.evidenceKind ?? null,
      evidenceRef: p.evidenceRef ?? null,
      effectiveFrom: p.effectiveFrom ?? null,
      expiresOn: p.expiresOn ?? null,
      mode: p.mode ?? null,
    }));
  const headerEnvLabel = environmentLabel(environment);
  const feesConfigured = feeStatus === "configured";
  return {
    source: "live",
    providerKey: info.id,
    header: {
      key: info.id, name, logo: info.logo, logoTone: info.logoTone,
      category: "payment_provider", categoryLabel: "Payment Provider",
      description: providerDescription(name, methods),
      connectionStatusLabel: "Connected",
      environment, environmentLabel: headerEnvLabel,
    },
    basic: {
      region: info.region ?? "Not recorded",
      note: info.note ?? "No additional provider note is recorded.",
      sourceNote: "Live provider account. Metadata not stored by Nelabs is shown as not verified; no provider claims are inferred.",
    },
    connection: [
      { label: "Connection status", value: "Connected" },
      { label: "Environment", value: headerEnvLabel },
      { label: "Connector account ID", value: account.connectorAccountId ?? "Not recorded" },
      { label: "Connector label", value: account.connectorLabel ?? "Not recorded" },
      { label: "Account reference", value: usableConnection?.accountRef ?? "Not recorded" },
      { label: "Key fingerprint", value: usableConnection?.keyFingerprint ?? "Not recorded" },
      { label: "Connected at", value: dateTimeLabel(usableConnection?.createdAt ?? account.createdAt) },
      { label: "Verified at", value: usableConnection?.verifiedAt ? dateTimeLabel(usableConnection.verifiedAt) : "Not recorded" },
      { label: "Evidence reference", value: usableConnection?.evidenceRef ?? "Not recorded" },
      { label: "Credential version", value: account.credentialVersion !== null && account.credentialVersion !== undefined ? `v${account.credentialVersion}` : "Not recorded" },
    ],
    coverage: {
      countries: "Not verified",
      currencies: "Not verified",
      note: "No verified country/currency metadata is stored for this live provider.",
    },
    methods: methodRows.length > 0 ? methodRows : [{ id: "not_recorded", label: "Payment methods", statusNote: "Not available — no method is recorded on the connection." }],
    performance: {
      status: perfStatus,
      label: ledgerRows === null
        ? "Unavailable" : perf.sample === 0 ? "No transaction history" : perf.sufficient ? "Measured" : "Insufficient data",
      successRate: perf.sufficient ? `${(perf.successRate! * 100).toFixed(1)}%` : "—",
      sample: `${perf.sample.toLocaleString("en-IN")} decided transactions`,
      window: "Last 90 days",
      note: ledgerRows === null ? "Performance could not be read from the ledger; no rate is shown." : perf.note,
    },
    fees: {
      status: feeStatus,
      label: feeStatus === "unavailable" ? "Not available" : feesConfigured ? feeLabel(fee!.rateBps, fee!.fixedPaise) : "Fee not configured",
      declaredBy: feesConfigured ? (fee!.declaredBy ?? "Not recorded") : "Not recorded",
      declaredAt: feesConfigured ? (fee!.declaredAt ? dateLabel(fee!.declaredAt) : "Not recorded") : "Not recorded",
      sourceNote: feeStatus === "unavailable"
        ? "The fee schedule could not be loaded; no fee or margin is shown."
        : feesConfigured
          ? "Merchant-declared fee schedule — estimate, not a provider invoice."
          : "No declared fee schedule is stored for this provider; margin cannot be estimated.",
      margin,
    },
    settlement: {
      label: "Settlement details",
      value: "Not verified — no verified settlement metadata is stored for this provider.",
    },
    refunds: {
      label: "Refund capability",
      value: "Platform full-refund flow applies where enabled; provider-specific refund capability is not verified in this build.",
    },
    chargebacks: {
      label: "Chargeback / dispute capability",
      value: "Not verified — no provider chargeback policy is stored for this provider.",
    },
    integration: {
      capabilities: ["Engine connector configured", "Webhook event ingestion where configured"],
      apiSupport: "Provider operations run through the engine connector; provider-specific API support is not verified.",
      webhookSupport: "Engine webhook delivery is used where configured; provider-specific webhook signing details are managed by the engine and not shown here.",
    },
    permissions: permissions.available
      ? {
        status: "available", items: permissionItems,
        note: permissionItems.length > 0
          ? "Permission rows are read from the platform permission registry."
          : "Permission registry was read; no permission is recorded for this provider.",
      }
      : {
        status: "unavailable", items: [],
        note: "Permissions could not be loaded from the platform permission registry — status is not available.",
      },
    requirements: requirementsBlock(info, [
      { label: "Connector type", value: "payment_processor" },
      { label: "Connector label", value: account.connectorLabel ?? "Not recorded" },
      { label: "Merchant connector ID", value: account.connectorAccountId ?? "Not recorded" },
      { label: "Environment", value: headerEnvLabel },
      { label: "Account reference", value: usableConnection?.accountRef ?? "Not recorded" },
    ]),
    limitations: [
      ...limitationsFor(info),
      ...(ledgerRows === null ? ["Transaction performance could not be read from the ledger."] : []),
    ],
  };
}

export function buildUpiCollectionsDetail(args: {
  source: DirectorySource;
  vpas: UpiVpaLike[];
  environment: DirectoryEnvironment;
  autoSwitch?: boolean;
}): ProviderDetailPayload {
  const { source, vpas, environment, autoSwitch } = args;
  const active = activeUpiAccounts(vpas);
  const accounts: UpiAccountItem[] = vpas.map((v) => {
    const status = String(v.status ?? "unknown");
    const accepting = v.accepting !== false && status === "active";
    const limit = v.dailyLimitMinor ?? v.daily_limit_minor ?? null;
    const used = v.usedTodayMinor ?? v.used_today_minor ?? 0;
    const created = v.createdAt ?? v.created_at ?? null;
    const revoked = v.revokedAt ?? v.revoked_at ?? null;
    return {
      id: v.id,
      vpa: v.vpa,
      label: v.label ?? "—",
      holderName: v.holderName ?? v.holder_name ?? "Not recorded",
      statusLabel: status === "active" ? "Active" : status === "revoked" ? "Revoked" : status,
      acceptingLabel: status !== "active" ? "Not accepting" : accepting ? "Accepting" : "Paused",
      defaultLabel: (v.isDefault ?? v.is_default) ? "Default UPI ID" : "",
      evidenceLabel: evidenceKindLabel(v.evidenceKind ?? v.evidence_kind),
      evidenceRef: v.evidenceRef ?? v.evidence_ref ?? "Not recorded",
      verifier: v.verifier ?? "Not recorded",
      createdAtLabel: dateLabel(created),
      revokedAtLabel: revoked ? dateLabel(revoked) : "—",
      limitLabel: limit === null ? "Not set" : moneyLabel(limit),
      usedTodayLabel: moneyLabel(used),
    };
  });
  const earliestActive = active
    .map((v) => v.createdAt ?? v.created_at ?? "")
    .filter(Boolean)
    .sort()[0] ?? null;
  const headerEnvLabel = environmentLabel(environment);
  const demo = source === "demo";
  const activeCount = active.length;
  return {
    source,
    providerKey: UPI_COLLECTIONS_KEY,
    header: {
      key: UPI_COLLECTIONS_KEY, name: "UPI Collections",
      logo: "/logos/upi.png", logoTone: "green",
      category: "collection_service", categoryLabel: "Collection Service",
      description: "Direct UPI collections to your verified UPI accounts.",
      connectionStatusLabel: "Connected",
      environment, environmentLabel: headerEnvLabel,
    },
    basic: {
      region: "India",
      note: "Merchant-owned UPI IDs collect directly into the merchant's bank account. Nelabs does not receive, hold or settle merchant funds.",
      sourceNote: demo
        ? "Demo UPI Collections — accounts, limits and usage are demo data in a test environment."
        : "Live UPI Collections — accounts come from the workspace VPA registry.",
    },
    connection: [
      { label: "Connection status", value: "Connected" },
      { label: "Environment", value: headerEnvLabel },
      { label: "Connector account ID", value: "Not applicable — merchant-owned UPI IDs" },
      { label: "Connector label", value: "UPI Collections" },
      { label: "Account reference", value: `${activeCount} active UPI account${activeCount === 1 ? "" : "s"}` },
      { label: "Key fingerprint", value: "Not applicable — no API credentials" },
      { label: "Connected at", value: earliestActive ? dateTimeLabel(earliestActive) : "Not recorded" },
      { label: "Verified at", value: "Not recorded" },
      { label: "Evidence reference", value: "Per account — see Connected UPI accounts" },
      { label: "Credential version", value: "Not applicable" },
    ],
    coverage: {
      countries: "India",
      currencies: "INR",
      note: "UPI collections only; settlement is direct to the linked merchant bank account.",
    },
    methods: [{
      id: "upi_collect", label: "UPI collect",
      statusNote: "Own-UPI collection — signed UPI request / locally generated UPI QR. No provider-native UPI QR or intent flow is used.",
    }],
    performance: {
      status: "not_measured",
      label: "Not measured automatically",
      successRate: "—",
      sample: "—",
      window: "—",
      note: "Automatic transaction outcome performance is not tracked for own-UPI collections. Payments are confirmed from merchant-provided UTR/bank evidence, not from a provider outcome API.",
    },
    fees: {
      status: "configured",
      label: "No provider MDR — direct to bank account",
      declaredBy: "Direct UPI collection model",
      declaredAt: "Not recorded",
      sourceNote: "Direct UPI collection has no Nelabs provider MDR. Bank or PSP charges may still apply and are outside this estimate.",
      margin: {
        sampleAmount: moneyLabel(SAMPLE_AMOUNT_MINOR),
        estimatedFee: moneyLabel(0),
        estimatedNet: moneyLabel(SAMPLE_AMOUNT_MINOR),
        marginPercent: "100.0%",
        note: `Estimate excludes bank/PSP charges — direct collection has no Nelabs provider fee at a ${moneyLabel(SAMPLE_AMOUNT_MINOR)} sample amount.`,
      },
    },
    settlement: {
      label: "Settlement details",
      value: "Direct to your linked merchant bank account via UPI. Nelabs does not hold funds.",
    },
    refunds: {
      label: "Refund capability",
      value: "Not available for own-UPI collections in this build — there is no provider refund API for merchant-owned VPA collections.",
    },
    chargebacks: {
      label: "Chargeback / dispute capability",
      value: "Not available — UPI disputes are handled outside this collection flow; no automated chargeback capability is recorded.",
    },
    integration: {
      capabilities: ["Signed UPI requests", "Locally generated UPI QR", "Public pay page", "UTR evidence submission"],
      apiSupport: "Platform API for creating requests; no provider API exists for merchant-owned UPI accounts.",
      webhookSupport: "No provider webhook; status changes come from merchant evidence and confirmed dashboard actions.",
    },
    permissions: {
      status: "not_applicable", items: [],
      note: "Own-UPI collections use accepted account ownership evidence and the VPA registry instead of provider API permission records. Account evidence is listed under Connected UPI accounts.",
    },
    requirements: {
      credentials: [],
      dashboard: null,
      configuration: [
        { label: "Collection model", value: "Merchant-owned UPI IDs" },
        { label: "Fund flow", value: "Direct to merchant bank account; Nelabs does not hold funds" },
        { label: "Environment", value: headerEnvLabel },
        { label: "Ownership evidence", value: "Required per UPI ID — letter, authorisation, bank statement or provider verification" },
      ],
      note: "No API credentials are required. Each UPI ID needs accepted ownership evidence before it can be presented for collection.",
    },
    limitations: [
      "UPI collections only — no cards, netbanking or wallets on this service.",
      "No provider-native automated confirmation API; payments are confirmed from UTR/bank statement evidence.",
      "A UTR is evidence, not proof. Manual resolution is a human assertion and is never labelled bank-verified.",
      "No automated provider refund or chargeback flow is available in this build.",
      "Collection requires at least one active, evidenced, accepting UPI account.",
    ],
    upi: {
      activeCount,
      accounts,
      autoSwitchLabel: autoSwitch === undefined ? "Not recorded" : autoSwitch ? "Enabled" : "Disabled",
      verificationNote: "UTR claims are reviewed from the payment verification queue. A UTR is evidence, not proof; merchant confirmation comes from the bank statement.",
      managePath: "/connectors/upi-adapter",
    },
  };
}

function evidenceKindLabel(kind?: string): string {
  const map: Record<string, string> = {
    provider_letter: "Provider letter",
    merchant_authorisation: "Merchant authorisation",
    bank_statement: "Bank statement",
    provider_verification: "Provider verification",
  };
  return kind ? map[kind] ?? kind.replace(/_/g, " ") : "Not recorded";
}
