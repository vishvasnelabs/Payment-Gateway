/**
 * The error taxonomy.
 *
 * Every error the API can produce has a code, and every code has exactly one
 * HTTP status. A handler that invents a status without a code is a handler that
 * has escaped the contract; the tests walk the table and the routes to check.
 */

export type ErrorCode =
  | "invalid_request"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "idempotency_conflict"
  | "state_conflict"
  | "no_eligible_provider"
  | "rate_limited"
  | "engine_unavailable"
  | "internal_error";

export const STATUS: Record<ErrorCode, number> = {
  invalid_request: 422,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  idempotency_conflict: 409,
  state_conflict: 409,
  no_eligible_provider: 422,
  rate_limited: 429,
  engine_unavailable: 503,
  internal_error: 500,
};

/** Which codes a client may safely retry. Everything else needs a human. */
export const RETRIABLE: Record<ErrorCode, boolean> = {
  invalid_request: false,
  unauthenticated: false,
  forbidden: false,
  not_found: false,
  idempotency_conflict: false,
  state_conflict: false,
  no_eligible_provider: false,
  rate_limited: true,
  engine_unavailable: true,
  internal_error: true,
};

export class AppError extends Error {
  constructor(public code: ErrorCode, message: string, public details?: Record<string, unknown>) {
    super(message);
  }
  get status(): number {
    return STATUS[this.code];
  }
  get retriable(): boolean {
    return RETRIABLE[this.code];
  }
}

export interface Envelope {
  type: string;
  code: string;
  message: string;
  retriable: boolean;
  request_id: string;
  details?: Record<string, unknown>;
}

/**
 * One envelope shape for the API, the console and webhook delivery. An unknown
 * throwable becomes internal_error with its message withheld — the client gets a
 * trace id, not our stack.
 */
export function envelope(e: unknown, requestId: string): { status: number; body: Envelope } {
  if (e instanceof AppError) {
    return {
      status: e.status,
      body: {
        type: e.code === "invalid_request" || e.code === "no_eligible_provider" ? "invalid_request" : "error",
        code: e.code,
        message: e.message,
        retriable: e.retriable,
        request_id: requestId,
        ...(e.details ? { details: e.details } : {}),
      },
    };
  }
  return {
    status: 500,
    body: {
      type: "error",
      code: "internal_error",
      message: "an internal error occurred",
      retriable: true,
      request_id: requestId,
    },
  };
}
