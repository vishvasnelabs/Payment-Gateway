import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Configuration resolves once, at boot, and fails naming the key that is missing.
 * A service that starts with half a configuration is a service that fails later,
 * somewhere less useful.
 */
export class ConfigError extends Error {
  constructor(public key: string) {
    super(`configuration is incomplete: ${key}`);
  }
}

const here = path.dirname(fileURLToPath(import.meta.url));

function readDotEnv(): Record<string, string> {
  const candidates = [
    path.resolve(here, "../../../.env"),   // Code/platform/.env
    path.resolve(here, "../../../../.env"),
    path.resolve(process.cwd(), ".env"),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file)) {
      const out: Record<string, string> = {};
      for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
        if (m) out[m[1]!] = m[2]!;
      }
      return out;
    }
  }
  return {};
}

const dotenv = readDotEnv();

function get(key: string): string | undefined {
  return process.env[key] ?? dotenv[key];
}

export function required(key: string): string {
  const v = get(key);
  if (!v) throw new ConfigError(key);
  return v;
}

export function optional(key: string, fallback: string): string {
  return get(key) ?? fallback;
}

/** A pooled connection string, or null when the service runs without a database. */
export function databaseUrl(): string | null {
  const explicit = get("DATABASE_URL");
  if (explicit) return explicit;
  const pass = get("PLATFORM_DB_PASS");
  if (!pass) return null;
  const user = optional("PLATFORM_DB_USER", "platform");
  const name = optional("PLATFORM_DB_NAME", "platform");
  const port = optional("PLATFORM_DB_PORT", "5544");
  return `postgresql://${user}:${pass}@localhost:${port}/${name}`;
}

export function testDatabaseUrl(): string | null {
  const base = databaseUrl();
  if (!base) return null;
  const u = new URL(base);
  u.pathname = "/platform_test";
  return u.toString();
}

export interface AppConfig {
  env: "development" | "test" | "production";
  port: number;
  logLevel: "debug" | "info" | "warn" | "error";
  databaseUrl: string | null;
  engineBaseUrl: string | null;
}

/**
 * Validate the whole configuration once, at boot, and name every missing key in
 * one message. Failing at 03:00 on the first payment is worse than failing here.
 */
export function loadConfig(): AppConfig {
  const env = (get("NODE_ENV") ?? "development") as AppConfig["env"];
  const missing: string[] = [];
  const requireFor = (key: string, why: string) => {
    if (!get(key)) missing.push(`${key} (${why})`);
  };

  if (env === "production") {
    requireFor("PLATFORM_DB_PASS", "database password");
    requireFor("ENGINE_BASE_URL", "engine endpoint");
    requireFor("ENGINE_CLIENT_CERT", "mTLS client certificate");
    requireFor("ENGINE_CLIENT_KEY", "mTLS client key");
    requireFor("ENGINE_CA", "mTLS certificate authority");
  }

  const portRaw = optional("PORT", "8081");
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    missing.push(`PORT (not a valid port: ${portRaw})`);
  }

  const logLevel = optional("LOG_LEVEL", "info");
  if (!["debug", "info", "warn", "error"].includes(logLevel)) {
    missing.push(`LOG_LEVEL (not one of debug, info, warn, error: ${logLevel})`);
  }

  if (missing.length > 0) {
    throw new ConfigError(missing.join(", "));
  }

  return {
    env,
    port,
    logLevel: logLevel as AppConfig["logLevel"],
    databaseUrl: databaseUrl(),
    engineBaseUrl: get("ENGINE_BASE_URL") ?? null,
  };
}
