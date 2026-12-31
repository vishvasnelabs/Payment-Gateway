/**
 * P8 8.1 — design tokens, as the single source of truth.
 *
 * Every colour here is a decision about contrast, not taste: each pairing is
 * asserted against WCAG AA in `test/tokens.test.ts`. The CSS is generated from
 * this file, and a test fails if the generated file drifts.
 *
 * Semantic names only. A component may not reference a raw hex, because a raw hex
 * cannot be re-themed and cannot be audited.
 */

export const colour = {
  /** Page background. */
  canvas: "#FFFFFF",
  /** Cards, table headers, quiet panels. */
  surface: "#F9FAFB",
  /** Hover and selected rows. */
  surfaceRaised: "#F2F4F7",
  /** Primary text. */
  ink: "#101828",
  /** Secondary text: labels, timestamps, helper copy. */
  muted: "#475467",
  /** Placeholder and disabled text — never used for anything a reader needs. */
  faint: "#667085",
  /** Hairlines and table rules. Not a text colour. */
  border: "#D0D5DD",
  /** Brand action. */
  primary: "#0B4FD1",
  primaryHover: "#083FAB",
  /** On-primary foreground. */
  onPrimary: "#FFFFFF",
  /** Focus ring — must be visible on canvas and on surface. */
  focus: "#0B4FD1",
  /** Destructive action. */
  danger: "#B42318",
  dangerHover: "#912018",
  /** Status: a payment that completed. */
  success: "#05603A",
  successTint: "#ECFDF3",
  /** Status: something needs a person. */
  warning: "#93370D",
  warningTint: "#FFFAEB",
  /** Status: in flight, or informational. */
  info: "#175CD3",
  infoTint: "#EFF8FF",
  onDanger: "#FFFFFF",
  onSuccess: "#FFFFFF",
  onWarning: "#FFFFFF",
} as const;

/** Type scale, in rem. One scale, no ad-hoc sizes. */
export const type = {
  size: { xs: "0.75rem", sm: "0.8125rem", md: "0.9375rem", lg: "1.125rem", xl: "1.5rem", xxl: "2rem" },
  leading: { tight: "1.2", normal: "1.5", relaxed: "1.65" },
  weight: { regular: "400", medium: "500", semibold: "600" },
  /** Tabular figures for money and counts — a column of digits must line up. */
  numeric: "tabular-nums",
} as const;

/** 4px rhythm. */
export const space = {
  "0": "0", "1": "0.25rem", "2": "0.5rem", "3": "0.75rem", "4": "1rem",
  "5": "1.25rem", "6": "1.5rem", "8": "2rem", "10": "2.5rem", "12": "3rem",
} as const;

export const radius = { sm: "4px", md: "8px", lg: "12px", pill: "999px" } as const;

export const elevation = {
  none: "none",
  card: "0 1px 2px rgba(16, 24, 40, 0.06), 0 1px 3px rgba(16, 24, 40, 0.10)",
  overlay: "0 8px 24px rgba(16, 24, 40, 0.12)",
} as const;

/** Layout constants the screens share. */
export const layout = {
  /** The dashboard content column. */
  contentMax: "1200px",
  /** Checkout is narrow on purpose: one decision at a time. */
  checkoutMax: "480px",
  rowHeight: "44px",
  /** Minimum touch target. */
  hitTarget: "44px",
} as const;

/**
 * The seven payment states, each mapped to one visual treatment. A state with no
 * token is a state a screen will invent its own colour for.
 */
export const statusToken = {
  CREATED: "info",
  REQUIRES_ACTION: "warning",
  PROCESSING: "info",
  PENDING_VERIFICATION: "warning",
  SUCCEEDED: "success",
  FAILED: "danger",
  REVERSED: "muted",
} as const;

export type StatusName = keyof typeof statusToken;
export type Tone = "success" | "warning" | "info" | "danger" | "muted";

/** Text and tint for a status pill. */
export function toneFor(status: StatusName): { fg: string; bg: string } {
  const tone = statusToken[status];
  switch (tone) {
    case "success": return { fg: colour.success, bg: colour.successTint };
    case "warning": return { fg: colour.warning, bg: colour.warningTint };
    case "info": return { fg: colour.info, bg: colour.infoTint };
    case "danger": return { fg: colour.danger, bg: colour.surface };
    default: return { fg: colour.muted, bg: colour.surfaceRaised };
  }
}

export const tokens = { colour, type, space, radius, elevation, layout, statusToken } as const;
