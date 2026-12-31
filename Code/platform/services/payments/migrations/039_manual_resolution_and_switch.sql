-- 039 · Manual payment resolution and UPI collection settings.
--
-- A manual resolution is an explicit human assertion that a payment succeeded (Mark paid /
-- Approve UTR) or that a claim was rejected. It is recorded separately from the payment and
-- the audit trail so the UI can label it "Manually marked paid" rather than "bank verified".
-- The partial unique index permits at most one paid resolution per payment, even under retries.

CREATE TABLE IF NOT EXISTS payment_manual_resolution (
  id                 text PRIMARY KEY,
  merchant_id        text NOT NULL REFERENCES merchant(id),
  payment_id         text NOT NULL REFERENCES payment(id),
  claim_id           text,
  action             text NOT NULL CHECK (action IN ('mark_paid', 'approve_utr', 'reject_utr')),
  outcome            text NOT NULL CHECK (outcome IN ('paid', 'rejected')),
  from_status        text NOT NULL,
  to_status          text NOT NULL,
  reason             text NOT NULL CHECK (length(trim(reason)) >= 3),
  evidence_kind      text NOT NULL CHECK (evidence_kind IN ('bank_statement', 'provider_confirmation', 'utr_claim', 'manual_review', 'other')),
  evidence_ref       text NOT NULL CHECK (length(trim(evidence_ref)) >= 1),
  utr                text,
  actor              text NOT NULL,
  actor_role         text NOT NULL,
  confirmation       text NOT NULL,
  idempotency_key    text NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, idempotency_key)
);

CREATE UNIQUE INDEX IF NOT EXISTS payment_manual_resolution_one_paid
  ON payment_manual_resolution (merchant_id, payment_id)
  WHERE outcome = 'paid';

CREATE INDEX IF NOT EXISTS payment_manual_resolution_payment_idx
  ON payment_manual_resolution (merchant_id, payment_id, created_at DESC);

CREATE INDEX IF NOT EXISTS payment_manual_resolution_claim_idx
  ON payment_manual_resolution (merchant_id, claim_id)
  WHERE claim_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS upi_collection_settings (
  merchant_id   text PRIMARY KEY REFERENCES merchant(id),
  auto_switch   boolean NOT NULL DEFAULT false,
  updated_by    text,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
