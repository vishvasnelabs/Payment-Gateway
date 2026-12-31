/**
 * Hyperswitch-aligned theme.
 *
 * The team asked for the console to match the Hyperswitch control centre's design
 * language. This is that palette as data, so it is subject to the same WCAG gate as
 * the Nelabs tokens rather than being a one-off CSS override nobody measures.
 *
 * What this is: their visual language — Inter, #0D6EFD primary, navy furniture,
 * 6px controls, 12px cards, white sidebar with grouped navigation.
 * What this is not: their code, their assets, or their logo. Hyperswitch is
 * Apache-2.0, but replicating a look is different from shipping someone's brand.
 */

export const hyperswitch = {
  colour: {
    /** App background behind cards. */
    canvas: "#F7F8FA",
    surface: "#F1F3F7",
    surfaceRaised: "#E9ECF2",
    /** Sidebar and top furniture. */
    shell: "#FFFFFF",
    shellInk: "#111827",
    ink: "#111827",
    muted: "#5B6472",
    faint: "#6B7280",
    border: "#E3E7EE",
    borderStrong: "#D8DEE8",
    /** Hyperswitch's primary blue, taken from their own login surface. */
    primary: "#0D6EFD",
    primaryHover: "#0B5ED7",
    primaryTint: "#EBF2FF",
    /** Text on a primary tint. #0D6EFD itself is only 4.0:1 there — fine for a
     *  button fill, not for words. */
    primaryInk: "#0A58CA",
    onPrimary: "#FFFFFF",
    focus: "#0D6EFD",
    /** Navy used for the auth surface and for emphasis blocks. */
    navy: "#1D2A44",
    danger: "#B3261E",
    dangerTint: "#FDECEA",
    success: "#0F7B4F",
    successTint: "#E8F5EE",
    warning: "#8A4B08",
    warningTint: "#FDF3E4",
    info: "#175CD3",
    infoTint: "#EBF2FF",
    onDanger: "#FFFFFF",
    onSuccess: "#FFFFFF",
    onWarning: "#FFFFFF",
  },
  radius: { sm: "6px", md: "8px", lg: "12px", pill: "999px" },
  font: 'Inter, "InterDisplay", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  /** Hyperswitch control-centre proportions. */
  layout: { sidebar: "248px", contentMax: "1360px", control: "44px", row: "48px" },
} as const;
