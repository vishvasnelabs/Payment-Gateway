-- P6 · 008 · engine events received
--
-- Dedupe lives in the database, not in memory: the engine retries, and a restart
-- between two deliveries must not let the same event apply twice.

CREATE TABLE IF NOT EXISTS engine_event (
  id          text PRIMARY KEY,
  event_type  text NOT NULL,
  payment_id  text,
  outcome     text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS engine_event_payment_idx ON engine_event (payment_id, received_at DESC);
