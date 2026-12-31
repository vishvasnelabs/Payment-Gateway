-- P3 · 021 · a provider account knows what kind of connector it is
--
-- Until now every account was implicitly a payment processor. The engine's ConnectorType is
-- wider (payment_vas for fraud and risk, fin_operations for tax, three_ds for authenticators),
-- and a merchant's 3DS authenticator must not be routed a payment as though it were an
-- acquirer. The category is stored, defaulted for existing rows, and returned on reads.
ALTER TABLE provider_account
  ADD COLUMN IF NOT EXISTS connector_type text NOT NULL DEFAULT 'payment_processor';

CREATE INDEX IF NOT EXISTS provider_account_type ON provider_account (merchant_id, connector_type);

COMMENT ON COLUMN provider_account.connector_type IS
  'payment_processor | three_ds | fraud_risk | method_authentication | tax — what this account may be used for, taken from the connector catalogue.';
