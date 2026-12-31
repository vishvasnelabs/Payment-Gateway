-- The order a merchant's receiver should apply events in.
--
-- Signatures prove *who* sent a delivery; they say nothing about whether it arrived in order. A
-- receiver that applies events as they land can apply yesterday's status after today's. The sequence
-- is per merchant and monotonic, sent as a header, so a receiver can drop an older one instead of
-- guessing.
--
-- Nullable on purpose: deliveries written before this column existed have no sequence, and inventing
-- one would misrepresent their order.

ALTER TABLE webhook_delivery ADD COLUMN IF NOT EXISTS event_sequence integer;

CREATE INDEX IF NOT EXISTS webhook_delivery_sequence_idx
  ON webhook_delivery (merchant_id, event_sequence DESC) WHERE event_sequence IS NOT NULL;

COMMENT ON COLUMN webhook_delivery.event_sequence IS
  'Per-merchant monotonic sequence, sent as x-nelabs-sequence. Absent on deliveries written before it existed.';
