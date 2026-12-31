import { systemQuery } from "./db.js";
import type { Permission, Registry } from "./permissions.js";

/**
 * The Postgres permission registry.
 *
 * Permissions are platform-level, not tenant-level: a provider permission covers
 * every merchant on that provider. That is why this is the one read that is not
 * tenant-scoped — written down here rather than discovered later.
 *
 * The gate needs a synchronous registry, so the table is read into a snapshot and
 * replaced on a timer. The epoch is what makes that safe: a write bumps it, the
 * snapshot picks it up within one refresh, and the gate treats a changed epoch as
 * a cache miss.
 */
export interface PermissionSnapshot {
  rows: Permission[];
  epoch: number;
}

export async function loadPermissionSnapshot(): Promise<PermissionSnapshot> {
  const rows = await systemQuery<{
    id: string; merchant_id: string | null; provider: string; method: string; flow: string; action: string; status: string;
    effective_from: string; expires_on: string; evidence_ref: string | null;
    evidence_kind: string | null; tos_version: string | null; granted_by: string | null;
  }>(`SELECT id, merchant_id, provider, method, flow, action, status,
            to_char(effective_from,'YYYY-MM-DD') AS effective_from,
            to_char(expires_on,'YYYY-MM-DD') AS expires_on,
            evidence_ref, evidence_kind, tos_version, granted_by
     FROM provider_permission ORDER BY provider, method, flow, action`);
  const ep = await systemQuery<{ epoch: string }>("SELECT epoch FROM permission_epoch WHERE id = 1");
  return {
    rows: rows.map((r) => ({
      id: r.id,
      merchantId: r.merchant_id ?? undefined,
      provider: r.provider,
      method: r.method as Permission["method"],
      flow: r.flow as Permission["flow"],
      action: r.action as Permission["action"],
      status: r.status as Permission["status"],
      effectiveFrom: r.effective_from,
      expiresOn: r.expires_on,
      evidenceRef: r.evidence_ref ?? undefined,
      evidenceKind: (r.evidence_kind as Permission["evidenceKind"]) ?? undefined,
      tosVersion: r.tos_version ?? undefined,
      grantedBy: r.granted_by ?? undefined,
    })),
    epoch: Number(ep[0]?.epoch ?? 0),
  };
}

/** A Registry over a snapshot, refreshed by whoever owns the timer. */
export class SnapshotRegistry implements Registry {
  constructor(private snap: PermissionSnapshot) {}
  list(): Permission[] { return this.snap.rows; }
  epoch(): number { return this.snap.epoch; }
  replace(snap: PermissionSnapshot): void { this.snap = snap; }
  get size(): number { return this.snap.rows.length; }
}
