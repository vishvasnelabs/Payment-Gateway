/**
 * The first person in a fresh deployment.
 *
 * A console login is a console_user row with a password hash, and only an owner can invite another
 * owner. That leaves a fresh database with a chicken-and-egg problem: nobody can sign in, so nobody can
 * invite anyone. This script breaks it once, from the server, where the operator already has the
 * database credentials.
 *
 *   DATABASE_URL=… BOOTSTRAP_EMAIL=owner@merchant.example BOOTSTRAP_PASSWORD='…' \
 *     npm run bootstrap:owner
 *
 * It is deliberately narrow:
 *   - it refuses to run if an owner with a password already exists (use Team → Invite after that);
 *   - it never echoes the password and writes it only as a scrypt hash;
 *   - it reuses the oldest active merchant, or creates one when the database has none;
 *   - it is audited as `user.invited` with `via: "bootstrap"`, so the trail shows where this owner came from.
 */
import { closePool, migrate, poolFor, systemQuery, withTransaction } from "./src/db.js";
import { hashPassword, passwordProblem } from "./src/password.js";
import { generateSecret } from "./src/auth.js";
import { PgAuditStore } from "./src/audit_pg.js";
import { randomBytes } from "node:crypto";

function required(name: string): string {
  const v = process.env[name]?.trim() ?? "";
  if (!v) {
    console.error(`\n  ${name} is required.\n\n  Usage:\n    DATABASE_URL=… BOOTSTRAP_EMAIL=owner@merchant.example \\\n      BOOTSTRAP_PASSWORD='at least ten characters' npm run bootstrap:owner\n\n  Optional: BOOTSTRAP_NAME, BOOTSTRAP_MERCHANT_ID, BOOTSTRAP_MERCHANT_NAME.\n`);
    process.exit(2);
  }
  return v;
}

async function main(): Promise<void> {
  const email = required("BOOTSTRAP_EMAIL").toLowerCase();
  const pw = required("BOOTSTRAP_PASSWORD");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    console.error(`  BOOTSTRAP_EMAIL is not an email address: ${email}`);
    process.exit(2);
  }
  const problem = passwordProblem(pw, email);
  if (problem) {
    console.error(`  ${problem}`);
    process.exit(2);
  }

  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    console.error("  DATABASE_URL is required (the same one the platform uses).");
    process.exit(2);
  }
  poolFor(url);
  await migrate();

  // One bootstrap per deployment. After this, the way in is Team → Invite, which is audited and guarded.
  const existing = await systemQuery<{ n: string }>(
    `SELECT count(*)::text AS n FROM console_user WHERE role = 'owner' AND password_hash IS NOT NULL`);
  if (Number(existing[0]?.n ?? "0") > 0) {
    console.error("  An owner with a password already exists. Sign in as that owner and invite people from Team.");
    process.exit(1);
  }

  const wantedMerchant = process.env.BOOTSTRAP_MERCHANT_ID?.trim() ?? "";
  let merchant: { id: string; name: string } | null = null;
  if (wantedMerchant) {
    const rows = await systemQuery<{ id: string; name: string; archived_at: string | null }>(
      `SELECT id, name, archived_at FROM merchant WHERE id = $1`, [wantedMerchant]);
    const row = rows[0];
    if (!row) {
      console.error(`  No merchant with id ${wantedMerchant}. Create it first, or omit BOOTSTRAP_MERCHANT_ID.`);
      process.exit(1);
    }
    if (row.archived_at) {
      console.error(`  Merchant ${wantedMerchant} is archived; an owner there could not sign in.`);
      process.exit(1);
    }
    merchant = { id: row.id, name: row.name };
  } else {
    const rows = await systemQuery<{ id: string; name: string }>(
      `SELECT id, name FROM merchant WHERE archived_at IS NULL ORDER BY created_at ASC LIMIT 1`);
    merchant = rows[0] ?? null;
  }

  let merchantWasCreated = false;
  if (!merchant) {
    const id = `tnt_${randomBytes(4).toString("hex")}`;
    const name = process.env.BOOTSTRAP_MERCHANT_NAME?.trim() || "First Merchant";
    const created = await systemQuery<{ id: string; name: string }>(
      `INSERT INTO merchant (id, name, status) VALUES ($1, $2, 'active') RETURNING id, name`, [id, name]);
    merchant = created[0] ?? { id, name };
    merchantWasCreated = true;
  }

  const taken = await systemQuery<{ id: string }>(
    `SELECT id FROM console_user WHERE merchant_id = $1 AND lower(email) = $2`, [merchant.id, email]);
  if (taken[0]) {
    // A member exists without a password (invited before passwords existed): give this one a way in.
    await systemQuery(
      `UPDATE console_user SET role = 'owner', status = 'active', password_hash = $2, password_changed_at = now()
        WHERE id = $1`, [taken[0].id, hashPassword(pw)]);
    console.log(`  Existing member ${email} promoted to an active owner with a password.`);
    console.log(`  Sign in at the console's /login page as ${email}.`);
    return;
  }

  const id = `usr_${randomBytes(5).toString("hex")}`;
  const name = process.env.BOOTSTRAP_NAME?.trim() || email.split("@")[0]!.replace(/[._-]/g, " ");
  // Merchant and owner together or not at all: a merchant with nobody able to open it is not "created".
  const finalMerchant = merchant;
  const ownerId = await withTransaction(async (c) => {
    await c.query(
      `INSERT INTO console_user (id, merchant_id, email, name, role, status, totp_secret, invited_by, password_hash, password_changed_at, must_change_password)
       VALUES ($1, $2, $3, $4, 'owner', 'active', $5, 'bootstrap', $6, now(), true)`,
      [id, finalMerchant.id, email, name, generateSecret(), hashPassword(pw)]);
    return id;
  });
  if (merchantWasCreated) {
    await new PgAuditStore().append(finalMerchant.id, "merchant.created", "bootstrap", finalMerchant.id,
      undefined, { name: finalMerchant.name });
    console.log(`  Created merchant: ${finalMerchant.name} (${finalMerchant.id})`);
  }
  await new PgAuditStore().append(finalMerchant.id, "user.invited", "bootstrap", ownerId,
    undefined, { email, role: "owner", via: "bootstrap" });

  console.log(`\n  Owner created: ${email}`);
  console.log(`  Merchant: ${finalMerchant.name} (${finalMerchant.id})`);
  console.log("  Sign in at the console's /login page with that email and the password you supplied.");
  console.log("  Change it from Settings → Access & security after signing in.\n");
}

main()
  .then(() => closePool())
  .catch(async (e) => {
    console.error(`\n  Bootstrap failed: ${e instanceof Error ? e.message : String(e)}\n`);
    await closePool().catch(() => {});
    process.exit(1);
  });
