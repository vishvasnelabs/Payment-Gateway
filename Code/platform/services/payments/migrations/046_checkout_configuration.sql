-- Live Checkout Studio configuration. One durable configuration document per merchant.
-- The console validates option eligibility against its live catalogue before saving; the
-- platform owns durability, tenant scoping and the authenticated write boundary.
CREATE TABLE IF NOT EXISTS checkout_configuration (
  merchant_id text PRIMARY KEY REFERENCES merchant(id) ON DELETE CASCADE,
  state       jsonb NOT NULL,
  updated_by  text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Attribution for live setup performance. Added as an optional column on payment so
-- historical rows remain untouched and are reported as unattributed rather than guessed.
ALTER TABLE payment ADD COLUMN IF NOT EXISTS checkout_setup_id text;
CREATE INDEX IF NOT EXISTS payment_checkout_setup_idx ON payment (merchant_id, checkout_setup_id);
