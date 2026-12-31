-- P1 · 013 · the permission registry stays deployment-scoped (recorded, not assumed)
--
-- A per-merchant permission was attempted and reverted: provider_permission carries no
-- merchant_id, db.test.ts pins that invariant, and the two rows already in local
-- databases cannot be attributed to a merchant without inventing an owner. Rather than
-- backfill a guess, the scope stays as designed and the limitation is written down here
-- and in docs/BACKLOG.md so the next person does not rediscover it.
--
-- The column is dropped if an intermediate build added it.
ALTER TABLE provider_permission DROP COLUMN IF EXISTS merchant_id;
