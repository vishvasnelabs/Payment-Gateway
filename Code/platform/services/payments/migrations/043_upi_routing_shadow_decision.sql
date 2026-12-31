-- UPI Intelligent Routing — real-data shadow decision log.
--
-- One row per explicit shadow evaluation. These rows are observations only:
-- applied_live is false by schema constraint and no payment/checkout/engine path reads
-- this table for execution. It is the audit/review record for Phase 3 shadow mode.

CREATE TABLE IF NOT EXISTS upi_routing_shadow_decision (
  id                text        PRIMARY KEY,
  merchant_id       text        NOT NULL REFERENCES merchant(id),
  amount_minor      bigint      NOT NULL CHECK (amount_minor > 0),
  environment       text        NOT NULL CHECK (environment IN ('live', 'test')),
  policy_version    integer     NOT NULL DEFAULT 0 CHECK (policy_version >= 0),
  policy            jsonb       NOT NULL CHECK (jsonb_typeof(policy) = 'object'),
  decision          jsonb       NOT NULL CHECK (jsonb_typeof(decision) = 'object'),
  route_labels      jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(route_labels) = 'object'),
  notes             jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(notes) = 'array'),
  chosen_route_key  text,
  selection_reason  text        NOT NULL,
  cold_start        boolean     NOT NULL DEFAULT false,
  applied_live      boolean     NOT NULL DEFAULT false CHECK (applied_live = false),
  created_by        text        NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS upi_routing_shadow_decision_merchant_created
  ON upi_routing_shadow_decision (merchant_id, created_at DESC);

COMMENT ON TABLE upi_routing_shadow_decision IS
  'Read-only shadow routing evaluations against actual merchant data. applied_live is always false; live routing does not read or apply these rows.';
