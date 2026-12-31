-- Firebase as the identity provider (phase 2).
--
-- Firebase owns the credential, the verification email and the reset flow. Nelabs keeps the person's
-- memberships, roles, sessions and audit. A Firebase UID is an external identifier: it never becomes a
-- tenant or a role.

ALTER TABLE console_user ADD COLUMN IF NOT EXISTS auth_provider text NOT NULL DEFAULT 'password';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'console_user_auth_provider_check'
  ) THEN
    ALTER TABLE console_user ADD CONSTRAINT console_user_auth_provider_check
      CHECK (auth_provider IN ('password','firebase'));
  END IF;
END $$;

-- One UID ↔ one verified email. Rows in console_user remain per membership, so a person with three
-- workspaces keeps three rows and one Firebase identity.
CREATE TABLE IF NOT EXISTS firebase_identity (
  firebase_uid text PRIMARY KEY,
  email        text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  linked_by    text
);

-- A Firebase registration has no local password: the credential lives in Firebase.
ALTER TABLE signup ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE signup ADD COLUMN IF NOT EXISTS firebase_uid text;
-- While the person is expected to click the Firebase verification link, this token (hashed) is the only
-- way to ask "has Firebase verified this UID yet?" without a session.
ALTER TABLE signup ADD COLUMN IF NOT EXISTS pending_token_hash text;
ALTER TABLE signup ADD COLUMN IF NOT EXISTS pending_token_expires_at timestamptz;

CREATE INDEX IF NOT EXISTS signup_pending_token ON signup (pending_token_hash) WHERE pending_token_hash IS NOT NULL;
