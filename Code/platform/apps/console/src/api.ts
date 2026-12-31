/**
 * The only place the console talks to the network.
 *
 * Every response carries the data source, so no screen can render a number without
 * knowing whether it is real. The API key is not here and cannot be: the browser
 * speaks to the BFF, and the BFF holds the credential.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export type Source = "live" | "demo";

export interface Meta {
  source: Source;
  tenant: string;
  providers: string[];
  rows: number | null;
  generatedAt: string;
  note: string;
  /** True only when a provider permission is in force: the merchant can actually be paid. */
  acceptingPayments?: boolean;
  /** False when the registry could not be read, so 'no permission' is not assumed. */
  readinessChecked?: boolean;
  /** Which environments this build can actually serve. */
  environments?: { live: boolean; demo: boolean };
  /** Business profile in force for this request; the header shows it before it fetches the list. */
  profile?: string;
}

export interface Row {
  id: string; status: string; amount: number; currency: string;
  method: string; provider: string; reference: string; createdAt: string; refunded: number;
  /** When the payment request stops being payable; absent on rows that predate expiry. */
  expiresAt?: string;
  /** Derived, not stored: whether the request has lapsed and nothing settled it. */
  expired?: boolean;
}

export interface Overview {
  source: Source;
  generatedAt: string;
  days: number;
  /** True when the ledger read stopped early: these figures cover part of the period. */
  truncated?: boolean;
  ledgerTotal?: number;
  /** Payments with no usable timestamp: excluded from the period, never from the count. */
  undated?: number;
  kpis: {
    volume: number; count: number;
    succeeded: { count: number; amount: number };
    failed: { count: number; amount: number };
    pending: { count: number; amount: number };
    reversed: { count: number; amount: number };
    decided: number;
    successRate: number | null;
  };
  refunds: { count: number; amount: number; ratio: number | null };
  /** The window before this one, for change pills. Absent when the feed could not be compared. */
  previous?: {
    volume: number; count: number; decided: number;
    successRate: number | null;
    refunds: { count: number; amount: number };
  };
  trend: Array<{ date: string; volume: number; count: number; succeeded: number; refunded: number }>;
  providers: Array<{ provider: string; count: number; volume: number; succeeded: number; failed: number; successRate: number | null }>;
  recent: Row[];
}

export interface PaymentsPage {
  source: Source;
  generatedAt: string;
  total: number; page: number; pageSize: number; pages: number;
  rows: Row[];
  /** True when the ledger read stopped early, so `total` counts only what was read. */
  truncated?: boolean;
  ledgerTotal?: number;
}

export interface PaymentDetail {
  source: Source;
  generatedAt: string;
  payment: Row;
  /** For a merchant-owned UPI payment: the VPA that received it (null when not attached). */
  upiCollection?: { vpa: string; holderName: string; label: string } | null;
  /**
   * The platform's decision record. It describes the routing at creation time ("then")
   * against what would happen now - not a single flat {chosen, eligible} object, which
   * is what this screen assumed and crashed on.
   */
  decision: {
    payment_id?: string;
    then?: string | null;
    now?: string | null;
    drift?: boolean;
    because?: string;
    eligibleNow?: string[];
    excludedNow?: Array<{ provider?: string; reason?: string }>;
  } | null;
  /** True when the decision could not be read, as opposed to not being recorded. */
  decisionUnavailable?: boolean;
  refunds: Array<{ id: string; amount: number; status: string; createdAt: string }>;
  /** True when refunds could not be read: the screen must not claim there are none. */
  refundsUnavailable?: boolean;
  /** Own-UPI external refund evidence (merchant refunded outside Nelabs). */
  refundEvidence?: Array<{
    id: string; paymentId: string; amount: number; currency: string; refundRef: string;
    evidenceKind: string; note: string; status: string; recordedBy: string; recordedAt: string;
  }>;
  refundEvidenceRecordedAmount?: number;
  refundEvidenceRefundableAmount?: number;
  refundEvidenceUnavailable?: boolean;
  timeline: Array<{ at: string; label: string; detail: string }>;
  verification?: Array<{ at: string; result: string; note: string }>;
}

export type ResourceState = "loading" | "error" | "empty" | "partial" | "full";

export interface Resource<T> {
  state: ResourceState;
  data: T | null;
  error: string | null;
  reload: () => void;
}

export async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const message = (body as { message?: string; error?: string }).message
      ?? (body as { error?: string }).error
      ?? `request failed (${res.status})`;
    const err = new Error(message) as Error & { status: number; code?: string; issues?: unknown };
    err.status = res.status;
    // The refusal code travels with the error so a screen can act on it specifically
    // (no_eligible_provider is a permission answer, not an outage).
    const code = (body as { code?: string; error?: string }).code ?? (body as { error?: string }).error;
    if (code) err.code = code;
    // Field-level refusals travel with the error so a form can show what to fix.
    const issues = (body as { issues?: unknown }).issues;
    if (issues) err.issues = issues;
    throw err;
  }
  return body as T;
}

/**
 * A resource is empty only when the request SUCCEEDED and returned nothing. A
 * failed request is never empty — that is the difference between "no payments" and
 * "we could not load your payments", and a merchant reads the first as fact.
 */
export function useApi<T>(
  path: string,
  opts: { isEmpty?: (data: T) => boolean; enabled?: boolean } = {},
): Resource<T> {
  const [state, setState] = useState<ResourceState>("loading");
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const alive = useRef(true);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    if (opts.enabled === false) return;
    let cancelled = false;
    setState("loading");
    setError(null);

    getJson<T>(path)
      .then((body) => {
        if (cancelled) return;
        setData(body);
        setState(opts.isEmpty?.(body) ? "empty" : "full");
      })
      .catch((e: Error) => {
        if (cancelled) return;
        setData(null);
        setError(e.message);
        setState("error");
      });

    return () => { cancelled = true; };
  }, [path, nonce, opts.enabled]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { state, data, error, reload };
}

export interface PaymentHistory {
  source?: string;
  payment_id: string;
  status: string;
  expired?: boolean;
  expiresAt?: string | null;
  /** Queue state for this payment: absent means nothing is owed, not "zero attempts". */
  attempts: { attempts: number; escalated: boolean; since: string; nextAttemptAt: string } | null;
  claims: Array<{
    id: string; utr: string; submittedBy: string; submittedAt: string; outcome: string;
    review: { verdict: string; verifier: string; detail: string; reviewedAt: string } | null;
  }>;
  events: Array<{ at: string; action: string; actor: string; before?: unknown; after?: unknown }>;
}

/** POST JSON. Same error shape as getJson, so screens can show the server's own words. */
export async function postJson<T>(path: string, body: unknown, method = "POST"): Promise<T> {
  return getJson<T>(path, { method, body: JSON.stringify(body) });
}

export async function deleteJson<T>(path: string): Promise<T> {
  return getJson<T>(path, { method: "DELETE" });
}
