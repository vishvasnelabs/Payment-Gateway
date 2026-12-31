-- Where a payer may be sent after a payment.
--
-- `return_url` went straight to the engine with no check, which makes the platform an open redirect:
-- whoever holds a key (or whoever can influence the field) can bounce a payer to any host and borrow
-- this product's credibility for it. A merchant now states its own hosts, and only those are accepted.
--
-- Hostnames only — no scheme, no path, no wildcard. A pattern language here is a pattern language to
-- get wrong, and "https://*.example.com" is exactly the entry that would be abused.

CREATE TABLE IF NOT EXISTS merchant_redirect_domain (
  merchant_id text NOT NULL REFERENCES merchant(id),
  host        text NOT NULL,
  added_by    text NOT NULL,
  added_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (merchant_id, host),
  -- Lowercase host, optional port, no scheme and no path. The check is here as well as in code
  -- because a bad row would silently authorise a redirect.
  CONSTRAINT merchant_redirect_domain_shape CHECK (host ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$')
);

COMMENT ON TABLE merchant_redirect_domain IS
  'Hosts allowed as a payment return_url. Empty means no return_url is accepted at all.';
