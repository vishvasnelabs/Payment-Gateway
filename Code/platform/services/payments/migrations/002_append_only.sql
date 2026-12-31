-- P5 · 002 · the audit log cannot be edited, at the database level.
--
-- Application code already exposes no update or delete path, and every row is
-- hash-chained. This trigger is the third lock: an incident is exactly when
-- someone with a psql prompt decides a row would look better changed.

CREATE OR REPLACE FUNCTION reject_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_event is append-only: % is not permitted', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_event_no_update ON audit_event;
CREATE TRIGGER audit_event_no_update
  BEFORE UPDATE OR DELETE ON audit_event
  FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
