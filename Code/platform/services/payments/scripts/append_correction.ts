/**
 * Append a correction to a payment's history, and bring its row back in line with it.
 *
 * A correction is not a rewrite. Nothing is updated or deleted. It appends one event with
 * source='correction', the reason and the actor, then moves the payment row to that event's
 * version. The database refuses a correction without both (migration 010).
 *
 * Dry run by default. Pass --apply to write.
 *
 *   npx tsx scripts/append_correction.ts --payment=pay_x --from=PENDING_VERIFICATION \
 *     --to=CREATED --reason="..." --actor="..." --apply
 */
import { Client } from "pg";

interface Args {
  payment: string;
  from: string;
  to: string;
  reason: string;
  actor: string;
  apply: boolean;
}

function parse(argv: string[]): Args {
  const get = (k: string): string | undefined => {
    const hit = argv.find((a) => a.startsWith(`--${k}=`));
    return hit ? hit.slice(k.length + 3) : undefined;
  };
  const payment = get("payment");
  const from = get("from");
  const to = get("to");
  const reason = get("reason");
  const actor = get("actor");
  if (!payment || !from || !to || !reason || !actor) {
    console.error("usage: --payment= --from= --to= --reason= --actor= [--apply]");
    process.exit(2);
  }
  return { payment, from, to, reason, actor, apply: argv.includes("--apply") };
}

async function main() {
  const a = parse(process.argv.slice(2));
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required");
    process.exit(2);
  }

  const db = new Client({ connectionString: url });
  await db.connect();

  try {
    await db.query("BEGIN");

    // Lock the row so nothing can move underneath the checks.
    const row = (await db.query(
      `SELECT id, merchant_id, status, state_version FROM payment WHERE id = $1 FOR UPDATE`,
      [a.payment],
    )).rows[0];
    if (!row) throw new Error(`no such payment: ${a.payment}`);

    const last = (await db.query(
      `SELECT id, from_status, to_status, state_version, source
         FROM payment_event WHERE payment_id = $1 ORDER BY state_version DESC, id DESC LIMIT 1`,
      [a.payment],
    )).rows[0];
    if (!last) throw new Error("payment has no events; a correction needs a history to correct");

    const already = (await db.query(
      `SELECT count(*)::int AS n FROM payment_event WHERE payment_id = $1 AND source = 'correction'`,
      [a.payment],
    )).rows[0].n as number;
    if (already > 0) throw new Error("this payment already has a correction; refusing to stack them");

    // The chain rules this correction has to obey.
    if (last.to_status !== a.from) {
      throw new Error(`last event says ${last.to_status}, not ${a.from}; refusing to invent a transition`);
    }
    const expectedVersion = Number(last.state_version) + 1;
    if (Number(row.state_version) >= expectedVersion) {
      throw new Error(`row is already at version ${row.state_version}; nothing to correct`);
    }
    if (row.status !== a.to) {
      throw new Error(`row says ${row.status}, not ${a.to}; this correction would not be the next truth`);
    }

    console.log(JSON.stringify({
      payment: row.id, merchant: row.merchant_id,
      row: { status: row.status, version: Number(row.state_version) },
      lastEvent: { id: String(last.id), to: last.to_status, version: Number(last.state_version) },
      correction: { from: a.from, to: a.to, version: expectedVersion, reason: a.reason, actor: a.actor },
    }, null, 2));

    if (!a.apply) {
      await db.query("ROLLBACK");
      console.log("\nDRY RUN — nothing written. Re-run with --apply.");
      return;
    }

    const inserted = await db.query(
      `INSERT INTO payment_event (merchant_id, payment_id, from_status, to_status, state_version, source, reason, actor)
       VALUES ($1, $2, $3, $4, $5, 'correction', $6, $7) RETURNING id, occurred_at`,
      [row.merchant_id, row.id, a.from, a.to, expectedVersion, a.reason, a.actor],
    );

    // The row follows the event, in the same transaction: no window where they disagree.
    await db.query(
      `UPDATE payment SET status = $2, state_version = $3 WHERE id = $1 AND merchant_id = $4`,
      [row.id, a.to, expectedVersion, row.merchant_id],
    );

    await db.query("COMMIT");
    console.log(`\nAPPLIED: event ${inserted.rows[0].id} at ${inserted.rows[0].occurred_at}; row at version ${expectedVersion}.`);
  } catch (e) {
    await db.query("ROLLBACK").catch(() => {});
    console.error(`REFUSED: ${(e as Error).message}`);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}

void main();
