-- Additive MFA (TOTP + recovery codes) and login challenge support.
CREATE TABLE IF NOT EXISTS user_mfa (
  email               text PRIMARY KEY,
  secret_ciphertext   text NOT NULL,
  confirmed_at        timestamptz,
  pending_expires_at  timestamptz,
  last_used_step      bigint,
  failed_attempts     integer NOT NULL DEFAULT 0,
  locked_until        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mfa_recovery_code (
  id          text PRIMARY KEY,
  email       text NOT NULL REFERENCES user_mfa(email) ON DELETE CASCADE,
  code_hash   text NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (email, code_hash)
);

CREATE TABLE IF NOT EXISTS mfa_challenge (
  id                   text PRIMARY KEY,
  token_hash           text NOT NULL UNIQUE,
  user_id              text NOT NULL,
  merchant_id          text NOT NULL,
  email                text NOT NULL,
  via                  text NOT NULL,
  must_change_password boolean NOT NULL DEFAULT false,
  expires_at           timestamptz NOT NULL,
  attempts             integer NOT NULL DEFAULT 0,
  used_at              timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mfa_challenge_expiry ON mfa_challenge (expires_at);
