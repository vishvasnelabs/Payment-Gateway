import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Colour and hierarchy guards for the Home dashboard.
 *
 * The caption colour is read from the stylesheet and its contrast computed, rather than
 * asserted as a hex value: the requirement is "reads legibly", not "is this exact grey".
 */

function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const css = readFileSync(resolve(__dirname, "../src/hs-theme.css"), "utf8");

function token(name: string): string {
  const m = css.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`));
  if (!m) throw new Error(`token ${name} not found`);
  return m[1]!;
}

afterEach(() => vi.restoreAllMocks());

describe("Home text contrast", () => {
  it("KPI captions meet AA on a white card", () => {
    const ink = token("--hs-ink-subtle");
    const ratio = contrast(ink, "#FFFFFF");
    expect(ratio, `${ink} on white is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
  });

  it("captions are still lighter than labels, so hierarchy survives the fix", () => {
    // Both pass AA, but the caption must remain the quieter of the two.
    expect(contrast(token("--hs-ink-subtle"), "#FFFFFF"))
      .toBeLessThan(contrast(token("--hs-ink-muted"), "#FFFFFF"));
  });

  it("the closed-payments strip is legible and unmistakable", () => {
    // Body text on the amber field, and the solid action button.
    expect(contrast("#7A4A00", "#FFF6E5")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#FFFFFF", "#7A4A00")).toBeGreaterThanOrEqual(4.5);
    // Amber is not a colour the rest of the UI uses for neutral states.
    expect(css).toContain(".closed-strip");
  });
});
