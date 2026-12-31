-- Explicit manual attribution of historical own-UPI payments to a Checkout Studio setup.
-- The existing checkout_setup_id remains the single attribution key; these columns record
-- that it was assigned after the fact, by whom and with what evidence note. Nothing is
-- overwritten: only payments with checkout_setup_id IS NULL can be attributed manually.
ALTER TABLE payment ADD COLUMN IF NOT EXISTS checkout_setup_attribution_source text
  CHECK (checkout_setup_attribution_source IS NULL OR checkout_setup_attribution_source IN ('runtime','manual_historical'));
ALTER TABLE payment ADD COLUMN IF NOT EXISTS checkout_setup_attribution_note text;
ALTER TABLE payment ADD COLUMN IF NOT EXISTS checkout_setup_attributed_by text;
ALTER TABLE payment ADD COLUMN IF NOT EXISTS checkout_setup_attributed_at timestamptz;

-- Existing rows that already carry a setup id were captured at payment creation time.
UPDATE payment
   SET checkout_setup_attribution_source = 'runtime'
 WHERE checkout_setup_id IS NOT NULL
   AND checkout_setup_attribution_source IS NULL;
