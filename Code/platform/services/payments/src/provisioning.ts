import { systemQuery } from "./db.js";
import type { TenantId } from "./tenancy.js";
import type { EngineClient } from "./engine_client.js";

/**
 * Provisioning.
 *
 * A merchant cannot take a payment until the engine knows it exists and holds its
 * connector credentials. Two steps, both idempotent, both recorded:
 *
 *   1. the engine merchant, one per platform tenant;
 *   2. the connector account, one per provider, with the merchant's own keys.
 *
 * The platform keeps the authoritative credential in its vault; the engine holds
 * an encrypted copy. This row records which version is live, not the secret.
 */
export interface ProvisionResult {
  merchantId: TenantId;
  engineMerchantId: string;
  provider: string;
  connectorAccountId: string | null;
  status: "pending" | "active" | "disabled";
  credentialVersion: number;
}

export class ProvisioningError extends Error {}

export function engineMerchantIdFor(tenantId: TenantId): string {
  // Deterministic, so a retried provision cannot create a second engine merchant.
  return `mch_${tenantId}`;
}

/**
 * The platform's connector categories are product concepts; the engine has its own ConnectorType
 * enum. Passing the product label straight through made non-payment categories fail at the engine
 * with a schema error after the platform had already recorded a pending account.
 */
export function engineConnectorTypeFor(connectorType: string): string {
  const types: Record<string, string> = {
    payment_processor: "payment_processor",
    "3ds": "authentication_processor",
    three_ds: "authentication_processor",
    fraud_risk: "payment_vas",
    method_authentication: "payment_method_auth",
    tax: "tax_processor",
  };
  const mapped = types[connectorType];
  if (!mapped) {
    throw new ProvisioningError(`connector type ${connectorType} has no engine mapping; nothing was activated`);
  }
  return mapped;
}

/**
 * Map the merchant's dashboard fields to the connector's own auth shape. Sending the raw form
 * object to the engine would only ever be a 400: the engine expects its auth_type keys, and the
 * field names differ by provider. A provider without a tested mapping is refused before any
 * engine call, so a half-configured connector is never stored as installed.
 */
export function engineConnectorAccountDetails(
  provider: string,
  credentials: Record<string, string>,
): Record<string, unknown> {
  const field = (name: string): string => {
    const value = credentials[name];
    return typeof value === "string" ? value.trim() : "";
  };
  if (provider === "razorpay") {
    const keyId = field("key_id");
    const keySecret = field("key_secret");
    if (!keyId || !keySecret) {
      throw new ProvisioningError("razorpay needs key_id and key_secret; nothing was activated");
    }
    // Razorpay's connector reads BodyKey.api_key as the key id and BodyKey.key1 as the secret.
    return { auth_type: "BodyKey", api_key: keyId, key1: keySecret };
  }
  if (provider === "phonepe") {
    const merchantId = field("merchant_id");
    const saltKey = field("salt_key");
    const saltIndex = field("salt_index");
    if (!merchantId || !saltKey || !saltIndex) {
      throw new ProvisioningError("phonepe needs merchant_id, salt_key and salt_index; nothing was activated");
    }
    return { auth_type: "SignatureKey", api_key: merchantId, key1: saltKey, api_secret: saltIndex };
  }
  throw new ProvisioningError(
    `connector credential mapping for ${provider} is not configured on this build; nothing was activated`,
  );
}

export async function ensureMerchant(engine: EngineClient, tenantId: TenantId, name: string): Promise<string> {
  const id = engineMerchantIdFor(tenantId);
  try {
    // EngineClient.createMerchant is idempotent: it reads the account before creating it.
    await engine.createMerchant(id, name);
  } catch (e) {
    throw new ProvisioningError(`merchant provisioning failed: ${e instanceof Error ? e.message : e}`);
  }
  return id;
}

export async function installConnector(
  engine: EngineClient,
  tenantId: TenantId,
  provider: string,
  credentials: Record<string, string>,
  credentialVersion = 1,
  connectorType = "payment_processor",
): Promise<ProvisionResult> {
  const engineMerchantId = engineMerchantIdFor(tenantId);
  // Resolve both mappings before touching the database: a refused connector leaves no pending row.
  const engineType = engineConnectorTypeFor(connectorType);
  const connectorAccountDetails = engineConnectorAccountDetails(provider, credentials);
  const provisionalId = `mca_${tenantId}_${provider}`;

  await systemQuery(
    `INSERT INTO provider_account (id, merchant_id, provider, engine_merchant_id, status, credential_version, connector_type)
     VALUES ($1,$2,$3,$4,'pending',$5,$6)
     ON CONFLICT (merchant_id, provider) DO UPDATE SET updated_at = now(), credential_version = $5, connector_type = $6`,
    [provisionalId, tenantId, provider, engineMerchantId, credentialVersion, connectorType]);

  let response: { merchant_connector_id?: string } | undefined;
  try {
    response = await engine.createConnectorAccount({
      merchantId: engineMerchantId,
      connector: provider,
      connectorType: engineType,
      connectorAccountDetails,
    }) as { merchant_connector_id?: string } | undefined;
  } catch (e) {
    // Leave the row pending: a failed install is a provisioning task, not a
    // reason to pretend the provider is live.
    throw new ProvisioningError(`connector install failed for ${provider}: ${e instanceof Error ? e.message : e}`);
  }

  // The engine's merchant_connector_id is the account reference later reads use. Older/fake
  // clients may not return one, so keep the deterministic local id as a fallback.
  const connectorAccountId = response?.merchant_connector_id || provisionalId;
  await systemQuery(
    `UPDATE provider_account SET status='active', connector_account_id=$1, updated_at=now()
     WHERE merchant_id=$2 AND provider=$3`,
    [connectorAccountId, tenantId, provider]);

  return { merchantId: tenantId, engineMerchantId, provider, connectorAccountId, status: "active", credentialVersion };
}

export async function accountFor(tenantId: TenantId, provider: string): Promise<ProvisionResult | null> {
  const rows = await systemQuery<{
    engine_merchant_id: string; connector_account_id: string | null; status: string; credential_version: number;
  }>(`SELECT engine_merchant_id, connector_account_id, status, credential_version
      FROM provider_account WHERE merchant_id=$1 AND provider=$2`, [tenantId, provider]);
  const r = rows[0];
  if (!r) return null;
  return {
    merchantId: tenantId,
    engineMerchantId: r.engine_merchant_id,
    provider,
    connectorAccountId: r.connector_account_id,
    status: r.status as ProvisionResult["status"],
    credentialVersion: r.credential_version,
  };
}
