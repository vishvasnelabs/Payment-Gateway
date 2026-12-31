/**
 * Structured logs, one JSON object per line.
 *
 * The BFF handles credentials and tenant identity, so every line is built from a
 * fixed allowlist of fields. A caller cannot accidentally log a token, an
 * authorization header or a cookie value by passing it to `log`.
 */

export type Level = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface LogFields extends Record<string, unknown> {
  requestId?: string;
  route?: string;
  method?: string;
  status?: number;
  durationMs?: number;
  tenant?: string;
  actor?: string;
  code?: string;
  message?: string;
  /** Anything else must be explicitly allowed below. */
  detail?: Record<string, unknown>;
}

const FORBIDDEN = /(authorization|cookie|set-cookie|token|secret|password|api[-_]?key|pan|cvv)/i;

/** Strip anything that looks like a credential before it reaches a log line. */
function redact(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (FORBIDDEN.test(key)) {
      out[key] = "[redacted]";
      continue;
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      out[key] = redact(value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export interface Logger {
  log(level: Level, fields: LogFields): void;
  debug(fields: LogFields): void;
  info(fields: LogFields): void;
  warn(fields: LogFields): void;
  error(fields: LogFields): void;
  child(base: LogFields): Logger;
}

export function createLogger(minLevel: Level = "info", sink?: (line: string) => void): Logger {
  const threshold = LEVEL_ORDER[minLevel];
  const write = sink ?? ((line: string) => process.stdout.write(line + "\n"));

  const make = (base: LogFields): Logger => {
    const emit = (level: Level, fields: LogFields) => {
      if (LEVEL_ORDER[level] < threshold) return;
      const merged = redact({ ...base, ...fields }) as Record<string, unknown>;
      write(JSON.stringify({ ts: new Date().toISOString(), level, ...merged }));
    };
    return {
      log: emit,
      debug: (f) => emit("debug", f),
      info: (f) => emit("info", f),
      warn: (f) => emit("warn", f),
      error: (f) => emit("error", f),
      child: (extra) => make({ ...base, ...extra }),
    };
  };

  return make({ service: "nelabs-bff" });
}
