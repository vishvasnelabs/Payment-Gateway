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

const base = (): CheckoutTheme => ({
  schemaVersion: 1, template: "modern",
  branding: { logoAssetId: null, brandName: "", primaryColor: "#2563EB", secondaryColor: "#0F172A", backgroundColor: "#F4F7FB", surfaceColor: "#FFFFFF", textColor: "#0F172A", headerMessage: "", footerMessage: "" },
  appearance: { mode: "light", fontFamily: "system", fontScale: "standard", buttonStyle: "solid", buttonRadius: 10, inputStyle: "outline", inputRadius: 9, borderStyle: "solid", borderRadius: 16, spacing: "comfortable" },
  layout: { layout: "summary-right", maxWidth: 960, contentPosition: "center", responsive: true },
  payment: { methodKeys: ["method:upi"], optionLayout: "list", showDescriptions: true, showLogos: true },
  orderSummary: { showItems: true, showDescriptions: true, showImages: true, showSubtotal: true, showShipping: true, showTax: true, showTotal: true },
  footer: { supportEmail: "", supportPhone: "", supportHours: "", termsUrl: "", privacyUrl: "", customMessage: "", trustNote: "Payments are confirmed by the merchant from their bank statement." },
});

export const THEME_PRESETS: Record<ThemeTemplate, CheckoutTheme> = {
  minimal: { ...base(), template: "minimal", branding: { logoAssetId: null, brandName: "", primaryColor: "#111827", secondaryColor: "#4B5563", backgroundColor: "#FFFFFF", surfaceColor: "#FFFFFF", textColor: "#111827", headerMessage: "", footerMessage: "" }, appearance: { mode: "light", fontFamily: "system", fontScale: "standard", buttonStyle: "solid", buttonRadius: 6, inputStyle: "outline", inputRadius: 6, borderStyle: "solid", borderRadius: 8, spacing: "compact" }, layout: { layout: "single", maxWidth: 720, contentPosition: "center", responsive: true }, orderSummary: { showItems: true, showDescriptions: false, showImages: false, showSubtotal: true, showShipping: true, showTax: true, showTotal: true } },
  modern: base(),
  premium: { ...base(), template: "premium", branding: { logoAssetId: null, brandName: "", primaryColor: "#B45309", secondaryColor: "#78350F", backgroundColor: "#F8F5F0", surfaceColor: "#FFFDF9", textColor: "#1C1917", headerMessage: "Secure checkout", footerMessage: "" }, appearance: { mode: "light", fontFamily: "serif", fontScale: "large", buttonStyle: "pill", buttonRadius: 24, inputStyle: "filled", inputRadius: 12, borderStyle: "solid", borderRadius: 22, spacing: "spacious" }, layout: { layout: "summary-right", maxWidth: 1080, contentPosition: "center", responsive: true } },
  dark: { ...base(), template: "dark", branding: { logoAssetId: null, brandName: "", primaryColor: "#38BDF8", secondaryColor: "#E0F2FE", backgroundColor: "#0B1120", surfaceColor: "#111827", textColor: "#F8FAFC", headerMessage: "", footerMessage: "" }, appearance: { mode: "dark", fontFamily: "system", fontScale: "standard", buttonStyle: "solid", buttonRadius: 10, inputStyle: "filled", inputRadius: 9, borderStyle: "solid", borderRadius: 16, spacing: "comfortable" }, layout: { layout: "summary-right", maxWidth: 960, contentPosition: "center", responsive: true } },
};

export function presetTheme(name: ThemeTemplate): CheckoutTheme {
  return JSON.parse(JSON.stringify(THEME_PRESETS[name] ?? THEME_PRESETS.modern)) as CheckoutTheme;
}

export function normalizeTheme(raw: unknown): CheckoutTheme {
  const def = base();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return def;
  const r = raw as Record<string, unknown>;
  const pick = (k: string) => r[k] && typeof r[k] === "object" && !Array.isArray(r[k]) ? r[k] as Record<string, unknown> : {};
  const tpl = THEME_TEMPLATES.includes(r.template as ThemeTemplate) ? r.template as ThemeTemplate : "modern";
  const p = presetTheme(tpl);
  const b = pick("branding"), a = pick("appearance"), l = pick("layout"), pay = pick("payment"), o = pick("orderSummary"), f = pick("footer");
  const col = (v: unknown, fb: string) => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : fb;
  const txt = (v: unknown, max: number, fb = "") => typeof v === "string" ? v.trim().slice(0, max) : fb;
  const num = (v: unknown, min: number, max: number, fb: number) => typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fb;
  const bo = (v: unknown, fb: boolean) => typeof v === "boolean" ? v : fb;
  return {
    schemaVersion: 1, template: tpl,
    branding: {
      logoAssetId: typeof b.logoAssetId === "string" && /^cta_[a-z0-9]{8,40}$/.test(b.logoAssetId) ? b.logoAssetId : null,
      brandName: txt(b.brandName, 60, p.branding.brandName), primaryColor: col(b.primaryColor, p.branding.primaryColor),
      secondaryColor: col(b.secondaryColor, p.branding.secondaryColor), backgroundColor: col(b.backgroundColor, p.branding.backgroundColor),
      surfaceColor: col(b.surfaceColor, p.branding.surfaceColor), textColor: col(b.textColor, p.branding.textColor),
      headerMessage: txt(b.headerMessage, 240, p.branding.headerMessage), footerMessage: txt(b.footerMessage, 240, p.branding.footerMessage),
    },
    appearance: {
      mode: a.mode === "dark" ? "dark" : "light",
      fontFamily: a.fontFamily === "serif" || a.fontFamily === "mono" ? a.fontFamily : "system",
      fontScale: a.fontScale === "small" || a.fontScale === "large" ? a.fontScale : "standard",
      buttonStyle: a.buttonStyle === "outline" || a.buttonStyle === "pill" ? a.buttonStyle : "solid",
      buttonRadius: num(a.buttonRadius, 0, 24, p.appearance.buttonRadius),
      inputStyle: a.inputStyle === "filled" || a.inputStyle === "underline" ? a.inputStyle : "outline",
      inputRadius: num(a.inputRadius, 0, 24, p.appearance.inputRadius),
      borderStyle: a.borderStyle === "dashed" || a.borderStyle === "none" ? a.borderStyle : "solid",
      borderRadius: num(a.borderRadius, 0, 28, p.appearance.borderRadius),
      spacing: a.spacing === "compact" || a.spacing === "spacious" ? a.spacing : "comfortable",
    },
    layout: {
      layout: l.layout === "single" || l.layout === "summary-top" || l.layout === "centered" ? l.layout : "summary-right",
      maxWidth: num(l.maxWidth, 640, 1280, p.layout.maxWidth),
      contentPosition: l.contentPosition === "left" ? "left" : "center", responsive: bo(l.responsive, true),
    },
    payment: {
      methodKeys: Array.isArray(pay.methodKeys) ? [...new Set(pay.methodKeys.filter((k): k is string => typeof k === "string"))] : [...p.payment.methodKeys],
      optionLayout: pay.optionLayout === "grid" ? "grid" : "list",
      showDescriptions: bo(pay.showDescriptions, true), showLogos: bo(pay.showLogos, true),
    },
    orderSummary: {
      showItems: bo(o.showItems, true), showDescriptions: bo(o.showDescriptions, true), showImages: bo(o.showImages, true),
      showSubtotal: bo(o.showSubtotal, true), showShipping: bo(o.showShipping, true), showTax: bo(o.showTax, true), showTotal: bo(o.showTotal, true),
    },
    footer: {
      supportEmail: txt(f.supportEmail, 120), supportPhone: txt(f.supportPhone, 40), supportHours: txt(f.supportHours, 80),
      termsUrl: typeof f.termsUrl === "string" ? f.termsUrl.trim().slice(0, 400) : "",
      privacyUrl: typeof f.privacyUrl === "string" ? f.privacyUrl.trim().slice(0, 400) : "",
      customMessage: txt(f.customMessage, 240), trustNote: txt(f.trustNote, 240, p.footer.trustNote),
    },
  };
}
