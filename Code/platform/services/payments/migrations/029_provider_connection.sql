-- A connection is a merchant's claim that a provider account is theirs, plus the evidence it produced.
--
-- The secret is deliberately absent. Connecting means "we asked the provider and it answered", and what
-- survives that is the fingerprint of the key and the reference the provider gave us. A stored secret we
-- do not need is a liability, and the money path already lives in the engine's connector config.
CREATE TABLE IF NOT EXISTS provider_connection (
  id              TEXT PRIMARY KEY,
  merchant_id     TEXT NOT NULL REFERENCES merchant(id),
  provider        TEXT NOT NULL,
  account_ref     TEXT NOT NULL,
  env             TEXT NOT NULL CHECK (env IN ('test', 'live')),
  key_fingerprint TEXT NOT NULL,
  evidence_ref    TEXT NOT NULL,
  -- Read-only lookup is a different capability from creating payments, and a connection may have one
  -- without the other.
  verifier_id     TEXT,
  methods         TEXT[] NOT NULL DEFAULT '{}',
  flows           TEXT[] NOT NULL DEFAULT '{}',
  verified_at     TIMESTAMPTZ NOT NULL,
  expires_on      DATE NOT NULL,
  state           TEXT NOT NULL CHECK (state IN ('connected', 'expired', 'revoked')),
  revoked_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One live connection per provider per environment; a revoked row stays for history.
CREATE UNIQUE INDEX IF NOT EXISTS provider_connection_active_unique
  ON provider_connection (merchant_id, provider, env) WHERE state <> 'revoked';

CREATE INDEX IF NOT EXISTS provider_connection_merchant
  ON provider_connection (merchant_id, state);
