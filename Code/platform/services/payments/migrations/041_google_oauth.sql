-- Google OAuth sign-in state (single-use, short-lived) and identity provider metadata.
CREATE TABLE IF NOT EXISTS google_oauth_state (
  state       text PRIMARY KEY,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS google_oauth_state_expiry ON google_oauth_state (expires_at);
