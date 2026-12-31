-- When a Firebase verification email was requested, so support can tell "never asked" from "asked and lost".
ALTER TABLE signup ADD COLUMN IF NOT EXISTS firebase_verification_requested_at timestamptz;
