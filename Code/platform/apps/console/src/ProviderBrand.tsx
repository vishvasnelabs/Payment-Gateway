import { useState } from "react";

/**
 * Provider logo lockup used by the Connected Provider Directory cards and detail page.
 * Uses the existing small local logo mark plus a typographic wordmark so the large hero
 * panels stay crisp and match the reference directory design. No external logo URLs.
 * If an image cannot load, falls back to an initials/wordmark mark.
 */
export function ProviderLogo(props: {
  name: string;
  logo: string | null;
  logoTone?: "blue" | "purple" | "green" | "slate";
  variant?: "card" | "detail";
}) {
  const { name, logo, logoTone = "slate", variant = "card" } = props;
  const [failed, setFailed] = useState(false);
  const isUpiCollections = name === "UPI Collections";
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";
  const hasImage = Boolean(logo) && !failed;

  if (isUpiCollections) {
    return (
      <div className={`pdir-upi-logo pdir-upi-logo-${variant}`}>
        <div className="pdir-upi-line">
          {hasImage ? (
            <img src={logo!} alt={`${name} logo`} onError={() => setFailed(true)} />
          ) : (
            <span className="pdir-upi-mark-fallback" aria-hidden="true">UPI</span>
          )}
          <span className="pdir-upi-word" aria-hidden="true">UPI</span>
        </div>
        <span className="pdir-upi-sub" aria-hidden="true">Collections</span>
      </div>
    );
  }

  return (
    <div className={`pdir-brand-lockup pdir-brand-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")} pdir-brand-${variant}`}>
      {hasImage ? (
        <img
          className={`pdir-provider-mark pdir-provider-mark-${variant}`}
          src={logo!}
          alt={`${name} logo`}
          onError={() => setFailed(true)}
        />
      ) : (
        <span className={`pdir-logo-fallback pdir-tone-${logoTone}`} aria-hidden="true">{initials}</span>
      )}
      <span className="pdir-brand-name" aria-hidden="true">{name}</span>
    </div>
  );
}
