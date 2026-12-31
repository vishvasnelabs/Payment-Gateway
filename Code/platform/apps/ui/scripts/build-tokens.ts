/**
 * Generates `src/tokens.css` from `src/tokens.ts`.
 *
 * The CSS is a build artefact, not a file anyone edits. A test compares this
 * generator's output with what is on disk, so a hand-edited hex cannot slip in.
 */
import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tokens } from "../src/tokens.js";
import { hyperswitch } from "../src/theme-hyperswitch.js";

const here = dirname(fileURLToPath(import.meta.url));

function kebab(s: string): string {
  return s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

const kebabize = (v: string) => v.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

/** The Hyperswitch-aligned theme, same generator so it cannot drift from the TS. */
export function themeCss(): string {
  const lines = [
    "/* GENERATED from src/theme-hyperswitch.ts — do not edit. */",
    ":root[data-theme=\"hyperswitch\"] {",
  ];
  for (const [name, value] of Object.entries(hyperswitch.colour)) {
    lines.push(`  --colour-${kebabize(name)}: ${value};`);
  }
  for (const [name, value] of Object.entries(hyperswitch.radius)) {
    lines.push(`  --radius-${kebabize(name)}: ${value};`);
  }
  for (const [name, value] of Object.entries(hyperswitch.layout)) {
    lines.push(`  --layout-${kebabize(name)}: ${value};`);
  }
  lines.push(`  --font-sans: ${hyperswitch.font};`);
  lines.push("}", "");
  return lines.join("\n");
}

export function css(): string {
  const lines: string[] = [
    "/* GENERATED from src/tokens.ts by scripts/build-tokens.ts — do not edit. */",
    ":root {",
  ];
  for (const [group, values] of Object.entries(tokens)) {
    if (group === "statusToken") continue;
    for (const [name, value] of Object.entries(values as Record<string, string>)) {
      lines.push(`  --${group}-${kebab(name)}: ${value};`);
    }
  }
  lines.push("}", "");
  lines.push("/* Payment status → colour. One line per state, so a new state cannot be forgotten. */");
  lines.push(":root {");
  for (const [status, tone] of Object.entries(tokens.statusToken)) {
    lines.push(`  --status-${kebab(status)}: var(--colour-${tone});`);
  }
  lines.push("}", "");
  return lines.join("\n");
}

if (process.argv[1] && process.argv[1].endsWith("build-tokens.ts")) {
  const out = resolve(here, "../src/tokens.css");
  writeFileSync(out, css(), "utf8");
  console.log(`wrote ${out}`);
  const theme = resolve(here, "../src/theme-hyperswitch.css");
  writeFileSync(theme, themeCss(), "utf8");
  console.log(`wrote ${theme}`);
}
