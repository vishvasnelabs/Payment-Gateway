-- API keys are durable credentials. The prefix (shown in the console) and last-used time were
-- previously only kept in process memory, which hid DB-backed keys from the live console.
ALTER TABLE api_key ADD COLUMN IF NOT EXISTS prefix text;
ALTER TABLE api_key ADD COLUMN IF NOT EXISTS last_used_at timestamptz;
