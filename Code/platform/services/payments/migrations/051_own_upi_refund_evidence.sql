-- Own-UPI refund evidence trail.
-- Nelabs never moves merchant funds. This table records a merchant-reported external refund
-- (UPI app / bank transfer) with reference, evidence kind, note and actor. It never changes
-- payment status and never creates a provider refund.
CREATE TABLE IF NOT EXISTS refund_evidence (
  id            text PRIMARY KEY,
  merchant_id   text NOT NULL REFERENCES merchant(id) ON DELETE CASCADE,
  payment_id    text NOT NULL REFERENCES payment(id) ON DELETE CASCADE,
  amount        bigint NOT NULL CHECK (amount > 0),
  currency      text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  refund_ref    text NOT NULL,
  evidence_kind text NOT NULL CHECK (evidence_kind IN ('bank_statement','upi_app_reference','merchant_record')),
  note          text NOT NULL,
  status        text NOT NULL DEFAULT 'refunded_externally_recorded'
                CHECK (status = 'refunded_externally_recorded'),
  recorded_by   text NOT NULL,
  recorded_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, refund_ref)
);
CREATE INDEX IF NOT EXISTS refund_evidence_payment_idx
  ON refund_evidence (merchant_id, payment_id, recorded_at DESC);
