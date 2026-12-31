-- Verified provider fees captured from uploaded settlement files.
-- Evidence only: no payment status, routing decision or fee schedule is changed.
-- A fee is recorded only for a certain matched settlement row (not weak amount/date match).
ALTER TABLE recon_row ADD COLUMN IF NOT EXISTS fee_minor bigint
  CHECK (fee_minor IS NULL OR fee_minor >= 0);
ALTER TABLE recon_row ADD COLUMN IF NOT EXISTS gst_minor bigint
  CHECK (gst_minor IS NULL OR gst_minor >= 0);
ALTER TABLE recon_run ADD COLUMN IF NOT EXISTS fees_recorded integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS payment_fee_evidence (
  id               text PRIMARY KEY,
  merchant_id      text NOT NULL REFERENCES merchant(id) ON DELETE CASCADE,
  payment_id       text NOT NULL REFERENCES payment(id) ON DELETE CASCADE,
  run_id           text NOT NULL REFERENCES recon_run(id) ON DELETE CASCADE,
  provider         text NOT NULL,
  fee_minor        bigint NOT NULL CHECK (fee_minor >= 0),
  gst_minor        bigint NOT NULL DEFAULT 0 CHECK (gst_minor >= 0),
  total_fee_minor  bigint NOT NULL CHECK (total_fee_minor >= 0),
  source           text NOT NULL DEFAULT 'settlement_file',
  recorded_by      text NOT NULL,
  recorded_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, payment_id)
);
CREATE INDEX IF NOT EXISTS payment_fee_evidence_payment_idx
  ON payment_fee_evidence (merchant_id, payment_id, recorded_at DESC);
