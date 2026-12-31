-- P5 · 001 · the platform schema
--
-- Every table that holds merchant data carries merchant_id NOT NULL. There is no
-- table without it except schema_migrations, which is infrastructure and not
-- merchant data. This is the schema half of the tenancy property; the repository
-- half is that no query is issued without a tenant in the WHERE clause.

CREATE TABLE IF NOT EXISTS merchant (
  id            text PRIMARY KEY,
  name          text NOT NULL,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'closed')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS api_key (
  id            text PRIMARY KEY,
  merchant_id   text NOT NULL REFERENCES merchant(id),
  key_hash      text NOT NULL UNIQUE,      -- sha256 of the key; the key itself is never stored
  label         text NOT NULL,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz
);
CREATE INDEX IF NOT EXISTS api_key_merchant_idx ON api_key (merchant_id);

CREATE TABLE IF NOT EXISTS payment (
  id              text PRIMARY KEY,
  merchant_id     text NOT NULL REFERENCES merchant(id),
  status          text NOT NULL CHECK (status IN ('CREATED','REQUIRES_ACTION','PROCESSING','PENDING_VERIFICATION','SUCCEEDED','FAILED','REVERSED')),
  amount          bigint NOT NULL CHECK (amount BETWEEN 1 AND 10000000),
  currency        text NOT NULL CHECK (currency = 'INR'),
  method          text NOT NULL CHECK (method IN ('upi_intent','upi_qr','upi_collect','card')),
  reference       text,
  state_version   integer NOT NULL DEFAULT 0,
  last_verified_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_merchant_created_idx ON payment (merchant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_event (
  id          bigserial PRIMARY KEY,
  merchant_id text NOT NULL REFERENCES merchant(id),
  payment_id  text NOT NULL REFERENCES payment(id),
  from_status text,
  to_status   text NOT NULL,
  state_version integer NOT NULL,
  source      text NOT NULL CHECK (source IN ('api','engine','verification','correction')),
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_event_payment_idx ON payment_event (merchant_id, payment_id, occurred_at);

CREATE TABLE IF NOT EXISTS idempotency_key (
  merchant_id   text NOT NULL REFERENCES merchant(id),
  key           text NOT NULL,
  fingerprint   text NOT NULL,
  payment_id    text NOT NULL REFERENCES payment(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  PRIMARY KEY (merchant_id, key)
);

CREATE TABLE IF NOT EXISTS webhook_endpoint (
  id          text PRIMARY KEY,
  merchant_id text NOT NULL REFERENCES merchant(id),
  url         text NOT NULL,
  secret_hash text NOT NULL,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS webhook_endpoint_merchant_idx ON webhook_endpoint (merchant_id);

CREATE TABLE IF NOT EXISTS webhook_delivery (
  id            text PRIMARY KEY,
  merchant_id   text NOT NULL REFERENCES merchant(id),
  endpoint_id   text NOT NULL REFERENCES webhook_endpoint(id),
  event_id      text NOT NULL,
  event_type    text NOT NULL,
  payload       jsonb NOT NULL,
  attempts      integer NOT NULL DEFAULT 0,
  state         text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','delivered','dead')),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error    text,
  replayed_from text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (endpoint_id, event_id)
);

CREATE TABLE IF NOT EXISTS audit_event (
  id          text PRIMARY KEY,
  merchant_id text NOT NULL REFERENCES merchant(id),
  seq         bigserial,
  action      text NOT NULL,
  actor       text NOT NULL,
  target      text NOT NULL,
  before      jsonb,
  after       jsonb,
  prev_hash   text NOT NULL,
  hash        text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_event_merchant_idx ON audit_event (merchant_id, seq);
