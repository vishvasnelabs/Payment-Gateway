-- Every UTR a customer quotes, kept as evidence.
--
-- `payment.utr` holds the latest one, which is what a settlement file matches against. That is not
-- enough on its own: it overwrites, so a second claim replaces the first, a duplicate looks like a
-- new submission, and there is no way to see how many times someone has insisted they paid — which
-- is exactly the signal a reviewer needs. The reference implementation kept a counter and a cap for
-- this reason; a counter alone would still lose who submitted what and when, so this is an
-- append-only log and the cap is computed from it.
--
-- Nothing here can move a payment. An outcome of 'matched' records that a *provider read* agreed;
-- the status change still happens through the verify path.

CREATE TABLE IF NOT EXISTS upi_utr_submission (
  id           text PRIMARY KEY,
  merchant_id  text NOT NULL REFERENCES merchant(id),
  payment_id   text NOT NULL,
  utr          text NOT NULL CHECK (utr ~ '^[0-9]{12}$'),
  submitted_by text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  outcome      text NOT NULL DEFAULT 'recorded'
               CHECK (outcome IN ('recorded','duplicate','matched','unmatched','pending')),
  note         text,
  -- One row per (payment, UTR): a customer re-sending the same reference is idempotent, not
  -- evidence of a second transfer. A different UTR is a new row and counts toward the cap.
  UNIQUE (merchant_id, payment_id, utr)
);

CREATE INDEX IF NOT EXISTS upi_utr_submission_payment_idx
  ON upi_utr_submission (merchant_id, payment_id, submitted_at DESC);

-- The same UTR appearing on two payments is a red flag to surface, so it needs an index that
-- answers "where else has this reference been used?" without a full scan.
CREATE INDEX IF NOT EXISTS upi_utr_submission_utr_idx
  ON upi_utr_submission (merchant_id, utr);

COMMENT ON TABLE upi_utr_submission IS
  'Append-only UTR claims. A UTR is evidence, never proof: no row here can set a payment SUCCEEDED.';
