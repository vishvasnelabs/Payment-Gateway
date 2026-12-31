-- Phase 2 UPI Gateway: permission scope fixes for merchant-owned UPI collections.
--
-- 1. A merchant's own UPI ID is evidenced by the same kinds the VPA row accepts, including a bank
--    statement or provider verification. The old check constraint predated both kinds (and also
--    rejected provider_verification written by provider connections on a real database).
-- 2. The old unique key (provider, method, flow, action, effective_from) had no merchant, so a second
--    merchant could not grant the same permission on the same day, and a re-grant after revocation
--    collided with history. Keep history unlimited, allow one *active* grant per merchant + scope.
ALTER TABLE provider_permission DROP CONSTRAINT IF EXISTS provider_permission_evidence_kind_check;
ALTER TABLE provider_permission ADD CONSTRAINT provider_permission_evidence_kind_check
  CHECK (evidence_kind IS NULL OR evidence_kind IN
    ('provider_letter','merchant_authorisation','bank_statement','provider_terms','provider_verification'));

ALTER TABLE provider_permission
  DROP CONSTRAINT IF EXISTS provider_permission_provider_method_flow_action_effective_f_key;
CREATE UNIQUE INDEX IF NOT EXISTS provider_permission_active_scope
  ON provider_permission (merchant_id, provider, method, flow, action)
  WHERE status = 'active';

-- Backfill the merchant-owned UPI permission for active, accepting, evidenced VPAs that already exist
-- (the running platform only syncs on registration / switch changes, so an existing VPA must not wait
-- for the merchant to touch it). One active grant per merchant, matching the partial unique index.
INSERT INTO provider_permission
  (id, merchant_id, provider, method, flow, action, status, effective_from, expires_on,
   evidence_ref, evidence_kind, granted_by)
SELECT DISTINCT ON (v.merchant_id)
  'pp_upi_' || md5(v.merchant_id), v.merchant_id, 'upi_vpa', 'upi_collect', 'one_time', 'create', 'active',
  CURRENT_DATE, DATE '2099-12-31', v.id || '#' || v.evidence_ref, v.evidence_kind, 'migration:037'
FROM upi_vpa v
WHERE v.status = 'active' AND v.accepting AND length(v.evidence_ref) > 0
  AND NOT EXISTS (
    SELECT 1 FROM provider_permission p
     WHERE p.merchant_id = v.merchant_id AND p.provider = 'upi_vpa' AND p.status = 'active'
  )
ORDER BY v.merchant_id, v.is_default DESC, v.created_at ASC
ON CONFLICT (id) DO NOTHING;
