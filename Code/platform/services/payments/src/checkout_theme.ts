import { createHash, randomBytes } from "node:crypto";
import { query, withTransaction, systemQuery } from "./db.js";
import type { TenantId } from "./tenancy.js";

/** Checkout Theme Builder — pure schema, templates, validation and persistence helpers. */

export const THEME_SCHEMA_VERSION = 1;
export const THEME_TEMPLATES = ["minimal", "modern", "premium", "dark"] as const;
export type ThemeTemplate = (typeof THEME_TEMPLATES)[number];

export interface CheckoutTheme {
  schemaVersion: 1;
  template: ThemeTemplate;
  branding: {
    logoAssetId: string | null;
    brandName: string;
    primaryColor: string;
    secondaryColor: string;
    backgroundColor: string;
    surfaceColor: string;
    textColor: string;
    headerMessage: string;
    footerMessage: string;
  };
  appearance: {
    mode: "light" | "dark";
    fontFamily: "system" | "serif" | "mono";
    fontScale: "small" | "standard" | "large";
    buttonStyle: "solid" | "outline" | "pill";
    buttonRadius: number;
    inputStyle: "outline" | "filled" | "underline";
    inputRadius: number;
    borderStyle: "solid" | "dashed" | "none";
    borderRadius: number;
    spacing: "compact" | "comfortable" | "spacious";
  };
  layout: {
    layout: "single" | "summary-right" | "summary-top" | "centered";
    maxWidth: number;
    contentPosition: "left" | "center";
    responsive: boolean;
  };
  payment: {
    methodKeys: string[];
    optionLayout: "list" | "grid";
    showDescriptions: boolean;
    showLogos: boolean;
  };
  orderSummary: {
    showItems: boolean;
    showDescriptions: boolean;
    showImages: boolean;
    showSubtotal: boolean;
    showShipping: boolean;
    showTax: boolean;
    showTotal: boolean;
  };
  footer: {
    supportEmail: string;
    supportPhone: string;
    supportHours: string;
    termsUrl: string;
    privacyUrl: string;
    customMessage: string;
    trustNote: string;
  };
}

export interface ThemeValidationError { field: string; code: string; message: string }
export type ThemeValidation = { ok: true; theme: CheckoutTheme } | { ok: false; errors: ThemeValidationError[] };

const COLOR = /^#[0-9a-fA-F]{6}$/;
const ASSET_ID = /^cta_[a-z0-9]{8,40}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_THEME_BYTES = 64_000;

const template = (t: Partial<CheckoutTheme>, mode: CheckoutTheme["appearance"]["mode"] = "light"): CheckoutTheme => ({
  schemaVersion: 1,
  template: "modern",
  branding: {
    logoAssetId: null, brandName: "", primaryColor: "#2563EB", secondaryColor: "#0F172A",
    backgroundColor: "#F4F7FB", surfaceColor: "#FFFFFF", textColor: "#0F172A",
    headerMessage: "", footerMessage: "",
  },
  appearance: {
    mode, fontFamily: "system", fontScale: "standard", buttonStyle: "solid", buttonRadius: 10,
    inputStyle: "outline", inputRadius: 9, borderStyle: "solid", borderRadius: 16, spacing: "comfortable",
  },
  layout: { layout: "summary-right", maxWidth: 960, contentPosition: "center", responsive: true },
  payment: { methodKeys: ["method:upi"], optionLayout: "list", showDescriptions: true, showLogos: true },
  orderSummary: {
    showItems: true, showDescriptions: true, showImages: true, showSubtotal: true,
    showShipping: true, showTax: true, showTotal: true,
  },
  footer: {
    supportEmail: "", supportPhone: "", supportHours: "", termsUrl: "", privacyUrl: "",
    customMessage: "", trustNote: "Payments are confirmed by the merchant from their bank statement.",
  },
  ...t,
} as CheckoutTheme);

export const THEME_PRESETS: Record<ThemeTemplate, CheckoutTheme> = {
  minimal: template({
    template: "minimal",
    branding: {
      logoAssetId: null, brandName: "", primaryColor: "#111827", secondaryColor: "#4B5563",
      backgroundColor: "#FFFFFF", surfaceColor: "#FFFFFF", textColor: "#111827", headerMessage: "", footerMessage: "",
    },
    appearance: {
      mode: "light", fontFamily: "system", fontScale: "standard", buttonStyle: "solid", buttonRadius: 6,
      inputStyle: "outline", inputRadius: 6, borderStyle: "solid", borderRadius: 8, spacing: "compact",
    },
    layout: { layout: "single", maxWidth: 720, contentPosition: "center", responsive: true },
    orderSummary: {
      showItems: true, showDescriptions: false, showImages: false, showSubtotal: true,
      showShipping: true, showTax: true, showTotal: true,
    },
  }),
  modern: template({ template: "modern" }),
  premium: template({
    template: "premium",
    branding: {
      logoAssetId: null, brandName: "", primaryColor: "#B45309", secondaryColor: "#78350F",
      backgroundColor: "#F8F5F0", surfaceColor: "#FFFDF9", textColor: "#1C1917",
      headerMessage: "Secure checkout", footerMessage: "",
    },
    appearance: {
      mode: "light", fontFamily: "serif", fontScale: "large", buttonStyle: "pill", buttonRadius: 24,
      inputStyle: "filled", inputRadius: 12, borderStyle: "solid", borderRadius: 22, spacing: "spacious",
    },
    layout: { layout: "summary-right", maxWidth: 1080, contentPosition: "center", responsive: true },
  }),
  dark: template({
    template: "dark",
    branding: {
      logoAssetId: null, brandName: "", primaryColor: "#38BDF8", secondaryColor: "#E0F2FE",
      backgroundColor: "#0B1120", surfaceColor: "#111827", textColor: "#F8FAFC", headerMessage: "", footerMessage: "",
    },
    appearance: {
      mode: "dark", fontFamily: "system", fontScale: "standard", buttonStyle: "solid", buttonRadius: 10,
      inputStyle: "filled", inputRadius: 9, borderStyle: "solid", borderRadius: 16, spacing: "comfortable",
    },
    layout: { layout: "summary-right", maxWidth: 960, contentPosition: "center", responsive: true },
  }),
};

export function presetTheme(name: ThemeTemplate): CheckoutTheme {
  return JSON.parse(JSON.stringify(THEME_PRESETS[name] ?? THEME_PRESETS.modern)) as CheckoutTheme;
}

function hex(v: unknown, fallback: string): string {
  return typeof v === "string" && COLOR.test(v.trim()) ? v.trim().toLowerCase() : fallback;
}
function text(v: unknown, max: number, fallback = ""): string {
  return typeof v === "string" ? v.trim().slice(0, max) : fallback;
}
function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}
function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
}
function urlOrEmpty(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return "";
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? s.slice(0, 400) : "";
  } catch { return ""; }
}

export function normalizeTheme(raw: unknown): CheckoutTheme {
  const t = presetTheme("modern");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return t;
  const r = raw as Record<string, unknown>;
  const pick = (key: string) => (r[key] && typeof r[key] === "object" && !Array.isArray(r[key]) ? r[key] as Record<string, unknown> : {});
  const presetName = THEME_TEMPLATES.includes(r.template as ThemeTemplate) ? r.template as ThemeTemplate : "modern";
  const base = presetTheme(presetName);
  const b = pick("branding"), a = pick("appearance"), l = pick("layout"), p = pick("payment"), o = pick("orderSummary"), f = pick("footer");
  const colors = (src: Record<string, unknown>, def: CheckoutTheme["branding"]) => ({
    logoAssetId: typeof src.logoAssetId === "string" && ASSET_ID.test(src.logoAssetId) ? src.logoAssetId : def.logoAssetId,
    brandName: text(src.brandName, 60, def.brandName),
    primaryColor: hex(src.primaryColor, def.primaryColor),
    secondaryColor: hex(src.secondaryColor, def.secondaryColor),
    backgroundColor: hex(src.backgroundColor, def.backgroundColor),
    surfaceColor: hex(src.surfaceColor, def.surfaceColor),
    textColor: hex(src.textColor, def.textColor),
    headerMessage: text(src.headerMessage, 240, def.headerMessage),
    footerMessage: text(src.footerMessage, 240, def.footerMessage),
  });
  const mode = a.mode === "dark" || a.mode === "light" ? a.mode : base.appearance.mode;
  return {
    schemaVersion: 1,
    template: presetName,
    branding: colors(b, base.branding),
    appearance: {
      mode,
      fontFamily: a.fontFamily === "serif" || a.fontFamily === "mono" ? a.fontFamily : "system",
      fontScale: a.fontScale === "small" || a.fontScale === "large" ? a.fontScale : "standard",
      buttonStyle: a.buttonStyle === "outline" || a.buttonStyle === "pill" ? a.buttonStyle : "solid",
      buttonRadius: clampInt(a.buttonRadius, 0, 24, base.appearance.buttonRadius),
      inputStyle: a.inputStyle === "filled" || a.inputStyle === "underline" ? a.inputStyle : "outline",
      inputRadius: clampInt(a.inputRadius, 0, 24, base.appearance.inputRadius),
      borderStyle: a.borderStyle === "dashed" || a.borderStyle === "none" ? a.borderStyle : "solid",
      borderRadius: clampInt(a.borderRadius, 0, 28, base.appearance.borderRadius),
      spacing: a.spacing === "compact" || a.spacing === "spacious" ? a.spacing : "comfortable",
    },
    layout: {
      layout: l.layout === "single" || l.layout === "summary-top" || l.layout === "centered" ? l.layout : (l.layout === "summary-right" ? "summary-right" : base.layout.layout),
      maxWidth: clampInt(l.maxWidth, 640, 1280, base.layout.maxWidth),
      contentPosition: l.contentPosition === "left" ? "left" : "center",
      responsive: bool(l.responsive, true),
    },
    payment: {
      methodKeys: Array.isArray(p.methodKeys)
        ? [...new Set(p.methodKeys.filter((k): k is string => typeof k === "string" && k.length <= 80))].slice(0, 20)
        : [...base.payment.methodKeys],
      optionLayout: p.optionLayout === "grid" ? "grid" : "list",
      showDescriptions: bool(p.showDescriptions, base.payment.showDescriptions),
      showLogos: bool(p.showLogos, base.payment.showLogos),
    },
    orderSummary: {
      showItems: bool(o.showItems, base.orderSummary.showItems),
      showDescriptions: bool(o.showDescriptions, base.orderSummary.showDescriptions),
      showImages: bool(o.showImages, base.orderSummary.showImages),
      showSubtotal: bool(o.showSubtotal, base.orderSummary.showSubtotal),
      showShipping: bool(o.showShipping, base.orderSummary.showShipping),
      showTax: bool(o.showTax, base.orderSummary.showTax),
      showTotal: bool(o.showTotal, base.orderSummary.showTotal),
    },
    footer: {
      supportEmail: text(f.supportEmail, 120, ""),
      supportPhone: text(f.supportPhone, 40, ""),
      supportHours: text(f.supportHours, 80, ""),
      termsUrl: urlOrEmpty(f.termsUrl),
      privacyUrl: urlOrEmpty(f.privacyUrl),
      customMessage: text(f.customMessage, 240, ""),
      trustNote: text(f.trustNote, 240, base.footer.trustNote),
    },
  };
}

function luminance(hexColor: string): number {
  const rgb = [0, 2, 4].map((i) => parseInt(hexColor.slice(1 + i, 3 + i), 16) / 255)
    .map((c) => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!;
}
function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function validateTheme(raw: unknown, opts: { allowedMethodKeys?: string[] } = {}): ThemeValidation {
  const errors: ThemeValidationError[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: [{ field: "theme", code: "invalid_theme", message: "Theme must be a JSON object." }] };
  }
  if (Buffer.byteLength(JSON.stringify(raw), "utf8") > MAX_THEME_BYTES) {
    return { ok: false, errors: [{ field: "theme", code: "theme_too_large", message: "Theme exceeds 64 KB." }] };
  }
  const r = raw as Record<string, unknown>;
  if (r.schemaVersion !== 1) errors.push({ field: "schemaVersion", code: "unsupported_schema", message: "schemaVersion must be 1." });
  if (!THEME_TEMPLATES.includes(r.template as ThemeTemplate)) errors.push({ field: "template", code: "invalid_template", message: "Choose Minimal, Modern, Premium or Dark." });
  const b = (r.branding ?? {}) as Record<string, unknown>;
  const a = (r.appearance ?? {}) as Record<string, unknown>;
  const l = (r.layout ?? {}) as Record<string, unknown>;
  const p = (r.payment ?? {}) as Record<string, unknown>;
  const f = (r.footer ?? {}) as Record<string, unknown>;
  const colorFields: Array<[string, unknown]> = [
    ["primaryColor", b.primaryColor], ["secondaryColor", b.secondaryColor], ["backgroundColor", b.backgroundColor],
    ["surfaceColor", b.surfaceColor], ["textColor", b.textColor],
  ];
  for (const [field, value] of colorFields) {
    if (typeof value !== "string" || !COLOR.test(value)) errors.push({ field: `branding.${field}`, code: "invalid_colour", message: `${field} must be a 6-digit hex colour.` });
  }
  if (typeof b.brandName === "string" && b.brandName.trim().length > 60) errors.push({ field: "branding.brandName", code: "brand_name_length", message: "Brand name must be 60 characters or fewer." });
  for (const k of ["headerMessage", "footerMessage"]) {
    if (typeof b[k] === "string" && (b[k] as string).length > 240) errors.push({ field: `branding.${k}`, code: "message_length", message: `${k} must be 240 characters or fewer.` });
  }
  if (b.logoAssetId !== null && b.logoAssetId !== undefined && (typeof b.logoAssetId !== "string" || !ASSET_ID.test(b.logoAssetId))) {
    errors.push({ field: "branding.logoAssetId", code: "invalid_logo", message: "Logo must be an uploaded checkout asset." });
  }
  if (a.mode !== "light" && a.mode !== "dark") errors.push({ field: "appearance.mode", code: "invalid_mode", message: "Mode must be light or dark." });
  if (typeof l.maxWidth === "number" && (l.maxWidth < 640 || l.maxWidth > 1280)) errors.push({ field: "layout.maxWidth", code: "invalid_width", message: "maxWidth must be between 640 and 1280." });
  const methods = Array.isArray(p.methodKeys) ? p.methodKeys.filter((k): k is string => typeof k === "string") : [];
  if (methods.length === 0) errors.push({ field: "payment.methodKeys", code: "payment_methods_required", message: "Choose at least one available payment method." });
  if (opts.allowedMethodKeys) {
    const allowed = new Set(opts.allowedMethodKeys);
    for (const k of methods) if (!allowed.has(k)) errors.push({ field: "payment.methodKeys", code: "payment_method_not_available", message: `${k} is not available in the active live checkout setup.` });
  }
  if (typeof b.textColor === "string" && COLOR.test(b.textColor) && typeof b.backgroundColor === "string" && COLOR.test(b.backgroundColor)) {
    if (contrast(b.textColor, b.backgroundColor) < 4.5) errors.push({ field: "branding.textColor", code: "contrast_too_low", message: "Text colour needs at least 4.5:1 contrast against the background." });
  }
  if (typeof f.supportEmail === "string" && f.supportEmail.trim() && !EMAIL.test(f.supportEmail.trim())) {
    errors.push({ field: "footer.supportEmail", code: "invalid_email", message: "Support email is not a valid email address." });
  }
  for (const k of ["termsUrl", "privacyUrl"]) {
    const v = typeof f[k] === "string" ? (f[k] as string).trim() : "";
    if (v) {
      let ok = false;
      try { const u = new URL(v); ok = u.protocol === "https:" || u.protocol === "http:"; } catch { ok = false; }
      if (!ok) errors.push({ field: `footer.${k}`, code: "invalid_url", message: `${k} must be an http(s) URL.` });
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, theme: normalizeTheme(r) };
}

export function allowedMethodKeysFromSetup(state: Record<string, unknown> | null | undefined): string[] {
  if (!state || typeof state !== "object") return ["method:upi"];
  const activeKey = typeof state.activeSetupKey === "string" ? state.activeSetupKey : "";
  const setups = Array.isArray(state.setups) ? state.setups : [];
  const setup = setups.find((s) => s && typeof s === "object" && (s as Record<string, unknown>).id === activeKey) as Record<string, unknown> | undefined;
  const keys = Array.isArray(setup?.selectedOptionKeys) ? setup!.selectedOptionKeys.filter((k): k is string => typeof k === "string") : [];
  // Only method options that are actually executable live can be displayed on the hosted page.
  const liveExecutable = new Set(["method:upi"]);
  const out = keys.filter((k) => liveExecutable.has(k));
  return out.length > 0 ? out : ["method:upi"];
}

export function themeFromLegacy(legacyBranding: unknown, allowedMethodKeys: string[]): CheckoutTheme {
  const t = presetTheme("modern");
  const b = (legacyBranding && typeof legacyBranding === "object" ? legacyBranding : {}) as Record<string, unknown>;
  return normalizeTheme({
    ...t,
    branding: {
      ...t.branding,
      brandName: typeof b.brandName === "string" ? b.brandName : "",
      primaryColor: typeof b.accentColor === "string" && COLOR.test(b.accentColor) ? b.accentColor : t.branding.primaryColor,
      headerMessage: typeof b.headerNote === "string" ? b.headerNote : "",
      footerMessage: typeof b.footerNote === "string" ? b.footerNote : "",
    },
    payment: { ...t.payment, methodKeys: allowedMethodKeys },
  });
}

/* ── Order snapshot validation (hosted checkout optional) ─────────────────── */

export interface OrderItem {
  name: string; description?: string; image_url?: string; quantity: number; unit_amount_minor: number;
}
export interface OrderSnapshot {
  currency: "INR";
  items: OrderItem[];
  subtotal_minor: number;
  shipping_minor: number;
  tax_minor: number;
  total_minor: number;
}
export type OrderValidation = { ok: true; order: OrderSnapshot } | { ok: false; errors: ThemeValidationError[] };

export function validateOrderSnapshot(raw: unknown, expectedTotalMinor?: number): OrderValidation {
  const errors: ThemeValidationError[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: [{ field: "order", code: "invalid_order", message: "Order must be an object." }] };
  }
  const r = raw as Record<string, unknown>;
  if (r.currency !== "INR") errors.push({ field: "order.currency", code: "invalid_currency", message: "Order currency must be INR." });
  const rawItems = Array.isArray(r.items) ? r.items : [];
  if (rawItems.length === 0 || rawItems.length > 20) errors.push({ field: "order.items", code: "invalid_items", message: "Order must have 1 to 20 items." });
  const items: OrderItem[] = [];
  rawItems.forEach((it, i) => {
    const x = (it && typeof it === "object" ? it : {}) as Record<string, unknown>;
    const name = typeof x.name === "string" ? x.name.trim() : "";
    if (!name || name.length > 120) errors.push({ field: `order.items[${i}].name`, code: "invalid_item_name", message: "Item name must be 1 to 120 characters." });
    const description = typeof x.description === "string" ? x.description.trim().slice(0, 240) : undefined;
    const imageUrl = typeof x.image_url === "string" ? x.image_url.trim() : "";
    if (imageUrl) {
      let ok = false;
      try { const u = new URL(imageUrl); ok = u.protocol === "https:"; } catch { ok = false; }
      if (!ok || imageUrl.length > 500) errors.push({ field: `order.items[${i}].image_url`, code: "invalid_image_url", message: "Item image_url must be an https URL up to 500 characters." });
    }
    const quantity = x.quantity;
    const unit = x.unit_amount_minor;
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 999) errors.push({ field: `order.items[${i}].quantity`, code: "invalid_quantity", message: "Quantity must be an integer from 1 to 999." });
    if (typeof unit !== "number" || !Number.isInteger(unit) || unit < 0) errors.push({ field: `order.items[${i}].unit_amount_minor`, code: "invalid_price", message: "Unit price must be a non-negative integer in paise." });
    items.push({
      name: name.slice(0, 120),
      ...(description ? { description } : {}),
      ...(imageUrl ? { image_url: imageUrl } : {}),
      quantity: typeof quantity === "number" && Number.isInteger(quantity) ? quantity : 1,
      unit_amount_minor: typeof unit === "number" && Number.isInteger(unit) ? unit : 0,
    });
  });
  const intField = (key: string) => {
    const v = r[key];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 100_000_000) {
      errors.push({ field: `order.${key}`, code: `invalid_${key}`, message: `${key} must be a non-negative integer in paise.` });
      return 0;
    }
    return v;
  };
  const subtotal = intField("subtotal_minor");
  const shipping = intField("shipping_minor");
  const tax = intField("tax_minor");
  const total = intField("total_minor");
  const computedSubtotal = items.reduce((n, it) => n + it.quantity * it.unit_amount_minor, 0);
  if (computedSubtotal !== subtotal) errors.push({ field: "order.subtotal_minor", code: "subtotal_mismatch", message: "Subtotal does not equal the sum of item quantities × unit prices." });
  if (subtotal + shipping + tax !== total) errors.push({ field: "order.total_minor", code: "total_mismatch", message: "Total must equal subtotal + shipping + tax." });
  if (expectedTotalMinor !== undefined && total !== expectedTotalMinor) errors.push({ field: "order.total_minor", code: "total_mismatch", message: "Order total must equal the payment amount." });
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, order: { currency: "INR", items, subtotal_minor: subtotal, shipping_minor: shipping, tax_minor: tax, total_minor: total } };
}

/* ── Image asset validation ───────────────────────────────────────────────── */

export const MAX_ASSET_BYTES = 512 * 1024;
export interface SniffedImage { mime: "image/png" | "image/jpeg" | "image/webp"; width: number; height: number }

function pngDimensions(b: Buffer): { width: number; height: number } | null {
  if (b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null;
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}
function jpegDimensions(b: Buffer): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < b.length) {
    if (b[offset] !== 0xff) { offset += 1; continue; }
    const marker = b[offset + 1]!;
    if (marker >= 0xc0 && marker <= 0xc3) {
      const height = b.readUInt16BE(offset + 5), width = b.readUInt16BE(offset + 7);
      return { width, height };
    }
    const len = b.readUInt16BE(offset + 2);
    if (len < 2) return null;
    offset += 2 + len;
  }
  return null;
}
function webpDimensions(b: Buffer): { width: number; height: number } | null {
  if (b.length < 30 || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WEBP") return null;
  const kind = b.toString("ascii", 12, 16);
  if (kind === "VP8X") return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (kind === "VP8 " && b.length >= 30) return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (kind === "VP8L" && b.length >= 25) {
    const bits = b.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}

export function sniffImage(bytes: Buffer): SniffedImage | null {
  const png = pngDimensions(bytes);
  if (png && png.width > 0 && png.height > 0) return { mime: "image/png", ...png };
  const jpg = jpegDimensions(bytes);
  if (jpg && jpg.width > 0 && jpg.height > 0) return { mime: "image/jpeg", ...jpg };
  const webp = webpDimensions(bytes);
  if (webp && webp.width > 0 && webp.height > 0) return { mime: "image/webp", ...webp };
  return null;
}

/* ── Persistence ──────────────────────────────────────────────────────────── */

export interface ThemeVersion {
  id: string; versionNumber: number; config: CheckoutTheme; template: string;
  schemaVersion: number; createdBy: string; createdAt: string; publishedBy: string; publishedAt: string;
}
export interface ThemeCurrent {
  draft: CheckoutTheme; draftVersion: number; updatedBy: string; updatedAt: string;
  published: ThemeVersion | null; versions: ThemeVersion[];
}
export interface ThemeAssetMeta {
  id: string; sha256: string; mime: string; width: number | null; height: number | null;
  byteSize: number; kind: string; createdAt: string; url: string;
}

const newId = (prefix: string) => prefix + randomBytes(9).toString("hex");

function mapVersion(r: Record<string, unknown>): ThemeVersion {
  return {
    id: String(r.id), versionNumber: Number(r.version_number),
    config: normalizeTheme(r.config), template: String(r.template ?? "modern"),
    schemaVersion: Number(r.schema_version ?? 1), createdBy: String(r.created_by ?? ""),
    createdAt: new Date(String(r.created_at)).toISOString(), publishedBy: String(r.published_by ?? ""),
    publishedAt: new Date(String(r.published_at ?? r.created_at)).toISOString(),
  };
}

export async function getOrSeedTheme(tenantId: TenantId, seed: CheckoutTheme, actor: string): Promise<ThemeCurrent> {
  const existing = await query<Record<string, unknown>>(tenantId,
    `SELECT merchant_id, draft, draft_version, published_version_id, updated_by, updated_at
       FROM checkout_theme WHERE merchant_id = $1`, []);
  let row = existing[0];
  if (!row) {
    const nowIso = new Date().toISOString();
    await query(tenantId,
      `INSERT INTO checkout_theme (merchant_id, draft, draft_version, updated_by, updated_at)
       VALUES ($1, $2::jsonb, 1, $3, $4) ON CONFLICT (merchant_id) DO NOTHING`,
      [JSON.stringify(seed), actor, nowIso]);
    const again = await query<Record<string, unknown>>(tenantId,
      `SELECT merchant_id, draft, draft_version, published_version_id, updated_by, updated_at
         FROM checkout_theme WHERE merchant_id = $1`, []);
    row = again[0]!;
  }
  const versions = await listThemeVersions(tenantId);
  const published = row.published_version_id ? versions.find((v) => v.id === row!.published_version_id) ?? null : null;
  return {
    draft: normalizeTheme(row.draft), draftVersion: Number(row.draft_version ?? 1),
    updatedBy: String(row.updated_by ?? actor), updatedAt: new Date(String(row.updated_at)).toISOString(),
    published, versions,
  };
}

export async function listThemeVersions(tenantId: TenantId): Promise<ThemeVersion[]> {
  const rows = await query<Record<string, unknown>>(tenantId,
    `SELECT id, version_number, config, template, schema_version, created_by, created_at, published_by, published_at
       FROM checkout_theme_version WHERE merchant_id = $1 ORDER BY version_number DESC`, []);
  return rows.map(mapVersion);
}

export async function getThemeVersion(tenantId: TenantId, id: string): Promise<ThemeVersion | null> {
  const rows = await query<Record<string, unknown>>(tenantId,
    `SELECT id, version_number, config, template, schema_version, created_by, created_at, published_by, published_at
       FROM checkout_theme_version WHERE merchant_id = $1 AND id = $2`, [id]);
  return rows[0] ? mapVersion(rows[0]) : null;
}

export async function getPublishedTheme(tenantId: TenantId): Promise<ThemeVersion | null> {
  const rows = await query<Record<string, unknown>>(tenantId,
    `SELECT v.id, v.version_number, v.config, v.template, v.schema_version, v.created_by, v.created_at,
            v.published_by, v.published_at
       FROM checkout_theme t JOIN checkout_theme_version v
         ON v.merchant_id = t.merchant_id AND v.id = t.published_version_id
      WHERE t.merchant_id = $1`, []);
  return rows[0] ? mapVersion(rows[0]) : null;
}

export async function saveThemeDraft(tenantId: TenantId, draft: CheckoutTheme, expectedVersion: number | undefined, actor: string): Promise<{ ok: true; current: ThemeCurrent } | { ok: false; code: string; current?: ThemeCurrent }> {
  const rows = await query<{ draft_version: number }>(tenantId,
    `SELECT draft_version FROM checkout_theme WHERE merchant_id = $1`, []);
  const currentVersion = rows[0]?.draft_version ?? 0;
  if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
    return { ok: false, code: "draft_conflict" };
  }
  const nextVersion = currentVersion + 1;
  const nowIso = new Date().toISOString();
  if (rows.length === 0) {
    await query(tenantId,
      `INSERT INTO checkout_theme (merchant_id, draft, draft_version, updated_by, updated_at)
       VALUES ($1, $2::jsonb, $3, $4, $5)`,
      [JSON.stringify(draft), nextVersion, actor, nowIso]);
  } else {
    await query(tenantId,
      `UPDATE checkout_theme SET draft = $2::jsonb, draft_version = $3, updated_by = $4, updated_at = $5
        WHERE merchant_id = $1`, [JSON.stringify(draft), nextVersion, actor, nowIso]);
  }
  const current = await getThemeCurrentRaw(tenantId);
  return { ok: true, current };
}

async function getThemeCurrentRaw(tenantId: TenantId): Promise<ThemeCurrent> {
  const rows = await query<Record<string, unknown>>(tenantId,
    `SELECT merchant_id, draft, draft_version, published_version_id, updated_by, updated_at
       FROM checkout_theme WHERE merchant_id = $1`, []);
  const row = rows[0]!;
  const versions = await listThemeVersions(tenantId);
  const published = row.published_version_id ? versions.find((v) => v.id === row.published_version_id) ?? null : null;
  return {
    draft: normalizeTheme(row.draft), draftVersion: Number(row.draft_version ?? 1),
    updatedBy: String(row.updated_by ?? ""), updatedAt: new Date(String(row.updated_at)).toISOString(),
    published, versions,
  };
}

export async function publishThemeDraft(tenantId: TenantId, actor: string, nowMs: number = Date.now()): Promise<{ ok: true; version: ThemeVersion; current: ThemeCurrent } | { ok: false; code: string }> {
  const published = await withTransaction(async (tx) => {
    const rows = await tx.query<Record<string, unknown>>(
      `SELECT draft FROM checkout_theme WHERE merchant_id = $1 FOR UPDATE`, [tenantId]);
    if (!rows.rows[0]) return null;
    const draft = normalizeTheme(rows.rows[0].draft);
    const maxRows = await tx.query<{ max: number | null }>(
      `SELECT max(version_number) AS max FROM checkout_theme_version WHERE merchant_id = $1`, [tenantId]);
    const next = (Number(maxRows.rows[0]?.max ?? 0)) + 1;
    const id = newId("ctv_");
    const nowIso = new Date(nowMs).toISOString();
    await tx.query(
      `INSERT INTO checkout_theme_version
        (id, merchant_id, version_number, config, schema_version, template, created_by, created_at, published_by, published_at)
       VALUES ($1, $2, $3, $4::jsonb, 1, $5, $6, $7, $6, $7)`,
      [id, tenantId, next, JSON.stringify(draft), draft.template, actor, nowIso]);
    await tx.query(
      `UPDATE checkout_theme SET published_version_id = $2, updated_by = $3, updated_at = $4 WHERE merchant_id = $1`,
      [tenantId, id, actor, nowIso]);
    return id;
  });
  if (!published) return { ok: false as const, code: "no_draft" };
  const current = await getThemeCurrentRaw(tenantId);
  const version = current.versions.find((v) => v.id === published);
  if (!version) return { ok: false as const, code: "no_draft" };
  return { ok: true as const, version, current };
}

export async function restoreThemeVersion(tenantId: TenantId, versionId: string, actor: string): Promise<{ ok: true; current: ThemeCurrent } | { ok: false; code: string }> {
  const version = await getThemeVersion(tenantId, versionId);
  if (!version) return { ok: false, code: "not_found" };
  const saved = await saveThemeDraft(tenantId, version.config, undefined, actor);
  if (!saved.ok) return { ok: false, code: saved.code };
  return { ok: true, current: saved.current };
}

export async function saveThemeAsset(tenantId: TenantId, input: { bytes: Buffer; mime: string; width: number; height: number; kind: string; actor: string }): Promise<ThemeAssetMeta> {
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  const existing = await query<Record<string, unknown>>(tenantId,
    `SELECT id, sha256, mime, width, height, byte_size, kind, created_at
       FROM checkout_theme_asset WHERE merchant_id = $1 AND sha256 = $2 AND mime = $3`, [sha256, input.mime]);
  let row = existing[0];
  if (!row) {
    const id = newId("cta_");
    await query(tenantId,
      `INSERT INTO checkout_theme_asset (id, merchant_id, sha256, mime, bytes, width, height, byte_size, kind, created_by)
       VALUES ($2, $1, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, sha256, input.mime, input.bytes, input.width, input.height, input.bytes.length, input.kind.slice(0, 20), input.actor]);
    const rows = await query<Record<string, unknown>>(tenantId,
      `SELECT id, sha256, mime, width, height, byte_size, kind, created_at
         FROM checkout_theme_asset WHERE merchant_id = $1 AND id = $2`, [id]);
    row = rows[0]!;
  }
  return mapAsset(row);
}

function mapAsset(r: Record<string, unknown>): ThemeAssetMeta {
  return {
    id: String(r.id), sha256: String(r.sha256), mime: String(r.mime),
    width: r.width === null || r.width === undefined ? null : Number(r.width),
    height: r.height === null || r.height === undefined ? null : Number(r.height),
    byteSize: Number(r.byte_size ?? 0), kind: String(r.kind ?? "logo"),
    createdAt: new Date(String(r.created_at)).toISOString(),
    url: `/pay-assets/${encodeURIComponent(String(r.id))}/${String(r.sha256).slice(0, 16)}`,
  };
}

export async function getThemeAsset(tenantId: TenantId, id: string): Promise<{ meta: ThemeAssetMeta; bytes: Buffer } | null> {
  const rows = await query<Record<string, unknown>>(tenantId,
    `SELECT id, sha256, mime, width, height, byte_size, kind, created_at, bytes
       FROM checkout_theme_asset WHERE merchant_id = $1 AND id = $2`, [id]);
  const row = rows[0];
  if (!row) return null;
  return { meta: mapAsset(row), bytes: row.bytes as Buffer };
}

/** Public asset by random id: asset must be referenced by that merchant's published theme version. */
export async function getPublishedThemeAssetAnyTenant(id: string, digestPrefix?: string): Promise<{ meta: ThemeAssetMeta; bytes: Buffer } | null> {
  const rows = await systemQuery<Record<string, unknown>>(
    `SELECT a.id, a.sha256, a.mime, a.width, a.height, a.byte_size, a.kind, a.created_at, a.bytes
       FROM checkout_theme_asset a
       JOIN checkout_theme t ON t.merchant_id = a.merchant_id
       JOIN checkout_theme_version v ON v.merchant_id = a.merchant_id AND v.id = t.published_version_id
      WHERE a.id = $1 AND v.config->'branding'->>'logoAssetId' = a.id`, [id]);
  const row = rows[0];
  if (!row) return null;
  if (digestPrefix && !String(row.sha256).startsWith(digestPrefix)) return null;
  return { meta: mapAsset(row), bytes: row.bytes as Buffer };
}

/** Public asset: only serve bytes referenced by a published version of this merchant's theme. */
export async function getPublishedThemeAsset(tenantId: TenantId, id: string, digestPrefix?: string): Promise<{ meta: ThemeAssetMeta; bytes: Buffer } | null> {
  const rows = await query<Record<string, unknown>>(tenantId,
    `SELECT a.id, a.sha256, a.mime, a.width, a.height, a.byte_size, a.kind, a.created_at, a.bytes
       FROM checkout_theme_asset a
      WHERE a.merchant_id = $1 AND a.id = $2
        AND EXISTS (
          SELECT 1 FROM checkout_theme_version v
            JOIN checkout_theme t ON t.merchant_id = v.merchant_id AND v.id = t.published_version_id
           WHERE v.merchant_id = a.merchant_id
             AND v.config->'branding'->>'logoAssetId' = a.id
        )`, [id]);
  const row = rows[0];
  if (!row) return null;
  if (digestPrefix && !String(row.sha256).startsWith(digestPrefix)) return null;
  return { meta: mapAsset(row), bytes: row.bytes as Buffer };
}
