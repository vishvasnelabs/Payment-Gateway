-- P1 · 014 · the audit digest gets a version
--
-- The first digest hashed objects in insertion order. jsonb does not preserve key order,
-- so verification after a read could disagree with the hash that was written — a false
-- break alarm on an untouched trail. Version 2 hashes a canonical form (keys sorted).
--
-- Existing rows keep version 1 and are verified with the algorithm they were written
-- with. Nothing is rewritten: an audit row that can be edited is not an audit row.
ALTER TABLE audit_event
  ADD COLUMN IF NOT EXISTS digest_version smallint NOT NULL DEFAULT 1;

COMMENT ON COLUMN audit_event.digest_version IS
  '1 = insertion-order digest (legacy), 2 = canonical digest. Verification uses the row''s own version.';
