-- A password somebody else chose is a way in, not a settled password.
--
-- An owner who invites a member, an admin who resets a forgotten password, and the bootstrap command all
-- hand over a password the member did not choose. Until that member replaces it, the console only lets them
-- reach the change-password screen. The flag is cleared by /v1/me/password, never by the person who set it.
ALTER TABLE console_user ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN console_user.must_change_password IS
  'True when the current password was set by somebody else (invite, reset, bootstrap). Cleared only by the member changing it themselves.';
