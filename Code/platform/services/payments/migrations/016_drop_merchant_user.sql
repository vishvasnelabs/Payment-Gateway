-- P1 · 016 · remove the abandoned member table
--
-- An intermediate build created merchant_user before the design settled on console_user
-- (the row auth.ts needs, because a member also has a TOTP seed). Databases that ran that
-- build carry the empty table; drop it so the schema invariant — one member table, with
-- merchant_id NOT NULL — holds again.
DROP TABLE IF EXISTS merchant_user;
