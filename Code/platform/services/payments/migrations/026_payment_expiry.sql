-- When a UPI request stops being payable.
--
-- A payment is the record of what happened; the *invitation* to pay is the link or the QR, and that is
-- what expires. Storing the deadline on the payment makes the invitation's promise checkable after the
-- fact without pretending the record itself can expire.
--
-- Nullable on purpose: payments created before this column have no deadline, and inventing one for them
-- would fabricate a promise nobody made. New payments get one.

ALTER TABLE payment ADD COLUMN IF NOT EXISTS expires_at timestamptz;

COMMENT ON COLUMN payment.expires_at IS
  'When the payment request stops being payable. NULL for rows created before expiry existed. A
   settlement arriving after this is a late recovery: it still applies (the money is real) and is audited.';

CREATE INDEX IF NOT EXISTS payment_expiry_idx
  ON payment (merchant_id, expires_at) WHERE expires_at IS NOT NULL;
