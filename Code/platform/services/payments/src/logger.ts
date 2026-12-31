import crypto from "node:crypto";

/**
 * Structured logging.
 *
 * Three requirements, each of which exists because of a specific failure:
 *   - every line is JSON with a trace id, so one request can be followed across
 *     components without grepping timestamps;
 *   - secrets never reach a log, because a log is the easiest place to leak a
 *     credential and the hardest to clean up afterwards;
 *   - the sink is swappable, so tests assert on what would have been written.
 */

export type Level = "debug" | "info" | "warn" | "error";

const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface LogLine {
  ts: string;
  level: Level;
  msg: string;
  traceId?: string;
  [k: string]: unknown;
}

type Sink = (line: LogLine) => void;

let minLevel: Level = (process.env.LOG_LEVEL as Level) ?? "info";
let sink: Sink = (line) => process.stdout.write(JSON.stringify(line) + "\n");

export function setSink(s: Sink | null): void {
  sink = s ?? ((line) => process.stdout.write(JSON.stringify(line) + "\n"));
}

export function setLevel(l: Level): void {
  minLevel = l;
}

export function capturedLines(): LogLine[] {
  return captured;
}

let captured: LogLine[] = [];
export function useMemorySink(): LogLine[] {
  captured = [];
  sink = (line) => captured.push(line);
  return captured;
}

/* ------------------------------------------------------------- redaction --- */

const SECRET_FIELDS = /(pass(word)?|secret|token|authorization|api[-_]?key|x-api-key|cvv|pan|card[-_]?number|utr|client[-_]?secret|private[-_]?key)/i;
const PAN_LIKE = /\b(?:\d[ -]*?){13,19}\b/g;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[deep]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.replace(PAN_LIKE, (m) => (m.replace(/\D/g, "").length >= 13 ? "[redacted-number]" : m));
  }
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_FIELDS.test(k) ? "[redacted]" : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

/* ---------------------------------------------------------------- logger --- */

export interface Logger {
  debug(msg: string, fields?: Record<string, unknown>): void;
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
}

function write(level: Level, msg: string, fields: Record<string, unknown> = {}): void {
  if (ORDER[level] < ORDER[minLevel]) return;
  const line: LogLine = {
    ts: new Date().toISOString(),
    level,
    msg,
    ...(redact(fields) as Record<string, unknown>),
  };
  sink(line);
}

export function logger(bindings: Record<string, unknown> = {}): Logger {
  return {
    debug: (m, f) => write("debug", m, { ...bindings, ...f }),
    info: (m, f) => write("info", m, { ...bindings, ...f }),
    warn: (m, f) => write("warn", m, { ...bindings, ...f }),
    error: (m, f) => write("error", m, { ...bindings, ...f }),
    child: (b) => logger({ ...bindings, ...b }),
  };
}

export function newTraceId(): string {
  return "req_" + crypto.randomBytes(8).toString("base64url");
}
