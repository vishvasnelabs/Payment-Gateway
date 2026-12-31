-- P2 · 018 · UPI VPAs and the evidence that authorises them
--
-- A merchant's VPA is not a configuration value: it is an account that receives money, and
-- presenting a QR for one we cannot prove belongs to the merchant is how a payment ends up
-- with the wrong party. So the row carries its evidence, and the adapter refuses to build a
-- payment request for a VPA with none.
CREATE TABLE IF NOT EXISTS upi_vpa (
  id            text PRIMARY KEY,
  merchant_id   text NOT NULL REFERENCES merchant(id),
  vpa           text NOT NULL,
  label         text NOT NULL DEFAULT '',
  holder_name   text NOT NULL DEFAULT '',
  evidence_kind text NOT NULL CHECK (evidence_kind IN ('provider_letter','merchant_authorisation','bank_statement','provider_verification')),
  evidence_ref  text NOT NULL,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  verified_by   text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz,
  UNIQUE (merchant_id, vpa)
);

CREATE INDEX IF NOT EXISTS upi_vpa_merchant ON upi_vpa (merchant_id, status);

COMMENT ON COLUMN upi_vpa.evidence_ref IS
  'The document or provider reference that proves this VPA belongs to the merchant. No reference, no QR.';
