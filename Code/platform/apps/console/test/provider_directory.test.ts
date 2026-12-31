import { describe, it, expect } from "vitest";
import {
  activeUpiAccounts,
  buildDemoDirectoryPayload,
  buildDemoProviderDetail,
  buildLiveDirectoryPayload,
  buildLiveProviderDetail,
  buildUpiCollectionsDetail,
  computePerformance,
  type DirectoryInfo,
  type LedgerRowLike,
  type ProfileLike,
  type UpiVpaLike,
} from "../server/provider_directory.js";

const razorpayInfo: DirectoryInfo = {
  id: "razorpay", name: "Razorpay", logo: "/logos/razorpay.png", logoTone: "blue",
  region: "India", note: "UPI QR and intent are refused by this connector.",
  limitations: ["UPI QR and intent are refused by this connector."],
  requirements: [
    { id: "key_id", label: "Key ID", hint: "Razorpay Dashboard → API keys." },
    { id: "key_secret", label: "Key secret", hint: "Shown once when the key pair is generated." },
  ],
  dashboard: { label: "Open Razorpay → API keys", url: "https://dashboard.razorpay.com/app/keys" },
};
const iataInfo: DirectoryInfo = {
  id: "iatapay", name: "IATA Pay", logo: "/logos/iata.png", logoTone: "purple",
  region: "Global", note: "Intent requires IATA Pay onboarding.",
  limitations: ["Intent requires IATA Pay onboarding."],
  requirements: [{ id: "api_key", label: "API key", hint: "Issued on IATA Pay onboarding." }],
  dashboard: null,
};
const infoOf = (id: string) => id === "razorpay" ? razorpayInfo : id === "iatapay" ? iataInfo : null;

const vpa = (over: Partial<UpiVpaLike> = {}): UpiVpaLike => ({
  id: "vpa_1", vpa: "nelabs.collect@okhdfcbank", label: "Store collections", holderName: "Nelabs Retail LLP",
  evidenceKind: "provider_letter", evidenceRef: "LETTER-2026-014", status: "active", verifier: "manual",
  createdAt: "2026-11-20T09:15:00.000Z", revokedAt: null, accepting: true, isDefault: true,
  dailyLimitMinor: 5_000_000, usedTodayMinor: 1_240_000, ...over,
});

const profile: ProfileLike = {
  name: "Razorpay", countries: ["India"], currencies: ["INR"],
  methods: [{ id: "upi_collect", label: "UPI", sample: 200, sufficient: true, successRate: 0.9, note: "" }],
  fee: { rateBps: 200, fixedPaise: 0, label: "2% per transaction", sampleAmountMinor: 149900, estimatedFeeMinor: 2998, estimatedNetMinor: 146902, sampleAmountLabel: "₹1,499.00" },
  performance: { sample: 200, successRate: 0.9, sufficient: true, note: "90% success over 200 decided demo payments.", windowDays: 90 },
  settlement: "T+1 (demo profile — illustrative)", refunds: "Full refunds supported (demo profile).",
  chargebacks: "Disputes handled as chargebacks (demo profile).",
  integration: ["Hosted checkout", "Direct API"], apiSupport: "Engine connector", webhookSupport: "Engine webhooks",
  requirements: [{ field: "key_id", label: "Key ID", hint: "Razorpay Dashboard → API keys." }],
};

const rows = (provider: string, status: string, n: number): LedgerRowLike[] =>
  Array.from({ length: n }, () => ({ provider, method: "upi_collect", status }));

describe("connected provider directory model", () => {
  it("lists only active connected supported payment providers and an evidenced UPI Collections service", () => {
    const connections = [
      { provider: "razorpay", methods: ["upi_collect", "card", "netbanking"], status: "active", category: "payment_processors", connectorAccountId: "mca_DEMO_RZP_7F3A", connectorLabel: "razorpay_default", disabled: false },
      { provider: "iatapay", methods: ["upi_collect"], status: "active", category: "payment_processors", connectorAccountId: "mca_DEMO_IATA_4C2B", connectorLabel: "iatapay_default", disabled: false },
      { provider: "paytm", methods: ["upi_collect"], status: "disabled", category: "payment_processors", disabled: true },
      { provider: "phonepe", methods: ["upi_collect"], status: "pending", category: "payment_processors" },
      { provider: "threedsecureio", methods: ["card"], status: "active", category: "three_ds" },
      { provider: "signifyd", methods: ["card"], status: "active", category: "fraud" },
      { provider: "cashfree", methods: ["upi_collect"], status: "active", category: "payment_processors" },
    ];
    const payload = buildDemoDirectoryPayload(connections, [vpa()], infoOf);
    expect(payload.source).toBe("demo");
    expect(payload.cards.map((c) => c.key)).toEqual(["razorpay", "iatapay", "upi_collections"]);
    expect(payload.cards[0]).toMatchObject({
      name: "Razorpay", connectionLabel: "Connected", categoryLabel: "Payment Provider",
      environment: "test", environmentLabel: "Test environment",
      description: "UPI collect, cards and netbanking via Razorpay account.",
      detailPath: "/connectors/configuration/providers/razorpay",
    });
    const upiCard = payload.cards[2]!;
    expect(upiCard).toMatchObject({ categoryLabel: "Collection Service", activeUpiAccounts: 1, detailPath: "/connectors/configuration/providers/upi_collections" });
    // Unsupported/unconnected/disabled/non-payment services never become cards.
    expect(payload.cards.some((c) => ["cashfree", "paytm", "phonepe", "paypal", "threedsecureio", "signifyd"].includes(c.key))).toBe(false);
  });

  it("omits UPI Collections when no active, accepting, evidenced UPI account exists", () => {
    expect(activeUpiAccounts([vpa({ status: "revoked", accepting: false })])).toHaveLength(0);
    expect(activeUpiAccounts([vpa({ evidenceRef: "" })])).toHaveLength(0);
    expect(activeUpiAccounts([vpa({ accepting: false })])).toHaveLength(0);
    const payload = buildDemoDirectoryPayload(
      [{ provider: "razorpay", methods: ["upi_collect"], status: "active", category: "payment_processors" }],
      [vpa({ status: "revoked", accepting: false })], infoOf);
    expect(payload.cards.map((c) => c.key)).toEqual(["razorpay"]);
  });

  it("builds a demo provider detail with computed performance, margin, permissions, requirements and limitations", () => {
    const ledger = [...rows("razorpay", "SUCCEEDED", 90), ...rows("razorpay", "FAILED", 10), ...rows("razorpay", "PENDING", 5)];
    const detail = buildDemoProviderDetail({
      info: razorpayInfo,
      connection: { provider: "razorpay", methods: ["upi_collect", "card", "netbanking"], status: "active", category: "payment_processors", connectorAccountId: "mca_DEMO_RZP_7F3A", connectorLabel: "razorpay_default", connectedAt: "2026-11-04T08:00:00.000Z", evidenceRef: "LETTER-2026-014" },
      profile, ledgerRows: ledger,
    });
    expect(detail.source).toBe("demo");
    expect(detail.header).toMatchObject({ name: "Razorpay", connectionStatusLabel: "Connected", environmentLabel: "Test environment" });
    expect(detail.performance).toMatchObject({ status: "measured", successRate: "90.0%", sample: "100 decided demo payments" });
    expect(detail.fees.label).toBe("2% per transaction");
    expect(detail.fees.margin).toMatchObject({ sampleAmount: "₹1,499.00", estimatedFee: "₹29.98", estimatedNet: "₹1,469.02" });
    expect(detail.requirements.credentials.map((c) => c.label)).toEqual(["Key ID", "Key secret"]);
    expect(JSON.stringify(detail)).not.toMatch(/rzp_test_secret|key_secret_value/);
    expect(detail.permissions.status).toBe("available");
    expect(detail.permissions.items).toHaveLength(3);
    expect(detail.limitations).toContain("UPI QR and intent are refused by this connector.");
    expect(detail.settlement.value).toMatch(/T\+1/);
  });

  it("shows Not verified / Fee not configured when a demo provider has no profile metadata or fee schedule", () => {
    const detail = buildDemoProviderDetail({
      info: { ...iataInfo, dashboard: null },
      connection: { provider: "iatapay", methods: [], status: "active", category: "payment_processors", connectorAccountId: "mca_DEMO_IATA_4C2B" },
      profile: null, ledgerRows: [],
    });
    expect(detail.coverage.countries).toBe("Not verified");
    expect(detail.coverage.currencies).toBe("Not verified");
    expect(detail.fees.status).toBe("not_configured");
    expect(detail.fees.margin).toBeNull();
    expect(detail.settlement.value).toMatch(/Not verified/);
    expect(detail.performance.status).toBe("no_history");
    expect(detail.methods[0]?.statusNote).toMatch(/Not available/);
  });

  it("computes live provider detail from real connection, fee, permission and ledger inputs, with explicit missing states", () => {
    const ledger = [...rows("razorpay", "SUCCEEDED", 24), ...rows("razorpay", "FAILED", 5)];
    const detail = buildLiveProviderDetail({
      info: razorpayInfo,
      account: { provider: "razorpay", status: "active", connectorAccountId: "mca_live_1", connectorLabel: "razorpay_live", credentialVersion: 2, createdAt: "2026-11-04T08:00:00.000Z", methods: ["upi_collect", "card"] },
      connections: [{ id: "c1", provider: "razorpay", accountRef: "acc_123", env: "live", keyFingerprint: "fp_abc", evidenceRef: "EVID-1", methods: ["upi_collect", "card"], flows: ["one_time"], verifiedAt: "2026-11-04T09:00:00.000Z", expiresOn: "2027-11-04", state: "connected", createdAt: "2026-11-04T08:30:00.000Z", usable: true }],
      permissions: { available: true, rows: [{ id: "p1", provider: "razorpay", method: "upi_collect", flow: "one_time", action: "create", status: "active", evidenceKind: "merchant_authorisation", evidenceRef: "EVID-1", mode: "live", expiresOn: "2027-11-04" }] },
      feeRate: { available: true, rate: { provider: "razorpay", rateBps: 200, fixedPaise: 0, declaredBy: "you", declaredAt: "2026-11-05T10:00:00.000Z" } },
      ledgerRows: ledger, environment: "live",
    });
    expect(detail.header.environmentLabel).toBe("Live environment");
    expect(detail.connection.find((r) => r.label === "Account reference")?.value).toBe("acc_123");
    expect(detail.connection.find((r) => r.label === "Key fingerprint")?.value).toBe("fp_abc");
    expect(detail.coverage.countries).toBe("Not verified");
    expect(detail.performance).toMatchObject({ status: "insufficient", successRate: "—" });
    expect(detail.performance.label).toBe("Insufficient data");
    expect(detail.fees.status).toBe("configured");
    expect(detail.fees.declaredBy).toBe("you");
    expect(detail.permissions.items).toHaveLength(1);
    expect(detail.permissions.items[0]).toMatchObject({ method: "upi_collect", status: "active", mode: "live" });
    expect(detail.requirements.credentials.map((c) => c.label)).toEqual(["Key ID", "Key secret"]);
    expect(detail.limitations).toContain("UPI QR and intent are refused by this connector.");

    const missing = buildLiveProviderDetail({
      info: iataInfo,
      account: { provider: "iatapay", status: "active", connectorAccountId: null, connectorLabel: null, credentialVersion: null, methods: [] },
      connections: [], permissions: { available: false, rows: [] },
      feeRate: { available: false, rate: null }, ledgerRows: null, environment: "not_recorded",
    });
    expect(missing.header.environmentLabel).toBe("Environment not recorded");
    expect(missing.connection.find((r) => r.label === "Connector account ID")?.value).toBe("Not recorded");
    expect(missing.performance.status).toBe("unavailable");
    expect(missing.fees.status).toBe("unavailable");
    expect(missing.fees.margin).toBeNull();
    expect(missing.permissions.status).toBe("unavailable");
    expect(missing.permissions.note).toMatch(/could not be loaded/i);
    expect(missing.settlement.value).toMatch(/Not verified/);
  });

  it("builds live directory cards with environment and an honest partial warning when UPI accounts fail", () => {
    const payload = buildLiveDirectoryPayload(
      [{ provider: "razorpay", methods: ["upi_collect", "card"], environment: "live" }, { provider: "unsupported", methods: [], environment: "test" }],
      0, infoOf, { upiUnavailable: true, upiWarning: "UPI Collections could not be loaded." });
    expect(payload.source).toBe("live");
    expect(payload.demoEnvironment).toBe(false);
    expect(payload.cards.map((c) => c.key)).toEqual(["razorpay"]);
    expect(payload.cards[0]!.environmentLabel).toBe("Live environment");
    expect(payload.warning).toBe("UPI Collections could not be loaded.");
  });

  it("builds the UPI Collections detail with accounts, non-applicable permissions and honest limitations", () => {
    const detail = buildUpiCollectionsDetail({
      source: "demo", environment: "test", autoSwitch: false,
      vpas: [vpa(), vpa({ id: "vpa_2", vpa: "nelabs.online@okicici", evidenceKind: "merchant_authorisation", evidenceRef: "MA-2026-033", isDefault: false }), vpa({ id: "vpa_3", vpa: "old.store@paytm", status: "revoked", accepting: false, revokedAt: "2026-11-30T17:05:00.000Z" })],
    });
    expect(detail.header.name).toBe("UPI Collections");
    expect(detail.header.categoryLabel).toBe("Collection Service");
    expect(detail.upi?.activeCount).toBe(2);
    expect(detail.upi?.accounts).toHaveLength(3);
    expect(detail.upi?.accounts.find((a) => a.id === "vpa_3")?.statusLabel).toBe("Revoked");
    expect(detail.upi?.autoSwitchLabel).toBe("Disabled");
    expect(detail.permissions.status).toBe("not_applicable");
    expect(detail.performance.status).toBe("not_measured");
    expect(detail.fees.status).toBe("configured");
    expect(detail.limitations.join(" ")).toMatch(/UTR is evidence, not proof/i);
    expect(detail.settlement.value).toMatch(/Nelabs does not hold funds/i);
    expect(detail.requirements.credentials).toHaveLength(0);
    expect(detail.refunds.value).toMatch(/Not available/);
  });

  it("computes performance only from decided rows and requires at least 30 decided payments", () => {
    const limited = computePerformance([...rows("razorpay", "SUCCEEDED", 20), ...rows("razorpay", "FAILED", 5), ...rows("razorpay", "PENDING", 100)], "razorpay");
    expect(limited).toMatchObject({ sample: 25, succeeded: 20, sufficient: false });
    expect(limited.note).toMatch(/Insufficient data/);
    const enough = computePerformance([...rows("razorpay", "SUCCEEDED", 27), ...rows("razorpay", "FAILED", 3)], "razorpay");
    expect(enough.successRate).toBeCloseTo(0.9);
    expect(enough.sufficient).toBe(true);
  });
});
