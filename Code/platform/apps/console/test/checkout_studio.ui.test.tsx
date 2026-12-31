import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { CheckoutStudio } from "../src/screens/CheckoutStudio.js";
import { HomeSpotlight } from "../src/screens/HomeSpotlight.js";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const CONNECTED = new Set(["method:upi", "method:card", "provider_hosted:razorpay", "provider_hosted:iatapay", "method:netbanking"]);
const PROFILE_META: Record<string, { successRatePct: number; transactionCount: number; fees: string; settlement: string }> = {
  "method:upi": { successRatePct: 94.2, transactionCount: 18420, fees: "1.5% + ₹2 via preferred UPI route (simulated estimate)", settlement: "T+1 to registered bank account (simulated)" },
  "method:card": { successRatePct: 89.6, transactionCount: 12860, fees: "2.0% via preferred card route (simulated estimate)", settlement: "T+1 to registered bank account (simulated)" },
  "method:netbanking": { successRatePct: 87.6, transactionCount: 3240, fees: "1.8% + ₹8 fixed (simulated estimate)", settlement: "T+1 to registered bank account (simulated)" },
  "provider_hosted:razorpay": { successRatePct: 90.2, transactionCount: 8676, fees: "2.0% per transaction (simulated schedule)", settlement: "T+1 to registered bank account (simulated)" },
  "provider_hosted:iatapay": { successRatePct: 89.9, transactionCount: 8695, fees: "1.5% + ₹2 fixed per transaction (simulated schedule)", settlement: "T+1 to registered bank account (simulated)" },
  "provider_hosted:paypal": { successRatePct: 94.1, transactionCount: 3420, fees: "3.49% + ₹3 fixed (simulated schedule)", settlement: "T+2 to registered bank account (simulated)" },
  "provider_hosted:alipay": { successRatePct: 93.5, transactionCount: 1980, fees: "2.5% per transaction (simulated schedule)", settlement: "T+2 to registered bank account (simulated)" },
  "provider_hosted:wechat_pay": { successRatePct: 92.8, transactionCount: 1610, fees: "2.3% per transaction (simulated schedule)", settlement: "T+2 to registered bank account (simulated)" },
  "provider_hosted:link": { successRatePct: 91.7, transactionCount: 1140, fees: "2.9% + ₹2 fixed (simulated schedule)", settlement: "T+1 to registered bank account (simulated)" },
};

const RANK_META: Record<string, { rank: number; rankScore: number; estimatedFeeMinor: number; effectiveFeePct: number; feeRateBps: number; feeFixedPaise: number }> = {
  "method:upi": { rank: 1, rankScore: 92.566, estimatedFeeMinor: 2449, effectiveFeePct: 1.634, feeRateBps: 150, feeFixedPaise: 200 },
  "provider_hosted:alipay": { rank: 2, rankScore: 91.0, estimatedFeeMinor: 3748, effectiveFeePct: 2.5, feeRateBps: 250, feeFixedPaise: 0 },
  "provider_hosted:wechat_pay": { rank: 3, rankScore: 90.5, estimatedFeeMinor: 3448, effectiveFeePct: 2.3, feeRateBps: 230, feeFixedPaise: 0 },
  "provider_hosted:paypal": { rank: 4, rankScore: 90.41, estimatedFeeMinor: 5532, effectiveFeePct: 3.69, feeRateBps: 349, feeFixedPaise: 300 },
  "provider_hosted:link": { rank: 5, rankScore: 88.667, estimatedFeeMinor: 4547, effectiveFeePct: 3.033, feeRateBps: 290, feeFixedPaise: 200 },
  "provider_hosted:iatapay": { rank: 6, rankScore: 88.266, estimatedFeeMinor: 2449, effectiveFeePct: 1.634, feeRateBps: 150, feeFixedPaise: 200 },
  "provider_hosted:razorpay": { rank: 7, rankScore: 88.2, estimatedFeeMinor: 2998, effectiveFeePct: 2, feeRateBps: 200, feeFixedPaise: 0 },
  "method:card": { rank: 8, rankScore: 87.6, estimatedFeeMinor: 2998, effectiveFeePct: 2, feeRateBps: 200, feeFixedPaise: 0 },
  "method:netbanking": { rank: 9, rankScore: 85.266, estimatedFeeMinor: 3498, effectiveFeePct: 2.334, feeRateBps: 180, feeFixedPaise: 800 },
};

function options() {
  const profile = (optionKey: string, liveStatus: string, adapterLabel: string) => ({
    simulated: true as const,
    connected: CONNECTED.has(optionKey),
    connectionStatus: CONNECTED.has(optionKey) ? "Connected (simulated)" : "Not connected",
    environment: "Demo — simulated",
    ...PROFILE_META[optionKey]!,
    feeRateBps: RANK_META[optionKey]!.feeRateBps,
    feeFixedPaise: RANK_META[optionKey]!.feeFixedPaise,
    estimatedFeeMinor: RANK_META[optionKey]!.estimatedFeeMinor,
    effectiveFeePct: RANK_META[optionKey]!.effectiveFeePct,
    adapterLabel,
    liveStatus,
    note: "Simulated demo profile — not real provider data.",
  });
  const defs: Array<{
    optionKey: string; label: string; kind: "method" | "provider_hosted"; logo: string | null; iconKey: string;
    description: string; displayOrder: number; binding: Record<string, unknown>; flowKey: string; recommended: boolean;
    simulationLabel: string; liveStatus: string; adapterLabel: string;
  }> = [
    { optionKey: "method:upi", label: "UPI", kind: "method", logo: "/logos/upi.png", iconKey: "upi", description: "Pay with any UPI app through authorised provider routing.", displayOrder: 10, binding: { adapter: "method_routing", method: "upi_collect", providerSelection: "existing_routing" }, flowKey: "method_routing:upi_collect", recommended: true, simulationLabel: "DEMO simulated method routing adapter", liveStatus: "Method-based options continue using existing provider routing in live execution; demo figures are simulated.", adapterLabel: "DEMO simulated method routing adapter" },
    { optionKey: "method:card", label: "Card", kind: "method", logo: null, iconKey: "card", description: "Pay with debit or credit cards through authorised provider routing.", displayOrder: 20, binding: { adapter: "method_routing", method: "card", providerSelection: "existing_routing" }, flowKey: "method_routing:card", recommended: true, simulationLabel: "DEMO simulated method routing adapter", liveStatus: "Method-based options continue using existing provider routing in live execution; demo figures are simulated.", adapterLabel: "DEMO simulated method routing adapter" },
    { optionKey: "provider_hosted:razorpay", label: "Razorpay", kind: "provider_hosted", logo: "/logos/razorpay.png", iconKey: "provider", description: "Complete payment on a simulated Razorpay-hosted checkout page.", displayOrder: 30, binding: { adapter: "provider_hosted", provider: "razorpay", providerFlow: "hosted_checkout", capabilityKey: "provider_hosted_checkout" }, flowKey: "provider_hosted:razorpay:hosted_checkout", recommended: false, simulationLabel: "DEMO simulated Razorpay hosted-checkout adapter", liveStatus: "Pinned Hyperswitch connector has no provider-hosted checkout flow for Razorpay; DEMO simulation only.", adapterLabel: "DEMO simulated Razorpay hosted-checkout adapter" },
    { optionKey: "provider_hosted:iatapay", label: "IATA Pay", kind: "provider_hosted", logo: "/logos/iata.png", iconKey: "provider", description: "Complete payment on a simulated IATA Pay-hosted checkout page.", displayOrder: 35, binding: { adapter: "provider_hosted", provider: "iatapay", providerFlow: "hosted_checkout", capabilityKey: "provider_hosted_checkout" }, flowKey: "provider_hosted:iatapay:hosted_checkout", recommended: false, simulationLabel: "DEMO simulated IATA Pay hosted-checkout adapter", liveStatus: "Live IATA Pay connector supports UPI collect via existing routing; standalone provider-hosted flow is demo-only.", adapterLabel: "DEMO simulated IATA Pay hosted-checkout adapter" },
    { optionKey: "provider_hosted:paypal", label: "PayPal", kind: "provider_hosted", logo: "/logos/paypal.svg", iconKey: "provider", description: "Complete payment on a simulated PayPal-hosted checkout page.", displayOrder: 40, binding: { adapter: "provider_hosted", provider: "paypal", providerFlow: "hosted_checkout", capabilityKey: "provider_hosted_checkout" }, flowKey: "provider_hosted:paypal:hosted_checkout", recommended: false, simulationLabel: "DEMO simulated PayPal hosted-checkout adapter", liveStatus: "Live onboarding and Nelabs provider-hosted adapter pending; demo uses a simulated adapter.", adapterLabel: "DEMO simulated PayPal hosted-checkout adapter" },
    { optionKey: "provider_hosted:alipay", label: "Alipay", kind: "provider_hosted", logo: null, iconKey: "alipay", description: "Complete payment on a simulated Alipay-hosted checkout page.", displayOrder: 50, binding: { adapter: "provider_hosted", provider: "alipay", providerFlow: "hosted_checkout", capabilityKey: "provider_hosted_checkout" }, flowKey: "provider_hosted:alipay:hosted_checkout", recommended: false, simulationLabel: "DEMO simulated Alipay hosted-checkout adapter", liveStatus: "No Alipay connector in pinned engine; demo uses a simulated provider-hosted adapter.", adapterLabel: "DEMO simulated Alipay hosted-checkout adapter" },
    { optionKey: "provider_hosted:wechat_pay", label: "WeChat Pay", kind: "provider_hosted", logo: null, iconKey: "wechat", description: "Complete payment on a simulated WeChat Pay-hosted checkout page.", displayOrder: 60, binding: { adapter: "provider_hosted", provider: "wechat_pay", providerFlow: "hosted_checkout", capabilityKey: "provider_hosted_checkout" }, flowKey: "provider_hosted:wechat_pay:hosted_checkout", recommended: false, simulationLabel: "DEMO simulated WeChat Pay hosted-checkout adapter", liveStatus: "No WeChat Pay connector in pinned engine; demo uses a simulated provider-hosted adapter.", adapterLabel: "DEMO simulated WeChat Pay hosted-checkout adapter" },
    { optionKey: "method:netbanking", label: "Netbanking", kind: "method", logo: null, iconKey: "bank", description: "Pay using internet banking through authorised provider routing.", displayOrder: 70, binding: { adapter: "method_routing", method: "netbanking", providerSelection: "existing_routing" }, flowKey: "method_routing:netbanking", recommended: false, simulationLabel: "DEMO simulated method routing adapter", liveStatus: "Method-based options continue using existing provider routing in live execution; demo figures are simulated.", adapterLabel: "DEMO simulated method routing adapter" },
    { optionKey: "provider_hosted:link", label: "Link", kind: "provider_hosted", logo: null, iconKey: "link", description: "Complete payment with a simulated saved Link account.", displayOrder: 80, binding: { adapter: "provider_hosted", provider: "link", providerFlow: "hosted_checkout", capabilityKey: "provider_hosted_checkout" }, flowKey: "provider_hosted:link:hosted_checkout", recommended: false, simulationLabel: "DEMO simulated Link hosted-checkout adapter", liveStatus: "No Link integration in pinned engine; demo uses a simulated provider-hosted adapter.", adapterLabel: "DEMO simulated Link hosted-checkout adapter" },
  ];
  return defs.map((d) => {
    const connected = CONNECTED.has(d.optionKey);
    return {
      optionKey: d.optionKey, label: d.label, kind: d.kind, logo: d.logo, iconKey: d.iconKey,
      description: d.description, displayOrder: d.displayOrder, rank: RANK_META[d.optionKey]!.rank,
      rankScore: RANK_META[d.optionKey]!.rankScore, available: connected, selectable: connected,
      recommended: d.recommended, reason: connected ? null : `Connect ${d.label} in Payment processors to use this payment option.`,
      demoOnly: true, simulationLabel: d.simulationLabel,
      demoProfile: profile(d.optionKey, d.liveStatus, d.adapterLabel), binding: d.binding, flowKey: d.flowKey,
    };
  }).sort((a, b) => a.rank - b.rank);
}

const SEED_CONNECTED = ["method:upi", "provider_hosted:iatapay", "provider_hosted:razorpay", "method:card", "method:netbanking"];
const CONNECTED_LABELS = ["UPI", "IATA Pay", "Razorpay", "Card", "Netbanking"];

function selectedFor(keys: string[]) {
  return options().filter((o) => keys.includes(o.optionKey)).map((o) => ({
    optionKey: o.optionKey, label: o.label, displayOrder: o.displayOrder, rank: o.rank, rankScore: o.rankScore,
    kind: o.kind, logo: o.logo, iconKey: o.iconKey, description: o.description, demoOnly: o.demoOnly, simulationLabel: o.simulationLabel,
    demoProfile: o.demoProfile, binding: o.binding, flowKey: o.flowKey,
  }));
}

function makePerformance(keys: string[]) {
  const sel = selectedFor(keys);
  let transactionCount = 0, weightedSuccess = 0, estimatedRevenueMinor = 0, processingCostMinor = 0;
  for (const o of sel) {
    const p = o.demoProfile!;
    transactionCount += p.transactionCount;
    weightedSuccess += p.successRatePct * p.transactionCount;
    estimatedRevenueMinor += p.transactionCount * 149900;
    processingCostMinor += p.transactionCount * (p.estimatedFeeMinor ?? 0);
  }
  const avgSuccess = transactionCount > 0 ? weightedSuccess / transactionCount : 0;
  return {
    estimated: true, simulated: true, currency: "INR",
    successRatePct: Math.round(avgSuccess * 100) / 100,
    failureRatePct: Math.round((100 - avgSuccess) * 100) / 100,
    transactionCount, effectiveFeePct: Math.round((processingCostMinor / Math.max(1, estimatedRevenueMinor)) * 100 * 1000) / 1000,
    estimatedRevenueMinor, processingCostMinor,
    estimatedProfitMinor: Math.max(0, estimatedRevenueMinor - processingCostMinor),
    note: "Estimated from simulated DEMO option volumes and a declared average ticket of ₹1,499. Processing cost uses simulated fee schedules; excludes taxes, refunds, chargebacks and other costs. Not actual merchant financials.",
  };
}

function makeCollaboration(keys: string[]) {
  const sel = selectedFor(keys);
  const methodRoutes = sel.filter((o) => o.kind === "method").map((o) => {
    const method = String(o.binding.method ?? "upi_collect");
    const providers = method === "upi_collect" ? ["Razorpay", "IATA Pay"] : ["Razorpay"];
    return {
      optionKey: o.optionKey, optionLabel: o.label, method, methodLabel: o.label, providers,
      note: "Existing provider routing selects a connected authorised provider; no provider name is shown beneath this customer option.",
    };
  });
  const hostedFlows = sel.filter((o) => o.kind === "provider_hosted").map((o) => ({
    optionKey: o.optionKey, optionLabel: o.label, provider: String(o.binding.provider ?? ""),
    providerLabel: o.label, flowKey: o.flowKey, adapterLabel: o.demoProfile!.adapterLabel,
    note: "Dedicated provider-hosted simulated adapter in DEMO; kept separate from method routing.",
  }));
  const roleMap = new Map<string, { providerKey: string; providerName: string; roles: string[] }>();
  const addRole = (providerKey: string, name: string, role: string) => {
    const existing = roleMap.get(providerKey) ?? { providerKey, providerName: name, roles: [] };
    if (!existing.roles.includes(role)) existing.roles.push(role);
    roleMap.set(providerKey, existing);
  };
  for (const route of methodRoutes) {
    for (const p of route.providers) addRole(p.toLowerCase().replace(/\s+/g, ""), p, `Method routing — ${route.methodLabel}`);
  }
  for (const flow of hostedFlows) {
    addRole(flow.provider, flow.providerLabel, `Provider-hosted checkout — ${flow.optionLabel} hosted flow`);
  }
  return {
    methodRoutes, hostedFlows, providerRoles: [...roleMap.values()],
    summary: "Customer sees each selected option as an independent choice. Method options route through existing connected provider routing; provider-hosted options use dedicated provider-hosted flows. A provider can serve both roles without creating duplicate customer options.",
  };
}

function makeProviderUsage(keys: string[]) {
  const sel = selectedFor(keys);
  const collab = makeCollaboration(keys);
  const roleMap = new Map(collab.providerRoles.map((r) => [r.providerKey, r.roles]));
  const providerNames: Record<string, string> = { razorpay: "Razorpay", iatapay: "IATA Pay" };
  type Acc = {
    providerKey: string; providerName: string; roles: string[];
    transactionCount: number; weightedSuccess: number;
    estimatedRevenueMinor: number; processingCostMinor: number;
    attributions: Array<{
      optionKey: string; optionLabel: string; mode: "method_routing" | "provider_hosted";
      flowKey: string; transactionCount: number; shareOfOptionPct: number; basis: string;
    }>;
  };
  const map = new Map<string, Acc>();
  const ensure = (providerKey: string): Acc => {
    const existing = map.get(providerKey);
    if (existing) return existing;
    const created: Acc = {
      providerKey,
      providerName: providerNames[providerKey] ?? providerKey,
      roles: [...(roleMap.get(providerKey) ?? [])],
      transactionCount: 0, weightedSuccess: 0, estimatedRevenueMinor: 0, processingCostMinor: 0, attributions: [],
    };
    map.set(providerKey, created);
    return created;
  };
  const add = (
    providerKey: string, option: any, count: number,
    mode: "method_routing" | "provider_hosted", shareOfOptionPct: number, basis: string,
  ) => {
    if (!providerKey || count <= 0) return;
    const acc = ensure(providerKey);
    acc.transactionCount += count;
    acc.weightedSuccess += option.demoProfile.successRatePct * count;
    acc.estimatedRevenueMinor += count * 149900;
    acc.processingCostMinor += count * (option.demoProfile.estimatedFeeMinor ?? 0);
    acc.attributions.push({
      optionKey: option.optionKey, optionLabel: option.label, mode, flowKey: option.flowKey,
      transactionCount: count, shareOfOptionPct: Math.round(shareOfOptionPct * 100) / 100, basis,
    });
  };
  for (const option of sel) {
    const count = option.demoProfile?.transactionCount ?? 0;
    if (count <= 0) continue;
    if (option.kind === "provider_hosted") {
      const providerKey = String(option.binding.provider ?? "");
      add(providerKey, option, count, "provider_hosted", 100,
        "Provider-hosted checkout — 100% of this option's simulated volume is attributed to the hosting provider.");
    } else if (option.kind === "method") {
      const method = String(option.binding.method ?? "");
      const providerKeys = method === "upi_collect" ? ["razorpay", "iatapay"] : ["razorpay"];
      const n = providerKeys.length;
      if (n === 0) continue;
      const base = Math.floor(count / n);
      const remainder = count - base * n;
      providerKeys.forEach((providerKey, index) => {
        const attributedCount = base + (index < remainder ? 1 : 0);
        const pct = Math.round((attributedCount / count) * 10000) / 100;
        add(providerKey, option, attributedCount, "method_routing", pct,
          n > 1
            ? `Method routing — ${option.label}: DEMO assumes an equal split (${pct}%) across ${n} connected providers.`
            : `Method routing — ${option.label}: only connected provider for this method, so 100% of simulated volume is attributed here.`);
      });
    }
  }
  const list = [...map.values()];
  const totalTx = list.reduce((n, p) => n + p.transactionCount, 0);
  const totalSuccess = list.reduce((n, p) => n + p.weightedSuccess, 0);
  const totalRevenue = list.reduce((n, p) => n + p.estimatedRevenueMinor, 0);
  const totalCost = list.reduce((n, p) => n + p.processingCostMinor, 0);
  const sorted = list.sort((a, b) => b.transactionCount - a.transactionCount || a.providerName.localeCompare(b.providerName));
  const top = sorted.find((p) => p.transactionCount > 0) ?? null;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return sorted.map((acc) => {
    const avgSuccess = acc.transactionCount > 0 ? acc.weightedSuccess / acc.transactionCount : 0;
    const volumeSharePct = totalTx > 0 ? r2((acc.transactionCount / totalTx) * 100) : 0;
    return {
      providerKey: acc.providerKey,
      providerName: acc.providerName,
      roles: acc.roles,
      transactionCount: acc.transactionCount,
      volumeSharePct,
      successRatePct: r2(avgSuccess),
      failureRatePct: acc.transactionCount > 0 ? r2(Math.max(0, 100 - avgSuccess)) : 0,
      estimatedRevenueMinor: acc.estimatedRevenueMinor,
      processingCostMinor: acc.processingCostMinor,
      contribution: {
        volumeSharePct,
        successfulSharePct: totalSuccess > 0 ? r2((acc.weightedSuccess / totalSuccess) * 100) : 0,
        processingCostSharePct: totalCost > 0 ? r2((acc.processingCostMinor / totalCost) * 100) : 0,
        estimatedRevenueSharePct: totalRevenue > 0 ? r2((acc.estimatedRevenueMinor / totalRevenue) * 100) : 0,
      },
      handlesMostTransactions: top !== null && acc.providerKey === top.providerKey,
      attributions: acc.attributions,
    };
  });
}

function makeSetup(
  id: string, name: string, kind: "ecommerce" | "offline" | "custom", kindLabel: string, description: string,
  version: number, keys: string[], history: StudioHistoryEntryFixture[], isActive: boolean, updatedAt: string,
): any {
  const selected = selectedFor(keys);
  return {
    id, name, kind, kindLabel, description, version,
    status: isActive ? "active" : "saved", isActive, active: isActive,
    updatedAt, updatedBy: "owner@nelabs.example",
    selectedOptionKeys: selected.map((o) => o.optionKey),
    selectedOptions: selected, optionCount: selected.length,
    history: history.map((h) => {
      const collab = makeCollaboration(h.optionKeys);
      return {
        ...h,
        selectedOptions: selectedFor(h.optionKeys),
        providerCombinations: {
          methodRoutes: collab.methodRoutes,
          hostedFlows: collab.hostedFlows,
          providerRoles: collab.providerRoles,
        },
      };
    }),
    performance: makePerformance(keys), collaboration: makeCollaboration(keys),
    providerUsage: makeProviderUsage(keys),
  };
}

type StudioHistoryEntryFixture = { version: number; appliedAt: string; appliedBy: string; optionKeys: string[]; change: string };

function setups() {
  const offlineKeys = ["method:upi", "provider_hosted:razorpay", "method:card"];
  const customKeys = ["method:upi", "provider_hosted:iatapay"];
  const list = [
    makeSetup("setup_demo_ecommerce", "E-commerce setup", "ecommerce", "E-commerce",
      "Online checkout providers and payment methods for your website and payment links.", 3, SEED_CONNECTED,
      [
        { version: 1, appliedAt: "2026-11-04T08:10:00.000Z", appliedBy: "owner@nelabs.example", optionKeys: ["method:upi"], change: "Initial checkout setup — UPI enabled." },
        { version: 2, appliedAt: "2026-11-21T11:45:00.000Z", appliedBy: "owner@nelabs.example", optionKeys: ["method:upi", "method:card"], change: "Card added as an independent checkout option." },
        { version: 3, appliedAt: "2026-12-14T09:30:00.000Z", appliedBy: "owner@nelabs.example", optionKeys: SEED_CONNECTED, change: "Connected provider options enabled for demo checkout." },
      ], true, "2026-12-14T09:30:00.000Z"),
    makeSetup("setup_demo_offline", "Offline setup", "offline", "Offline",
      "In-store payments and supported providers for counters, QR displays and point-of-sale.", 2, offlineKeys,
      [
        { version: 1, appliedAt: "2026-11-10T10:05:00.000Z", appliedBy: "owner@nelabs.example", optionKeys: ["method:upi", "method:card"], change: "In-store counter checkout created with UPI and Card." },
        { version: 2, appliedAt: "2026-12-02T11:15:00.000Z", appliedBy: "owner@nelabs.example", optionKeys: offlineKeys, change: "Razorpay hosted checkout added for in-store counter payments." },
      ], false, "2026-12-02T11:15:00.000Z"),
    makeSetup("setup_demo_custom", "Festival UPI-first", "custom", "Custom",
      "Merchant-defined UPI-first combination for seasonal campaigns and quick checkouts.", 1, customKeys,
      [
        { version: 1, appliedAt: "2026-12-08T14:20:00.000Z", appliedBy: "owner@nelabs.example", optionKeys: customKeys, change: "Custom setup created with UPI and IATA Pay." },
      ], false, "2026-12-08T14:20:00.000Z"),
  ];
  return list.map((setup) => ({
    ...setup,
    comparisonTags: setup.id === "setup_demo_ecommerce" ? ["Highest profit"]
      : setup.id === "setup_demo_custom" ? ["Highest success", "Lowest cost"] : [],
    comparisonRank: setup.id === "setup_demo_custom" ? 1 : setup.id === "setup_demo_ecommerce" ? 2 : 3,
    bestOverall: setup.id === "setup_demo_custom",
  }));
}

function payload(): any {
  const list = setups();
  const active = list.find((s) => s.isActive)!;
  return {
    source: "demo", available: true, environment: "demo", simulated: true,
    activeSetupKey: active.id, selectedSetupKey: active.id,
    configuration: active, setups: list,
    bestSetupId: "setup_demo_custom", bestSetupName: "Festival UPI-first",
    setupComparisonMethodology: "Best overall ranks setups on success rate (higher), effective processing fee (lower) and estimated merchant profit (higher); the lowest combined rank wins, with ties broken by higher success rate, lower cost and higher estimated profit.",
    options: options(),
    recommendedOptionKeys: ["method:upi", "method:card"],
    note: "DEMO environment only — Checkout Studio shows options from providers connected to this merchant workspace.",
  };
}

let applyBodies: Array<Record<string, unknown>> = [];
let applyResponder: (body: Record<string, unknown>) => Response = () => json({ source: "demo", error: "not_stubbed" }, 500);
let createBodies: Array<Record<string, unknown>> = [];
let createResponder: (body: Record<string, unknown>) => Response = () => json({ error: "not_stubbed" }, 500);
let activateCalls: string[] = [];
let activateResponder: (id: string) => Response = () => json({ error: "not_stubbed" }, 500);
let duplicateCalls: string[] = [];
let duplicateResponder: (id: string) => Response = () => json({ error: "not_stubbed" }, 500);

beforeEach(() => {
  applyBodies = [];
  createBodies = [];
  activateCalls = [];
  duplicateCalls = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url.endsWith("/api/configuration/setups") && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      createBodies.push(body);
      return createResponder(body);
    }
    if (url.includes("/api/configuration/setups/") && url.endsWith("/activate") && method === "POST") {
      const id = decodeURIComponent(url.split("/").slice(-2, -1)[0]!);
      activateCalls.push(id);
      return activateResponder(id);
    }
    if (url.includes("/api/configuration/setups/") && url.endsWith("/duplicate") && method === "POST") {
      const id = decodeURIComponent(url.split("/").slice(-2, -1)[0]!);
      duplicateCalls.push(id);
      return duplicateResponder(id);
    }
    if (url.includes("/api/configuration/apply")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      applyBodies.push(body);
      return applyResponder(body);
    }
    if (url.includes("/api/checkout-studio/demo/payments")) {
      return json({ source: "demo", environment: "demo", simulated: true, payments: [] });
    }
    if (url.includes("/api/configuration")) return json(payload());
    return json({});
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const mountStudio = () => render(
  <MemoryRouter initialEntries={["/checkout-studio"]}>
    <Routes><Route path="/checkout-studio" element={<CheckoutStudio />} /></Routes>
  </MemoryRouter>,
);

describe("Checkout Studio — options from connected providers only", () => {
  it("shows the customer preview first and organizes setups into one tabbed workspace", async () => {
    mountStudio();
    expect(screen.getByText("Loading Checkout Studio…")).toBeInTheDocument();
    expect(await screen.findByText("Preview — sample order")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Checkout Studio", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Demo environment")).toBeInTheDocument();
    expect(screen.getAllByText(/DEMO — simulated checkout/).length).toBeGreaterThan(0);
    expect(screen.getByText("E-commerce setup preview")).toBeInTheDocument();

    // The customer-facing setup preview card is the first content section on the page.
    const viewHeadings = Array.from(document.querySelectorAll(".studio-page h2")).map((e) => e.textContent);
    expect(viewHeadings.indexOf("E-commerce setup preview")).toBeGreaterThanOrEqual(0);
    expect(viewHeadings.indexOf("E-commerce setup preview")).toBeLessThan(viewHeadings.indexOf("Payment setup"));
    expect(viewHeadings.indexOf("E-commerce setup preview")).toBeLessThan(viewHeadings.indexOf("Selected setup"));
    expect(document.querySelector(".studio-layout-preview-first .studio-preview-card")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change options" })).toBeInTheDocument();
    expect(screen.getByText(/5 payment options active/)).toBeInTheDocument();

    const previewOptions = document.querySelectorAll(".studio-layout .studio-pay-option");
    expect(Array.from(previewOptions).map((o) => o.querySelector("strong")?.textContent)).toEqual(CONNECTED_LABELS);
    expect(previewOptions).toHaveLength(5);
    expect(document.querySelector(".studio-pay-list")?.textContent).not.toMatch(/via /i);
    expect(document.querySelectorAll(".studio-pay-option .studio-demo-tag")).toHaveLength(0);
    expect(document.querySelector(".studio-pay-list")?.textContent).not.toContain("DEMO");

    // Removed sections must not render anywhere in view mode.
    for (const removed of ["Provider overview", "Active checkout options", "Demo checkout simulator", "Not a live checkout"]) {
      expect(screen.queryByRole("heading", { name: removed })).toBeNull();
    }
    expect(screen.queryByTestId("demo-checkout-simulator")).toBeNull();
    expect(document.querySelectorAll(".studio-overview-card")).toHaveLength(0);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Handloom cotton kurta")).toBeInTheDocument();
    expect(screen.getByText(/DEMO preview — simulated options only/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Provider directory" })).toHaveAttribute("href", "/connectors/configuration");
    expect(screen.queryByRole("button", { name: /apply changes/i })).toBeNull();

    // One payment setup workspace with setup cards and tabs for evaluating a setup.
    expect(screen.getByRole("heading", { name: "Payment setup", level: 2 })).toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: "Setup workspace tabs" })).toBeInTheDocument();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent).map((t) => t?.replace(/\d+$/, ""))).toEqual([
      "Performance overview", "Provider combinations", "Setup comparison", "Setup history",
    ]);
    expect(screen.getByRole("tab", { name: "Performance overview" })).toHaveAttribute("aria-selected", "true");
    expect(document.querySelectorAll(".setup-card")).toHaveLength(3);
    expect(document.querySelector(".setup-side-name")?.textContent).toBe("E-commerce setup");
    expect(screen.getByRole("heading", { name: "Selected setup" })).toBeInTheDocument();

    // Performance overview: explicit simulated vs estimated distinction and consistent calculation.
    expect(screen.getByRole("heading", { name: "Performance overview", level: 3 })).toBeInTheDocument();
    const banner = document.querySelector(".setup-dashboard-banner");
    expect(banner?.textContent).toContain("Detailed performance dashboard");
    expect(banner?.textContent).toContain("E-commerce setup · Version 3 · Active setup · 5 payment options");
    const perf = makePerformance(SEED_CONNECTED);
    const perfPanel = document.querySelector(".setup-tab-panel")?.textContent ?? "";
    for (const label of ["Transaction success rate", "Failure rate", "Transaction volume", "Processing cost", "Estimated merchant profit"]) {
      expect(perfPanel).toContain(label);
    }
    expect(perfPanel).toContain("Simulated DEMO metrics — not live performance.");
    expect(perfPanel).toContain("No live performance data is connected for these demo setups.");
    expect(document.querySelectorAll(".setup-performance .setup-simulated-pill")).toHaveLength(3);
    expect(document.querySelectorAll(".setup-performance .setup-estimated-pill")).toHaveLength(2);
    expect(perfPanel).toContain(`${Number(perf.successRatePct.toFixed(2))}%`);
    expect(perfPanel).toContain(`${Number(perf.failureRatePct.toFixed(2))}%`);
    expect(perfPanel).toContain(perf.transactionCount.toLocaleString("en-IN"));
    expect(perfPanel).toContain("Calculation:");
    expect(perfPanel).toContain("Effective fee");
    expect(perfPanel).toContain("Estimated from simulated DEMO option volumes");
    expect(perfPanel).toContain("Before taxes, refunds, chargebacks and other operating costs");
    expect(document.querySelector(".setup-collaboration")).toBeNull();
    expect(document.querySelector(".setup-comparison")).toBeNull();
    expect(document.querySelector(".setup-history-section")).toBeNull();

    // Provider combinations tab: internal routing and hosted flows without duplicate customer options.
    await userEvent.click(screen.getByRole("tab", { name: "Provider combinations" }));
    expect(screen.getByRole("heading", { name: "Provider combinations", level: 3 })).toBeInTheDocument();
    const collab = document.querySelector(".setup-collaboration")?.textContent ?? "";
    expect(collab).toContain("Method-based routing");
    expect(collab).toContain("Provider-hosted checkout");
    expect(collab).toContain("via Razorpay, IATA Pay");
    expect(collab).toContain("provider_hosted:iatapay:hosted_checkout");
    expect(collab).toContain("Provider roles in this setup");
    expect(collab).toContain("Method routing — UPI");
    expect(collab).toContain("Provider-hosted checkout — IATA Pay hosted flow");
    expect(collab).toContain("no duplicate customer-facing options");
    expect(collab).toContain("Existing provider routing selects a connected authorised provider");
    expect(document.querySelector(".setup-performance")).toBeNull();

    // Setup comparison tab: best overall setup, tags and activation actions.
    await userEvent.click(screen.getByRole("tab", { name: "Setup comparison" }));
    expect(screen.getByRole("heading", { name: "Setup comparison", level: 3 })).toBeInTheDocument();
    const callout = document.querySelector(".setup-best-callout");
    expect(callout?.textContent).toContain("Best overall · DEMO");
    expect(callout?.textContent).toContain("Festival UPI-first");
    expect(callout?.textContent).toContain("lowest combined rank wins");
    expect(screen.getByRole("button", { name: "View best setup Festival UPI-first" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Activate best setup Festival UPI-first" })).toBeInTheDocument();
    const compareRows = document.querySelectorAll(".setup-compare-table tbody tr");
    expect(compareRows).toHaveLength(3);
    expect(compareRows[0]!.textContent).toContain("E-commerce setup");
    expect(compareRows[1]!.textContent).toContain("Offline setup");
    expect(compareRows[2]!.textContent).toContain("Festival UPI-first");
    expect(compareRows[2]!.className).toContain("is-best");
    const tagTexts = Array.from(document.querySelectorAll(".setup-best-tags span")).map((e) => e.textContent);
    expect(tagTexts).toContain("Best overall");
    expect(tagTexts).toContain("Highest profit");
    expect(tagTexts).toContain("Highest success");
    expect(tagTexts).toContain("Lowest cost");
    expect(document.querySelector(".setup-best-tags span.is-best")?.textContent).toBe("Best overall");
    expect(screen.getByRole("button", { name: "Select setup Offline setup in comparison" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Activate setup Offline setup in comparison" })).toBeInTheDocument();
    expect(document.querySelector(".setup-comparison")?.textContent).toContain("not live measured results");

    // Setup history tab: version records and safe read-only version inspection.
    await userEvent.click(screen.getByRole("tab", { name: /Setup history/ }));
    expect(screen.getByRole("heading", { name: "Setup History", level: 3 })).toBeInTheDocument();
    expect(document.querySelectorAll(".setup-history-entry")).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: /Inspect version \d/ })).toHaveLength(3);
    const historyText = document.querySelector(".setup-history-section")?.textContent ?? "";
    expect(historyText).toContain("Owner: owner@nelabs.example");
    expect(historyText).toContain("Method routing:");
    expect(historyText).toContain("Provider-hosted:");
    expect(historyText).toContain("UPI via Razorpay, IATA Pay");
    expect(historyText).toContain("provider_hosted:iatapay:hosted_checkout");
    expect(screen.getByText("Current · Active")).toBeInTheDocument();
    const previousEntry = document.querySelector(".setup-history-entry.is-previous");
    expect(previousEntry?.textContent).toContain("Version 2");
    expect(previousEntry?.textContent).toContain("Previous · last used");
    expect(document.querySelectorAll(".setup-history-entry.is-previous")).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Inspect version 2" }));
    const inspector = screen.getByRole("region", { name: "Version 2 read-only details" });
    expect(inspector).toHaveTextContent("Read-only version snapshot");
    expect(inspector).toHaveTextContent("Version 2");
    expect(inspector.textContent).toMatch(/Applied .*2026/);
    expect(inspector).toHaveTextContent("Owner owner@nelabs.example");
    expect(inspector).toHaveTextContent("Enabled payment methods and options");
    expect(inspector).toHaveTextContent("UPI");
    expect(inspector).toHaveTextContent("Card");
    expect(inspector).toHaveTextContent("Method-based routing: UPI via Razorpay, IATA Pay; Card via Razorpay");
    expect(inspector).toHaveTextContent("Provider-hosted checkout: None");
    expect(inspector).toHaveTextContent("Read-only inspection — viewing this version does not change the active setup, its current version or any draft.");
    // Inspecting never changes the active setup, its version, or renders an apply action.
    expect(document.querySelector(".studio-topbar h2")?.textContent).toBe("E-commerce setup");
    expect(document.querySelector(".studio-topbar .studio-version")?.textContent).toBe("Version 3");
    expect(document.querySelector(".studio-topbar .studio-active-pill")?.textContent).toContain("Active");
    expect(screen.queryByRole("button", { name: /apply changes/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save version" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Close version inspector" }));
    expect(screen.queryByRole("region", { name: "Version 2 read-only details" })).toBeNull();

    // Unconnected provider options stay hidden in DEMO view.
    expect(screen.queryByText("PayPal")).toBeNull();
    expect(screen.queryByText("Alipay")).toBeNull();
    expect(screen.queryByText("WeChat Pay")).toBeNull();
    expect(screen.queryByText("Link")).toBeNull();
  });

  it("offers only connected options in the editor, links to connect processors, and applies option_keys", async () => {
    applyResponder = (body) => {
      const next = payload();
      const keys = body.option_keys as string[];
      const selected = selectedFor(keys);
      const normalizedKeys = selected.map((o) => o.optionKey);
      const current = next.setups![0]!;
      const updated = {
        ...current,
        version: 4,
        selectedOptionKeys: normalizedKeys,
        selectedOptions: selected,
        optionCount: selected.length,
        history: [
          ...current.history,
          { version: 4, appliedAt: "2026-12-18T10:30:00.000Z", appliedBy: "owner@nelabs.example", optionKeys: normalizedKeys, change: "Applied checkout options." },
        ],
        performance: makePerformance(normalizedKeys),
        collaboration: makeCollaboration(normalizedKeys),
      };
      next.setups = next.setups!.map((s: any) => s.id === updated.id ? updated : s);
      next.configuration = updated;
      next.selectedSetupKey = updated.id;
      next.activeSetupKey = updated.id;
      return json({
        source: "demo", simulated: true, changed: true, setup_id: updated.id, setup_name: updated.name,
        summary: { added: [], removed: ["UPI", "Card"], optionKeys: normalizedKeys, flowKeys: [] }, view: next,
      });
    };
    mountStudio();
    await screen.findByText("Preview — sample order");
    await userEvent.click(screen.getByRole("button", { name: "Change options" }));

    expect(screen.getByText("Change payment options", { selector: "h2" })).toBeInTheDocument();
    expect(screen.getByText("Draft changes")).toBeInTheDocument();
    expect(screen.getByText("Draft preview — not applied")).toBeInTheDocument();

    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes).toHaveLength(5);
    for (const label of CONNECTED_LABELS) {
      expect(screen.getByRole("checkbox", { name: `Select payment option ${label}` })).toBeChecked();
    }
    for (const label of ["PayPal", "Alipay", "WeChat Pay", "Link"]) {
      expect(screen.queryByRole("checkbox", { name: `Select payment option ${label}` })).toBeNull();
    }
    expect(document.querySelectorAll(".studio-option-row")).toHaveLength(5);
    expect(document.querySelectorAll(".studio-option-row .studio-demo-tag")).toHaveLength(0);
    expect(document.querySelectorAll(".studio-option-choice .studio-demo-tag")).toHaveLength(0);
    expect(screen.getAllByText(/Demo profile & adapter details/).length).toBe(5);
    expect(screen.getByText(/Showing payment options from connected providers only/)).toBeInTheDocument();
    expect(screen.getByText(/Options are ordered by demo performance: higher success rate and lower estimated transaction fee/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "connect or disconnect processors" })).toHaveAttribute("href", "/connectors/payment-processors");
    // Removed sections are absent from edit mode too.
    for (const removed of ["Provider overview", "Active checkout options", "Demo checkout simulator", "Not a live checkout"]) {
      expect(screen.queryByRole("heading", { name: removed })).toBeNull();
    }
    expect(document.querySelectorAll(".studio-overview-card")).toHaveLength(0);
    expect(screen.queryByTestId("demo-checkout-simulator")).toBeNull();
    expect(screen.queryByText("After applying changes")).toBeNull();
    expect(screen.queryByText(/The preview shows exactly the options selected/)).toBeNull();
    expect(document.querySelectorAll(".studio-draft-summary")).toHaveLength(0);

    const apply = screen.getByRole("button", { name: "Apply changes" });
    expect(apply).toBeDisabled();
    expect(applyBodies).toHaveLength(0);

    await userEvent.click(screen.getByRole("checkbox", { name: "Select payment option UPI" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Select payment option Card" }));
    expect(screen.getByRole("checkbox", { name: "Select payment option UPI" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select payment option Card" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select payment option Razorpay" })).toBeChecked();
    expect(screen.getByText(/Unsaved selection — checkout is unchanged until you apply/)).toBeInTheDocument();
    expect(apply).toBeEnabled();
    const draftOptions = document.querySelectorAll(".studio-edit-preview .studio-pay-option");
    expect(Array.from(draftOptions).map((o) => o.querySelector("strong")?.textContent)).toEqual(["IATA Pay", "Razorpay", "Netbanking"]);
    expect(applyBodies).toHaveLength(0);

    await userEvent.click(apply);
    await waitFor(() => expect(applyBodies).toHaveLength(1));
    expect(applyBodies[0]).toEqual({ setup_id: "setup_demo_ecommerce", option_keys: ["provider_hosted:iatapay", "provider_hosted:razorpay", "method:netbanking"] });
    expect(applyBodies[0]).not.toHaveProperty("methods");
    expect(applyBodies[0]).not.toHaveProperty("providers");
    expect(await screen.findByText(/Checkout updated to version 4/)).toBeInTheDocument();
    expect(screen.getByText(/Future checkouts will use 3 configured payment options/)).toBeInTheDocument();
    const activeOptions = document.querySelectorAll(".studio-layout .studio-pay-option");
    expect(Array.from(activeOptions).map((o) => o.querySelector("strong")?.textContent)).toEqual(["IATA Pay", "Razorpay", "Netbanking"]);
    expect(screen.queryByRole("heading", { name: "Provider overview" })).toBeNull();
    expect(screen.queryByTestId("demo-checkout-simulator")).toBeNull();
  });

  it("selects another setup, updates overview/preview/history, and activates it", async () => {
    activateResponder = (id) => {
      const next = payload();
      const target = next.setups!.find((s: any) => s.id === id)!;
      next.setups = next.setups!.map((s: any) => ({ ...s, isActive: s.id === id, active: s.id === id, status: s.id === id ? "active" : "saved" }));
      next.activeSetupKey = id;
      next.selectedSetupKey = id;
      next.configuration = next.setups!.find((s: any) => s.id === id) ?? target;
      return json({ source: "demo", simulated: true, setup_id: id, setup_name: target.name, view: next });
    };
    mountStudio();
    await screen.findByText("Preview — sample order");

    await userEvent.click(screen.getByRole("button", { name: "View setup Offline setup" }));
    expect(document.querySelector(".studio-topbar h2")?.textContent).toBe("Offline setup");
    expect(screen.getByText("Saved setup")).toBeInTheDocument();
    const previewLabels = Array.from(document.querySelectorAll(".studio-layout .studio-pay-option strong")).map((e) => e.textContent);
    expect(previewLabels).toEqual(["UPI", "Razorpay", "Card"]);
    expect(document.querySelector(".setup-performance")?.textContent).toContain("Offline setup");
    expect(document.querySelector(".setup-card.is-selected h3")?.textContent).toBe("Offline setup");
    expect(document.querySelector(".setup-history-entry")).toBeNull();

    await userEvent.click(screen.getByRole("tab", { name: "Provider combinations" }));
    expect(document.querySelector(".combo-flow-list")?.textContent).not.toContain("Netbanking");
    expect(document.querySelector(".setup-collaboration")?.textContent).toContain("via Razorpay");
    await userEvent.click(screen.getByRole("tab", { name: /Setup history/ }));
    expect(document.querySelectorAll(".setup-history-entry")).toHaveLength(2);
    // Setup History count reflects payment setups, not this setup's version count.
    expect(document.querySelector(".setup-history-count")?.textContent).toBe("3 setups");
    expect(screen.getByRole("tab", { name: /Setup history/ }).textContent).toContain("3");
    expect(screen.queryByText("Current · Active")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Activate selected setup Offline setup" }));
    await waitFor(() => expect(activateCalls).toEqual(["setup_demo_offline"]));
    expect(await screen.findByText(/is now the active DEMO checkout setup/)).toBeInTheDocument();
    expect(document.querySelector('[data-setup-id="setup_demo_offline"]')?.className).toContain("is-active");
    expect(screen.queryByRole("button", { name: "Activate selected setup Offline setup" })).toBeNull();
    expect(screen.getByText("Current · Active")).toBeInTheDocument();
  });

  it("shows connected provider cards and opens a provider performance page with contribution to the combination", async () => {
    mountStudio();
    await screen.findByText("Preview — sample order");

    // Returning to the E-commerce setup from comparison opens its dashboard with the provider overview.
    await userEvent.click(screen.getByRole("tab", { name: "Setup comparison" }));
    await userEvent.click(screen.getByRole("button", { name: "Open E-commerce setup performance dashboard" }));
    expect(screen.getByRole("tab", { name: "Performance overview" })).toHaveAttribute("aria-selected", "true");

    const usage = makeProviderUsage(SEED_CONNECTED);
    expect(usage.map((p) => [p.providerKey, p.providerName, p.transactionCount, p.handlesMostTransactions])).toEqual([
      ["razorpay", "Razorpay", 33986, true],
      ["iatapay", "IATA Pay", 17905, false],
    ]);
    const rzp = usage[0]!;
    const iata = usage[1]!;
    const pct = (value: number) => `${Number(value.toFixed(2))}%`;

    const overview = screen.getByRole("region", { name: "Setup overview connected providers" });
    expect(overview).toHaveTextContent("Setup overview");
    expect(overview).toHaveTextContent("Only connected providers are shown");
    expect(overview).toHaveTextContent("2 connected providers");
    expect(overview.querySelectorAll(".provider-usage-card")).toHaveLength(2);
    const rzpCard = screen.getByRole("button", { name: "Open provider performance for Razorpay" });
    expect(rzpCard.className).toContain("is-top");
    expect(rzpCard).toHaveTextContent("Most transactions");
    expect(rzpCard).toHaveTextContent("33,986");
    expect(rzpCard).toHaveTextContent(pct(rzp.volumeSharePct));
    expect(rzpCard).toHaveTextContent(pct(rzp.successRatePct));
    const iataCard = screen.getByRole("button", { name: "Open provider performance for IATA Pay" });
    expect(iataCard.className).not.toContain("is-top");
    expect(iataCard).not.toHaveTextContent("Most transactions");
    expect(iataCard).toHaveTextContent("17,905");
    expect(iataCard).toHaveTextContent(pct(iata.volumeSharePct));
    // Only connected providers appear; unconnected provider names are absent.
    for (const absent of ["PayPal", "Alipay", "WeChat Pay", "Link"]) {
      expect(overview).not.toHaveTextContent(absent);
    }

    const combo = screen.getByRole("region", { name: "Combination performance" });
    expect(combo).toHaveTextContent("Combination performance");
    for (const label of ["Transaction success rate", "Failure rate", "Transaction volume", "Processing cost", "Estimated merchant profit"]) {
      expect(combo).toHaveTextContent(label);
    }
    expect(combo).toHaveTextContent("Razorpay");
    expect(combo).toHaveTextContent("handles the most transactions — 33,986 simulated payments");
    expect(combo).toHaveTextContent(`${pct(rzp.volumeSharePct)} of combination volume`);
    expect(screen.getByRole("button", { name: "View provider details for Razorpay" })).toBeInTheDocument();
    expect(combo).toHaveTextContent("Estimated DEMO metrics:");

    // Provider details level.
    await userEvent.click(rzpCard);
    const detail = screen.getByRole("region", { name: "Razorpay provider performance" });
    expect(screen.getByRole("tab", { name: "Performance overview" })).toHaveAttribute("aria-selected", "true");
    expect(document.querySelector(".studio-topbar h2")?.textContent).toBe("E-commerce setup");
    expect(detail).toHaveTextContent("Provider details");
    expect(detail).toHaveTextContent("Razorpay performance");
    expect(detail).toHaveTextContent("Handles most transactions");
    expect(detail).toHaveTextContent("Simulated DEMO provider attribution — not live provider performance.");
    expect(detail).toHaveTextContent("33,986");
    expect(detail).toHaveTextContent(pct(rzp.successRatePct));
    expect(detail).toHaveTextContent(pct(rzp.failureRatePct));
    expect(detail).toHaveTextContent(`${pct(rzp.contribution.processingCostSharePct)} of combination cost`);
    expect(detail.querySelector(".setup-metric-contribution")?.textContent).toContain(`${pct(rzp.contribution.volumeSharePct)}`);
    expect(detail.querySelector(".setup-metric-contribution")?.textContent).toContain("of combination transaction volume");
    for (const label of ["Transaction volume", "Success rate", "Failure rate", "Processing cost", "Contribution to combination"]) {
      expect(detail.querySelector(".provider-metrics")?.textContent).toContain(label);
    }
    const contribution = screen.getByRole("region", { name: "Contribution to overall combination" });
    expect(contribution).toHaveTextContent("Transaction volume");
    expect(contribution).toHaveTextContent("Successful transactions");
    expect(contribution).toHaveTextContent("Processing cost");
    expect(contribution).toHaveTextContent("Estimated payment value");
    expect(contribution).toHaveTextContent(`${pct(rzp.contribution.successfulSharePct)}`);
    expect(contribution).toHaveTextContent(`${pct(rzp.contribution.processingCostSharePct)}`);
    expect(contribution).toHaveTextContent(`${pct(rzp.contribution.estimatedRevenueSharePct)}`);
    expect(contribution).toHaveTextContent("33,986 of 51,891 simulated payments");
    expect(screen.getAllByRole("progressbar")).toHaveLength(4);
    const attribution = screen.getByRole("region", { name: "Simulated volume attribution" });
    expect(attribution.querySelectorAll(".provider-attribution-row")).toHaveLength(4);
    expect(attribution).toHaveTextContent("How simulated volume is attributed");
    expect(attribution).toHaveTextContent("Each customer-facing option contributes once");
    expect(attribution).toHaveTextContent("Method routing");
    expect(attribution).toHaveTextContent("Provider-hosted");
    expect(attribution).toHaveTextContent("9,210 simulated payments");
    expect(attribution).toHaveTextContent("50% of option volume");
    expect(attribution).toHaveTextContent("8,676 simulated payments");
    expect(attribution).toHaveTextContent("100% of option volume");
    expect(attribution).toHaveTextContent("equal split (50%) across 2 connected providers");
    expect(screen.getAllByRole("button", { name: "Back to combination performance" }).length).toBeGreaterThanOrEqual(1);

    // Back returns to the combination dashboard.
    await userEvent.click(screen.getAllByRole("button", { name: "Back to combination performance" })[0]!);
    expect(screen.getByRole("region", { name: "Setup overview connected providers" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Razorpay provider performance" })).toBeNull();

    // IATA Pay is also clickable and shows its own detail metrics and contribution.
    await userEvent.click(screen.getByRole("button", { name: "Open provider performance for IATA Pay" }));
    const iataDetail = screen.getByRole("region", { name: "IATA Pay provider performance" });
    expect(iataDetail).toHaveTextContent("Connected provider");
    expect(iataDetail).not.toHaveTextContent("Handles most transactions");
    expect(iataDetail).toHaveTextContent("17,905");
    expect(iataDetail).toHaveTextContent(pct(iata.successRatePct));
    expect(iataDetail).toHaveTextContent(pct(iata.failureRatePct));
    expect(iataDetail).toHaveTextContent("8,695 simulated payments");
    expect(iataDetail).toHaveTextContent("Provider-hosted");
    // Clicking the Performance overview tab exits the provider detail cleanly.
    await userEvent.click(screen.getByRole("tab", { name: "Performance overview" }));
    expect(screen.getByRole("region", { name: "Setup overview connected providers" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "IATA Pay provider performance" })).toBeNull();
  });

  it("opens a setup's detailed performance dashboard when its setup card is clicked or activated from another tab", async () => {
    mountStudio();
    await screen.findByText("Preview — sample order");

    // Start on comparison so selecting a setup must actively open its dashboard tab.
    await userEvent.click(screen.getByRole("tab", { name: "Setup comparison" }));
    expect(screen.getByRole("tab", { name: "Setup comparison" })).toHaveAttribute("aria-selected", "true");
    const offlineCard = screen.getByRole("button", { name: "Open Offline setup performance dashboard" });
    expect(offlineCard).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(offlineCard);

    expect(screen.getByRole("tab", { name: "Performance overview" })).toHaveAttribute("aria-selected", "true");
    expect(document.querySelector(".studio-topbar h2")?.textContent).toBe("Offline setup");
    expect(document.querySelector(".setup-card.is-selected .setup-card-open-hint")?.textContent).toContain("Performance dashboard open");
    expect(document.querySelector(".setup-card.is-selected .setup-card-select")?.getAttribute("aria-pressed")).toBe("true");
    const offlinePanel = document.querySelector(".setup-performance");
    expect(offlinePanel?.textContent).toContain("Detailed performance dashboard");
    expect(offlinePanel?.textContent).toContain("Offline setup");
    expect(offlinePanel?.textContent).toContain("Offline setup · Version 2 · Saved setup");
    for (const label of ["Transaction success rate", "Failure rate", "Transaction volume", "Processing cost", "Estimated merchant profit"]) {
      expect(offlinePanel?.textContent).toContain(label);
    }
    expect(Array.from(document.querySelectorAll(".studio-layout .studio-pay-option strong")).map((e) => e.textContent)).toEqual(["UPI", "Razorpay", "Card"]);
    expect(document.querySelector(".setup-comparison")).toBeNull();

    // Keyboard activation works for setup cards too.
    const ecommerceCard = screen.getByRole("button", { name: "Open E-commerce setup performance dashboard" });
    ecommerceCard.focus();
    await userEvent.keyboard("{Enter}");
    expect(document.querySelector(".studio-topbar h2")?.textContent).toBe("E-commerce setup");
    expect(screen.getByRole("tab", { name: "Performance overview" })).toHaveAttribute("aria-selected", "true");
    expect(ecommerceCard).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector(".setup-performance")?.textContent).toContain("E-commerce setup · Version 3 · Active setup");

    // Viewing the best setup from comparison opens that setup's dashboard as well.
    await userEvent.click(screen.getByRole("tab", { name: "Setup comparison" }));
    await userEvent.click(screen.getByRole("button", { name: "View best setup Festival UPI-first" }));
    expect(screen.getByRole("tab", { name: "Performance overview" })).toHaveAttribute("aria-selected", "true");
    expect(document.querySelector(".studio-topbar h2")?.textContent).toBe("Festival UPI-first");
    expect(document.querySelector(".setup-performance")?.textContent).toContain("Festival UPI-first");
    expect(document.querySelector(".setup-performance")?.textContent).toContain("Festival UPI-first · Version 1 · Saved setup");
  });

  it("presents provider combinations with option routing, provider contribution, profit and cross-combination comparison", async () => {
    mountStudio();
    await screen.findByText("Preview — sample order");

    await userEvent.click(screen.getByRole("tab", { name: "Provider combinations" }));
    const collab = screen.getByRole("region", { name: "Provider combinations" });
    expect(collab).toHaveTextContent("Providers in this combination");
    expect(collab).toHaveTextContent("How payment options reach providers");
    expect(collab).toHaveTextContent("UPI · handled by a connected provider");
    expect(collab).toHaveTextContent("Razorpay checkout page");
    expect(collab).toHaveTextContent("Equal DEMO split");
    expect(collab).toHaveTextContent("Provider contribution");
    expect(collab).toHaveTextContent("Est. profit contribution");
    expect(collab).toHaveTextContent("Most transactions");
    expect(collab).toHaveTextContent("65.43% of combination profit");
    expect(collab).toHaveTextContent("Compare all provider combinations");
    expect(collab).toHaveTextContent("Festival UPI-first performs best overall in DEMO");
    expect(collab).toHaveTextContent("Simulated DEMO");
    expect(collab).not.toHaveTextContent("PayPal");
    expect(document.querySelectorAll(".combo-compare-card")).toHaveLength(3);
    expect(document.querySelectorAll(".combo-flow-card")).toHaveLength(5);
    expect(document.querySelectorAll(".combo-provider-card")).toHaveLength(2);
    // Detailed routing and provider roles stay available without cluttering the first view.
    const details = document.querySelector(".setup-routing-details") as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.open).toBe(false);

    // Compare another combination in place — stays on Provider combinations.
    await userEvent.click(screen.getByRole("button", { name: "View combination Offline setup" }));
    expect(document.querySelector(".studio-topbar h2")?.textContent).toBe("Offline setup");
    expect(screen.getByRole("tab", { name: "Provider combinations" })).toHaveAttribute("aria-selected", "true");
    expect(document.querySelector(".combo-flow-list")?.textContent).not.toContain("Netbanking");
    expect(document.querySelector(".combo-flow-list")?.textContent).toContain("Razorpay checkout page");
  });

  it("opens a dedicated provider detail view with identity, profits, method performance, fees and back navigation", async () => {
    mountStudio();
    await screen.findByText("Preview — sample order");
    await userEvent.click(screen.getByRole("tab", { name: "Provider combinations" }));
    await userEvent.click(screen.getByRole("button", { name: "Open provider details for Razorpay in combination" }));

    const detail = screen.getByRole("region", { name: "Razorpay provider performance" });
    expect(detail).toHaveTextContent("Razorpay");
    expect(screen.getByRole("tab", { name: "Performance overview" })).toHaveAttribute("aria-selected", "true");

    const identity = screen.getByRole("region", { name: "Razorpay connection and capabilities" });
    expect(identity).toHaveTextContent("Connected · DEMO");
    expect(identity).toHaveTextContent("Demo — simulated");
    expect(identity).toHaveTextContent("Method routing — UPI");
    expect(identity).toHaveTextContent("Provider-hosted checkout — Razorpay hosted flow");

    const profit = screen.getByRole("region", { name: "Estimated profit contribution" });
    expect(profit).toHaveTextContent("₹5.00 Cr");
    expect(profit).toHaveTextContent("% of combination estimated profit");

    const impact = screen.getByRole("region", { name: "Impact on overall combination" });
    expect(impact).toHaveTextContent("carries 65.49% of simulated transaction volume");
    expect(impact).toHaveTextContent("65.43% of the combination total");

    const methods = screen.getByRole("region", { name: "Razorpay performance by payment method" });
    expect(methods).toHaveTextContent("Provider-wide simulated success rate 90.81%");
    expect(methods.querySelectorAll("tbody tr")).toHaveLength(4);
    expect(methods).toHaveTextContent("Est. cost");
    expect(methods.querySelectorAll('.provider-mode-pill')).toHaveLength(4);

    const fees = screen.getByRole("region", { name: "Razorpay fees and configuration" });
    expect(fees).toHaveTextContent("2.0% per transaction (simulated schedule)");
    expect(fees).toHaveTextContent("Simulated fee schedule");
    expect(fees).toHaveTextContent("T+1 to registered bank account (simulated)");
    expect(fees).toHaveTextContent("Simulated DEMO");

    await userEvent.click(screen.getByRole("button", { name: "Back to combination performance" }));
    expect(screen.getByRole("region", { name: "Setup overview connected providers" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Razorpay provider performance" })).toBeNull();
    // Read-only: no checkout mutation control appears on provider detail or combinations.
    expect(screen.queryByRole("button", { name: /apply changes/i })).toBeNull();
  });

  it("creates a custom setup from the configuration form with validation and selects it", async () => {
    createResponder = () => json({ source: "demo", error: "duplicate_setup_name", message: "A setup with that name already exists." }, 422);
    mountStudio();
    await screen.findByText("Preview — sample order");

    expect(screen.getByRole("button", { name: "Create New Setup" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Create New Setup" }));
    expect(screen.getByRole("heading", { name: "Create New Setup" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Setup name"), "E-commerce setup");
    expect(screen.getByRole("radio", { name: "Setup type Custom" })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Create setup" }));
    await waitFor(() => expect(createBodies).toHaveLength(1));
    expect(createBodies[0]).toMatchObject({
      name: "E-commerce setup", kind: "custom", description: "",
      option_keys: ["method:upi", "provider_hosted:iatapay", "provider_hosted:razorpay", "method:card", "method:netbanking"],
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("A setup with that name already exists.");
    expect(screen.getByRole("heading", { name: "Create New Setup" })).toBeInTheDocument();

    createResponder = (body) => {
      const next = payload();
      const keys = body.option_keys as string[];
      const selected = selectedFor(keys);
      const newSetup = makeSetup(
        "setup_demo_new", String(body.name), "custom", "Custom",
        String(body.description || "Merchant-defined combination of providers and payment methods."), 1, keys,
        [{
          version: 1, appliedAt: "2026-12-18T11:00:00.000Z", appliedBy: "owner@nelabs.example",
          optionKeys: selected.map((o) => o.optionKey), change: `Created Custom — ${body.name}.`,
        }],
        false, "2026-12-18T11:00:00.000Z",
      );
      next.setups = [...next.setups!, newSetup];
      next.selectedSetupKey = newSetup.id;
      return json({ source: "demo", simulated: true, setup_id: newSetup.id, setup_name: newSetup.name, view: next }, 201);
    };
    await userEvent.clear(screen.getByLabelText("Setup name"));
    await userEvent.type(screen.getByLabelText("Setup name"), "Weekend counter");
    await userEvent.type(screen.getByLabelText("Setup description"), "Weekend in-store QR combination.");
    for (const label of ["IATA Pay", "Card", "Netbanking"]) {
      await userEvent.click(screen.getByRole("checkbox", { name: `Include payment option ${label}` }));
    }
    await userEvent.click(screen.getByRole("button", { name: "Create setup" }));
    await waitFor(() => expect(createBodies).toHaveLength(2));
    expect(createBodies[1]).toEqual({
      name: "Weekend counter", kind: "custom", description: "Weekend in-store QR combination.",
      option_keys: ["method:upi", "provider_hosted:razorpay"],
    });
    expect(await screen.findByText(/created in DEMO with version 1/)).toBeInTheDocument();
    expect(document.querySelectorAll(".setup-card")).toHaveLength(4);
    expect(document.querySelector(".studio-topbar h2")?.textContent).toBe("Weekend counter");
    expect(screen.getByText("Saved setup")).toBeInTheDocument();
    expect(document.querySelector(".setup-side-name")?.textContent).toBe("Weekend counter");
    expect(screen.queryByRole("heading", { name: "Create New Setup" })).toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: "Provider combinations" }));
    expect(document.querySelector(".setup-collaboration")?.textContent).toContain("provider_hosted:razorpay:hosted_checkout");
    await userEvent.click(screen.getByRole("tab", { name: /Setup history/ }));
    expect(document.querySelectorAll(".setup-history-entry")).toHaveLength(1);
    expect(document.querySelector(".setup-history-entry")?.textContent).toContain("Version 1");
  });

  it("duplicates a setup into a new custom combination", async () => {
    duplicateResponder = (id) => {
      const next = payload();
      const source = next.setups!.find((s: any) => s.id === id)!;
      const copy = makeSetup(
        "setup_demo_copy", `${source.name} copy`, source.kind ?? "custom", source.kindLabel ?? "Custom",
        source.description ?? "", 1, source.selectedOptionKeys,
        [{
          version: 1, appliedAt: "2026-12-18T11:10:00.000Z", appliedBy: "owner@nelabs.example",
          optionKeys: source.selectedOptionKeys, change: `Duplicated from ${source.name} (version ${source.version}).`,
        }],
        false, "2026-12-18T11:10:00.000Z",
      );
      next.setups = [...next.setups!, copy];
      next.selectedSetupKey = copy.id;
      return json({ source: "demo", simulated: true, setup_id: copy.id, setup_name: copy.name, view: next }, 201);
    };
    mountStudio();
    await screen.findByText("Preview — sample order");
    await userEvent.click(screen.getByRole("button", { name: "Duplicate setup E-commerce setup" }));
    await waitFor(() => expect(duplicateCalls).toEqual(["setup_demo_ecommerce"]));
    expect(await screen.findByText(/Setup duplicated as “E-commerce setup copy” with version 1/)).toBeInTheDocument();
    expect(document.querySelectorAll(".setup-card")).toHaveLength(4);
    expect(document.querySelector(".studio-topbar h2")?.textContent).toBe("E-commerce setup copy");
    await userEvent.click(screen.getByRole("tab", { name: /Setup history/ }));
    expect(document.querySelectorAll(".setup-history-entry")).toHaveLength(1);
    expect(document.querySelectorAll(".setup-history-entry")[0]?.textContent).toContain("Duplicated from E-commerce setup (version 3)");
  });

  it("warns and disables Apply when no connected payment option is selected", async () => {
    mountStudio();
    await screen.findByText("Preview — sample order");
    await userEvent.click(screen.getByRole("button", { name: "Change options" }));
    for (const label of CONNECTED_LABELS) {
      await userEvent.click(screen.getByRole("checkbox", { name: `Select payment option ${label}` }));
    }
    expect(screen.getByText("No payment options configured")).toBeInTheDocument();
    expect(screen.queryByText(/After applying changes/)).toBeNull();
    expect(screen.getByRole("button", { name: "Apply changes" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Use recommended" })).toBeEnabled();
  });

  it("shows the server refusal without clearing the draft when Apply fails", async () => {
    applyResponder = () => json({ source: "demo", error: "invalid_configuration", message: "UPI cannot be selected: No connected, authorised provider is available for UPI." }, 422);
    mountStudio();
    await screen.findByText("Preview — sample order");
    await userEvent.click(screen.getByRole("button", { name: "Change options" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Select payment option Netbanking" }));
    await userEvent.click(screen.getByRole("button", { name: "Apply changes" }));
    expect((await screen.findAllByRole("alert")).some((el) => /No connected, authorised provider is available for UPI/.test(el.textContent ?? ""))).toBe(true);
    expect(screen.getByText("Draft changes")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select payment option Netbanking" })).not.toBeChecked();
    expect(document.querySelectorAll(".studio-edit-preview .studio-pay-option strong")).toHaveLength(4);
  });

  it("can use the recommended setup and load a previous setup into the draft", async () => {
    mountStudio();
    await screen.findByText("Preview — sample order");
    await userEvent.click(screen.getByRole("button", { name: "Change options" }));
    const previousCard = document.querySelector(".studio-history-card.is-previous");
    expect(previousCard?.textContent).toContain("Version 2");
    expect(previousCard?.textContent).toContain("Previous · last used");
    expect(document.querySelectorAll(".studio-history-card.is-previous")).toHaveLength(1);
    const apply = screen.getByRole("button", { name: "Apply changes" });
    expect(apply).toBeDisabled();
    expect(screen.getByRole("button", { name: "Use recommended" })).toBeEnabled();

    await userEvent.click(screen.getByRole("button", { name: "Use recommended" }));
    expect(screen.getByRole("checkbox", { name: "Select payment option UPI" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select payment option Card" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select payment option Razorpay" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select payment option Netbanking" })).not.toBeChecked();
    expect(apply).toBeEnabled();
    expect(applyBodies).toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: "Change options" }));
    const loadButtons = screen.getAllByRole("button", { name: "Use setup" });
    expect(loadButtons).toHaveLength(2);
    await userEvent.click(loadButtons[loadButtons.length - 1]!);
    expect(screen.getByRole("checkbox", { name: "Select payment option UPI" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select payment option Card" })).not.toBeChecked();
    expect(document.querySelectorAll(".studio-edit-preview .studio-pay-option strong")).toHaveLength(1);
    expect(applyBodies).toHaveLength(0);
  });

  it("shows an honest unavailable state in live mode and never shows demo options as live", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({
      source: "live", available: false,
      reason: "Checkout configuration is demo-only in this build. Live configuration storage and eligibility wiring are not implemented yet, so no provider options are shown as active.",
      configuration: null, options: [],
    })));
    mountStudio();
    expect(await screen.findByText("Checkout Studio is not available in live mode yet")).toBeInTheDocument();
    expect(screen.getByText(/Live configuration storage and eligibility wiring are not implemented yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Provider directory" })).toHaveAttribute("href", "/connectors/configuration");
    expect(screen.queryByText("Preview — sample order")).toBeNull();
    expect(screen.queryByRole("button", { name: /apply changes/i })).toBeNull();
    expect(screen.queryByTestId("demo-checkout-simulator")).toBeNull();
  });
});

describe("Home spotlight cards", () => {
  it("introduces Checkout Studio like a unified checkout test card and links to the real studio route", () => {
    render(
      <MemoryRouter>
        <HomeSpotlight studioStatus={{ text: "Active setup · 5 payment options · v3", tone: "ok" }} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Integrate a Processor" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Connect Processors" })).toHaveAttribute("href", "/connectors/payment-processors");
    expect(screen.getByText("Try your unified checkout")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Checkout Studio" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Checkout Studio" })).toHaveAttribute("href", "/checkout-studio");
    expect(screen.getByTestId("checkout-studio-status")).toHaveTextContent("Active setup · 5 payment options · v3");
  });

  it("shows a neutral loading/unavailable status without inventing a checkout count", () => {
    render(
      <MemoryRouter>
        <HomeSpotlight studioStatus={{ text: "Loading checkout setup…", tone: "loading" }} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("checkout-studio-status")).toHaveTextContent("Loading checkout setup…");
    expect(screen.getByTestId("checkout-studio-status")).not.toHaveTextContent(/\d+ payment options/);
  });
});
