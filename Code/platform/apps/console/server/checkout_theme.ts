/** Console-side Checkout Theme schema, presets, validation and CSS token generator. */

export const THEME_TEMPLATES = ["minimal", "modern", "premium", "dark"] as const;
export type ThemeTemplate = (typeof THEME_TEMPLATES)[number];

export interface CheckoutTheme {
  schemaVersion: 1;
  template: ThemeTemplate;
  branding: {
    logoAssetId: string | null; brandName: string; primaryColor: string; secondaryColor: string;
    backgroundColor: string; surfaceColor: string; textColor: string; headerMessage: string; footerMessage: string;
  };
  appearance: {
    mode: "light" | "dark"; fontFamily: "system" | "serif" | "mono"; fontScale: "small" | "standard" | "large";
    buttonStyle: "solid" | "outline" | "pill"; buttonRadius: number; inputStyle: "outline" | "filled" | "underline";
    inputRadius: number; borderStyle: "solid" | "dashed" | "none"; borderRadius: number;
    spacing: "compact" | "comfortable" | "spacious";
  };
  layout: { layout: "single" | "summary-right" | "summary-top" | "centered"; maxWidth: number; contentPosition: "left" | "center"; responsive: boolean };
  payment: { methodKeys: string[]; optionLayout: "list" | "grid"; showDescriptions: boolean; showLogos: boolean };
  orderSummary: { showItems: boolean; showDescriptions: boolean; showImages: boolean; showSubtotal: boolean; showShipping: boolean; showTax: boolean; showTotal: boolean };
  footer: { supportEmail: string; supportPhone: string; supportHours: string; termsUrl: string; privacyUrl: string; customMessage: string; trustNote: string };
}

export interface ThemeError { field: string; code: string; message: string }
export type ThemeValidation = { ok: true; theme: CheckoutTheme } | { ok: false; errors: ThemeError[] };

const COLOR = /^#[0-9a-fA-F]{6}$/;
const ASSET_ID = /^cta_[a-z0-9]{8,40}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const baseTheme = (): CheckoutTheme => ({
  schemaVersion: 1, template: "modern",
  branding: { logoAssetId: null, brandName: "", primaryColor: "#2563EB", secondaryColor: "#0F172A", backgroundColor: "#F4F7FB", surfaceColor: "#FFFFFF", textColor: "#0F172A", headerMessage: "", footerMessage: "" },
  appearance: { mode: "light", fontFamily: "system", fontScale: "standard", buttonStyle: "solid", buttonRadius: 10, inputStyle: "outline", inputRadius: 9, borderStyle: "solid", borderRadius: 16, spacing: "comfortable" },
  layout: { layout: "summary-right", maxWidth: 960, contentPosition: "center", responsive: true },
  payment: { methodKeys: ["method:upi"], optionLayout: "list", showDescriptions: true, showLogos: true },
  orderSummary: { showItems: true, showDescriptions: true, showImages: true, showSubtotal: true, showShipping: true, showTax: true, showTotal: true },
  footer: { supportEmail: "", supportPhone: "", supportHours: "", termsUrl: "", privacyUrl: "", customMessage: "", trustNote: "Payments are confirmed by the merchant from their bank statement." },
});

export const THEME_PRESETS: Record<ThemeTemplate, CheckoutTheme> = {
  minimal: { ...baseTheme(), template: "minimal", branding: { logoAssetId: null, brandName: "", primaryColor: "#111827", secondaryColor: "#4B5563", backgroundColor: "#FFFFFF", surfaceColor: "#FFFFFF", textColor: "#111827", headerMessage: "", footerMessage: "" }, appearance: { mode: "light", fontFamily: "system", fontScale: "standard", buttonStyle: "solid", buttonRadius: 6, inputStyle: "outline", inputRadius: 6, borderStyle: "solid", borderRadius: 8, spacing: "compact" }, layout: { layout: "single", maxWidth: 720, contentPosition: "center", responsive: true }, orderSummary: { showItems: true, showDescriptions: false, showImages: false, showSubtotal: true, showShipping: true, showTax: true, showTotal: true } },
  modern: baseTheme(),
  premium: { ...baseTheme(), template: "premium", branding: { logoAssetId: null, brandName: "", primaryColor: "#B45309", secondaryColor: "#78350F", backgroundColor: "#F8F5F0", surfaceColor: "#FFFDF9", textColor: "#1C1917", headerMessage: "Secure checkout", footerMessage: "" }, appearance: { mode: "light", fontFamily: "serif", fontScale: "large", buttonStyle: "pill", buttonRadius: 24, inputStyle: "filled", inputRadius: 12, borderStyle: "solid", borderRadius: 22, spacing: "spacious" }, layout: { layout: "summary-right", maxWidth: 1080, contentPosition: "center", responsive: true } },
  dark: { ...baseTheme(), template: "dark", branding: { logoAssetId: null, brandName: "", primaryColor: "#38BDF8", secondaryColor: "#E0F2FE", backgroundColor: "#0B1120", surfaceColor: "#111827", textColor: "#F8FAFC", headerMessage: "", footerMessage: "" }, appearance: { mode: "dark", fontFamily: "system", fontScale: "standard", buttonStyle: "solid", buttonRadius: 10, inputStyle: "filled", inputRadius: 9, borderStyle: "solid", borderRadius: 16, spacing: "comfortable" }, layout: { layout: "summary-right", maxWidth: 960, contentPosition: "center", responsive: true } },
};

export function presetTheme(name: ThemeTemplate): CheckoutTheme {
  return JSON.parse(JSON.stringify(THEME_PRESETS[name] ?? THEME_PRESETS.modern)) as CheckoutTheme;
}

const hex = (v: unknown, fallback: string) => typeof v === "string" && COLOR.test(v.trim()) ? v.trim().toLowerCase() : fallback;
const txt = (v: unknown, max: number, fallback = "") => typeof v === "string" ? v.trim().slice(0, max) : fallback;
const bool = (v: unknown, fallback: boolean) => typeof v === "boolean" ? v : fallback;
const int = (v: unknown, min: number, max: number, fallback: number) => typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
const url = (v: unknown) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return "";
  try { const u = new URL(s); return u.protocol === "https:" || u.protocol === "http:" ? s.slice(0, 400) : ""; } catch { return ""; }
};

export function normalizeTheme(raw: unknown): CheckoutTheme {
  const base = baseTheme();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const r = raw as Record<string, unknown>;
  const pick = (k: string) => r[k] && typeof r[k] === "object" && !Array.isArray(r[k]) ? r[k] as Record<string, unknown> : {};
  const tpl = THEME_TEMPLATES.includes(r.template as ThemeTemplate) ? r.template as ThemeTemplate : "modern";
  const def = presetTheme(tpl);
  const b = pick("branding"), a = pick("appearance"), l = pick("layout"), p = pick("payment"), o = pick("orderSummary"), f = pick("footer");
  return {
    schemaVersion: 1, template: tpl,
    branding: {
      logoAssetId: typeof b.logoAssetId === "string" && ASSET_ID.test(b.logoAssetId) ? b.logoAssetId : null,
      brandName: txt(b.brandName, 60, def.branding.brandName),
      primaryColor: hex(b.primaryColor, def.branding.primaryColor), secondaryColor: hex(b.secondaryColor, def.branding.secondaryColor),
      backgroundColor: hex(b.backgroundColor, def.branding.backgroundColor), surfaceColor: hex(b.surfaceColor, def.branding.surfaceColor),
      textColor: hex(b.textColor, def.branding.textColor), headerMessage: txt(b.headerMessage, 240, def.branding.headerMessage),
      footerMessage: txt(b.footerMessage, 240, def.branding.footerMessage),
    },
    appearance: {
      mode: a.mode === "dark" ? "dark" : "light",
      fontFamily: a.fontFamily === "serif" || a.fontFamily === "mono" ? a.fontFamily : "system",
      fontScale: a.fontScale === "small" || a.fontScale === "large" ? a.fontScale : "standard",
      buttonStyle: a.buttonStyle === "outline" || a.buttonStyle === "pill" ? a.buttonStyle : "solid",
      buttonRadius: int(a.buttonRadius, 0, 24, def.appearance.buttonRadius),
      inputStyle: a.inputStyle === "filled" || a.inputStyle === "underline" ? a.inputStyle : "outline",
      inputRadius: int(a.inputRadius, 0, 24, def.appearance.inputRadius),
      borderStyle: a.borderStyle === "dashed" || a.borderStyle === "none" ? a.borderStyle : "solid",
      borderRadius: int(a.borderRadius, 0, 28, def.appearance.borderRadius),
      spacing: a.spacing === "compact" || a.spacing === "spacious" ? a.spacing : "comfortable",
    },
    layout: {
      layout: l.layout === "single" || l.layout === "summary-top" || l.layout === "centered" ? l.layout : "summary-right",
      maxWidth: int(l.maxWidth, 640, 1280, def.layout.maxWidth),
      contentPosition: l.contentPosition === "left" ? "left" : "center",
      responsive: bool(l.responsive, true),
    },
    payment: {
      methodKeys: Array.isArray(p.methodKeys) ? [...new Set(p.methodKeys.filter((k): k is string => typeof k === "string" && k.length <= 80))].slice(0, 20) : [...def.payment.methodKeys],
      optionLayout: p.optionLayout === "grid" ? "grid" : "list",
      showDescriptions: bool(p.showDescriptions, def.payment.showDescriptions),
      showLogos: bool(p.showLogos, def.payment.showLogos),
    },
    orderSummary: {
      showItems: bool(o.showItems, true), showDescriptions: bool(o.showDescriptions, true), showImages: bool(o.showImages, true),
      showSubtotal: bool(o.showSubtotal, true), showShipping: bool(o.showShipping, true), showTax: bool(o.showTax, true), showTotal: bool(o.showTotal, true),
    },
    footer: {
      supportEmail: txt(f.supportEmail, 120), supportPhone: txt(f.supportPhone, 40), supportHours: txt(f.supportHours, 80),
      termsUrl: url(f.termsUrl), privacyUrl: url(f.privacyUrl), customMessage: txt(f.customMessage, 240),
      trustNote: txt(f.trustNote, 240, def.footer.trustNote),
    },
  };
}

function lum(c: string): number {
  const rgb = [0, 2, 4].map((i) => parseInt(c.slice(1 + i, 3 + i), 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!;
}
function contrast(a: string, b: string): number { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

export function validateTheme(raw: unknown, opts: { allowedMethodKeys?: string[] } = {}): ThemeValidation {
  const errors: ThemeError[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: [{ field: "theme", code: "invalid_theme", message: "Theme must be a JSON object." }] };
  if (Buffer.byteLength(JSON.stringify(raw), "utf8") > 64_000) return { ok: false, errors: [{ field: "theme", code: "theme_too_large", message: "Theme exceeds 64 KB." }] };
  const r = raw as Record<string, unknown>;
  if (r.schemaVersion !== 1) errors.push({ field: "schemaVersion", code: "unsupported_schema", message: "schemaVersion must be 1." });
  if (!THEME_TEMPLATES.includes(r.template as ThemeTemplate)) errors.push({ field: "template", code: "invalid_template", message: "Choose Minimal, Modern, Premium or Dark." });
  const b = (r.branding ?? {}) as Record<string, unknown>;
  const a = (r.appearance ?? {}) as Record<string, unknown>;
  const l = (r.layout ?? {}) as Record<string, unknown>;
  const p = (r.payment ?? {}) as Record<string, unknown>;
  const f = (r.footer ?? {}) as Record<string, unknown>;
  for (const k of ["primaryColor", "secondaryColor", "backgroundColor", "surfaceColor", "textColor"]) {
    if (typeof b[k] !== "string" || !COLOR.test(b[k] as string)) errors.push({ field: `branding.${k}`, code: "invalid_colour", message: `${k} must be a 6-digit hex colour.` });
  }
  if (typeof b.brandName === "string" && b.brandName.trim().length > 60) errors.push({ field: "branding.brandName", code: "brand_name_length", message: "Brand name must be 60 characters or fewer." });
  if (b.logoAssetId !== null && b.logoAssetId !== undefined && (typeof b.logoAssetId !== "string" || !ASSET_ID.test(b.logoAssetId))) errors.push({ field: "branding.logoAssetId", code: "invalid_logo", message: "Logo must be an uploaded checkout asset." });
  if (a.mode !== "light" && a.mode !== "dark") errors.push({ field: "appearance.mode", code: "invalid_mode", message: "Mode must be light or dark." });
  if (typeof l.maxWidth === "number" && (l.maxWidth < 640 || l.maxWidth > 1280)) errors.push({ field: "layout.maxWidth", code: "invalid_width", message: "maxWidth must be between 640 and 1280." });
  const methods = Array.isArray(p.methodKeys) ? p.methodKeys.filter((k): k is string => typeof k === "string") : [];
  if (methods.length === 0) errors.push({ field: "payment.methodKeys", code: "payment_methods_required", message: "Choose at least one available payment method." });
  if (opts.allowedMethodKeys) {
    const allowed = new Set(opts.allowedMethodKeys);
    for (const k of methods) if (!allowed.has(k)) errors.push({ field: "payment.methodKeys", code: "payment_method_not_available", message: `${k} is not available in the active live checkout setup.` });
  }
  if (typeof b.textColor === "string" && COLOR.test(b.textColor) && typeof b.backgroundColor === "string" && COLOR.test(b.backgroundColor) && contrast(b.textColor, b.backgroundColor) < 4.5) {
    errors.push({ field: "branding.textColor", code: "contrast_too_low", message: "Text colour needs at least 4.5:1 contrast against the background." });
  }
  if (typeof f.supportEmail === "string" && f.supportEmail.trim() && !EMAIL.test(f.supportEmail.trim())) errors.push({ field: "footer.supportEmail", code: "invalid_email", message: "Support email is not a valid email address." });
  for (const k of ["termsUrl", "privacyUrl"]) {
    const v = typeof f[k] === "string" ? (f[k] as string).trim() : "";
    if (v) { let ok = false; try { const u = new URL(v); ok = u.protocol === "https:" || u.protocol === "http:"; } catch { ok = false; } if (!ok) errors.push({ field: `footer.${k}`, code: "invalid_url", message: `${k} must be an http(s) URL.` }); }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, theme: normalizeTheme(r) };
}

export function themeFromLegacy(legacy: unknown, allowedMethodKeys: string[]): CheckoutTheme {
  const t = presetTheme("modern");
  const b = (legacy && typeof legacy === "object" ? legacy : {}) as Record<string, unknown>;
  return normalizeTheme({
    ...t,
    branding: {
      ...t.branding,
      brandName: typeof b.brandName === "string" ? b.brandName : "",
      primaryColor: typeof b.accentColor === "string" && COLOR.test(b.accentColor) ? b.accentColor : t.branding.primaryColor,
      headerMessage: typeof b.headerNote === "string" ? b.headerNote : "",
      footerMessage: typeof b.footerNote === "string" ? b.footerNote : "",
    },
    payment: { ...t.payment, methodKeys: allowedMethodKeys.length ? allowedMethodKeys : ["method:upi"] },
  });
}

export function themeFontStack(family: CheckoutTheme["appearance"]["fontFamily"]): string {
  if (family === "serif") return 'Georgia, "Times New Roman", serif';
  if (family === "mono") return 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  return '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
}

export function themeCss(theme: CheckoutTheme): string {
  const t = normalizeTheme(theme);
  const scale = t.appearance.fontScale === "small" ? 0.92 : t.appearance.fontScale === "large" ? 1.08 : 1;
  const gap = t.appearance.spacing === "compact" ? 10 : t.appearance.spacing === "spacious" ? 22 : 16;
  const pad = t.appearance.spacing === "compact" ? 16 : t.appearance.spacing === "spacious" ? 30 : 24;
  const btnRadius = t.appearance.buttonStyle === "pill" ? 999 : t.appearance.buttonRadius;
  const btnBg = t.appearance.buttonStyle === "outline" ? "transparent" : t.branding.primaryColor;
  const btnColor = t.appearance.buttonStyle === "outline" ? t.branding.primaryColor : (lum(t.branding.primaryColor) > 0.45 ? "#0F172A" : "#FFFFFF");
  const border = t.appearance.borderStyle === "none" ? "none" : `1px ${t.appearance.borderStyle} ${t.appearance.mode === "dark" ? "#334155" : "#E2E8F0"}`;
  return `
  :root { color-scheme: ${t.appearance.mode}; --brand: ${t.branding.primaryColor}; --secondary: ${t.branding.secondaryColor};
    --bg: ${t.branding.backgroundColor}; --surface: ${t.branding.surfaceColor}; --text: ${t.branding.textColor};
    --muted: ${t.appearance.mode === "dark" ? "#94A3B8" : "#64748B"}; --border: ${t.appearance.mode === "dark" ? "#334155" : "#E2E8F0"};
    --radius: ${t.appearance.borderRadius}px; --btn-radius: ${btnRadius}px; --input-radius: ${t.appearance.inputRadius}px;
    --gap: ${gap}px; --pad: ${pad}px; --font: ${themeFontStack(t.appearance.fontFamily)}; font-size: ${Math.round(15 * scale)}px; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font-family: var(--font); padding: 24px 14px; }
  main { max-width: ${t.layout.maxWidth}px; margin: 0 auto; }
  .theme-shell { display: grid; gap: var(--gap); ${t.layout.layout === "summary-right" ? "grid-template-columns: minmax(0, 1.25fr) minmax(260px, .85fr); align-items: start;" : "grid-template-columns: 1fr;"} }
  .theme-card { background: var(--surface); border: ${border}; border-radius: var(--radius); padding: var(--pad); }
  .theme-brand { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; font-weight: 700; }
  .theme-brand img { max-height: 42px; max-width: 180px; width: auto; height: auto; object-fit: contain; }
  .theme-brand-mark { width: 32px; height: 32px; border-radius: 9px; background: var(--brand); color: #fff; display: inline-flex; align-items: center; justify-content: center; }
  .theme-sub { margin-left: auto; font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
  .eyebrow { font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--brand); margin: 0 0 8px; }
  h1 { font-size: 1.5em; margin: 0 0 4px; }
  .amount { font-size: 2.2em; font-weight: 700; letter-spacing: -.02em; margin: 14px 0 4px; }
  .payee, .hint { color: var(--muted); font-size: .86em; line-height: 1.5; }
  .qr { display: flex; justify-content: center; margin: 16px 0; }
  .qr svg { width: 260px; height: 260px; max-width: 100%; }
  .facts { border-top: ${border}; margin-top: 14px; padding-top: 12px; display: grid; gap: 8px; font-size: .9em; }
  .fact { display: flex; justify-content: space-between; gap: 12px; }
  .fact dt { color: var(--muted); } .fact dd { margin: 0; text-align: right; font-weight: 600; overflow-wrap: anywhere; }
  .btn { display: block; text-align: center; text-decoration: none; font-weight: 700; padding: 12px 16px; border-radius: var(--btn-radius); margin-top: 14px; border: 1px solid var(--brand); }
  .btn-primary { background: ${btnBg}; color: ${btnColor}; }
  .btn-secondary { background: transparent; color: var(--text); border-color: var(--border); }
  .demo { background: #FFF7E6; border: 1px solid #F5D08A; color: #7A4A00; border-radius: 10px; padding: 12px; font-size: .86em; line-height: 1.5; }
  .verify { border-top: ${border}; margin-top: 18px; padding-top: 16px; }
  .verify h2 { font-size: 1em; margin: 0 0 6px; } .verify .statusline { font-weight: 700; margin: 0 0 8px; }
  .verify .notice { background: rgba(37,99,235,.08); border: 1px solid rgba(37,99,235,.25); border-radius: 10px; padding: 10px 12px; font-size: .86em; margin: 8px 0; }
  .verify .err { background: #FEF2F2; border: 1px solid #FECACA; color: #991B1B; border-radius: 10px; padding: 10px 12px; font-size: .86em; margin: 8px 0; }
  .verify label { display: block; font-size: .8em; color: var(--muted); margin: 10px 0 4px; font-weight: 600; }
  .verify input { width: 100%; padding: 11px 12px; border: ${t.appearance.inputStyle === "underline" ? "none" : border}; border-bottom: 1px solid var(--border); border-radius: var(--input-radius); font-size: 16px; letter-spacing: .08em; background: ${t.appearance.inputStyle === "filled" ? "rgba(148,163,184,.12)" : "transparent"}; color: var(--text); }
  .verify button { width: 100%; margin-top: 10px; background: ${btnBg}; color: ${btnColor}; border: 1px solid var(--brand); border-radius: var(--btn-radius); padding: 12px 14px; font-size: .93em; font-weight: 700; cursor: pointer; }
  .verify .small { color: var(--muted); font-size: .8em; line-height: 1.5; margin: 8px 0 0; }
  .summary h2 { font-size: 1em; margin: 0 0 12px; }
  .summary-item { display: flex; gap: 10px; align-items: flex-start; padding: 8px 0; border-top: ${border}; }
  .summary-item:first-of-type { border-top: 0; }
  .summary-item img { width: 44px; height: 44px; object-fit: cover; border-radius: 8px; border: ${border}; }
  .summary-thumb { width: 44px; height: 44px; border-radius: 8px; background: rgba(148,163,184,.18); display: inline-flex; align-items: center; justify-content: center; font-weight: 700; color: var(--muted); }
  .summary-item-name { font-weight: 600; } .summary-item-desc { color: var(--muted); font-size: .82em; }
  .summary-row { display: flex; justify-content: space-between; gap: 10px; padding: 4px 0; font-size: .9em; }
  .summary-row.total { font-weight: 700; border-top: ${border}; margin-top: 6px; padding-top: 10px; font-size: 1em; }
  .methods { display: grid; gap: 8px; margin: 10px 0 0; }
  .method { border: ${border}; border-radius: var(--input-radius); padding: 10px 12px; display: flex; gap: 10px; align-items: center; }
  .method.is-selected { border-color: var(--brand); box-shadow: 0 0 0 1px var(--brand) inset; }
  .method-name { font-weight: 700; } .method-desc { color: var(--muted); font-size: .82em; }
  .footer-links { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 12px; font-size: .82em; color: var(--muted); }
  .footer-links a { color: var(--brand); }
  .powered { text-align: center; color: var(--muted); font-size: .72em; margin: 18px 0 0; }
  @media (max-width: 760px) { .theme-shell { grid-template-columns: 1fr; } body { padding: 12px 10px; } .theme-card { padding: 18px; } .qr svg { width: min(72vw, 260px); height: auto; } }
  `;
}

export function sniffImage(bytes: Buffer): { mime: "image/png" | "image/jpeg" | "image/webp"; width: number; height: number } | null {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { mime: "image/png", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) { offset += 1; continue; }
      const marker = bytes[offset + 1]!;
      if (marker >= 0xc0 && marker <= 0xc3) return { mime: "image/jpeg", height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
      const len = bytes.readUInt16BE(offset + 2);
      if (len < 2) return null;
      offset += 2 + len;
    }
  }
  if (bytes.length >= 30 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    const kind = bytes.toString("ascii", 12, 16);
    if (kind === "VP8X") return { mime: "image/webp", width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
    if (kind === "VP8 " && bytes.length >= 30) return { mime: "image/webp", width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    if (kind === "VP8L" && bytes.length >= 25) { const bits = bytes.readUInt32LE(21); return { mime: "image/webp", width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }; }
  }
  return null;
}
