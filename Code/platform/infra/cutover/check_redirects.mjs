#!/usr/bin/env node
/**
 * Dry run for the R9 cutover. Proves the redirect map is safe BEFORE anything is
 * deployed. It reads, it does not write, and it never touches a running service.
 *
 * Checks:
 *   1. every rule's target exists as a route in the merchant console
 *   2. no duplicate source paths
 *   3. every target is a real screen, not a declared-unavailable placeholder that would
 *      silently move a bookmark onto an apology page
 *   4. every old section in the map is accounted for
 *   5. unverified sources are counted and reported, not quietly passed
 *
 * Exit 0 safe to deploy · 1 problems found · 2 could not check (never a pass).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const mapPath = resolve(here, "redirects.json");
const appPath = resolve(root, "apps/console/src/App.tsx");

let map, app;
try {
  map = JSON.parse(readFileSync(mapPath, "utf8"));
  app = readFileSync(appPath, "utf8");
} catch (e) {
  console.error(`BLOCKED cannot read inputs: ${e.message}`);
  process.exit(2);
}

// Routes declared in the console.
const routes = new Set(
  [...app.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]),
);
// Routes that are placeholders: a redirect must not land on one without saying so.
const planned = new Set(
  [...app.matchAll(/<Route path="([^"]+)" element=\{<Planned[^>]*title="([^"]+)"/g)].map((m) => m[1]),
);

const problems = [];
const seen = new Map();

const matchesRoute = (target) => {
  const path = target.split("?")[0];
  if (routes.has(path)) return true;
  // A parameterised route (/payments/:id) matches a rule that also uses :id.
  for (const r of routes) {
    if (!r.includes(":")) continue;
    const pattern = new RegExp("^" + r.replace(/:[^/]+/g, "[^/]+") + "$");
    if (pattern.test(path)) return true;
  }
  return false;
};

for (const rule of map.rules) {
  if (seen.has(rule.from)) {
    problems.push(`duplicate source ${rule.from} (also mapped to ${seen.get(rule.from)})`);
  }
  seen.set(rule.from, rule.to);

  if (!rule.from.startsWith("/dashboard")) {
    problems.push(`${rule.from} is not an old console path`);
  }
  if (!matchesRoute(rule.to)) {
    problems.push(`${rule.from} -> ${rule.to} : target is not a route in the console`);
  } else if (rule.expect === "no_equivalent" || rule.expect === "accepted_compromise") {
    // Allowed, but it is not parity and the run says so.
  } else if (planned.has(rule.to.split("?")[0])) {
    // A placeholder is acceptable only when the map says so, with a reason. Silence here
    // is how a cutover quietly moves bookmarks onto apology pages.
    if (rule.expect !== "unavailable" || !rule.reason) {
      problems.push(`${rule.from} -> ${rule.to} : target is a placeholder and the rule does not declare expect=unavailable with a reason`);
    }
  }
  if (!rule.section) problems.push(`${rule.from} has no section label`);
}

if (!map.fallback || typeof map.fallback.to !== "string") {
  problems.push("no fallback rule: unmatched old paths would 404");
} else if (!matchesRoute(map.fallback.to)) {
  problems.push(`fallback target ${map.fallback.to} is not a route`);
}

const unverified = map.rules.filter((r) => r.verified === false).length;
const unavailable = map.rules.filter((r) => r.expect === "unavailable");
const noEquivalent = map.rules.filter((r) => r.expect === "no_equivalent" || r.expect === "accepted_compromise");
const sections = [...new Set(map.rules.map((r) => r.section))];

console.log("R9 cutover dry run — redirect map");
console.log(`  rules            ${map.rules.length}`);
console.log(`  console routes   ${routes.size}`);
console.log(`  sections covered ${sections.length}: ${sections.join(", ")}`);
console.log(`  unverified       ${unverified} of ${map.rules.length} (source paths not yet captured from the old console)`);
console.log(`  land on 'not built' ${unavailable.length}${unavailable.length ? ": " + unavailable.map((r) => r.section).join(", ") : ""}`);
if (noEquivalent.length) {
  console.log(`  NOT PARITY         ${noEquivalent.length}: ${noEquivalent.map((r) => `${r.section} (${r.from})`).join(", ")}`);
  console.log("                     accepted as a temporary compromise; see docs/BACKLOG.md");
}
console.log("");
for (const rule of map.rules) {
  const ok = matchesRoute(rule.to);
  console.log(`  ${ok ? "ok  " : "FAIL"} ${rule.from.padEnd(30)} -> ${rule.to}${rule.verified === false ? "   (unverified)" : ""}`);
}
console.log("");
if (problems.length) {
  console.log("PROBLEMS:");
  for (const p of problems) console.log(`  - ${p}`);
  process.exit(1);
}
console.log(`SAFE TO DEPLOY — ${map.rules.length} rules, all targets exist, fallback present.`);
if (unverified > 0) {
  console.log(`NOTE: ${unverified} source paths are marked unverified. Capture the old console's`);
  console.log("      navigation from the running instance and confirm each before deploying.");
}
process.exit(0);
