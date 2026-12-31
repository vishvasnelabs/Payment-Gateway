/**
 * Paytm for Business, Paytm PG, PhonePe PG — and the manual fallback.
 *
 * Each of these answers one question: *did the provider see this payment succeed?* None of them is
 * allowed to answer anything else, and none can move a payment. A verdict here is evidence; the
 * status change still goes through the verify path, which reads the same provider again.
 *
 * The adapters refuse honestly. A verifier with no credentials reports `not_configured` instead of
 * guessing, an unreachable provider reports `unreachable` instead of "not found", and a provider
 * status nobody mapped is `ambiguous` — because "we could not tell" and "they did not pay" are
 * different answers, and confusing them is how a paying customer gets a failed receipt.
 *
 * Nobody has exercised the three provider branches against a live account in this deployment: there
 * are no credentials. The mapping and the refusals are tested; the network shape is the part still
 * unproven, and it is marked as such in the code and in the page.
 */

import type { Payment } from "./payments.js";
import type { UtrSubmission } from "./utr_store.js";

export type Verdict =
  /** The provider confirms this payment succeeded. */
  | "verified"
  /** The provider answered, and it has no such payment. */
  | "not_found"
  /** The provider answered, but the answer does not settle anything (pending, unknown state). */
  | "ambiguous"
  /** The adapter exists but has no credentials in this deployment. */
  | "not_configured"
  /** We asked and got nothing usable back. */
  | "unreachable";

export interface VerifierInput {
  payment: Payment;
  claim: UtrSubmission;
  /** What to send to the provider as the order/transaction reference. */
  reference: string;
  /** Injected in tests; production uses global fetch. */
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface VerifierOutcome {
  verdict: Verdict;
  /** One sentence a support person could paste, and an operator can act on. */
  detail: string;
  /** The provider's own identifier, when it gave one. */
  providerRef?: string | undefined;
  /** Which verifier answered. */
  verifier: string;
}

export interface UtrVerifier {
  id: string;
  label: string;
  automated: boolean;
  /** Credentials present in this process. Never "the code exists". */
  configured(): boolean;
  /** What it needs, for the screen. */
  needs: string;
  verify(input: VerifierInput): Promise<VerifierOutcome>;
}

const withTimeout = async <T>(fn: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fn(ctrl.signal);
  } finally {
    clearTimeout(timer);
  }
};

/** Provider statuses, mapped explicitly. Anything else is ambiguous — never "failed". */
const PAYTM_STATUS: Record<string, Verdict> = {
  TXN_SUCCESS: "verified",
  SUCCESS: "verified",
  TXN_FAILURE: "not_found",
  FAILED: "not_found",
  PENDING: "ambiguous",
  TXN_PENDING: "ambiguous",
  OPEN: "ambiguous",
};

const PHONEPE_STATUS: Record<string, Verdict> = {
  SUCCESS: "verified",
  PAYMENT_SUCCESS: "verified",
  FAILED: "not_found",
  PAYMENT_ERROR: "not_found",
  PENDING: "ambiguous",
  PAYMENT_PENDING: "ambiguous",
};

export class ManualVerifier implements UtrVerifier {
  id = "manual";
  label = "Manual UTR review";
  automated = false;
  needs = "the bank statement and a person";
  configured(): boolean { return true; }

  async verify(_input: VerifierInput): Promise<VerifierOutcome> {
    // It cannot read anything, and saying "pending" would look like a verdict from a provider.
    return {
      verdict: "ambiguous",
      verifier: this.id,
      detail: "No automated verifier is configured: confirm this reference against the bank statement, then verify the payment.",
    };
  }
}

/** Paytm for Business — the account the merchant already receives UPI money into. */
export class PaytmBusinessVerifier implements UtrVerifier {
  id = "paytm_business";
  label = "Paytm for Business";
  automated = true;
  needs = "the merchant's Paytm for Business API credentials";

  constructor(private env: NodeJS.ProcessEnv = process.env) {}

  configured(): boolean {
    return Boolean(this.env.PAYTM_BUSINESS_CLIENT_ID?.trim() && this.env.PAYTM_BUSINESS_CLIENT_SECRET?.trim());
  }

  async verify(input: VerifierInput): Promise<VerifierOutcome> {
    if (!this.configured()) {
      return { verdict: "not_configured", verifier: this.id, detail: "No Paytm for Business credentials in this deployment." };
    }
    const base = this.env.PAYTM_BUSINESS_BASE_URL?.trim() || "https://accounts.paytm.com";
    const url = `${base}/api/v1/order/status?orderId=${encodeURIComponent(input.reference)}`;
    try {
      const res = await withTimeout((signal) => (input.fetchImpl ?? fetch)(url, {
        signal,
        headers: {
          "Content-Type": "application/json",
          clientId: this.env.PAYTM_BUSINESS_CLIENT_ID!.trim(),
          clientSecret: this.env.PAYTM_BUSINESS_CLIENT_SECRET!.trim(),
        },
      }), input.timeoutMs ?? 8000);

      if (!res.ok) {
        return { verdict: "ambiguous", verifier: this.id, detail: `Paytm answered ${res.status}; the reference is unconfirmed.` };
      }
      const body = await res.json() as { body?: { resultInfo?: { resultStatus?: string }, txnStatus?: string, orderId?: string } };
      const raw = String(body.body?.txnStatus ?? body.body?.resultInfo?.resultStatus ?? "").toUpperCase();
      const verdict = PAYTM_STATUS[raw];
      if (!verdict) {
        return { verdict: "ambiguous", verifier: this.id, providerRef: body.body?.orderId ?? undefined,
          detail: `Paytm returned an unmapped status "${raw || "(empty)"}"; nothing is concluded from it.` };
      }
      return {
        verdict, verifier: this.id, providerRef: body.body?.orderId ?? undefined,
        detail: verdict === "verified" ? "Paytm confirms this order succeeded."
          : verdict === "not_found" ? "Paytm reports this order failed or does not exist."
          : `Paytm reports the order as ${raw}: not settled either way.`,
      };
    } catch (e) {
      return { verdict: "unreachable", verifier: this.id,
        detail: `Paytm could not be reached (${e instanceof Error ? e.message : "unknown error"}); the claim stays open.` };
    }
  }
}

/** Paytm PG — hosted checkout. Same question, different endpoint shape. */
export class PaytmPgVerifier implements UtrVerifier {
  id = "paytm_pg";
  label = "Paytm PG";
  automated = true;
  needs = "the merchant's Paytm PG MID and key";

  constructor(private env: NodeJS.ProcessEnv = process.env) {}

  configured(): boolean {
    return Boolean(this.env.PAYTM_PG_MID?.trim() && this.env.PAYTM_PG_KEY?.trim());
  }

  async verify(input: VerifierInput): Promise<VerifierOutcome> {
    if (!this.configured()) {
      return { verdict: "not_configured", verifier: this.id, detail: "No Paytm PG credentials in this deployment." };
    }
    const base = this.env.PAYTM_PG_BASE_URL?.trim() || "https://securegw.paytm.in";
    const url = `${base}/v3/order/status?orderId=${encodeURIComponent(input.reference)}`;
    try {
      const res = await withTimeout((signal) => (input.fetchImpl ?? fetch)(url, {
        signal, headers: { "Content-Type": "application/json", mid: this.env.PAYTM_PG_MID!.trim() },
      }), input.timeoutMs ?? 8000);
      if (!res.ok) {
        return { verdict: "ambiguous", verifier: this.id, detail: `Paytm PG answered ${res.status}; the reference is unconfirmed.` };
      }
      const body = await res.json() as { body?: { status?: string; txnId?: string } };
      const raw = String(body.body?.status ?? "").toUpperCase();
      const verdict = PAYTM_STATUS[raw];
      if (!verdict) {
        return { verdict: "ambiguous", verifier: this.id, providerRef: body.body?.txnId ?? undefined,
          detail: `Paytm PG returned an unmapped status "${raw || "(empty)"}".` };
      }
      return { verdict, verifier: this.id, providerRef: body.body?.txnId ?? undefined,
        detail: verdict === "verified" ? "Paytm PG confirms this order succeeded."
          : verdict === "not_found" ? "Paytm PG reports this order failed or does not exist."
          : `Paytm PG reports ${raw}: not settled either way.` };
    } catch (e) {
      return { verdict: "unreachable", verifier: this.id,
        detail: `Paytm PG could not be reached (${e instanceof Error ? e.message : "unknown error"}); the claim stays open.` };
    }
  }
}

/** PhonePe PG — checksum-signed status read. */
export class PhonePePgVerifier implements UtrVerifier {
  id = "phonepe_pg";
  label = "PhonePe PG";
  automated = true;
  needs = "the merchant's PhonePe merchant id, salt key and index";

  constructor(private env: NodeJS.ProcessEnv = process.env) {}

  configured(): boolean {
    return Boolean(this.env.PHONEPE_MERCHANT_ID?.trim() && this.env.PHONEPE_SALT_KEY?.trim()
      && this.env.PHONEPE_SALT_INDEX?.trim());
  }

  async verify(input: VerifierInput): Promise<VerifierOutcome> {
    if (!this.configured()) {
      return { verdict: "not_configured", verifier: this.id, detail: "No PhonePe PG credentials in this deployment." };
    }
    const { createHash } = await import("node:crypto");
    const base = this.env.PHONEPE_BASE_URL?.trim() || "https://api.phonepe.com/apis/hermes";
    const path = `/pg/v1/status/${this.env.PHONEPE_MERCHANT_ID!.trim()}/${encodeURIComponent(input.reference)}`;
    const checksum = createHash("sha256")
      .update(`${path}${this.env.PHONEPE_SALT_KEY!.trim()}`)
      .digest("hex") + "###" + this.env.PHONEPE_SALT_INDEX!.trim();
    try {
      const res = await withTimeout((signal) => (input.fetchImpl ?? fetch)(`${base}${path}`, {
        signal, headers: { "Content-Type": "application/json", "X-VERIFY": checksum },
      }), input.timeoutMs ?? 8000);
      if (!res.ok) {
        return { verdict: "ambiguous", verifier: this.id, detail: `PhonePe answered ${res.status}; the reference is unconfirmed.` };
      }
      const body = await res.json() as { code?: string; data?: { state?: string; transactionId?: string } };
      const raw = String(body.code ?? body.data?.state ?? "").toUpperCase();
      const verdict = PHONEPE_STATUS[raw];
      if (!verdict) {
        return { verdict: "ambiguous", verifier: this.id, providerRef: body.data?.transactionId ?? undefined,
          detail: `PhonePe returned an unmapped code "${raw || "(empty)"}".` };
      }
      return { verdict, verifier: this.id, providerRef: body.data?.transactionId ?? undefined,
        detail: verdict === "verified" ? "PhonePe confirms this payment succeeded."
          : verdict === "not_found" ? "PhonePe reports this payment failed or does not exist."
          : `PhonePe reports ${raw}: not settled either way.` };
    } catch (e) {
      return { verdict: "unreachable", verifier: this.id,
        detail: `PhonePe could not be reached (${e instanceof Error ? e.message : "unknown error"}); the claim stays open.` };
    }
  }
}

/** Every verifier this deployment knows about, in the order the page lists them. */
export function verifierRegistry(env: NodeJS.ProcessEnv = process.env): UtrVerifier[] {
  return [new ManualVerifier(), new PaytmBusinessVerifier(env), new PaytmPgVerifier(env), new PhonePePgVerifier(env)];
}

export function verifierById(id: string, env: NodeJS.ProcessEnv = process.env): UtrVerifier | null {
  return verifierRegistry(env).find((v) => v.id === id) ?? null;
}

/** The verifier an automatic review would use: the first configured automated one, else manual. */
export function defaultVerifier(env: NodeJS.ProcessEnv = process.env): UtrVerifier {
  const registry = verifierRegistry(env);
  return registry.find((v) => v.automated && v.configured()) ?? registry[0]!;
}

/** Nothing here may settle a payment; this states it where a reader will look. */
export const VERDICTS_THAT_SETTLE = [] as const;
