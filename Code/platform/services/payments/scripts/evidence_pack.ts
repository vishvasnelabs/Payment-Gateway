/**
 * Evidence pack export — P3 stage 3.4, task 2.
 *
 * Emits the document a reviewer needs: every provider, every permission, the
 * scope it covers, its validity window, and the written reference that backs it.
 * Anything missing is listed as a gap rather than left out, because a pack that
 * only shows the good rows is not evidence.
 *
 *   npx tsx scripts/evidence_pack.ts
 */
import { databaseUrl } from "../src/config.js";
import { poolFor, migrate, systemQuery, closePool } from "../src/db.js";

type Row = {
  provider: string;
  method: string;
  flow: string;
  action: string;
  status: string;
  effective_from: string;
  expires_on: string;
  evidence_ref: string | null;
  granted_by: string | null;
};

async function main() {
  const url = databaseUrl();
  if (!url) {
    process.stderr.write("no database configured\n");
    process.exit(1);
  }
  poolFor(url);
  await migrate();

  const rows = await systemQuery<Row>(
    `SELECT provider, method, flow, action, status,
            to_char(effective_from,'YYYY-MM-DD') AS effective_from,
            to_char(expires_on,'YYYY-MM-DD') AS expires_on,
            evidence_ref, granted_by
     FROM provider_permission ORDER BY provider, method, flow, action`);
  const epoch = await systemQuery<{ epoch: string }>("SELECT epoch FROM permission_epoch WHERE id = 1");
  const today = new Date().toISOString().slice(0, 10);

  const out: string[] = [];
  out.push("# Provider permission evidence pack");
  out.push("");
  out.push(`Generated ${new Date().toISOString()} · registry epoch ${epoch[0]?.epoch ?? "?"} · evaluated at ${today}`);
  out.push("");
  out.push("## Permissions");
  out.push("");
  if (rows.length === 0) {
    out.push("_No permissions recorded. Nothing may route._");
  } else {
    out.push("| Provider | Method | Flow | Action | Status | From | Expires | Evidence |");
    out.push("|---|---|---|---|---|---|---|---|");
    for (const r of rows) {
      out.push(`| ${r.provider} | ${r.method} | ${r.flow} | ${r.action} | ${r.status} | ${r.effective_from} | ${r.expires_on} | ${r.evidence_ref ?? "**missing**"} |`);
    }
  }

  out.push("");
  out.push("## Gaps a reviewer should ask about");
  out.push("");
  const gaps: string[] = [];
  const active = rows.filter((r) => r.status === "active");
  for (const r of active.filter((x) => x.expires_on < today)) {
    gaps.push(`- ${r.provider} ${r.method}/${r.flow}/${r.action} is marked active but expired on ${r.expires_on}`);
  }
  for (const r of active.filter((x) => !x.evidence_ref)) {
    gaps.push(`- ${r.provider} ${r.method}/${r.flow}/${r.action} is active with no written evidence reference`);
  }
  const providers = [...new Set(rows.map((r) => r.provider))];
  for (const p of providers) {
    const methods = rows.filter((r) => r.provider === p).map((r) => r.method);
    const coversCollect = methods.some((m) => m === "upi_collect" || m === "any");
    if (!coversCollect) gaps.push(`- ${p} has no UPI collect permission, which is the launch path`);
    if (rows.filter((r) => r.provider === p).every((r) => r.status === "pending")) {
      gaps.push(`- ${p} has requested permission but no written reply on file; status is pending`);
    }
  }
  if (providers.length === 0) gaps.push("- no provider has any recorded permission");
  out.push(gaps.length ? gaps.join("\n") : "- none");

  process.stdout.write(out.join("\n") + "\n");
  await closePool();
}

main().catch((e) => { process.stderr.write(String(e) + "\n"); process.exit(1); });
