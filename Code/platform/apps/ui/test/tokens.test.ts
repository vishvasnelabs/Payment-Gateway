import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { colour, type, space, layout, statusToken, toneFor } from "../src/tokens.js";
import { css } from "../scripts/build-tokens.js";

const here = dirname(fileURLToPath(import.meta.url));

/** WCAG relative luminance. */
function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  ) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("colour meets WCAG AA where it carries text", () => {
  const pairs: Array<[string, string, string, number]> = [
    ["ink on canvas", colour.ink, colour.canvas, 4.5],
    ["ink on surface", colour.ink, colour.surface, 4.5],
    ["muted on canvas", colour.muted, colour.canvas, 4.5],
    ["muted on surface", colour.muted, colour.surface, 4.5],
    ["on-primary on primary", colour.onPrimary, colour.primary, 4.5],
    ["on-danger on danger", colour.onDanger, colour.danger, 4.5],
    ["on-success on success", colour.onSuccess, colour.success, 4.5],
    ["on-warning on warning", colour.onWarning, colour.warning, 4.5],
  ];

  for (const [name, fg, bg, min] of pairs) {
    it(`${name} ≥ ${min}:1`, () => {
      const ratio = contrast(fg, bg);
      expect(ratio, `${name} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(min);
    });
  }

  it("status pills clear AA on their own tint", () => {
    for (const status of Object.keys(statusToken) as Array<keyof typeof statusToken>) {
      const { fg, bg } = toneFor(status);
      const ratio = contrast(fg, bg);
      expect(ratio, `${status} pill = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the focus ring is visible against both backgrounds (3:1, non-text)", () => {
    expect(contrast(colour.focus, colour.canvas)).toBeGreaterThanOrEqual(3);
    expect(contrast(colour.focus, colour.surface)).toBeGreaterThanOrEqual(3);
  });

  it("there is no sub-AA text colour in the system at all", () => {
    // Stronger than planned: every text token clears AA on both backgrounds, so a
    // component cannot pick a legal-looking token and still fail a contrast audit.
    for (const [name, value] of Object.entries({ ink: colour.ink, muted: colour.muted, faint: colour.faint })) {
      for (const [bgName, bg] of Object.entries({ canvas: colour.canvas, surface: colour.surface })) {
        const ratio = contrast(value, bg);
        expect(ratio, `${name} on ${bgName} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("the scale is a scale", () => {
  it("type sizes ascend in rem", () => {
    const sizes = Object.values(type.size).map((v) => parseFloat(v));
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(new Set(sizes).size).toBe(sizes.length);
  });

  it("spacing is on a 4px rhythm", () => {
    for (const [key, value] of Object.entries(space)) {
      if (key === "0") continue;
      const px = parseFloat(value) * 16;
      expect(px % 4, `${key} = ${px}px`).toBe(0);
    }
  });

  it("touch targets meet the 44px minimum", () => {
    expect(parseFloat(layout.hitTarget)).toBeGreaterThanOrEqual(44);
    expect(parseFloat(layout.rowHeight)).toBeGreaterThanOrEqual(parseFloat(layout.hitTarget));
  });

  it("checkout stays narrow enough to read one decision at a time", () => {
    expect(parseFloat(layout.checkoutMax)).toBeLessThan(parseFloat(layout.contentMax));
  });
});

describe("every payment state has a colour", () => {
  const states = ["CREATED", "REQUIRES_ACTION", "PROCESSING", "PENDING_VERIFICATION", "SUCCEEDED", "FAILED", "REVERSED"];

  it("covers all seven states from the contract", () => {
    for (const s of states) expect(statusToken[s as keyof typeof statusToken], s).toBeTruthy();
  });

  it("a state with no token would be invented by a component, so there are none", () => {
    expect(Object.keys(statusToken).sort()).toEqual([...states].sort());
  });
});

describe("the generated CSS does not drift from the tokens", () => {
  const path = resolve(here, "../src/tokens.css");

  it("exists", () => {
    expect(existsSync(path)).toBe(true);
  });

  it("matches the generator exactly", () => {
    const onDisk = readFileSync(path, "utf8");
    expect(onDisk).toBe(css());
  });

  it("exposes a custom property for every colour", () => {
    const out = css();
    for (const name of Object.keys(colour)) {
      expect(out).toContain(`--colour-${name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()}:`);
    }
  });

  it("carries no raw hex outside the token block", () => {
    const lines = css().split("\n").filter((l) => /#[0-9a-f]{3,8}\b/i.test(l));
    for (const line of lines) {
      expect(line).toMatch(/^ {2}--colour-/);
    }
  });
});
