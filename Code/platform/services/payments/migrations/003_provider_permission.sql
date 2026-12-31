-- P3 · 003 · provider permission registry
--
-- A permission is not a flag on a provider. It is a scope: this provider, these
-- methods, this flow, these actions, valid until this date, backed by this piece
-- of written evidence. The routing gate tests the scope against the request, so
-- a provider permitted for UPI collect is not a candidate for a card payment.

CREATE TABLE IF NOT EXISTS provider_permission (
  id             text PRIMARY KEY,
  provider       text NOT NULL,
  method         text NOT NULL CHECK (method IN ('card','upi_collect','upi_intent','upi_qr','netbanking','any')),
  flow           text NOT NULL CHECK (flow IN ('one_time','mandate','refund','any')),
  action         text NOT NULL CHECK (action IN ('create','read','verify','refund','webhook_delivery')),
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','revoked','expired')),
  effective_from date NOT NULL,
  expires_on     date NOT NULL,
  evidence_ref   text,
  evidence_url   text,
  granted_by     text,
  revoked_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, method, flow, action, effective_from)
);
CREATE INDEX IF NOT EXISTS provider_permission_lookup_idx
  ON provider_permission (provider, status, expires_on);

-- An active permission must carry an evidence reference. A provider cannot be
-- enabled on the strength of a phone call.
ALTER TABLE provider_permission DROP CONSTRAINT IF EXISTS provider_permission_evidence_required;
ALTER TABLE provider_permission ADD CONSTRAINT provider_permission_evidence_required
  CHECK (status <> 'active' OR (evidence_ref IS NOT NULL AND length(evidence_ref) > 0));

-- Epoch bumped on every write; hosts compare their cached epoch before routing,
-- so a revocation takes effect on the next payment rather than the next deploy.
CREATE TABLE IF NOT EXISTS permission_epoch (
  id    integer PRIMARY KEY CHECK (id = 1),
  epoch bigint NOT NULL DEFAULT 1,
  bumped_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO permission_epoch (id, epoch) VALUES (1, 1) ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION bump_permission_epoch() RETURNS trigger AS $$
BEGIN
  UPDATE permission_epoch SET epoch = epoch + 1, bumped_at = now() WHERE id = 1;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS provider_permission_bump_epoch ON provider_permission;
CREATE TRIGGER provider_permission_bump_epoch
  AFTER INSERT OR UPDATE OR DELETE ON provider_permission
  FOR EACH STATEMENT EXECUTE FUNCTION bump_permission_epoch();
