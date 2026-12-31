-- Console sign-in credentials.
--
-- Until now a console_user could only prove itself with a TOTP code issued by the owner. A merchant
-- needs to sign in with an email and a password, so each person gets a password hash. The hash is
-- scrypt with a per-row salt; the plaintext is never stored, logged, returned or audited.
ALTER TABLE console_user ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE console_user ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;

COMMENT ON COLUMN console_user.password_hash IS
  'scrypt$N$r$p$salt$hash. Null means the person has been invited but has not been given a password yet.';
