-- A permission belongs to a merchant.
--
-- Until now provider_permission carried no merchant_id, so an active row authorised its provider for
-- the whole deployment: fine with one merchant, and a cross-tenant payment path the moment there are
-- two. The gate stays fail-closed; this makes "whose account is this?" part of the row.
--
-- The two seeded rows in local databases cannot be attributed to a real merchant without inventing an
-- owner, so they are not deleted and not guessed: they are retired, and the constraint below stops any
-- future active row from being unattributed. A retired row still records what was granted, by whom and
-- on what evidence — history is kept, authority is not.

ALTER TABLE provider_permission ADD COLUMN IF NOT EXISTS merchant_id text REFERENCES merchant(id);

COMMENT ON COLUMN provider_permission.merchant_id IS
  'The merchant whose account this permission authorises. NULL only on retired rows written before
   scoping existed; the provider_permission_active_needs_merchant constraint refuses an active NULL.';

CREATE INDEX IF NOT EXISTS provider_permission_merchant_idx
  ON provider_permission (merchant_id, provider, status);

-- Retire, never delete: an unattributable active row is evidence of a grant, not of an owner.
UPDATE provider_permission
   SET status = 'revoked',
       revoked_at = COALESCE(revoked_at, now())
 WHERE merchant_id IS NULL
   AND status = 'active';

ALTER TABLE provider_permission DROP CONSTRAINT IF EXISTS provider_permission_active_needs_merchant;
ALTER TABLE provider_permission
  ADD CONSTRAINT provider_permission_active_needs_merchant
  CHECK (status <> 'active' OR merchant_id IS NOT NULL);
