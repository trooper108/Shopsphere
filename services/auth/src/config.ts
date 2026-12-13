/**
 * AUTH SERVICE CONFIGURATION - read once from env vars, typed, fail-fast.
 */

import { loadEnv, numberEnv, optionalEnv, requireEnv } from "@shopsphere/shared";

loadEnv();

const env = optionalEnv("NODE_ENV", "development");
const jwtAccessSecret = requireEnv("JWT_ACCESS_SECRET");

// SECURITY: refuse to start in production with a weak or placeholder secret.
// An HS256 secret that can be guessed = anyone can forge admin tokens.
if (
  env === "production" &&
  (jwtAccessSecret.length < 32 || jwtAccessSecret.includes("change_me"))
) {
  throw new Error("JWT_ACCESS_SECRET is too weak for production (min 32 random chars)");
}

export const config = {
  env,
  port: numberEnv("AUTH_PORT", 4001),
  databaseUrl: requireEnv("AUTH_DATABASE_URL"),
  /** Cloud Postgres (Neon) requires TLS; local Docker Postgres doesn't have it. */
  databaseSsl: optionalEnv("DATABASE_SSL", "false") === "true",

  jwt: {
    accessSecret: jwtAccessSecret,
    /** Short-lived on purpose: if stolen, an access token is useless after ~15 minutes. */
    accessExpiresIn: optionalEnv("JWT_ACCESS_EXPIRES_IN", "15m"),
  },

  /** Refresh tokens live much longer, but are stored server-side so we can revoke them. */
  refreshTokenTtlDays: numberEnv("REFRESH_TOKEN_TTL_DAYS", 7),

  /**
   * bcrypt "cost factor": the hash is computed 2^cost times. 12 => ~250ms per hash.
   * Slow is the POINT: an attacker who steals the DB must spend that time on EVERY guess.
   */
  bcryptRounds: numberEnv("BCRYPT_ROUNDS", 12),
} as const;
