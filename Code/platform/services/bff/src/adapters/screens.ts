/**
 * Adapters for the remaining merchant screens.
 *
 * Each returns the interface's list envelope — `{ size, data }` — from the
 * platform's own shape. Where the platform has no endpoint at all, there is no
 * adapter and the route stays a declared 501: an empty list would claim the
 * merchant has no refunds, which is a different statement from "we cannot list
 * them yet".
 */

export interface EngineList<T> { size: number; data: T[] }

/** Provider, read-only for merchants: no configuration, no credentials. */
export interface PlatformProvider {
  id?: string;
  provider?: string;
  name?: string;
  status?: string;
  capabilities?: string[];
  priority?: number;
  accountRef?: string;
}

export interface EngineConnector {
  connector_name: string;
  connector_label: string;
  connector_type: "payment_processor";
  disabled: boolean;
  /** Never populated from the platform: merchants must not receive credentials. */
  connector_account_details: null;
  /* Read-only by contract: the interface may show this, never change it. */
  nelabs_capabilities: string[];
  nelabs_priority: number | null;
  nelabs_status: string | null;
}

export function toEngineConnector(p: PlatformProvider): EngineConnector {
  const name = p.provider ?? p.id ?? p.name ?? "unknown";
  return {
    connector_name: name,
    connector_label: p.name ?? name,
    connector_type: "payment_processor",
    disabled: (p.status ?? "active").toLowerCase() !== "active",
    connector_account_details: null,
    nelabs_capabilities: Array.isArray(p.capabilities) ? p.capabilities : [],
    nelabs_priority: typeof p.priority === "number" ? p.priority : null,
    nelabs_status: p.status ?? null,
  };
}

export interface PlatformApiKey {
  id: string; label: string; role: string; prefix: string;
  status: string; createdAt: string;
}

export interface EngineApiKey {
  key_id: string;
  name: string;
  /** The platform stores only a hash; this is the display prefix, never the key. */
  prefix: string;
  role: string;
  active: boolean;
  created: string;
  /** Present so a merchant can see this is a Nelabs key, not an engine key. */
  source: "nelabs_platform";
}

export function toEngineApiKey(k: PlatformApiKey): EngineApiKey {
  return {
    key_id: k.id,
    name: k.label,
    prefix: k.prefix,
    role: k.role,
    active: k.status.toLowerCase() === "active",
    created: k.createdAt,
    source: "nelabs_platform",
  };
}

export function toEngineListOf<T, R>(rows: T[] | undefined, map: (row: T) => R): EngineList<R> {
  const list = Array.isArray(rows) ? rows : [];
  return { size: list.length, data: list.map(map) };
}
