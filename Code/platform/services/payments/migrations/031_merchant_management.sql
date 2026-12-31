-- Managing merchants, and suspending them without deleting anything.
--
-- Suspension is expressed on the keys, not only on the merchant row: a key that still resolves is a
-- key that still authorises, and "suspended" that leaves a working key is a cosmetic status.
ALTER TABLE api_key DROP CONSTRAINT IF EXISTS api_key_status_check;
ALTER TABLE api_key ADD CONSTRAINT api_key_status_check
  CHECK (status IN ('active', 'suspended', 'revoked'));

-- Who issued this key, and what it may do. Operator keys act across merchants; merchant keys do not.
ALTER TABLE api_key ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'operator';
ALTER TABLE api_key DROP CONSTRAINT IF EXISTS api_key_role_check;
ALTER TABLE api_key ADD CONSTRAINT api_key_role_check
  CHECK (role IN ('owner', 'admin', 'operator', 'viewer', 'platform_admin'));

-- Archive is the end state for a merchant who has left: history stays, nothing new happens.
ALTER TABLE merchant ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- A console session is a person in a workspace, so one person can hold several.
-- Tokens are stored hashed; the raw value never touches the database.
CREATE TABLE IF NOT EXISTS console_session (
  id           text PRIMARY KEY,
  merchant_id  text NOT NULL REFERENCES merchant(id),
  user_id      text NOT NULL REFERENCES console_user(id),
  token_hash   text NOT NULL UNIQUE,
  issued_at    timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  last_seen_at timestamptz
);
CREATE INDEX IF NOT EXISTS console_session_user ON console_session (user_id, merchant_id);
