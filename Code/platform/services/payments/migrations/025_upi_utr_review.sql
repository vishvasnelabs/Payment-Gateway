-- What a verifier said about a claim.
--
-- Kept separate from `upi_utr_submission` because the two are different facts: a claim is what a
-- customer said, a review is what a provider said. Overwriting the claim with a verdict would destroy
-- the evidence the review is about, and a claim can be reviewed more than once (a provider that later
-- has an answer, a different verifier, a human after an automated refusal).
--
-- `status_unchanged` is a property of the whole path, not of this table: a 'verified' row records that
-- the provider said the payment succeeded, and the status change still happens in the verify path.

CREATE TABLE IF NOT EXISTS upi_utr_review (
  id           text PRIMARY KEY,
  merchant_id  text NOT NULL REFERENCES merchant(id),
  claim_id     text NOT NULL REFERENCES upi_utr_submission(id) ON DELETE CASCADE,
  verifier     text NOT NULL,
  verdict      text NOT NULL CHECK (verdict IN
                 ('verified','not_found','ambiguous','not_configured','unreachable')),
  detail       text NOT NULL,
  provider_ref text,
  reviewed_by  text NOT NULL,
  reviewed_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS upi_utr_review_claim_idx
  ON upi_utr_review (merchant_id, claim_id, reviewed_at DESC);

COMMENT ON TABLE upi_utr_review IS
  'What a verifier answered about a UTR claim. Evidence only: no row here sets a payment SUCCEEDED.';
