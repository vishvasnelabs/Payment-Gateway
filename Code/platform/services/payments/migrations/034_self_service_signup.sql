-- Self-service signup, onboarding and the walkthrough's server-side state.
--
-- A person registers before they belong to any merchant, so the identity being verified cannot live in
-- console_user (merchant_id is NOT NULL). It lives here until the business details are complete; then
-- the merchant and its first owner are created together in one transaction.

CREATE TABLE IF NOT EXISTS signup (
  id                         text PRIMARY KEY,
  email                      text NOT NULL,
  name                       text NOT NULL,
  password_hash              text NOT NULL,
  status                     text NOT NULL DEFAULT 'verification_pending'
                             CHECK (status IN ('verification_pending','email_verified','completed','abandoned')),
  terms_version              text NOT NULL,
  terms_accepted_at          timestamptz NOT NULL DEFAULT now(),
  terms_ip                   text,
  business                   jsonb NOT NULL DEFAULT '{}'::jsonb,
  onboarding_token_hash      text,
  onboarding_token_expires_at timestamptz,
  completed_merchant_id      text,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now()
);
-- One live registration per address; completed or abandoned rows do not block a later attempt.
CREATE UNIQUE INDEX IF NOT EXISTS signup_live_email ON signup (lower(email))
  WHERE status IN ('verification_pending','email_verified');
CREATE INDEX IF NOT EXISTS signup_email ON signup (lower(email));

-- Hashed, single-use tokens. Reused later for password reset; the purpose keeps them apart.
CREATE TABLE IF NOT EXISTS email_token (
  id          text PRIMARY KEY,
  purpose     text NOT NULL CHECK (purpose IN ('verify_email','reset_password')),
  email       text NOT NULL,
  signup_id   text REFERENCES signup(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_token_signup ON email_token (signup_id, purpose);

-- Mail is queued in the database, never sent inline from a request. A transport drains it.
CREATE TABLE IF NOT EXISTS mail_outbox (
  id          text PRIMARY KEY,
  to_email    text NOT NULL,
  subject     text NOT NULL,
  body_text   text NOT NULL,
  template    text NOT NULL,
  vars        jsonb NOT NULL DEFAULT '{}'::jsonb,
  attempts    int NOT NULL DEFAULT 0,
  last_error  text,
  sent_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mail_outbox_pending ON mail_outbox (created_at) WHERE sent_at IS NULL;

-- What the business told us during onboarding. Kept apart from the merchant row: the merchant exists for
-- billing/identity; this profile is editable and carries the activation-relevant fields.
CREATE TABLE IF NOT EXISTS merchant_profile (
  merchant_id      text PRIMARY KEY REFERENCES merchant(id) ON DELETE CASCADE,
  legal_name       text NOT NULL,
  display_name     text NOT NULL,
  business_type    text NOT NULL,
  country          text NOT NULL DEFAULT 'IN',
  business_email   text,
  phone            text,
  website          text,
  address_line1    text,
  address_line2    text,
  city             text,
  state            text,
  pincode          text,
  gstin            text,
  pan              text,
  category         text,
  expected_volume  text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- Payment activation is separate from registration: a self-registered merchant can sign in and set up,
-- but live payments stay blocked until a Nelabs operator approves this record.
CREATE TABLE IF NOT EXISTS payment_activation (
  merchant_id  text PRIMARY KEY REFERENCES merchant(id) ON DELETE CASCADE,
  state        text NOT NULL DEFAULT 'not_requested'
               CHECK (state IN ('not_requested','requested','approved','rejected')),
  requested_by text,
  requested_at timestamptz,
  decided_by   text,
  decided_at   timestamptz,
  reason       text
);
