-- Checkout Theme Builder: persistent versioned design configuration and validated assets.
-- Separate from checkout_configuration (payment options/routing); demo themes stay in console local state.
CREATE TABLE IF NOT EXISTS checkout_theme (
  merchant_id        text PRIMARY KEY REFERENCES merchant(id) ON DELETE CASCADE,
  draft              jsonb NOT NULL,
  draft_version      integer NOT NULL DEFAULT 1,
  published_version_id text,
  updated_by         text NOT NULL,
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS checkout_theme_version (
  id             text PRIMARY KEY,
  merchant_id    text NOT NULL REFERENCES merchant(id) ON DELETE CASCADE,
  version_number integer NOT NULL,
  config         jsonb NOT NULL,
  schema_version integer NOT NULL DEFAULT 1,
  template       text NOT NULL,
  created_by     text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  published_by   text NOT NULL,
  published_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, version_number)
);
CREATE INDEX IF NOT EXISTS checkout_theme_version_merchant ON checkout_theme_version (merchant_id, version_number DESC);

ALTER TABLE checkout_theme
  ADD CONSTRAINT checkout_theme_published_version_fk
  FOREIGN KEY (published_version_id) REFERENCES checkout_theme_version(id);

CREATE TABLE IF NOT EXISTS checkout_theme_asset (
  id          text PRIMARY KEY,
  merchant_id text NOT NULL REFERENCES merchant(id) ON DELETE CASCADE,
  sha256      text NOT NULL,
  mime        text NOT NULL,
  bytes       bytea NOT NULL,
  width       integer,
  height      integer,
  byte_size   integer NOT NULL,
  kind        text NOT NULL DEFAULT 'logo',
  created_by  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, sha256, mime)
);
CREATE INDEX IF NOT EXISTS checkout_theme_asset_merchant ON checkout_theme_asset (merchant_id, created_at DESC);
