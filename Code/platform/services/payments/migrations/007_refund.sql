-- P6 · 007 · refunds
--
-- Full refunds only for now: partials need a reconciliation story we do not have
-- yet, and a half-refund that cannot be matched to a settlement line is worse
-- than no refund at all.

CREATE TABLE IF NOT EXISTS refund (
  id             text PRIMARY KEY,
  merchant_id    text NOT NULL REFERENCES merchant(id),
  payment_id     text NOT NULL REFERENCES payment(id),
  amount         bigint NOT NULL CHECK (amount > 0),
  currency       text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status         text NOT NULL CHECK (status IN ('PENDING','SUCCEEDED','FAILED','AMBIGUOUS')),
  reason         text,
  engine_refund_id text,
  engine_status  text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS refund_one_per_payment ON refund (merchant_id, payment_id);
CREATE INDEX IF NOT EXISTS refund_merchant_idx ON refund (merchant_id, created_at DESC);
