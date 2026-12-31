-- Firebase password reset — phase 4.
--
-- Firebase owns the reset email and the new password. tokens_valid_after stores Firebase's
-- UserRecord.tokensValidAfterTime baseline for this linked identity: when Firebase reports a newer
-- value, a password reset (or explicit token revocation) happened, so Nelabs revokes its own sessions
-- and requires a fresh sign-in.
ALTER TABLE firebase_identity ADD COLUMN IF NOT EXISTS tokens_valid_after timestamptz;
