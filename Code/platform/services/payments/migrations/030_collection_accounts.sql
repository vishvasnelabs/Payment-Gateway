-- Collection accounts: which UPI ID takes the money today, and how much it may take.
--
-- `status` stays what it was — the lifecycle of the evidence behind the VPA. `accepting` is a separate
-- operational switch, because "we cannot prove this VPA is ours" and "we do not want to collect on it
-- this week" are different facts and merging them would lose one.
ALTER TABLE upi_vpa ADD COLUMN IF NOT EXISTS accepting boolean NOT NULL DEFAULT true;
ALTER TABLE upi_vpa ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;
ALTER TABLE upi_vpa ADD COLUMN IF NOT EXISTS daily_limit_minor bigint;
ALTER TABLE upi_vpa ADD CONSTRAINT upi_vpa_daily_limit_positive
  CHECK (daily_limit_minor IS NULL OR daily_limit_minor > 0);

-- One default per merchant: a rule the database keeps, not a convention the API remembers.
CREATE UNIQUE INDEX IF NOT EXISTS upi_vpa_one_default
  ON upi_vpa (merchant_id) WHERE is_default AND status = 'active';

-- Attribution. Without it "used today" is a guess, and a limit on a guess is decoration.
ALTER TABLE payment ADD COLUMN IF NOT EXISTS vpa_id text REFERENCES upi_vpa(id);
CREATE INDEX IF NOT EXISTS payment_vpa_created ON payment (merchant_id, vpa_id, created_at);
