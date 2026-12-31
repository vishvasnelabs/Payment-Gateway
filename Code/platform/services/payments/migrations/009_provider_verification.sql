-- P11 · 009 · verified provider credentials
--
-- Evidence that a provider account exists and the merchant controls it, produced by the
-- provider itself rather than typed by a human. One row per provider per environment:
-- a test key and a live key are different accounts and must never be confused.
--
-- No secret is stored. account_ref is the provider's own identifier (or the key's public
-- prefix when the provider returns nothing better), which is enough to prove a check ran.

CREATE TABLE IF NOT EXISTS provider_verification (
  id           text PRIMARY KEY,
  merchant_id  text NOT NULL,
  provider     text NOT NULL,
  mode         text NOT NULL CHECK (mode IN ('test', 'live')),
  account_ref  text NOT NULL,
  status       text NOT NULL CHECK (status IN ('verified', 'rejected')),
  reason       text,
  verified_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, provider, mode)
);

CREATE INDEX IF NOT EXISTS provider_verification_merchant_idx
  ON provider_verification (merchant_id, provider, verified_at DESC);
