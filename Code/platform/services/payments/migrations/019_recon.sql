-- P3 · 019 · reconciliation runs, rows and proposals
--
-- A settlement file is evidence about what a provider paid out, not a verdict about what a
-- payment was. So a run records three things: what the file said, what our ledger said, and
-- where they disagree. It never edits a payment. When a match suggests a status change, the
-- run writes a *proposal*, and a person decides.
CREATE TABLE IF NOT EXISTS recon_run (
  id           text PRIMARY KEY,
  merchant_id  text NOT NULL REFERENCES merchant(id),
  source_name  text NOT NULL,
  file_name    text NOT NULL DEFAULT '',
  rows_total   integer NOT NULL DEFAULT 0,
  matched      integer NOT NULL DEFAULT 0,
  unmatched    integer NOT NULL DEFAULT 0,
  mismatched   integer NOT NULL DEFAULT 0,
  proposed     integer NOT NULL DEFAULT 0,
  created_by   text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recon_run_merchant ON recon_run (merchant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS recon_row (
  id            text PRIMARY KEY,
  run_id        text NOT NULL REFERENCES recon_run(id) ON DELETE CASCADE,
  merchant_id   text NOT NULL REFERENCES merchant(id),
  provider_ref  text NOT NULL,
  utr           text,
  amount        bigint NOT NULL,
  currency      text NOT NULL,
  settled_on    text,
  verdict       text NOT NULL CHECK (verdict IN ('matched','unmatched','mismatched')),
  payment_id    text,
  difference    bigint,
  note          text
);
CREATE INDEX IF NOT EXISTS recon_row_run ON recon_row (run_id, verdict);

CREATE TABLE IF NOT EXISTS recon_proposal (
  id               text PRIMARY KEY,
  run_id           text NOT NULL REFERENCES recon_run(id) ON DELETE CASCADE,
  merchant_id      text NOT NULL REFERENCES merchant(id),
  payment_id       text NOT NULL,
  provider_ref     text NOT NULL,
  current_status   text NOT NULL,
  proposed_status  text NOT NULL,
  amount           bigint NOT NULL,
  reason           text NOT NULL,
  state            text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','approved','rejected')),
  decided_by       text,
  decided_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, payment_id)
);
CREATE INDEX IF NOT EXISTS recon_proposal_pending ON recon_proposal (merchant_id, state);
