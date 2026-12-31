/**
 * Configuration for the Nelabs BFF.
 *
 * The BFF is the only place an engine or platform credential exists. Anything
 * that must not reach a browser is read here and nowhere else, and startup
 * fails loudly rather than degrading into an unauthenticated service.
 */

export interface Config {
  port: number;
  env: "development" | "test" | "production";
  /** Where the Nelabs platform API lives. Never exposed to the browser. */
  platformUrl: string;
  /** Platform credential. Server-side only. */
  platformKey: string;
  /** Secret used to sign session identifiers. */
  sessionSecret: string;
  /** Origin the interface is served from, for CORS and CSP. */
  consoleOrigin: string;
  /** How long a request may take before we call it an unknown outcome. */
  upstreamTimeoutMs: number;
  /** Built interface to serve. Empty disables static serving (tests, API-only). */
  webRoot: string;
  /** Theme JSON the interface reads to brand itself. */
  themeFile: string;
  /** Feature flags the interface reads to decide which modules exist. */
  featureFile: string;
  /** Tenant the sign-in page is labelled with. */
  defaultTenant: string;
  /**
   * Development-only session issuing. Requires DEV_SESSION=1 explicitly: the route
   * trusts its caller, so it must not be reachable just because NODE_ENV is unset.
   */
  allowDevSession: boolean;
}

const REQUIRED = ["PLATFORM_API_URL", "PLATFORM_API_KEY", "SESSION_SECRET"] as const;

export class ConfigError extends Error {
  constructor(public readonly missing: string[]) {
    super(`missing required environment: ${missing.join(", ")}`);
    this.name = "ConfigError";
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const missing = REQUIRED.filter((k) => !env[k] || env[k]!.trim() === "");
  if (missing.length > 0) throw new ConfigError(missing as unknown as string[]);

  const secret = env.SESSION_SECRET!;
  if (secret.length < 32) {
    // A short secret is a silent weakness rather than an obvious one, so it is
    // refused at startup instead of warned about.
    throw new ConfigError(["SESSION_SECRET (must be at least 32 characters)"]);
  }

  const port = Number(env.PORT ?? 8788);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError([`PORT (not a valid port: ${env.PORT})`]);
  }

  const mode = (env.NODE_ENV ?? "development") as Config["env"];
  if (!["development", "test", "production"].includes(mode)) {
    throw new ConfigError([`NODE_ENV (unknown: ${mode})`]);
  }

  return {
    port,
    env: mode,
    platformUrl: env.PLATFORM_API_URL!.replace(/\/$/, ""),
    platformKey: env.PLATFORM_API_KEY!,
    sessionSecret: secret,
    consoleOrigin: env.CONSOLE_ORIGIN ?? "http://localhost:9110",
    upstreamTimeoutMs: Number(env.UPSTREAM_TIMEOUT_MS ?? 8000),
    webRoot: env.WEB_ROOT ?? "",
    themeFile: env.THEME_FILE ?? "",
    featureFile: env.FEATURE_FILE ?? "",
    defaultTenant: env.DEFAULT_TENANT ?? "tnt_a",
    allowDevSession: env.DEV_SESSION === "1",
  };
}
