-- P6 · 006 · the merchant's engine identity and its connector account
--
-- One engine merchant per platform tenant; one connector account per provider.
-- The credential version is a number, not a copy: the vault holds the secret,
-- the engine holds an encrypted copy, and this row records which version is live.

CREATE TABLE IF NOT EXISTS provider_account (
  id                  text PRIMARY KEY,
  merchant_id         text NOT NULL REFERENCES merchant(id),
  provider            text NOT NULL,
  engine_merchant_id  text NOT NULL,
  connector_account_id text,
  credential_version  integer NOT NULL DEFAULT 1,
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','disabled')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, provider)
);
CREATE INDEX IF NOT EXISTS provider_account_merchant_idx ON provider_account (merchant_id, status);
