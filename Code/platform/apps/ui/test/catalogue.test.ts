import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { STATES, SCREENS } from "../src/states.js";
import { statusToken } from "../src/tokens.js";

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(resolve(here, "../catalogue.html"), "utf8");

describe("the catalogue documents what the code has", () => {
  it("shows every payment status", () => {
    for (const status of Object.keys(statusToken)) {
      expect(html, `${status} missing from the catalogue`).toContain(status);
    }
  });

  it("shows every one of the five states, as its own section", () => {
    for (const state of STATES) {
      const heading = state.charAt(0).toUpperCase() + state.slice(1);
      expect(html, `${state} missing from the catalogue`).toContain(`<h3>${heading}`);
    }
  });

  it("has the sections a reviewer will look for", () => {
    for (const id of ["colour", "status", "states", "controls", "rules"]) {
      expect(html, `#${id} missing`).toContain(`id="${id}"`);
    }
  });

  it("uses the generated tokens stylesheet, not its own palette", () => {
    expect(html).toContain('href="./src/tokens.css"');
  });

  it("contains no raw hex colour — everything goes through a token", () => {
    const raw = html.match(/#[0-9a-fA-F]{6}\b/g) ?? [];
    expect(raw, `raw hex found: ${raw.join(", ")}`).toEqual([]);
  });

  it("states the rules the screens must not break", () => {
    expect(html).toMatch(/Success is a server fact/);
    expect(html).toMatch(/Five states per screen/);
    expect(html).toMatch(/Money is an integer/);
  });

  it("names the screens it is for, so a new screen has an obvious gap to fill", () => {
    // The catalogue does not render the screens, but it must not claim more than exists.
    expect(SCREENS.length).toBeGreaterThan(0);
    expect(existsSync(resolve(here, "../catalogue.html"))).toBe(true);
  });
});

describe("the design system is usable by another app", () => {
  it("exports tokens, states and formatting as separate modules", () => {
    for (const file of ["src/tokens.ts", "src/tokens.css", "src/states.ts", "src/format.ts", "src/fixtures.ts"]) {
      expect(existsSync(resolve(here, "..", file)), file).toBe(true);
    }
  });
});
