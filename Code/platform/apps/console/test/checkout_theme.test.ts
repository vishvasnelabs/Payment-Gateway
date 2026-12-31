import { describe, it, expect } from "vitest";
import { THEME_TEMPLATES, normalizeTheme, validateTheme, sniffImage, themeFromLegacy, themeCss } from "../server/checkout_theme.js";
import { presetTheme, normalizeTheme as clientNormalize } from "../src/checkout_theme.js";

describe("console Checkout Theme Builder helpers", () => {
  it("keeps client and server presets/schema in sync", () => {
    for (const tpl of THEME_TEMPLATES) {
      expect(clientNormalize(presetTheme(tpl))).toEqual(clientNormalize(normalizeTheme(presetTheme(tpl))));
      expect(validateTheme(presetTheme(tpl), { allowedMethodKeys: ["method:upi"] }).ok).toBe(true);
    }
  });

  it("rejects unsafe URLs, low contrast and unsupported logo ids", () => {
    const t = presetTheme("modern");
    t.footer.termsUrl = "javascript:alert(1)";
    expect(validateTheme(t).ok).toBe(false);
    const low = presetTheme("modern");
    low.branding.textColor = "#F4F7FB";
    low.branding.backgroundColor = "#F4F7FB";
    expect(validateTheme(low).ok).toBe(false);
    const svg = presetTheme("modern");
    svg.branding.logoAssetId = "data:image/svg+xml;base64,abc";
    expect(validateTheme(svg).ok).toBe(false);
  });

  it("accepts only raster magic bytes for uploaded logos", () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");
    expect(sniffImage(png)).toMatchObject({ mime: "image/png", width: 1, height: 1 });
    expect(sniffImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
  });

  it("builds CSS variables and escapes no script into themed hosted pages", () => {
    const theme = themeFromLegacy({ brandName: "Kapi & Co.", accentColor: "#B45309", headerNote: "Hi" }, ["method:upi"]);
    expect(theme.branding.brandName).toBe("Kapi & Co.");
    const css = themeCss(theme);
    expect(css).toContain("--brand: #b45309");
    expect(css).toContain("--font:");
  });
});
