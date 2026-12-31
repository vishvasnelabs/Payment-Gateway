/**
 * Payments adapter: our records expressed in the interface's vocabulary.
 *
 * The interface is written against Hyperswitch's payment shape. Rather than change
 * 1,400 files, we translate here — in one place, with tests, so the shape contract
 * is explicit.
 *
 * Two rules:
 *  1. Nelabs status is never lost. The interface gets an engine status it can colour,
 *     and `nelabs_status` carries our truth alongside it.
 *  2. Unknown outcomes never become failures. `PENDING_VERIFICATION` maps to
 *     `processing`, which is the honest engine equivalent of "we do not know yet".
 */

export type NelabsStatus =
  | "CREATED" | "REQUIRES_ACTION" | "PROCESSING" | "PENDING_VERIFICATION" | "SUCCEEDED" | "FAILED" | "REVERSED";

export type EngineStatus =
  | "requires_payment_method" | "requires_customer_action" | "processing"
  | "succeeded" | "failed" | "cancelled";

export interface NelabsPayment {
  id: string;
  tenantId: string;
  status: NelabsStatus;
  amount: number;          // minor units
  currency: string;
  method: string;
  provider?: string;
  reference?: string;
  createdAt: string;
  updatedAt?: string;
}

/** Engine status the interface understands, for colour and label. */
export function toEngineStatus(status: NelabsStatus): EngineStatus {
  switch (status) {
    case "CREATED": return "requires_payment_method";
    case "REQUIRES_ACTION": return "requires_customer_action";
    case "PROCESSING": return "processing";
    // "we have not confirmed this" is not a failure and not a success
    case "PENDING_VERIFICATION": return "processing";
    case "SUCCEEDED": return "succeeded";
    case "FAILED": return "failed";
    // money went back; the engine has no separate word for it
    case "REVERSED": return "cancelled";
  }
}

export interface EnginePayment {
  payment_id: string;
  merchant_id: string;
  status: EngineStatus;
  nelabs_status: NelabsStatus;
  amount: number;
  currency: string;
  payment_method: string;
  connector: string;
  connector_label: string;
  description: string | null;
  created: string;
  modified_at: string | null;
  client_reference_id: string | null;
  /** Present so a support agent can tell a real engine payment from an adapted one. */
  source: "nelabs_platform";
}

export function toEnginePayment(p: NelabsPayment): EnginePayment {
  return {
    payment_id: p.id,
    merchant_id: p.tenantId,
    status: toEngineStatus(p.status),
    nelabs_status: p.status,
    amount: p.amount,
    currency: p.currency,
    payment_method: p.method,
    connector: p.provider ?? "unknown",
    connector_label: p.provider ?? "unknown",
    description: null,
    created: p.createdAt,
    modified_at: p.updatedAt ?? null,
    client_reference_id: p.reference ?? null,
    source: "nelabs_platform",
  };
}

export interface EngineListResponse {
  size: number;
  data: EnginePayment[];
  total_count: number;
}

/** The interface pages with offset/limit; the platform pages with page/pageSize. */
export function toPlatformQuery(q: Record<string, unknown>): Record<string, string | number | undefined> {
  const limit = Number(q.limit ?? 10);
  const offset = Number(q.offset ?? 0);
  const size = Number.isFinite(limit) && limit > 0 ? Math.min(limit, 100) : 10;
  const page = Number.isFinite(offset) && offset >= 0 ? Math.floor(offset / size) + 1 : 1;

  return {
    page,
    pageSize: size,
    status: typeof q.status === "string" && q.status ? q.status.toUpperCase() : undefined,
    provider: typeof q.connector === "string" && q.connector ? q.connector : undefined,
    from: typeof q.start_time === "string" ? q.start_time.slice(0, 10) : undefined,
    to: typeof q.end_time === "string" ? q.end_time.slice(0, 10) : undefined,
  };
}

export function toEngineList(
  result: { total?: number; page?: number; pageSize?: number; data?: NelabsPayment[]; rows?: NelabsPayment[] },
  _requestedOffset = 0,
): EngineListResponse {
  // The platform returns { total, data }. Accept `rows` too so a future paged
  // endpoint is a one-line change rather than a silent empty list.
  const rows = Array.isArray(result.data) ? result.data : Array.isArray(result.rows) ? result.rows : [];
  return {
    size: rows.length,
    data: rows.map(toEnginePayment),
    // The interface shows "N payments"; the count must be the platform's total,
    // not the page length, or paging looks broken.
    total_count: typeof result.total === "number" ? result.total : rows.length,
  };
}
