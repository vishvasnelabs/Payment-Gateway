/**
 * Registration and delivery guards for merchant webhook URLs.
 * Webhooks are server-side POSTs, so accepting loopback, private-network, link-local
 * or cloud-metadata addresses would turn endpoint registration into an SSRF path.
 */

export function isPrivateIpv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p))) return false;
  const n = parts.map(Number);
  if (n.some((x) => x > 255)) return true;
  const [a, b] = n as [number, number, number, number];
  return a === 0 || a === 10 || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0)
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19))
    || a >= 224;
}

export function isPrivateIpv6(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").split("%")[0]!.toLowerCase();
  if (!h.includes(":")) return false;
  if (h === "::" || h === "::1") return true;
  if (h.startsWith("fc") || h.startsWith("fd")) return true; // unique local fc00::/7
  if (/^fe[89ab]/.test(h)) return true; // link-local fe80::/10
  if (h.startsWith("::ffff:")) {
    const v4 = h.slice(7);
    if (v4.includes(".")) return isPrivateIpv4(v4);
  }
  return false;
}

export function validateWebhookEndpointUrl(raw: unknown): { ok: true; url: string } | { ok: false; message: string } {
  if (typeof raw !== "string") return { ok: false, message: "Endpoint URL is required." };
  const value = raw.trim();
  if (!value || value.length > 2048) return { ok: false, message: "Endpoint URL must be at most 2048 characters." };
  let parsed: URL;
  try { parsed = new URL(value); } catch { return { ok: false, message: "Enter a valid HTTPS URL." }; }
  if (parsed.protocol !== "https:") return { ok: false, message: "Endpoint URL must start with https://" };
  if (parsed.username || parsed.password) return { ok: false, message: "Endpoint URL must not include credentials." };
  if (parsed.hash) return { ok: false, message: "Endpoint URL must not include a fragment." };
  const host = parsed.hostname.replace(/\.$/, "").toLowerCase();
  if (!host) return { ok: false, message: "Endpoint URL needs a hostname." };
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")
    || host === "metadata.google.internal") {
    return { ok: false, message: "Endpoint URL must be a public HTTPS hostname, not localhost or an internal host." };
  }
  if (isPrivateIpv4(host) || isPrivateIpv6(host)) {
    return { ok: false, message: "Endpoint URL must not point to a loopback, private or link-local IP address." };
  }
  if (!host.includes(".") && !host.includes(":")) {
    return { ok: false, message: "Endpoint URL must use a public hostname." };
  }
  return { ok: true, url: parsed.toString() };
}
