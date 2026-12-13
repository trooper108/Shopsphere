/**
 * LOGGER
 *
 * We use "pino", a fast STRUCTURED logger. Instead of plain text like
 *   "GET /api/products 200 12ms"
 * it writes JSON:
 *   {"level":30,"method":"GET","url":"/api/products","status":200,"durationMs":12,...}
 *
 * Why JSON? Log platforms (Render logs, Datadog, ELK) can search and filter
 * by field: "show me every request with status >= 500 in the last hour".
 *
 * In development we pipe it through "pino-pretty" so humans can read it too.
 */

import pino from "pino";
import { config } from "./config";

export const logger = pino({
  level: config.logLevel,
  base: { service: "gateway" }, // added to every log line
  // SECURITY: never write secrets into logs. If we ever log headers, these get masked.
  redact: ["req.headers.authorization", "req.headers.cookie", "*.password", "*.token"],
  transport:
    config.env === "development"
      ? { target: "pino-pretty", options: { colorize: true, translateTime: "HH:MM:ss" } }
      : undefined,
});
