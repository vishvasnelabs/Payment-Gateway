/**
 * Provider onboarding: recording that a merchant is allowed to take payments through a
 * provider, and what that permission rests on.
 *
 * The platform stores permissions; this validates what a merchant submits before it
 * ever reaches the registry. Nothing here invents evidence, and nothing defaults a
 * field that a human is supposed to have supplied - an empty terms version or a blank
 * reference is refused rather than filled in.
 */

export const METHODS = ["card", "upi_collect", "upi_intent", "upi_qr", "netbanking", "any"] as const;
export const FLOWS = ["one_time", "mandate", "refund", "any"] as const;
export const ACTIONS = ["create", "read", "verify", "refund", "webhook_delivery"] as const;
export const EVIDENCE_KINDS = ["provider_verification", "provider_terms", "provider_letter", "merchant_authorisation"] as const;

export type Method = (typeof METHODS)[number];
export type Flow = (typeof FLOWS)[number];
export type Action = (typeof ACTIONS)[number];
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export interface PermissionDraft {
  provider: string;
  method: Method;
  flow: Flow;
  action: Action;
  evidenceKind: EvidenceKind;
  evidenceRef: string;
  tosVersion?: string;
  effectiveFrom: string;
  expiresOn: string;
  /** The person who states they are authorised to grant this, from the session. */
  grantedBy: string;
  authorised: boolean;
}

export interface Issue {
  field: string;
  code: string;
  message: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Tomorrow or later. A permission expiring today is not a permission for tomorrow. */
export function expiryIsUsable(expiresOn: string, today: string): boolean {
  return ISO_DATE.test(expiresOn) && expiresOn > today;
}

export interface Validation {
  ok: boolean;
  issues: Issue[];
  value?: PermissionDraft;
}

export function validatePermission(body: unknown, todayIso: string, actor: string): Validation {
  const b = (body ?? {}) as Record<string, unknown>;
  const issues: Issue[] = [];
  const str = (k: string): string => (typeof b[k] === "string" ? (b[k] as string).trim() : "");

  const provider = str("provider");
  if (!provider) issues.push({ field: "provider", code: "provider_required", message: "Choose the provider this permission is for." });

  const method = str("method") as Method;
  if (!METHODS.includes(method)) issues.push({ field: "method", code: "method_invalid", message: `method must be one of ${METHODS.join(", ")}` });

  const flow = str("flow") as Flow;
  if (!FLOWS.includes(flow)) issues.push({ field: "flow", code: "flow_invalid", message: `flow must be one of ${FLOWS.join(", ")}` });

  const action = (str("action") || "create") as Action;
  if (!ACTIONS.includes(action)) issues.push({ field: "action", code: "action_invalid", message: `action must be one of ${ACTIONS.join(", ")}` });

  const evidenceKind = str("evidenceKind") as EvidenceKind;
  if (!EVIDENCE_KINDS.includes(evidenceKind)) {
    issues.push({
      field: "evidenceKind", code: "evidence_kind_required",
      message: "Name what the permission rests on: provider terms, a provider letter, or the merchant's own authorisation.",
    });
  }

  const evidenceRef = str("evidenceRef");
  if (evidenceRef.length < 4) {
    issues.push({
      field: "evidenceRef", code: "evidence_required",
      // No placeholder is accepted: "TBD", "n/a" or a blank would make the registry
      // claim a permission nobody can produce.
      message: "Give the document this permission rests on (contract id, signed letter ref, or ticket). A placeholder will not do.",
    });
  }

  const tosVersion = str("tosVersion");
  if (evidenceKind === "provider_terms" && !tosVersion) {
    issues.push({
      field: "tosVersion", code: "tos_version_required",
      message: "Name the terms version that was accepted, e.g. 2026-11-01. Without it the permission cannot be audited.",
    });
  }

  const effectiveFrom = str("effectiveFrom") || todayIso;
  if (!ISO_DATE.test(effectiveFrom)) {
    issues.push({ field: "effectiveFrom", code: "effective_from_invalid", message: "effectiveFrom must be a date (YYYY-MM-DD)." });
  }

  const expiresOn = str("expiresOn");
  if (!expiryIsUsable(expiresOn, todayIso)) {
    issues.push({
      field: "expiresOn", code: "expiry_required",
      message: "An expiry date after today is required. A permission without an end cannot be reviewed.",
    });
  }

  const authorised = b.authorised === true;
  if (!authorised) {
    issues.push({
      field: "authorised", code: "authorisation_required",
      message: "Confirm you are authorised by the merchant to grant this permission.",
    });
  }

  if (actor.trim().length === 0) {
    issues.push({ field: "grantedBy", code: "actor_required", message: "A permission needs a named person who granted it." });
  }

  if (issues.length > 0) return { ok: false, issues };

  return {
    ok: true,
    issues: [],
    value: {
      provider, method, flow, action, evidenceKind, evidenceRef,
      ...(tosVersion ? { tosVersion } : {}),
      effectiveFrom, expiresOn, grantedBy: actor, authorised,
    },
  };
}

/** Exactly the platform's field names, and nothing it does not accept. */
export function toPlatformPermission(draft: PermissionDraft): Record<string, unknown> {
  return {
    provider: draft.provider,
    method: draft.method,
    flow: draft.flow,
    action: draft.action,
    evidence_kind: draft.evidenceKind,
    evidence_ref: draft.evidenceRef,
    ...(draft.tosVersion ? { tos_version: draft.tosVersion } : {}),
    effective_from: draft.effectiveFrom,
    expires_on: draft.expiresOn,
  };
}
