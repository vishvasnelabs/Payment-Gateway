-- Webhook delivery diagnostics: when the last attempt ran and the HTTP status it received.
-- Enables the console delivery log to show the actual response and dead-letter state
-- instead of inferring them from the next retry time.
ALTER TABLE webhook_delivery ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz;
ALTER TABLE webhook_delivery ADD COLUMN IF NOT EXISTS last_response_code integer;
