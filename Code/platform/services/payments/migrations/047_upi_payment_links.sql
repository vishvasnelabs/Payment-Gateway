-- Shareable own-UPI payment links. The link is a presentation wrapper around a real
-- payment row (method upi_collect, provider upi_vpa); status is always derived from that
-- payment row and never marked paid by the link itself.
CREATE TABLE IF NOT EXISTS upi_payment_link (
  id          text PRIMARY KEY,
  merchant_id text NOT NULL REFERENCES merchant(id) ON DELETE CASCADE,
  payment_id  text NOT NULL REFERENCES payment(id) ON DELETE CASCADE,
  vpa_id      text NOT NULL REFERENCES upi_vpa(id),
  amount      bigint NOT NULL CHECK (amount BETWEEN 1 AND 10000000),
  description text NOT NULL DEFAULT '',
  created_by  text NOT NULL DEFAULT 'unknown',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS upi_payment_link_merchant_idx ON upi_payment_link (merchant_id, created_at DESC);
