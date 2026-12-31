/**
 * Where a payer may be sent.
 *
 * The rule is a small one with a large failure mode: an unchecked `return_url` makes the platform an
 * open redirect. Anyone with a key can send a payer to a host that looks like the merchant, and the
 * customer only sees that they were on "our" page a moment ago.
 *
 * So: an explicit allowlist per merchant, hostnames only. No wildcards, no paths, no scheme tricks —
 * a pattern language here is a pattern language to get wrong.
 */

/** Lowercased host with an optional port. Returns null when the value is not a plain host. */
export function normaliseHost(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (value.length === 0 || value.length > 253) return null;
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$/.test(value)) return null;
  // A leading dot or a doubled dot is a pattern, not a host.
  if (value.startsWith(".") || value.includes("..")) return null;
  return value;
}

export type ReturnUrlCheck =
  | { ok: true; host: string }
  | { ok: false; code: "redirect_domain_not_configured" | "redirect_domain_not_allowed" | "invalid_return_url"; message: string; host?: string };

export function checkReturnUrl(returnUrl: string, allowlist: string[]): ReturnUrlCheck {
  let url: URL;
  try {
    url = new URL(returnUrl);
  } catch {
    return { ok: false, code: "invalid_return_url", message: "return_url must be an absolute URL" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, code: "invalid_return_url", message: "return_url must use http or https" };
  }
  const host = url.host.toLowerCase();
  if (allowlist.length === 0) {
    return {
      ok: false, code: "redirect_domain_not_configured", host,
      message: "this merchant has no allowed return domains, so no return_url is accepted — add one in Settings first",
    };
  }
  if (!allowlist.includes(host)) {
    return {
      ok: false, code: "redirect_domain_not_allowed", host,
      message: `${host} is not an allowed return domain for this merchant`,
    };
  }
  return { ok: true, host };
}
