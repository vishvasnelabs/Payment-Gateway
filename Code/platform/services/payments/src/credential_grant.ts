import type { Permission, PermissionFlow, PermissionMethod } from "./permissions.js";

/**
 * The permissions a verified credential earns.
 *
 * Connecting a provider is the second way a permission comes into existence (the first is the
 * merchant declaring one with evidence). Both paths must produce rows the schema accepts, and after
 * migration 023 that means every grant names its merchant — a deployment-wide grant is exactly what
 * the constraint exists to refuse. It lives here, not inline in the route, so the shape is testable
 * without calling a provider: the route cannot be unit-tested past that network call, which is how it
 * came to be the one grant path that forgot the column.
 */

export interface CredentialGrantInput {
  merchantId: string;
  provider: string;
  /** Kept as strings: they arrive from a request body and are validated by the route. */
  methods: string[];
  flows: string[];
  /** ISO date the credentials were confirmed, and when the grant lapses. */
  today: string;
  expiresOn: string;
  /** `${accountRef}#${keyFingerprint}` — evidence the provider produced, not one typed here. */
  evidenceRef: string;
  mode: "test" | "live";
  id?: () => string;
}

export function credentialPermissions(input: CredentialGrantInput): Permission[] {
  const nextId = input.id ?? (() => "pp_" + Math.random().toString(36).slice(2, 10));
  const out: Permission[] = [];
  for (const method of input.methods) {
    for (const flow of input.flows) {
      out.push({
        id: nextId(),
        merchantId: input.merchantId,
        provider: input.provider,
        method: method as PermissionMethod,
        flow: flow as PermissionFlow,
        action: "create",
        status: "active",
        effectiveFrom: input.today,
        expiresOn: input.expiresOn,
        evidenceRef: input.evidenceRef,
        evidenceKind: "provider_verification",
        mode: input.mode,
      });
    }
  }
  return out;
}
