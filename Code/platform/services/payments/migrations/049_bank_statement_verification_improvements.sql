-- Bank-statement verification improvements:
--  * file_hash detects re-importing the same credit statement even when rows lack UTRs
--  * variance fields classify amount mismatches as underpayment or overpayment for review
ALTER TABLE bank_statement_import ADD COLUMN IF NOT EXISTS file_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS bank_statement_import_file_hash_idx
  ON bank_statement_import (merchant_id, file_hash)
  WHERE file_hash IS NOT NULL;

ALTER TABLE bank_statement_row ADD COLUMN IF NOT EXISTS variance_minor bigint;
ALTER TABLE bank_statement_row ADD COLUMN IF NOT EXISTS variance_kind text
  CHECK (variance_kind IS NULL OR variance_kind IN ('underpayment','overpayment'));
