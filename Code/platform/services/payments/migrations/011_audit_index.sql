-- 011 · the audit table is read by tenant and walked by sequence.
--
-- audit_event has existed since 001 with an append-only trigger, but nothing wrote to it
-- and nothing indexed it. Now that it is the durable trail, the two reads it serves get
-- their indexes: one tenant's page, and the whole chain in order.
-- Indexes only: no column, constraint or row is touched.

CREATE INDEX IF NOT EXISTS audit_event_merchant_seq
  ON audit_event (merchant_id, seq);

CREATE INDEX IF NOT EXISTS audit_event_seq
  ON audit_event (seq);
