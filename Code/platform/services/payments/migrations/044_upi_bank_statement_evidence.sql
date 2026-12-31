-- UPI Intelligent Routing — direct-UPI bank-statement evidence and reconciliation.
--
-- Imports are read-only with respect to money and payment status. A verified credit requires an
-- exact UTR+amount or unique reference+amount match; human confirmation is explicitly labelled
-- and stored with verified=false so it can never enter routing success rates.

CREATE TABLE IF NOT EXISTS bank_statement_import (
  id                   text        PRIMARY KEY,
  merchant_id          text        NOT NULL REFERENCES merchant(id),
  file_name            text        NOT NULL,
  source_label         text        NOT NULL DEFAULT 'bank_statement',
  rows_total           integer     NOT NULL DEFAULT 0 CHECK (rows_total >= 0),
  matched_count        integer     NOT NULL DEFAULT 0 CHECK (matched_count >= 0),
  unmatched_count      integer     NOT NULL DEFAULT 0 CHECK (unmatched_count >= 0),
  mismatch_count       integer     NOT NULL DEFAULT 0 CHECK (mismatch_count >= 0),
  ambiguous_count      integer     NOT NULL DEFAULT 0 CHECK (ambiguous_count >= 0),
  already_matched_count integer    NOT NULL DEFAULT 0 CHECK (already_matched_count >= 0),
  ignored_debit_rows   integer     NOT NULL DEFAULT 0 CHECK (ignored_debit_rows >= 0),
  imported_by          text        NOT NULL,
  imported_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bank_statement_import_merchant ON bank_statement_import (merchant_id, imported_at DESC);

CREATE TABLE IF NOT EXISTS bank_statement_row (
  id                 text        PRIMARY KEY,
  import_id          text        NOT NULL REFERENCES bank_statement_import(id) ON DELETE CASCADE,
  merchant_id        text        NOT NULL REFERENCES merchant(id),
  row_number         integer     NOT NULL CHECK (row_number >= 1),
  utr                text,
  amount_minor       bigint      NOT NULL CHECK (amount_minor > 0),
  currency           text        NOT NULL CHECK (currency = 'INR'),
  credited_on        date        NOT NULL,
  narration          text        NOT NULL DEFAULT '',
  reference          text,
  match_state        text        NOT NULL DEFAULT 'unmatched'
                     CHECK (match_state IN ('unmatched','matched','amount_mismatch','ambiguous','already_matched','human_confirmed')),
  matched_payment_id text        REFERENCES payment(id),
  match_rule         text        CHECK (match_rule IN ('utr_and_amount','reference_and_amount','human_confirmation')),
  note               text,
  matched_at         timestamptz,
  matched_by         text,
  UNIQUE (import_id, row_number)
);
CREATE UNIQUE INDEX IF NOT EXISTS bank_statement_row_merchant_utr_unique
  ON bank_statement_row (merchant_id, utr) WHERE utr IS NOT NULL;
CREATE INDEX IF NOT EXISTS bank_statement_row_import ON bank_statement_row (import_id, row_number);
CREATE INDEX IF NOT EXISTS bank_statement_row_merchant ON bank_statement_row (merchant_id, match_state);

CREATE TABLE IF NOT EXISTS bank_statement_match (
  id           text        PRIMARY KEY,
  merchant_id  text        NOT NULL REFERENCES merchant(id),
  import_id    text        NOT NULL REFERENCES bank_statement_import(id) ON DELETE CASCADE,
  row_id       text        NOT NULL UNIQUE REFERENCES bank_statement_row(id) ON DELETE CASCADE,
  payment_id   text        NOT NULL REFERENCES payment(id),
  match_rule   text        NOT NULL CHECK (match_rule IN ('utr_and_amount','reference_and_amount','human_confirmation')),
  verified     boolean     NOT NULL,
  label        text        NOT NULL,
  amount_minor bigint      NOT NULL CHECK (amount_minor > 0),
  credited_on  date        NOT NULL,
  utr          text,
  matched_by   text        NOT NULL,
  matched_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bank_statement_match_verified_rule
    CHECK ((match_rule = 'human_confirmation' AND verified = false)
        OR (match_rule IN ('utr_and_amount','reference_and_amount') AND verified = true))
);
CREATE UNIQUE INDEX IF NOT EXISTS bank_statement_match_verified_payment
  ON bank_statement_match (merchant_id, payment_id) WHERE verified;
CREATE INDEX IF NOT EXISTS bank_statement_match_import ON bank_statement_match (merchant_id, import_id);
CREATE INDEX IF NOT EXISTS bank_statement_match_payment ON bank_statement_match (merchant_id, payment_id);

COMMENT ON TABLE bank_statement_match IS
  'Reconciled bank-statement evidence. verified=true credit matches count as direct-UPI successes; human_confirmation rows are labelled and always verified=false.';
