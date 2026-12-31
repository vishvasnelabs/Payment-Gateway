-- P3 · 020 · the payment carries the UTR the bank will quote
--
-- UTR submissions lived only in a process-local store, so a settlement file could never be
-- matched by the one identity a bank actually uses; reconciliation silently fell back to
-- "same amount, nearby date", which is a guess. The payment row now keeps the UTR it was
-- given, so matching by UTR can fire.
ALTER TABLE payment ADD COLUMN IF NOT EXISTS utr text;

CREATE INDEX IF NOT EXISTS payment_utr ON payment (merchant_id, utr) WHERE utr IS NOT NULL;

COMMENT ON COLUMN payment.utr IS
  'Bank UTR submitted as evidence for this payment. One payment may receive several submissions; the latest is stored here, all are in the audit trail.';
