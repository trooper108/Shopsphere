/**
 * GATEWAY CONFIGURATION
 *
 * All settings are read from env vars ONCE, here, at startup, and exported as a
 * typed, read-only object. The rest of the code imports `config` instead of
 * touching `process.env` directly. Benefits:
 *   - one place to see every setting the gateway uses,
 *   - typos are caught by TypeScript (config.prot -> compile error),
 *   - missing required values crash at startup, not in the middle of a request.
 */

import { loadEnv, numberEnv, optionalEnv, requireEnv } from "@shopsphere/shared";

// Load the root .env file (local dev only; in production the platform sets env vars).
loadEnv();

/** Turns "a, b ,c" into ["a", "b", "c"]. */
function csv(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export const config = {
  env: optionalEnv("NODE_ENV", "development"),
  port: numberEnv("GATEWAY_PORT", 4000),
  logLevel: optionalEnv("LOG_LEVEL", "info"),

  /**
   * How many reverse proxies sit in front of us (Render/Railway load balancer = 1).
   * Express then reads the real client IP from the X-Forwarded-For header.
   * SECURITY: keep it 0 locally. If you "trust" proxies that don't exist, a client
   * could fake X-Forwarded-For and pretend to be a different IP - bypassing rate limits.
   */
  trustProxy: numberEnv("TRUST_PROXY", 0),

  /** Which browser origins may call our API (comma-separated). */
  corsOrigins: csv(optionalEnv("CORS_ORIGIN", "http://localhost:5173")),

  /** Secret used to VERIFY access tokens. Must match the auth service's secret. */
  jwtAccessSecret: requireEnv("JWT_ACCESS_SECRET"),

  redisUrl: requireEnv("REDIS_URL"),

  rateLimit: {
    windowSeconds: numberEnv("RATE_LIMIT_WINDOW_SECONDS", 60),
    /** General API: requests per window per client. */
    max: numberEnv("RATE_LIMIT_MAX", 100),
    /** Login/register: much stricter, to slow down password-guessing attacks. */
    authMax: numberEnv("AUTH_RATE_LIMIT_MAX", 10),
  },

  /** Where each downstream microservice lives. In Docker these become http://auth:4001 etc. */
  services: {
    auth: optionalEnv("AUTH_SERVICE_URL", "http://localhost:4001"),
    product: optionalEnv("PRODUCT_SERVICE_URL", "http://localhost:4002"),
    cart: optionalEnv("CART_SERVICE_URL", "http://localhost:4003"),
    order: optionalEnv("ORDER_SERVICE_URL", "http://localhost:4004"),
    payment: optionalEnv("PAYMENT_SERVICE_URL", "http://localhost:4005"),
    notification: optionalEnv("NOTIFICATION_SERVICE_URL", "http://localhost:4006"),
  },

  /** How long (ms) to wait for a downstream service before giving up with 504. */
  proxyTimeoutMs: numberEnv("PROXY_TIMEOUT_MS", 10_000),
} as const;

export type Config = typeof config;
