import type { ProfileLike } from "./provider_directory.js";

/**
 * Demo provider profiles used only by the Connected Provider Directory detail page.
 * Checkout Studio options live in configuration_demo.ts; provider display metadata stays here.
 */
interface RowLike { provider?: string; status?: string; method?: string }
interface ProfileDef {
  id: string;
  name: string;
  countries: string[];
  currencies: string[];
  supportedMethods: string[];
  rateBps: number;
  fixedPaise: number;
  settlement: string;
  refunds: string;
  chargebacks: string;
  integration: string[];
  apiSupport: string;
  webhookSupport: string;
  requirements: Array<{ field: string; label: string; hint: string }>;
}

const METHOD_LABELS: Record<string, string> = {
  upi_collect: "UPI", card: "Card", netbanking: "Netbanking",
};
const SAMPLE_AMOUNT = 149_900;

const PROFILE_DEFS: ProfileDef[] = [
  {
    id: "razorpay", name: "Razorpay", countries: ["India"], currencies: ["INR"],
    supportedMethods: ["upi_collect", "card", "netbanking"], rateBps: 200, fixedPaise: 0,
    settlement: "T+1 (demo profile — illustrative)",
    refunds: "Full refunds supported through the engine's refund flow (demo profile).",
    chargebacks: "Disputes are handled as chargebacks; provider policy is not verified in this build.",
    integration: ["Hosted checkout", "Direct API", "Webhooks"],
    apiSupport: "Provider API via engine connector",
    webhookSupport: "Engine webhooks; connector webhook verification configured by the engine",
    requirements: [
      { field: "key_id", label: "Key ID", hint: "Starts with rzp_test_ or rzp_live_ — Razorpay Dashboard → API keys." },
      { field: "key_secret", label: "Key secret", hint: "Shown once when the key pair is generated." },
    ],
  },
  {
    id: "iatapay", name: "IATA Pay", countries: ["India", "Global"], currencies: ["INR"],
    supportedMethods: ["upi_collect"], rateBps: 150, fixedPaise: 200,
    settlement: "T+1 (demo profile — illustrative)",
    refunds: "Full refunds supported through the engine's refund flow (demo profile).",
    chargebacks: "Disputes are handled as chargebacks; provider policy is not verified in this build.",
    integration: ["Hosted checkout", "Direct API", "Webhooks"],
    apiSupport: "Provider API via engine connector",
    webhookSupport: "Engine webhooks; connector webhook verification configured by the engine",
    requirements: [
      { field: "api_key", label: "API key", hint: "Issued when IATA Pay onboarding completes." },
      { field: "merchant_id", label: "Merchant ID", hint: "Your IATA Pay merchant identifier." },
    ],
  },
];

function money(minor: number) {
  return `₹${(minor / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function perf(rows: RowLike[], provider: string, method?: string) {
  const decided = rows.filter((r) =>
    r.provider === provider
    && (!method || r.method === method)
    && ["SUCCEEDED", "FAILED"].includes(String(r.status ?? "")));
  const succeeded = decided.filter((r) => r.status === "SUCCEEDED").length;
  const sample = decided.length;
  const successRate = sample > 0 ? succeeded / sample : null;
  const sufficient = sample >= 30 && successRate !== null;
  return {
    sample, successRate, sufficient,
    note: sample === 0
      ? "No transaction history in the demo ledger."
      : sufficient
        ? `${(Math.round(successRate! * 1000) / 10)}% success over ${sample.toLocaleString("en-IN")} decided demo payments.`
        : `Insufficient data — ${sample} decided demo payment${sample === 1 ? "" : "s"} (needs 30).`,
  };
}

export function demoProviderProfile(providerKey: string, rows: RowLike[]): ProfileLike | null {
  const def = PROFILE_DEFS.find((p) => p.id === providerKey);
  if (!def) return null;
  const performance = perf(rows, def.id);
  const estimatedFeeMinor = Math.round((SAMPLE_AMOUNT * def.rateBps) / 10_000) + def.fixedPaise;
  return {
    name: def.name,
    countries: def.countries,
    currencies: def.currencies,
    methods: def.supportedMethods.map((id) => ({ id, label: METHOD_LABELS[id] ?? id, ...perf(rows, def.id, id) })),
    fee: {
      rateBps: def.rateBps,
      fixedPaise: def.fixedPaise,
      label: def.fixedPaise > 0 ? `${def.rateBps / 100}% + ${money(def.fixedPaise)} per transaction` : `${def.rateBps / 100}% per transaction`,
      sampleAmountMinor: SAMPLE_AMOUNT,
      estimatedFeeMinor,
      estimatedNetMinor: SAMPLE_AMOUNT - estimatedFeeMinor,
      sampleAmountLabel: money(SAMPLE_AMOUNT),
    },
    performance: { ...performance, windowDays: 90 },
    settlement: def.settlement,
    refunds: def.refunds,
    chargebacks: def.chargebacks,
    integration: def.integration,
    apiSupport: def.apiSupport,
    webhookSupport: def.webhookSupport,
    requirements: def.requirements,
  };
}
