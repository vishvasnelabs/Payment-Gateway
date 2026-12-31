-- 010 · a correction must say who and why.
--
-- payment_event already allows source='correction', but had nowhere to record the reason
-- or the person. A correction without those is indistinguishable from a bug that rewrote
-- history, so the columns are added and the constraint makes them mandatory for that source.
-- Additive only: existing rows keep NULLs, nothing is rewritten.

ALTER TABLE payment_event ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE payment_event ADD COLUMN IF NOT EXISTS actor text;

ALTER TABLE payment_event
  DROP CONSTRAINT IF EXISTS payment_event_correction_explicit;

ALTER TABLE payment_event
  ADD CONSTRAINT payment_event_correction_explicit CHECK (
    source <> 'correction'
    OR (reason IS NOT NULL AND length(btrim(reason)) > 0
        AND actor IS NOT NULL AND length(btrim(actor)) > 0)
  );
