/**
 * @module api/logger
 * @requirement Eng, M1
 * @why  Structured JSON logging with strict secret redaction so Authorization headers,
 *       tokens, passwords, and API keys are never written to logs.
 * @failure-mode Redacts recursively on sensitive key names before serialization.
 */

const REDACTED_KEYS = new Set([
  "authorization",
  "password",
  "passwordhash",
  "password_hash",
  "token",
  "tokenhash",
  "token_hash",
  "cookie",
  "set-cookie",
  "api_key",
  "apikey",
  "secret",
]);

function redact(value: unknown, depth: number = 0): unknown {
  if (depth > 4) return "[max-depth]";
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redact(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      out[key] = "[REDACTED]";
    } else {
      out[key] = redact(val, depth + 1);
    }
  }
  return out;
}

export interface Logger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

function write(level: string, msg: string, meta?: Record<string, unknown>): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    msg,
    ...(meta ? (redact(meta) as Record<string, unknown>) : {}),
  });
  if (level === "error") {
    console.error(line);
  } else {
    console.log(line);
  }
}

export const logger: Logger = {
  info: (msg, meta) => write("info", msg, meta),
  warn: (msg, meta) => write("warn", msg, meta),
  error: (msg, meta) => write("error", msg, meta),
};
