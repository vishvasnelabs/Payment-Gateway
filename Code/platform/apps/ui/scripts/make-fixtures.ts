/**
 * Writes the 100k-row fixture set. Deterministic: same seed, same bytes.
 *
 *   npm run fixtures            # 100,000 payments + refunds
 *   npm run fixtures -- --count 5000
 *
 * Output is git-ignored; the generator is the artefact, because a 20 MB file in
 * git is a file nobody can review.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { generatePayments, generateRefunds, aggregate } from "../src/fixtures.js";

const here = dirname(fileURLToPath(import.meta.url));
const argCount = process.argv.indexOf("--count");
const count = argCount > -1 ? Number(process.argv[argCount + 1]) : 100_000;
const seed = 20261208;

if (!Number.isFinite(count) || count <= 0) {
  console.error(`--count needs a positive number, got ${process.argv[argCount + 1]}`);
  process.exit(2);
}

const started = Date.now();
const payments = generatePayments({ count, seed, now: new Date("2026-12-08T10:00:00Z") });
const refunds = generateRefunds(payments, { seed: seed + 1 });
const agg = aggregate(payments, refunds);

const out = resolve(here, "../fixtures");
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, "payments.ndjson"), payments.map((p) => JSON.stringify(p)).join("\n") + "\n");
writeFileSync(resolve(out, "refunds.ndjson"), refunds.map((r) => JSON.stringify(r)).join("\n") + "\n");
writeFileSync(resolve(out, "aggregates.json"), JSON.stringify(agg, null, 2) + "\n");

const rupees = (paise: number) => (paise / 100).toLocaleString("en-IN");
console.log(`payments      ${payments.length.toLocaleString()}`);
console.log(`refunds       ${refunds.length.toLocaleString()}`);
console.log(`volume        ₹${rupees(agg.total)}`);
console.log(`success rate  ${(agg.successRate * 100).toFixed(2)}%`);
console.log(`refunded      ₹${rupees(agg.refundedAmount)}`);
console.log(`generated in  ${Date.now() - started} ms`);
console.log(`-> ${out}`);
