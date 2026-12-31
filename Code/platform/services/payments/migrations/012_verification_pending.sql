-- 012 · the verification queue is a table, not a process's memory.
--
-- Until now a payment whose outcome was unknown lived only in an array. A restart emptied
-- it while the payment stayed PENDING_VERIFICATION in the ledger, so the queue and the
-- ledger disagreed and the morning report forgot work that was still owed.
--
-- One row per (merchant, payment): the primary key is what makes enqueueing idempotent, so
-- a payment cannot be queued twice however often it is seen. The partial index serves the
-- only query the scheduler makes: what is due and not yet escalated.

CREATE TABLE IF NOT EXISTS verification_pending (
  merchant_id     text NOT NULL REFERENCES merchant(id),
  payment_id      text NOT NULL,
  since           timestamptz NOT NULL,
  next_attempt_at timestamptz NOT NULL,
  attempts        integer NOT NULL DEFAULT 0,
  escalated       boolean NOT NULL DEFAULT false,
  last_error      text,
  lease_owner     text,
  lease_until     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (merchant_id, payment_id),
  CONSTRAINT verification_pending_attempts_check CHECK (attempts >= 0)
);

CREATE INDEX IF NOT EXISTS verification_pending_due
  ON verification_pending (next_attempt_at)
  WHERE escalated = false;

CREATE INDEX IF NOT EXISTS verification_pending_merchant
  ON verification_pending (merchant_id, since);
