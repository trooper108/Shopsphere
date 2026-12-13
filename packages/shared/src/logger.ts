/**
 * SHARED LOGGER FACTORY
 *
 * Every service needs the same kind of logger, so it lives here and each
 * service calls createLogger("auth"), createLogger("gateway"), ...
 *
 * We use "pino", a fast STRUCTURED logger: it writes JSON lines like
 *   {"level":30,"service":"auth","msg":"user registered","userId":"..."}
 * Log platforms can then filter by field ("all errors from the auth service").
 * In development we pretty-print it so it's readable for humans.
 */

import pino, { type Logger } from "pino";

export type { Logger };

export function createLogger(service: string): Logger {
  const isDev = (process.env.NODE_ENV ?? "development") === "development";

  return pino({
    level: process.env.LOG_LEVEL ?? "info",
    base: { service }, // added to every log line
    // SECURITY: never write secrets into logs. These paths get masked as "[Redacted]".
    redact: [
      "req.headers.authorization",
      "req.headers.cookie",
      "*.password",
      "*.passwordHash",
      "*.token",
      "*.refreshToken",
      "*.accessToken",
    ],
    transport: isDev
      ? { target: "pino-pretty", options: { colorize: true, translateTime: "HH:MM:ss" } }
      : undefined,
  });
}
