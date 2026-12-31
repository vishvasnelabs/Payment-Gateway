import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useApi, getJson, type Meta } from "../api.js";
import { LoadingState, ErrorState, EmptyState, money, relative, PageHead } from "../components.js";

/**
 * Take a payment — one collection page, two honest customer experiences:
 *
 *  1. At counter: create a UPI request against the merchant's own evidenced UPI ID and show
 *     a QR / shareable page (plus an optional WhatsApp click-to-chat message). Money lands
 *     directly in the merchant's UPI account; confirmation comes from the merchant's bank statement
 *     or provider, never from a customer-submitted UTR.
 *  2. Send hosted link: create an engine payment link through a connected, permitted provider.
 *     The status comes from the engine, never from this page.
 *
 * Both are one request model. The page never claims a scan equals a confirmed payment.
 */

interface VpaOption {
  id: string;
  vpa: string;
  label: string;
  holderName: string;
  evidenceRef: string;
  accepting: boolean;
}

interface CollectFee {
  rateBps: number; fixedPaise: number; configured: boolean;
  source: "declared" | "direct" | "demo";
  estimatedFeeMinor: number | null; estimatedNetMinor: number | null;
}
interface CollectPerformance {
  sample: number; successRate: number | null; sufficient: boolean;
  source: "ledger" | "demo" | "none"; note: string;
}
interface CollectOption {
  id: string; kind: "upi_vpa" | "provider";
  provider: string; providerName: string;
  channel: "native_upi_qr" | "hosted_checkout_qr" | "hosted_link";
  label: string; description: string; methods: string[];
  vpaId?: string; vpa?: string;
  available: boolean; selectable: boolean; reason: string | null;
  fee: CollectFee; performance: CollectPerformance;
  recommended?: boolean; score?: number | null;
}
interface CollectRecommendation {
  optionId: string; kind: "upi_vpa" | "provider";
  provider: string; providerName: string;
  channel: "native_upi_qr" | "hosted_checkout_qr" | "hosted_link";
  label: string; vpaId?: string; vpa?: string; reason: string;
  estimatedFeeMinor: number | null; estimatedNetMinor: number | null;
  successRate: number | null; sample: number; policy: "balanced";
}
interface CollectOptions {
  source: "live" | "demo";
  qr: { available: boolean; reason: string | null; vpas: VpaOption[] };
  hostedLink: { available: boolean; reason: string | null; providers?: string[]; note?: string };
  options?: CollectOption[];
  recommendation?: CollectRecommendation | null;
  policy?: "balanced";
  note?: string | null;
  amountMinor?: number | null;
  mode?: "qr" | "link" | null;
}

interface PaymentLink {
  id: string; url: string; amount: number; description: string;
  status: string; createdAt: string; paidAt: string | null; paymentId: string | null;
  provider?: string; providerName?: string; channel?: "hosted_link" | "hosted_checkout_qr";
  estimatedFeeMinor?: number | null;
}

interface PaymentLinksPayload {
  source: "live" | "demo";
  links: PaymentLink[];
  note?: string;
  noEngine?: boolean;
  reason?: string;
}

interface QrApiResponse {
  source?: "live" | "demo";
  payment?: { id?: string; status?: string; expiresAt?: string; reference?: string };
  paymentId?: string;
  paymentStatus?: string;
  id?: string;
  uri?: string;
  qrSvg?: string;
  shareUrl?: string;
  expiresAt?: string;
  vpa?: string;
  holder_name?: string;
  holderName?: string;
  payee?: string;
  replayed?: boolean;
  simulated?: boolean;
  note?: string;
  shareWarning?: string;
  message?: string;
  error?: string;
}

type QrResult =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "error"; message: string }
  | {
      kind: "done"; optionKind: "upi_vpa"; paymentId: string; status: string; amountMinor: number; uri: string;
      qrSvg: string | null; shareUrl: string | null; expiresAt: string | null; vpa: string;
      payee: string; reference: string; phone: string | null; simulated: boolean; replayed: boolean;
      warning: string | null; selectionReason: string | null;
    }
  | {
      kind: "done"; optionKind: "hosted_checkout_qr"; link: PaymentLink; linkId: string; url: string;
      status: string; amountMinor: number; qrSvg: string | null; reference: string;
      phone: string | null; simulated: boolean; provider: string; providerName: string;
      selectionReason: string | null; estimatedFeeMinor: number | null;
    };

type LinkResult =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "error"; message: string }
  | {
      kind: "done"; link: PaymentLink; amountMinor: number; reference: string; phone: string | null;
      source: "live" | "demo"; provider: string | null; providerName: string | null;
      selectionReason: string | null; estimatedFeeMinor: number | null;
    };

interface PaymentLinkApiResponse {
  source?: "live" | "demo"; link?: PaymentLink; message?: string; note?: string;
  qrSvg?: string; provider?: string; provider_name?: string; channel?: string;
  estimated_fee_minor?: number | null;
  selection?: { mode?: "auto" | "manual"; policy?: string; reason?: string; option_id?: string;
    provider?: string; provider_name?: string; channel?: string };
}

const LINK_TONE: Record<string, string> = { active: "info", paid: "ok", expired: "quiet", unknown: "quiet" };

function newKey(): string {
  const c = globalThis.crypto;
  if (c && "randomUUID" in c) return c.randomUUID();
  return `collect_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

/** A 10-digit Indian mobile, with or without +91; anything else is not a WhatsApp number. */
function whatsappNumber(value: string): string | null {
  const digits = value.replace(/[^\d]/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))) return digits;
  return null;
}

function waHref(phone: string, message: string): string {
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

function paiseFromRupees(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const amount = Number(trimmed);
  if (!Number.isFinite(amount)) return null;
  const paise = Math.round(amount * 100);
  if (!Number.isSafeInteger(paise) || paise < 100 || paise > 10_000_000) return null;
  return paise;
}

function when(iso: string | null): string {
  if (!iso) return "—";
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : at.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

const CHANNEL_LABEL: Record<CollectOption["channel"], string> = {
  native_upi_qr: "UPI QR",
  hosted_checkout_qr: "Hosted checkout QR",
  hosted_link: "Hosted link",
};

function optionFeeText(o: CollectOption): string {
  if (o.fee.estimatedFeeMinor !== null && o.fee.estimatedNetMinor !== null) {
    return `Est. fee ${money(o.fee.estimatedFeeMinor)} · Est. net ${money(o.fee.estimatedNetMinor)}`;
  }
  return o.fee.configured ? "Enter an amount for a fee estimate" : "Fee not configured";
}

function optionPerfText(o: CollectOption): string | null {
  if (o.performance.sufficient && o.performance.successRate !== null) {
    return `${(o.performance.successRate * 100).toFixed(1)}% observed success · ${o.performance.sample.toLocaleString("en-IN")} decided payments`;
  }
  return o.performance.note || null;
}

function CollectOptionChooser(props: {
  groupName: string;
  options: CollectOption[];
  recommendation: CollectRecommendation | null;
  note: string | null;
  amountMinor: number | null;
  selectionMode: "auto" | "manual";
  selectedOptionId: string;
  loading: boolean;
  onSelectionModeChange: (mode: "auto" | "manual") => void;
  onOptionChange: (id: string) => void;
}) {
  const { groupName, options, recommendation, note, amountMinor, selectionMode, selectedOptionId,
    loading, onSelectionModeChange, onOptionChange } = props;
  if (options.length === 0) return null;
  const recommendedOption = recommendation
    ? options.find((o) => o.id === recommendation.optionId) ?? null
    : null;
  const autoDetail = recommendation
    ? `${recommendation.providerName} — ${recommendation.reason}`
    : note ?? (amountMinor === null ? "Enter an amount to see the best option." : "Comparing eligible options…");

  return (
    <fieldset className="collect-options span-2">
      <legend>Choose how to collect this payment</legend>
      <label className={`collect-option collect-option-auto${selectionMode === "auto" ? " is-selected" : ""}`}>
        <input type="radio" name={groupName} value="auto"
          checked={selectionMode === "auto"}
          onChange={() => { onOptionChange(""); onSelectionModeChange("auto"); }} />
        <span className="collect-option-body">
          <span className="collect-option-top">
            <span className="collect-option-name">Auto-select best option</span>
            <span className="tag ok">System picks</span>
          </span>
          <span className="collect-option-sub">{autoDetail}</span>
          {recommendedOption && (
            <span className="collect-option-metrics">
              <span>{CHANNEL_LABEL[recommendedOption.channel]}{recommendedOption.kind === "provider" ? ` — opens ${recommendedOption.providerName} checkout` : " — direct to bank"}</span>
            </span>
          )}
          {loading && <span className="collect-option-loading">Updating options for this amount…</span>}
        </span>
      </label>

      {options.map((o) => {
        const disabled = !o.available || !o.selectable;
        const checked = selectionMode === "manual" && selectedOptionId === o.id;
        const perf = optionPerfText(o);
        return (
          <label key={o.id}
            className={`collect-option${checked ? " is-selected" : ""}${disabled ? " is-disabled" : ""}`}>
            <input type="radio" name={groupName} value={o.id} checked={checked} disabled={disabled}
              onChange={() => { onOptionChange(o.id); onSelectionModeChange("manual"); }} />
            <span className="collect-option-body">
              <span className="collect-option-top">
                <span className="collect-option-name">
                  {o.kind === "upi_vpa" ? `Own UPI ID${o.vpa ? ` · ${o.vpa}` : ""}` : o.providerName}
                </span>
                <span className="collect-option-badges">
                  {o.recommended && <span className="tag ok">Best option</span>}
                  <span className="collect-option-channel">{CHANNEL_LABEL[o.channel]}</span>
                </span>
              </span>
              <span className="collect-option-sub">{o.description}</span>
              {!disabled ? (
                <span className="collect-option-metrics">
                  <span>{optionFeeText(o)}</span>
                  {o.kind === "provider" && o.methods.length > 0 && <span>{o.methods.join(" · ")}</span>}
                  {o.kind === "provider" && perf && <span>{perf}</span>}
                </span>
              ) : (
                <span className="collect-option-reason">{o.reason ?? "Not available for this payment."}</span>
              )}
            </span>
          </label>
        );
      })}
      <p className="hint collect-options-note">
        Fees are estimates from your declared fee schedule, not provider invoices. Performance is observed from your ledger only when there is enough history.
      </p>
    </fieldset>
  );
}

export function Checkout({ meta }: { meta: Meta | null }) {
  const [mode, setMode] = useState<"qr" | "link" | null>(null);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [phone, setPhone] = useState("");
  const [vpaChoice, setVpaChoice] = useState("");
  const [qrExpiry, setQrExpiry] = useState("900");
  const [linkExpiry, setLinkExpiry] = useState("0");
  const [selectionMode, setSelectionMode] = useState<"auto" | "manual">("auto");
  const [selectedOptionId, setSelectedOptionId] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [qrResult, setQrResult] = useState<QrResult>({ kind: "idle" });
  const [linkResult, setLinkResult] = useState<LinkResult>({ kind: "idle" });
  const [linksError, setLinksError] = useState<string | null>(null);
  const qrAttemptKey = useRef<string>(newKey());

  const amountPreview = paiseFromRupees(amount);
  const optionsQuery = `/api/collect/options?mode=${mode ?? "qr"}${amountPreview !== null ? `&amount_minor=${amountPreview}` : ""}`;
  const options = useApi<CollectOptions>(optionsQuery);
  const links = useApi<PaymentLinksPayload>("/api/payment-links", {
    isEmpty: (d) => d.links.length === 0 && !d.noEngine,
  });

  const rawOptions = options.data?.options ?? null;
  const vpas = options.data?.qr.vpas ?? [];
  const qrModeOptions = rawOptions ? rawOptions.filter((o) => o.channel === "native_upi_qr" || o.channel === "hosted_checkout_qr") : [];
  const linkModeOptions = rawOptions ? rawOptions.filter((o) => o.channel === "hosted_link") : [];
  const qrAvailable = Boolean(options.data?.qr.available) && (rawOptions
    ? (qrModeOptions.length > 0 ? qrModeOptions.some((o) => o.available && o.selectable) : true)
    : (options.data?.qr.vpas?.length ?? 0) > 0);
  const linkAvailable = Boolean(options.data?.hostedLink.available) && (rawOptions
    ? (linkModeOptions.length > 0 ? linkModeOptions.some((o) => o.available && o.selectable) : true)
    : true);
  const effectiveMode: "qr" | "link" | null =
    mode === "qr" && qrAvailable ? "qr" :
    mode === "link" && linkAvailable ? "link" :
    qrAvailable ? "qr" : linkAvailable ? "link" : null;

  const recommendation = effectiveMode && options.data?.mode && options.data.mode !== effectiveMode
    ? null
    : options.data?.recommendation ?? null;
  const activeOptions = effectiveMode === "qr" ? qrModeOptions : effectiveMode === "link" ? linkModeOptions : [];
  const chosenVpaId = vpaChoice || vpas[0]?.id || "";
  const chosenVpa = vpas.find((v) => v.id === chosenVpaId) ?? vpas[0] ?? null;
  const phoneDigits = whatsappNumber(phone.trim());
  const phoneProblem = phone.trim() && !phoneDigits ? "Enter a 10-digit mobile number (starting 6–9), or leave it blank." : null;

  async function copyText(value: string, key: string) {
    try {
      if (!navigator.clipboard) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setCopyError(null);
      setTimeout(() => setCopied((current) => (current === key ? null : current)), 1800);
    } catch {
      setCopyError("Your browser blocked the clipboard; select the link and copy it manually.");
    }
  }

  async function hostedLinkRequest(input: {
    amountMinor: number; description: string; expiresInDays: number;
    provider?: string; selectionMode?: "auto" | "manual";
    presentation: "link" | "qr"; useSelection: boolean;
  }): Promise<PaymentLinkApiResponse> {
    const body: Record<string, unknown> = {
      amount: input.amountMinor, description: input.description, expiresInDays: input.expiresInDays,
    };
    if (input.useSelection) {
      body.presentation = input.presentation;
      body.selection_mode = input.selectionMode ?? "auto";
      if (input.provider) body.provider = input.provider;
    }
    return getJson<PaymentLinkApiResponse>("/api/payment-links", { method: "POST", body: JSON.stringify(body) });
  }

  async function createQr(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setCopyError(null);
    if (phoneProblem) { setFormError(phoneProblem); return; }
    const paise = paiseFromRupees(amount);
    if (paise === null) { setFormError("Enter an amount from ₹1 to ₹1,00,000, for example 499.00."); return; }
    setQrResult({ kind: "busy" });
    try {
      let kind: "upi_vpa" | "provider" = "upi_vpa";
      let vpaId = chosenVpaId;
      let provider: string | undefined;
      let selectionReason: string | null = null;
      const useSelection = rawOptions !== null;

      if (rawOptions) {
        if (selectionMode === "auto") {
          const fresh = await getJson<CollectOptions>(`/api/collect/options?mode=qr&amount_minor=${paise}`);
          const rec = fresh.recommendation;
          if (!rec) throw new Error(fresh.note ?? "No collection option is available for this payment.");
          selectionReason = rec.reason;
          if (rec.kind === "provider") {
            kind = "provider"; provider = rec.provider;
          } else {
            kind = "upi_vpa"; vpaId = rec.vpaId ?? "";
            if (!vpaId) throw new Error("No UPI ID is available for this payment.");
          }
        } else {
          const selected = qrModeOptions.find((o) => o.id === selectedOptionId);
          if (!selected) throw new Error("Choose how to collect this payment.");
          if (!selected.available || !selected.selectable) {
            throw new Error(selected.reason ?? "That collection option is not available.");
          }
          if (selected.kind === "provider") {
            kind = "provider"; provider = selected.provider;
          } else {
            kind = "upi_vpa"; vpaId = selected.vpaId ?? "";
            if (!vpaId) throw new Error("Choose an active accepting UPI ID first.");
          }
        }
      }

      if (kind === "provider" && provider) {
        const res = await hostedLinkRequest({
          amountMinor: paise, description: reference.trim(),
          expiresInDays: Math.max(1, Math.ceil(Number(qrExpiry) / 86_400)),
          provider, selectionMode: selectionMode === "auto" ? "auto" : "manual",
          presentation: "qr", useSelection: true,
        });
        if (!res.link?.url || !res.link.id) throw new Error("The hosted checkout was not created; no QR is available.");
        if (!res.qrSvg) throw new Error("The hosted checkout was created, but its QR could not be generated. Use the payment link instead.");
        setQrResult({
          kind: "done", optionKind: "hosted_checkout_qr", link: res.link, linkId: res.link.id,
          url: res.link.url, status: res.link.status ?? "active", amountMinor: paise, qrSvg: res.qrSvg,
          reference: reference.trim(), phone: phoneDigits,
          simulated: res.source === "demo" || (res.source ?? options.data?.source) === "demo",
          provider: res.provider ?? res.link.provider ?? provider,
          providerName: res.provider_name ?? res.link.providerName ?? provider,
          selectionReason: res.selection?.reason ?? selectionReason,
          estimatedFeeMinor: res.estimated_fee_minor ?? res.link.estimatedFeeMinor ?? null,
        });
        links.reload();
        return;
      }

      const vpa = vpas.find((v) => v.id === vpaId) ?? chosenVpa;
      if (!vpaId || !vpa) throw new Error("Choose an active accepting UPI ID first.");
      const res = await getJson<QrApiResponse>(`/api/upi/vpas/${encodeURIComponent(vpaId)}/payment-uri`, {
        method: "POST",
        body: JSON.stringify({
          amount: paise,
          ...(reference.trim() ? { reference: reference.trim() } : {}),
          expires_in: Number(qrExpiry),
          idempotency_key: qrAttemptKey.current,
          ...(useSelection ? { selection_mode: selectionMode } : {}),
        }),
      });
      const paymentId = res.payment?.id ?? res.paymentId ?? res.id ?? "";
      const uri = res.uri ?? "";
      if (!paymentId || !uri) throw new Error("The payment request was not created; no link is available.");
      const payee = res.holder_name ?? res.holderName ?? res.payee ?? vpa.holderName ?? vpa.vpa;
      setQrResult({
        kind: "done", optionKind: "upi_vpa", paymentId,
        status: res.payment?.status ?? res.paymentStatus ?? "CREATED",
        amountMinor: paise, uri, qrSvg: res.qrSvg ?? null, shareUrl: res.shareUrl ?? null,
        expiresAt: res.payment?.expiresAt ?? res.expiresAt ?? null,
        vpa: res.vpa ?? vpa.vpa, payee, reference: reference.trim(), phone: phoneDigits,
        simulated: res.simulated === true || (res.source ?? options.data?.source) === "demo",
        replayed: res.replayed === true, warning: res.shareWarning ?? null,
        selectionReason,
      });
      qrAttemptKey.current = newKey();
    } catch (err) {
      setQrResult({ kind: "error", message: (err as Error).message });
    }
  }

  async function createLink(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setCopyError(null);
    if (!phone.trim()) { setFormError("Enter the customer's 10-digit WhatsApp mobile number so the link can be shared."); return; }
    if (phoneProblem) { setFormError(phoneProblem); return; }
    const paise = paiseFromRupees(amount);
    if (paise === null) { setFormError("Enter an amount from ₹1 to ₹1,00,000, for example 499.00."); return; }
    const useSelection = rawOptions !== null;
    let provider: string | undefined;
    if (rawOptions) {
      if (selectionMode === "manual") {
        const selected = linkModeOptions.find((o) => o.id === selectedOptionId);
        if (!selected) { setFormError("Choose how to collect this payment."); return; }
        if (!selected.available || !selected.selectable) {
          setFormError(selected.reason ?? "That provider is not available for this payment."); return;
        }
        provider = selected.provider;
      }
    }
    setLinkResult({ kind: "busy" });
    try {
      const res = await hostedLinkRequest({
        amountMinor: paise, description: reference.trim(), expiresInDays: Number(linkExpiry),
        ...(provider ? { provider } : {}),
        selectionMode: selectionMode === "auto" ? "auto" : "manual",
        presentation: "link", useSelection,
      });
      if (!res.link?.url || !res.link.id) throw new Error("The engine did not return a payment link.");
      setLinkResult({
        kind: "done", link: res.link, amountMinor: paise, reference: reference.trim(), phone: phoneDigits,
        source: res.source === "live" ? "live" : "demo",
        provider: res.provider ?? res.link.provider ?? provider ?? null,
        providerName: res.provider_name ?? res.link.providerName ?? null,
        selectionReason: res.selection?.reason ?? null,
        estimatedFeeMinor: res.estimated_fee_minor ?? res.link.estimatedFeeMinor ?? null,
      });
      setAmount("");
      setReference("");
      setPhone("");
      setSelectionMode("auto");
      setSelectedOptionId("");
      links.reload();
    } catch (err) {
      setLinkResult({ kind: "error", message: (err as Error).message });
    }
  }

  async function simulateLink(id: string) {
    setLinksError(null);
    try {
      const out = await getJson<{ ok?: boolean; message?: string }>(`/api/payment-links/${encodeURIComponent(id)}/simulate`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      void out;
      links.reload();
    } catch (err) {
      setLinksError((err as Error).message);
    }
  }

  const selectedLink = linkResult.kind === "done" ? linkResult : null;
  const upiQrDone = qrResult.kind === "done" && qrResult.optionKind === "upi_vpa" ? qrResult : null;
  const hostedQrDone = qrResult.kind === "done" && qrResult.optionKind === "hosted_checkout_qr" ? qrResult : null;
  const formattedWaQr = upiQrDone && upiQrDone.phone && upiQrDone.shareUrl && !upiQrDone.simulated
    ? waHref(upiQrDone.phone, `Please pay ${money(upiQrDone.amountMinor)} to ${upiQrDone.payee}.${upiQrDone.reference ? ` Reference: ${upiQrDone.reference}.` : ""} Pay here: ${upiQrDone.shareUrl}`)
    : null;
  const formattedWaHostedQr = hostedQrDone && hostedQrDone.phone && !hostedQrDone.simulated
    ? waHref(hostedQrDone.phone, `Please pay ${money(hostedQrDone.amountMinor)}.${hostedQrDone.reference ? ` Reference: ${hostedQrDone.reference}.` : ""} Pay here: ${hostedQrDone.url}`)
    : null;
  const localShare = upiQrDone && !upiQrDone.simulated && upiQrDone.shareUrl
    && /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/i.test(upiQrDone.shareUrl)
    ? "This share page uses the local console host. Set PUBLIC_CONSOLE_URL to an address customers can reach before sharing it."
    : null;
  const formattedWaLink = selectedLink && selectedLink.phone && selectedLink.source === "live"
    ? waHref(selectedLink.phone, `Please pay ${money(selectedLink.amountMinor)}.${selectedLink.reference ? ` Reference: ${selectedLink.reference}.` : ""} Pay here: ${selectedLink.link.url}`)
    : null;

  return (
    <div className="stack collect-shell" style={{ marginTop: 0 }}>
      <PageHead />
      <div className="card">
        <p className="hint" style={{ marginTop: 0 }}>
          Create one payment request and present it as a counter QR or a shareable hosted link. Card numbers and
          CVVs are never entered here.
        </p>

        {options.state === "loading" && <LoadingState rows={3} label="Checking how this merchant can collect…" />}
        {options.state === "error" && (
          <ErrorState title="We could not check your collection options" message={options.error ?? "unknown error"} onRetry={options.reload} />
        )}

        {options.data && (
          <>
            <h2 className="collect-step-title">Choose how to collect</h2>
            <div className="collect-modes" role="group" aria-label="Payment collection method">
              <button type="button" className="collect-mode"
                aria-pressed={effectiveMode === "qr"} disabled={!qrAvailable}
                onClick={() => { setMode("qr"); setSelectionMode("auto"); setSelectedOptionId(""); setFormError(null); setQrResult({ kind: "idle" }); }}>
                <span className="collect-mode-title">At counter — QR code <span className="collect-mode-tag">UPI QR or hosted checkout</span></span>
                <span className="collect-mode-copy">
                  {qrAvailable
                    ? "Create an amount-specific QR. Use your own UPI ID for direct settlement or a connected provider's hosted checkout QR — let Auto pick the best eligible option."
                    : options.data.qr.reason ?? "No active accepting UPI ID with evidence or hosted-checkout QR provider is available."}
                </span>
              </button>
              <button type="button" className="collect-mode"
                aria-pressed={effectiveMode === "link"} disabled={!linkAvailable}
                onClick={() => { setMode("link"); setSelectionMode("auto"); setSelectedOptionId(""); setFormError(null); setLinkResult({ kind: "idle" }); }}>
                <span className="collect-mode-title">Send hosted payment link <span className="collect-mode-tag">Via provider</span></span>
                <span className="collect-mode-copy">
                  {linkAvailable
                    ? `Create a link on the payment engine. The provider hosts the checkout and reports its status.${options.data.hostedLink.providers?.length ? ` Connected: ${options.data.hostedLink.providers.join(", ")}.` : ""}`
                    : options.data.hostedLink.reason ?? "No connected provider with an active permission is ready for hosted links."}
                </span>
              </button>
            </div>
            {options.data.source === "demo" && (
              <p className="hint" style={{ marginTop: 0 }}>Demo mode: both requests are simulated and labelled; no real money moves.</p>
            )}
            {!effectiveMode && (
              <p className="hint" style={{ marginTop: 0 }}>
                Neither collection method is available yet. Add an evidenced UPI ID or connect a provider first.
              </p>
            )}
          </>
        )}
      </div>

      {options.data && effectiveMode === "qr" && (
        <div className="card">
          <h2 style={{ marginTop: 0, fontSize: "var(--type-size-md)" }}>At counter — create QR request</h2>
          <p className="hint" style={{ marginTop: 0 }}>
            The customer scans the QR or opens the shared page. Scanning does not confirm payment — the request stays
            awaiting confirmation until your bank statement or provider confirms it.
          </p>
          <form className="collect-form" onSubmit={createQr}>
            {!rawOptions && (
              <label className="field">
                <span className="hint">Collect to UPI ID</span>
                <select className="select" value={chosenVpaId} onChange={(e) => setVpaChoice(e.target.value)} aria-label="Collect to UPI ID">
                  {vpas.map((v) => <option key={v.id} value={v.id}>{v.vpa}{v.label ? ` · ${v.label}` : ""}</option>)}
                </select>
              </label>
            )}
            <label className="field">
              <span className="hint">Amount (₹)</span>
              <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount in rupees" placeholder="500" />
            </label>
            <label className="field">
              <span className="hint">Reference for this payment</span>
              <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} aria-label="Reference or description" placeholder="INV-1042" maxLength={64} />
            </label>
            <label className="field">
              <span className="hint">Payable for</span>
              <select className="select" value={qrExpiry} onChange={(e) => setQrExpiry(e.target.value)} aria-label="Payable for">
                <option value="900">15 minutes</option>
                <option value="1800">30 minutes</option>
                <option value="3600">1 hour</option>
                <option value="86400">24 hours</option>
              </select>
            </label>
            <label className="field span-2">
              <span className="hint">Customer mobile for WhatsApp (optional)</span>
              <div className="collect-phone">
                <span className="prefix" aria-hidden="true">+91</span>
                <input className="input" inputMode="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setFormError(null); }} aria-label="Customer mobile for WhatsApp" placeholder="98765 43210" autoComplete="off" aria-invalid={Boolean(phoneProblem)} />
              </div>
              <span className="hint">{phoneProblem ?? "Only used to open WhatsApp with a ready message — it is not stored by this form."}</span>
            </label>
            <CollectOptionChooser groupName="collect-option-qr" options={activeOptions}
              recommendation={effectiveMode === "qr" ? recommendation : null}
              note={options.data?.note ?? null} amountMinor={amountPreview}
              selectionMode={selectionMode} selectedOptionId={selectedOptionId}
              loading={options.state === "loading"}
              onSelectionModeChange={setSelectionMode} onOptionChange={setSelectedOptionId} />
            {formError && <p className="collect-error span-2" role="alert">{formError}</p>}
            <div className="actions">
              <button className="btn btn-primary" type="submit" disabled={qrResult.kind === "busy"}>
                {qrResult.kind === "busy" ? "Creating…" : "Create QR request"}
              </button>
            </div>
          </form>

          {qrResult.kind === "error" && <div className="card" role="alert" style={{ marginTop: 14 }}><strong>Payment request not created</strong><p style={{ margin: "8px 0 0" }}>{qrResult.message}</p></div>}
          {upiQrDone && (
            <div className="card collect-result" role="status" style={{ marginTop: 14 }}>
              <h3>{upiQrDone.simulated ? "Demo QR request" : upiQrDone.replayed ? "QR request replayed" : "QR payment request created"}</h3>
              {upiQrDone.simulated && (
                <p className="hint" style={{ marginTop: 0 }}>Simulated demo request — no real money moves and no payment was recorded.</p>
              )}
              {upiQrDone.selectionReason && (
                <p className="collect-selection-note"><strong>Auto-selected:</strong> {upiQrDone.selectionReason}</p>
              )}
              <div className="collect-result-grid">
                <div>
                  {upiQrDone.qrSvg ? (
                    <img className="collect-qr-img" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(upiQrDone.qrSvg)}`} alt="UPI payment QR" />
                  ) : (
                    <p className="hint">QR image unavailable; use the UPI link below.</p>
                  )}
                </div>
                <div>
                  <dl className="collect-dl">
                    <div><dt>Amount</dt><dd>{money(upiQrDone.amountMinor)}</dd></div>
                    <div><dt>Payee</dt><dd>{upiQrDone.payee}</dd></div>
                    <div><dt>UPI ID</dt><dd className="mono">{upiQrDone.vpa}</dd></div>
                    <div><dt>Reference</dt><dd>{upiQrDone.reference || "—"}</dd></div>
                    <div><dt>Payment</dt><dd><Link className="mono" to={`/payments/${encodeURIComponent(upiQrDone.paymentId)}`}>{upiQrDone.paymentId}</Link> · {upiQrDone.status}</dd></div>
                    {upiQrDone.expiresAt && <div><dt>Requested</dt><dd>{when(upiQrDone.expiresAt)}</dd></div>}
                  </dl>
                  <div className="collect-result-actions">
                    <a className="btn btn-primary btn-sm" href={upiQrDone.uri}>Open in UPI app</a>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyText(upiQrDone.uri, "qr-uri")}>
                      {copied === "qr-uri" ? "Copied" : "Copy UPI link"}
                    </button>
                    {upiQrDone.shareUrl && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyText(upiQrDone.shareUrl!, "qr-page")}>
                        {copied === "qr-page" ? "Copied" : "Copy payment page link"}
                      </button>
                    )}
                    {formattedWaQr && (
                      <a className="btn btn-secondary btn-sm" href={formattedWaQr} target="_blank" rel="noopener noreferrer">Open WhatsApp chat</a>
                    )}
                  </div>
                  {upiQrDone.shareUrl && <div className="collect-copy-url">{upiQrDone.shareUrl}</div>}
                  {localShare && <p className="hint" role="note" style={{ margin: "6px 0 0" }}>{localShare}</p>}
                  {upiQrDone.warning && <p className="hint" role="note" style={{ margin: "6px 0 0" }}>{upiQrDone.warning}</p>}
                  {formattedWaQr && <p className="hint" style={{ margin: "6px 0 0" }}>Opens WhatsApp with the message prefilled. Nelabs does not send it automatically — press Send in WhatsApp.</p>}
                  <p className="hint" style={{ margin: "6px 0 0" }}>Confirmation comes from your bank statement or provider — never from this QR alone. The customer does not need to send a UTR.</p>
                </div>
              </div>
            </div>
          )}
          {hostedQrDone && (
            <div className="card collect-result" role="status" style={{ marginTop: 14 }}>
              <h3>{hostedQrDone.simulated ? "Demo hosted checkout QR" : "Hosted checkout QR created"}</h3>
              <p className="hint" style={{ marginTop: 0 }}>
                Scan to open the {hostedQrDone.providerName} hosted checkout. This is a hosted-checkout QR, not a direct
                UPI QR; {hostedQrDone.providerName} processes the payment and reports its status.
                {hostedQrDone.simulated ? " Demo request — no real payment page or money moves." : ""}
              </p>
              {hostedQrDone.selectionReason && (
                <p className="collect-selection-note"><strong>Auto-selected:</strong> {hostedQrDone.selectionReason}</p>
              )}
              <div className="collect-result-grid">
                <div>
                  {hostedQrDone.qrSvg ? (
                    <img className="collect-qr-img" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(hostedQrDone.qrSvg)}`}
                      alt={`Hosted checkout QR — opens ${hostedQrDone.providerName} checkout`} />
                  ) : (
                    <p className="hint">QR image unavailable; copy the checkout link below.</p>
                  )}
                </div>
                <div>
                  <dl className="collect-dl">
                    <div><dt>Amount</dt><dd>{money(hostedQrDone.amountMinor)}</dd></div>
                    <div><dt>Provider</dt><dd>{hostedQrDone.providerName}</dd></div>
                    <div><dt>Reference</dt><dd>{hostedQrDone.reference || "—"}</dd></div>
                    <div><dt>Link status</dt><dd>{hostedQrDone.status}</dd></div>
                    {hostedQrDone.estimatedFeeMinor !== null && (
                      <div><dt>Estimated fee</dt><dd>{money(hostedQrDone.estimatedFeeMinor)} (declared rate — estimate, not an invoice)</dd></div>
                    )}
                    {hostedQrDone.link.paymentId && (
                      <div><dt>Payment</dt><dd><Link className="mono" to={`/payments/${encodeURIComponent(hostedQrDone.link.paymentId)}`}>{hostedQrDone.link.paymentId}</Link></dd></div>
                    )}
                  </dl>
                  <div className="collect-result-actions">
                    {!hostedQrDone.simulated && (
                      <a className="btn btn-primary btn-sm" href={hostedQrDone.url} target="_blank" rel="noopener noreferrer">Open hosted checkout</a>
                    )}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyText(hostedQrDone.url, "hosted-qr-url")}>
                      {copied === "hosted-qr-url" ? "Copied" : "Copy checkout link"}
                    </button>
                    {formattedWaHostedQr && (
                      <a className="btn btn-secondary btn-sm" href={formattedWaHostedQr} target="_blank" rel="noopener noreferrer">Open WhatsApp chat</a>
                    )}
                  </div>
                  <div className="collect-copy-url">{hostedQrDone.url}</div>
                  {formattedWaHostedQr && <p className="hint" style={{ margin: "6px 0 0" }}>Opens WhatsApp with the checkout link prefilled. Nelabs does not send it automatically — press Send in WhatsApp.</p>}
                  <p className="hint" style={{ margin: "6px 0 0" }}>Payment status comes from the provider/engine — never from this QR alone.</p>
                </div>
              </div>
            </div>
          )}
          {hostedQrDone && hostedQrDone.simulated && (
            <p className="hint">Demo hosted-checkout QR — simulated; no real money moves. “Mark paid (demo)” is available in the link history below.</p>
          )}
        </div>
      )}

      {options.data && effectiveMode === "link" && (
        <div className="card">
          <h2 style={{ marginTop: 0, fontSize: "var(--type-size-md)" }}>Send hosted payment link</h2>
          <p className="hint" style={{ marginTop: 0 }}>
            Creates a hosted checkout page and reports its status. A live payment needs a connected provider with
            active permission.
          </p>
          <form className="collect-form" onSubmit={createLink}>
            <label className="field">
              <span className="hint">Amount (₹)</span>
              <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount in rupees" placeholder="500" />
            </label>
            <label className="field">
              <span className="hint">Description</span>
              <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} aria-label="Reference or description" placeholder="Invoice 1042" maxLength={120} />
            </label>
            <label className="field">
              <span className="hint">Link expires</span>
              <select className="select" value={linkExpiry} onChange={(e) => setLinkExpiry(e.target.value)} aria-label="Link expires">
                <option value="0">Never</option>
                <option value="1">In 1 day</option>
                <option value="7">In 7 days</option>
                <option value="30">In 30 days</option>
              </select>
            </label>
            <label className="field">
              <span className="hint">Customer mobile for WhatsApp (required)</span>
              <div className="collect-phone">
                <span className="prefix" aria-hidden="true">+91</span>
                <input className="input" inputMode="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setFormError(null); }} aria-label="Customer mobile for WhatsApp" placeholder="98765 43210" autoComplete="off" aria-required="true" aria-invalid={Boolean(phoneProblem)} />
              </div>
              <span className="hint">{phoneProblem ?? (phone.trim() ? "Used only to prepare a WhatsApp chat with the link — Nelabs does not send it automatically; press Send in WhatsApp." : "Required — enter a 10-digit Indian mobile number starting 6–9. Used only to open WhatsApp with the message; not stored by this form.")}</span>
            </label>
            <CollectOptionChooser groupName="collect-option-link" options={activeOptions}
              recommendation={effectiveMode === "link" ? recommendation : null}
              note={options.data?.note ?? null} amountMinor={amountPreview}
              selectionMode={selectionMode} selectedOptionId={selectedOptionId}
              loading={options.state === "loading"}
              onSelectionModeChange={setSelectionMode} onOptionChange={setSelectedOptionId} />
            {formError && <p className="collect-error span-2" role="alert">{formError}</p>}
            <div className="actions">
              <button className="btn btn-primary" type="submit" disabled={linkResult.kind === "busy"}>
                {linkResult.kind === "busy" ? "Creating…" : "Create payment link"}
              </button>
            </div>
          </form>

          {linkResult.kind === "error" && <div className="card" role="alert" style={{ marginTop: 14 }}><strong>Payment link not created</strong><p style={{ margin: "8px 0 0" }}>{linkResult.message}</p></div>}
          {linkResult.kind === "done" && (
            <div className="card collect-result" role="status" style={{ marginTop: 14 }}>
              <h3>{linkResult.source === "demo" ? "Demo payment link created" : "Payment link created"}</h3>
              {linkResult.source === "demo" && <p className="hint" style={{ marginTop: 0 }}>Demo link — opens a labelled demo preview page, not a live payment page. Use “Mark paid (demo)” in the history to walk the flow.</p>}
              {linkResult.selectionReason && (
                <p className="collect-selection-note"><strong>Auto-selected:</strong> {linkResult.selectionReason}</p>
              )}
              <dl className="collect-dl">
                <div><dt>Amount</dt><dd>{money(linkResult.amountMinor)}</dd></div>
                <div><dt>Description</dt><dd>{linkResult.reference || "—"}</dd></div>
                {linkResult.providerName && <div><dt>Provider</dt><dd>{linkResult.providerName}</dd></div>}
                <div><dt>Status</dt><dd>{linkResult.link.status}</dd></div>
                {linkResult.estimatedFeeMinor !== null && (
                  <div><dt>Estimated fee</dt><dd>{money(linkResult.estimatedFeeMinor)} (declared rate — estimate, not an invoice)</dd></div>
                )}
              </dl>
              <div className="collect-copy-url">{linkResult.link.url}</div>
              <div className="collect-result-actions">
                {linkResult.source === "live" && <a className="btn btn-primary btn-sm" href={linkResult.link.url} target="_blank" rel="noopener noreferrer">Open payment link</a>}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyText(linkResult.link.url, "plink")}>
                  {copied === "plink" ? "Copied" : "Copy payment link"}
                </button>
                {formattedWaLink && <a className="btn btn-secondary btn-sm" href={formattedWaLink} target="_blank" rel="noopener noreferrer">Open WhatsApp chat</a>}
              </div>
              {formattedWaLink && <p className="hint" style={{ margin: "6px 0 0" }}>Opens WhatsApp with the hosted link prefilled. Nelabs does not send it automatically — press Send in WhatsApp.</p>}
            </div>
          )}
        </div>
      )}

      <div className="panel collect-links-panel">
        <div className="panel-head">
          <h2>Hosted payment link history</h2>
          <span className="caption">{links.data ? `${links.data.links.length} · ${links.data.source === "demo" ? "demo ledger" : "from the engine"}` : "Loading…"}</span>
        </div>
        {links.data?.noEngine && <div className="banner banner-warn" role="note" style={{ margin: "0 14px 12px" }}><div><strong>No engine configured.</strong> {links.data.reason}</div></div>}
        {(linksError || copyError) && <div className="banner banner-error" role="alert" style={{ margin: "0 14px 12px" }}><div>{linksError ?? copyError}</div></div>}
        {links.state === "loading" && <div style={{ padding: "0 14px 12px" }}><LoadingState rows={3} label="Loading hosted payment links…" /></div>}
        {links.state === "error" && <div style={{ padding: "0 14px 12px" }}><ErrorState title="We could not load hosted payment links" message={links.error ?? "unknown error"} onRetry={links.reload} /></div>}
        {links.state === "empty" && <div style={{ padding: "0 14px 16px" }}><EmptyState title="No hosted links yet" body="Create one above and it appears here with whatever the engine reports." /></div>}
        {links.data && links.data.links.length > 0 && (
          <div className="table-wrap">
            <table className="ref">
              <thead>
                <tr><th>Link</th><th className="num">Amount</th><th>Description</th><th>Status</th><th>Created</th><th>Payment</th><th /></tr>
              </thead>
              <tbody>
                {links.data.links.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <div className="mono" style={{ fontSize: 12 }}>{l.id}</div>
                      <div className="mono" style={{ fontSize: 11.5, color: "#98A2B3", wordBreak: "break-all" }}>{l.url}</div>
                    </td>
                    <td className="num">{money(l.amount)}</td>
                    <td>
                      {l.description || "—"}
                      {l.providerName && <span className="acct-sub">{l.providerName}</span>}
                    </td>
                    <td><span className={`tag ${LINK_TONE[l.status] ?? "quiet"}`}>{l.status}</span></td>
                    <td title={l.createdAt}>{relative(l.createdAt)}</td>
                    <td>{l.paymentId ? <Link className="mono" to={`/payments/${encodeURIComponent(l.paymentId)}`}>{l.paymentId}</Link> : <span className="hint">none yet</span>}</td>
                    <td className="num">
                      <span style={{ display: "inline-flex", gap: 8 }}>
                        <button type="button" className="link-btn" onClick={() => void copyText(l.url, `row-${l.id}`)}>
                          {copied === `row-${l.id}` ? "Copied" : "Copy"}
                        </button>
                        {links.data?.source === "demo" && l.status === "active" && (
                          <button type="button" className="link-btn" onClick={() => void simulateLink(l.id)}>Mark paid (demo)</button>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint" style={{ margin: "10px 14px 14px" }}>
          {links.data?.source === "demo"
            ? "Demo links open a labelled preview. “Mark paid (demo)” records a simulated payment so you can test the full flow."
            : "Links are created and paid on the engine. Only the engine's verified report marks a link paid."}
        </p>
      </div>

      {meta?.source === "demo" && (
        <p className="hint">Demo workspace — no real payment is created here.</p>
      )}
    </div>
  );
}
