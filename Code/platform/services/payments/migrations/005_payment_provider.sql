-- P6 · 005 · which provider carried the payment, and what the engine calls it
--
-- The platform stores the routing decision with the payment, so "why did this go
-- to the expensive provider" is answerable from the row rather than from a log
-- that has since rotated.

ALTER TABLE payment ADD COLUMN IF NOT EXISTS provider text;
ALTER TABLE payment ADD COLUMN IF NOT EXISTS engine_payment_id text;
ALTER TABLE payment ADD COLUMN IF NOT EXISTS engine_status text;
ALTER TABLE payment ADD COLUMN IF NOT EXISTS routing_decision jsonb;

CREATE INDEX IF NOT EXISTS payment_provider_idx ON payment (merchant_id, provider, created_at DESC);
