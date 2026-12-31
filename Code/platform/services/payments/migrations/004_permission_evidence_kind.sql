-- P3 · 004 · permission evidence by kind
--
-- Decision D8 (8 December 2026): provider letters are replaced by two cheaper
-- and faster artefacts — the merchant's signed authorisation to act on its
-- behalf, and a captured version of the provider's published terms. The sponsor
-- accepted the residual risk; see docs/DECISIONS.md.
--
-- The gate stays fail-closed either way: a permission with no evidence is not a
-- permission, whatever kind it is.

ALTER TABLE provider_permission
  ADD COLUMN IF NOT EXISTS evidence_kind text
    CHECK (evidence_kind IN ('provider_letter','merchant_authorisation','provider_terms'));

ALTER TABLE provider_permission
  ADD COLUMN IF NOT EXISTS tos_version text;

-- Provider terms are only meaningful with the version that was accepted, because
-- terms change and a screenshot without a version proves nothing.
ALTER TABLE provider_permission DROP CONSTRAINT IF EXISTS provider_permission_tos_version_required;
ALTER TABLE provider_permission ADD CONSTRAINT provider_permission_tos_version_required
  CHECK (evidence_kind <> 'provider_terms' OR (tos_version IS NOT NULL AND length(tos_version) > 0));

-- Every active permission must name what kind of evidence backs it.
ALTER TABLE provider_permission DROP CONSTRAINT IF EXISTS provider_permission_evidence_kind_required;
ALTER TABLE provider_permission ADD CONSTRAINT provider_permission_evidence_kind_required
  CHECK (status <> 'active' OR evidence_kind IS NOT NULL);
