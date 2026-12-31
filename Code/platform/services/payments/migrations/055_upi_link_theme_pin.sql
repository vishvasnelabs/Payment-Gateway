-- Pin the published checkout theme version used when an own-UPI payment link is created.
-- Existing links keep a null snapshot and retain the legacy hosted page styling.
ALTER TABLE upi_payment_link ADD COLUMN IF NOT EXISTS theme_version_id text;
ALTER TABLE upi_payment_link ADD COLUMN IF NOT EXISTS theme_snapshot jsonb;
