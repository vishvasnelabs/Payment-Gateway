-- Live business profiles: separate merchant-facing names for ledger views.
-- Payments carry business_profile_id; historical rows default to the implicit 'default' profile.
CREATE TABLE IF NOT EXISTS business_profile (
  merchant_id text NOT NULL REFERENCES merchant(id),
  id text NOT NULL,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (merchant_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS business_profile_active_name
  ON business_profile (merchant_id, lower(name)) WHERE status = 'active';
ALTER TABLE payment ADD COLUMN IF NOT EXISTS business_profile_id text NOT NULL DEFAULT 'default';
CREATE INDEX IF NOT EXISTS payment_business_profile ON payment (merchant_id, business_profile_id);
