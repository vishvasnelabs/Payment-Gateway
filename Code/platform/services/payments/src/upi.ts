/**
 * P7 7.1 — UPI intent and QR, rendered from provider-issued data only.
 *
 * The temptation this module refuses is the obvious one: assembling a UPI intent
 * ourselves, "upi://pay?pa=...&am=...". It looks identical to the provider's and
 * is completely untrustworthy — we would be inventing a payee, an amount and a
 * transaction reference, and a customer's bank would act on our guess. Every
 * string this module returns must be byte-identical to what the engine returned.
 */

import { factsFor, isUsable, blockedReason, type UpiFlow } from "./upi_capability.js";

export type { UpiFlow };

/**
 * Three states, because two would hide the interesting case: a flow the engine
 * declares and this deployment still cannot serve ("blocked").
 */
export type FlowStatus = "usable" | "blocked" | "absent";

export function capabilityOf(provider: string): Record<UpiFlow, FlowStatus> {
  const f = factsFor(provider);
  const status = (flow: UpiFlow): FlowStatus => {
    const facts = f[flow];
    if (facts.usable) return "usable";
    return facts.declared || facts.configured ? "blocked" : "absent";
  };
  return { collect: status("collect"), intent: status("intent"), qr: status("qr") };
}

export class UnsupportedUpiFlow extends Error {
  constructor(provider: string, flow: UpiFlow, status: FlowStatus, reason: string) {
    super(`${provider} cannot serve UPI ${flow} (${status})${reason ? `: ${reason}` : ""}`);
    this.name = "UnsupportedUpiFlow";
    this.status = status;
    this.reason = reason;
  }
  readonly status: FlowStatus;
  readonly reason: string;
}

export class MissingProviderData extends Error {
  constructor(what: string) {
    super(`provider did not supply ${what}; refusing to invent it`);
    this.name = "MissingProviderData";
  }
}

export class ExpiredProviderData extends Error {
  constructor(what: string) {
    super(`${what} has expired`);
    this.name = "ExpiredProviderData";
  }
}

export class AmountMismatch extends Error {
  constructor(providerAmount: string, amountMinor: number) {
    super(`provider intent carries am=${providerAmount}, payment is ${amountMinor} paise`);
    this.name = "AmountMismatch";
  }
}

export function assertFlowSupported(provider: string, flow: UpiFlow): void {
  if (!isUsable(provider, flow)) {
    const status = capabilityOf(provider)[flow];
    throw new UnsupportedUpiFlow(provider, flow, status, blockedReason(provider, flow));
  }
}

/** The engine's next_action, narrowed to what we read. */
interface NextAction {
  type?: string;
  sdk_uri?: string;
  qr_code_url?: string;
  image_data_url?: string;
  display_to_timestamp?: number | null;
}

export interface RenderedIntent {
  kind: "intent";
  sdkUri: string;
  expiresAt: string | null;
}

export interface RenderedQr {
  kind: "qr";
  qrUrl: string;
  imageUrl: string | null;
  expiresAt: string | null;
}

function expiry(next: NextAction, nowMs: number): string | null {
  const to = next.display_to_timestamp;
  if (to == null) return null;
  // The engine uses i128 epoch — milliseconds when it is large, seconds when it is not.
  const ms = Number(to) > 1e11 ? Number(to) : Number(to) * 1000;
  if (Number.isFinite(ms) && ms <= nowMs) throw new ExpiredProviderData("the provider's handoff window");
  return new Date(ms).toISOString();
}

/**
 * Parse am= out of a provider URI purely to CHECK it. We never build the URI;
 * if the provider's amount disagrees with our payment, we stop rather than let a
 * customer pay the wrong sum.
 */
export function assertAmountMatches(sdkUri: string, amountMinor: number): void {
  const m = /[?&]am=([0-9]+(?:\.[0-9]{1,2})?)/.exec(sdkUri);
  if (!m) return; // no amount embedded — the payee decides it; not our call to add one
  const raw = m[1] ?? "";
  const rupees = Number(raw);
  if (!Number.isFinite(rupees)) return;
  const paise = Math.round(rupees * 100);
  if (paise !== amountMinor) throw new AmountMismatch(raw, amountMinor);
}

export function renderIntent(next: NextAction, amountMinor: number, nowMs = Date.now()): RenderedIntent {
  const uri = next.sdk_uri;
  if (!uri) throw new MissingProviderData("an intent sdk_uri");
  if (!/^upi:\/\/|^[a-z]+:\/\//i.test(uri)) throw new MissingProviderData("a well-formed intent uri");
  assertAmountMatches(uri, amountMinor);
  return { kind: "intent", sdkUri: uri, expiresAt: expiry(next, nowMs) };
}

export function renderQr(next: NextAction, nowMs = Date.now()): RenderedQr {
  const url = next.qr_code_url;
  if (!url) throw new MissingProviderData("a qr_code_url");
  return {
    kind: "qr",
    qrUrl: url,
    imageUrl: next.image_data_url ?? null,
    expiresAt: expiry(next, nowMs),
  };
}

export type FallbackRoute =
  | { kind: "collect"; provider: string; reason: string }
  | { kind: "none"; reason: string };

/**
 * When no UPI app can open the intent. The honest fallback is the provider's own
 * collect route — the customer types their VPA and the provider issues the
 * request. Never a hand-built intent, and never a different provider's URI.
 */
export function fallbackWithoutApp(provider: string): FallbackRoute {
  if (isUsable(provider, "collect")) {
    return { kind: "collect", provider, reason: "no UPI app available; collect on the same provider" };
  }
  return { kind: "none", reason: `${provider} supports neither intent nor collect` };
}

/**
 * The journey, as the customer experiences it. One function so the states cannot
 * drift apart between surfaces.
 */
export type UpiHandoff =
  | { step: "intent"; intent: RenderedIntent }
  | { step: "qr"; qr: RenderedQr }
  | { step: "fallback"; route: FallbackRoute };

export function handoff(
  provider: string,
  flow: UpiFlow,
  next: NextAction | null,
  amountMinor: number,
  nowMs = Date.now(),
): UpiHandoff {
  assertFlowSupported(provider, flow);
  if (!next) return { step: "fallback", route: fallbackWithoutApp(provider) };
  if (flow === "intent") return { step: "intent", intent: renderIntent(next, amountMinor, nowMs) };
  if (flow === "qr") return { step: "qr", qr: renderQr(next, nowMs) };
  return { step: "fallback", route: fallbackWithoutApp(provider) };
}
