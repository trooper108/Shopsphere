/**
 * TOKEN SERVICE - creates access and refresh tokens.
 *
 * WHY TWO TOKENS?
 *   ACCESS token  = JWT, short-lived (15 min), sent with EVERY request.
 *                   Stateless: the gateway verifies it with just the secret, no DB lookup.
 *                   Downside: it can't be revoked, so we keep its life short.
 *   REFRESH token = long-lived (7 days), sent ONLY to /refresh to get a new access token.
 *                   Stateful: stored (hashed) in Postgres, so we CAN revoke it.
 *
 * Result: fast requests (no DB hit per request) AND the ability to log users out.
 */

import { createHash, randomBytes, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import type { AccessTokenPayload } from "@shopsphere/shared";
import { config } from "../config";
import type { Queryable } from "../db/pool";
import { refreshTokenRepository } from "../repositories/refreshTokenRepository";

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  /** Seconds until the access token expires - lets the frontend refresh in time. */
  expiresIn: number;
}

/** Signs a short-lived JWT access token using the SHARED payload contract. */
export function signAccessToken(user: { id: string; role: AccessTokenPayload["role"] }): string {
  const payload: AccessTokenPayload = { sub: user.id, role: user.role, type: "access" };
  return jwt.sign(payload, config.jwt.accessSecret, {
    algorithm: "HS256",
    expiresIn: config.jwt.accessExpiresIn as jwt.SignOptions["expiresIn"],
  });
}

/**
 * The refresh token is an OPAQUE random string, not a JWT. It doesn't need to
 * carry data - the server looks it up in the DB anyway. 32 random bytes = 256 bits
 * of entropy: impossible to guess.
 */
function generateRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * SHA-256 hash for storage. Why SHA-256 here but bcrypt for passwords?
 * Passwords are LOW-entropy (humans pick them), so we need a SLOW hash to resist
 * guessing. A 256-bit random token can't be guessed anyway, so a FAST hash is enough.
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Decodes the access token's own expiry so we report it accurately. */
function secondsUntilExpiry(accessToken: string): number {
  const decoded = jwt.decode(accessToken) as { exp?: number } | null;
  return decoded?.exp ? decoded.exp - Math.floor(Date.now() / 1000) : 0;
}

/**
 * Creates a new access token + refresh token and stores the refresh token's hash.
 * `familyId` is new on login, and carried over on refresh (rotation).
 */
export async function issueTokenPair(
  user: { id: string; role: AccessTokenPayload["role"] },
  db: Queryable,
  familyId: string = randomUUID(),
): Promise<TokenPair> {
  const accessToken = signAccessToken(user);
  const refreshToken = generateRefreshToken();

  await refreshTokenRepository.insert(
    {
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      familyId,
      expiresAt: new Date(Date.now() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000),
    },
    db,
  );

  return { accessToken, refreshToken, expiresIn: secondsUntilExpiry(accessToken) };
}
