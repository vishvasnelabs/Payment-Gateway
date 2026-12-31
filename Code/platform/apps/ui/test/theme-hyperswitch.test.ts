import { describe, it, expect } from "vitest";
import { hyperswitch as T } from "../src/theme-hyperswitch.js";

function luminance(hex: string): number {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  ) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

const c = T.colour;

describe("the Hyperswitch-aligned theme still clears WCAG AA", () => {
  const pairs: Array<[string, string, string, number]> = [
    ["ink on canvas", c.ink, c.canvas, 4.5],
    ["ink on white", c.ink, c.shell, 4.5],
    ["muted on canvas", c.muted, c.canvas, 4.5],
    ["muted on white", c.muted, c.shell, 4.5],
    ["faint on white", c.faint, c.shell, 4.5],
    ["white on primary", c.onPrimary, c.primary, 4.5],
    ["primary text on primary tint", c.primaryInk, c.primaryTint, 4.5],
    ["danger text on danger tint", c.danger, c.dangerTint, 4.5],
    ["success text on success tint", c.success, c.successTint, 4.5],
    ["warning text on warning tint", c.warning, c.warningTint, 4.5],
    ["white on navy", c.onPrimary, c.navy, 4.5],
  ];

  for (const [name, fg, bg, min] of pairs) {
    it(`${name} ≥ ${min}:1`, () => {
      expect(ratio(fg, bg), `${name} = ${ratio(fg, bg).toFixed(2)}:1`).toBeGreaterThanOrEqual(min);
    });
  }

  it("the primary button is legible at normal weight", () => {
    // #0D6EFD with white is ~4.6:1 — passes, but with little margin. Recorded so a
    // future "just slightly lighter blue" change fails here rather than on a screen.
    const r = ratio(c.onPrimary, c.primary);
    expect(r).toBeGreaterThanOrEqual(4.5);
    expect(r).toBeLessThan(6);
  });

  it("the focus ring is visible on both the page and the sidebar", () => {
    expect(ratio(c.focus, c.canvas)).toBeGreaterThanOrEqual(3);
    expect(ratio(c.focus, c.shell)).toBeGreaterThanOrEqual(3);
  });
});

describe("control sizing matches the reference", () => {
  it("controls are 44px and rows are taller than controls", () => {
    expect(parseFloat(T.layout.control)).toBe(44);
    expect(parseFloat(T.layout.row)).toBeGreaterThanOrEqual(parseFloat(T.layout.control));
  });

  it("uses the same radius scale as the reference UI", () => {
    expect(T.radius.sm).toBe("6px");
    expect(T.radius.lg).toBe("12px");
  });

  it("names Inter first, so the dashboard matches the reference typography", () => {
    expect(T.font.startsWith("Inter")).toBe(true);
  });
});
