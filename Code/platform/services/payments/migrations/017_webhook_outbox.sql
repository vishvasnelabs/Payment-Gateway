-- P2 · 017 · the webhook outbox becomes real
--
-- 001 created webhook_endpoint and webhook_delivery, but the code kept both in Maps: a
-- restart forgot every queued delivery, and nothing ever emitted an event at all.
--
-- Two changes here:
--   1. an endpoint keeps its signing secret (a hash cannot sign a request), and
--   2. deliveries are indexed by due time so the worker's claim is a cheap index scan.
--
-- The secret is a signing key at rest. It is not a provider credential, and it is never
-- returned by a read route — only once, when the endpoint is registered.
ALTER TABLE webhook_endpoint ADD COLUMN IF NOT EXISTS secret text;

CREATE INDEX IF NOT EXISTS webhook_delivery_due
  ON webhook_delivery (next_attempt_at)
  WHERE state = 'pending';

CREATE INDEX IF NOT EXISTS webhook_delivery_event
  ON webhook_delivery (merchant_id, event_id);

COMMENT ON COLUMN webhook_endpoint.secret IS
  'HMAC signing secret for deliveries. Hash alone cannot sign, so the value is kept and never exposed after registration.';
