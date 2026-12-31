-- UPI Intelligent Routing — shadow-mode policy persistence.
--
-- One workspace-level policy per merchant for now; per-setup overrides wait for the live
-- Checkout Studio configuration model. This table stores policy only: it does not alter
-- live payment routing or provider/engine behaviour.

CREATE TABLE IF NOT EXISTS upi_routing_policy (
  merchant_id       text        PRIMARY KEY REFERENCES merchant(id),
  version           integer     NOT NULL DEFAULT 1 CHECK (version >= 1),
  mode              text        NOT NULL CHECK (mode IN ('auto_balanced', 'priority', 'manual')),
  priority          jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(priority) = 'array'),
  manual_route_key  text,
  minimum_sample    integer     NOT NULL DEFAULT 30 CHECK (minimum_sample >= 1),
  allow_degraded    boolean     NOT NULL DEFAULT false,
  updated_by        text        NOT NULL,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT upi_routing_policy_manual_route_required
    CHECK (mode <> 'manual' OR (manual_route_key IS NOT NULL AND btrim(manual_route_key) <> '')),
  CONSTRAINT upi_routing_policy_priority_required
    CHECK (mode <> 'priority' OR jsonb_array_length(priority) > 0)
);

COMMENT ON TABLE upi_routing_policy IS
  'Merchant UPI routing policy. Defaults: auto_balanced, min 30 verified decided payments. Applies to live UPI Collect provider selection when live provider connections exist; own-UPI collection stays separate.';

COMMENT ON COLUMN upi_routing_policy.priority IS
  'Ordered route keys for merchant-priority mode and cold-start fallback, e.g. ["provider:razorpay","upi_vpa:vpa_1"].';
