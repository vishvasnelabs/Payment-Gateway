-- P1 · 015 · console users (the people in the Team screen)
--
-- auth.ts held users in a Map: a restart erased the team, and two instances disagreed about
-- who existed. A member is now a row. The TOTP seed stays here because verification needs it;
-- it is never returned by a read route, only once when the member is created.
CREATE TABLE IF NOT EXISTS console_user (
  id             text PRIMARY KEY,
  merchant_id    text NOT NULL REFERENCES merchant(id),
  email          text NOT NULL,
  name           text NOT NULL DEFAULT '',
  role           text NOT NULL CHECK (role IN ('owner','admin','operator','viewer')),
  status         text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','suspended')),
  totp_secret    text NOT NULL,
  invited_by     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_active_at timestamptz,
  UNIQUE (merchant_id, email)
);

CREATE INDEX IF NOT EXISTS console_user_merchant ON console_user (merchant_id, created_at);
