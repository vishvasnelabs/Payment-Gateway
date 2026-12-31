-- P3 · 022 · cost has to come from somewhere, and the only honest somewhere is the merchant
--
-- Neither the engine's payment response nor any connector we read returns a fee: net_amount is
-- amount plus surcharge, not amount minus cost. So a cost figure can only be an estimate built
-- from rates the merchant declares, and it must be labelled that way. Storing the declaration
-- (not a computed total) keeps the provenance visible: who said the rate, and when.
CREATE TABLE IF NOT EXISTS provider_fee (
  merchant_id  text        NOT NULL,
  provider     text        NOT NULL,
  rate_bps     integer     NOT NULL CHECK (rate_bps BETWEEN 0 AND 5000),
  fixed_paise  integer     NOT NULL DEFAULT 0 CHECK (fixed_paise >= 0),
  declared_by  text        NOT NULL,
  declared_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (merchant_id, provider)
);

COMMENT ON TABLE provider_fee IS
  'Merchant-declared processing rates. Never a measured fee: no connector response carries one. Cost screens must present totals derived from this as estimates.';
