/**
 * AUTH SERVICE - the business logic: register, login, refresh, logout.
 * It knows nothing about HTTP (no req/res here) - routes call these functions.
 * That separation makes the logic easy to unit-test in Phase 7.
 */

import bcrypt from "bcryptjs";
import { ConflictError, NotFoundError, UnauthorizedError } from "@shopsphere/shared";
import { config } from "../config";
import { pool, withTransaction } from "../db/pool";
import { logger } from "../logger";
import {
  PG_UNIQUE_VIOLATION,
  toPublicUser,
  userRepository,
  type PublicUser,
} from "../repositories/userRepository";
import { refreshTokenRepository } from "../repositories/refreshTokenRepository";
import { hashToken, issueTokenPair, type TokenPair } from "./tokenService";

export interface AuthResult extends TokenPair {
  user: PublicUser;
}

/**
 * A pre-computed bcrypt hash of a random string. Used when someone logs in with an
 * email that DOESN'T exist: we still run bcrypt.compare against this dummy, so the
 * response takes the same ~250ms either way. Otherwise an attacker could measure
 * response times to learn which emails are registered (a "timing attack").
 */
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", config.bcryptRounds);

/** Same message for "no such email" and "wrong password" - don't reveal which. */
const INVALID_CREDENTIALS = "Invalid email or password";

export async function register(input: {
  email: string;
  password: string;
  name: string;
}): Promise<AuthResult> {
  // bcrypt generates a random SALT and stores it inside the hash string. The salt
  // means two users with the same password get DIFFERENT hashes, which defeats
  // precomputed "rainbow tables".
  const passwordHash = await bcrypt.hash(input.password, config.bcryptRounds);

  try {
    // Transaction: create the user AND their first refresh token together.
    // If storing the token fails, the user row is rolled back too.
    return await withTransaction(async (db) => {
      // SECURITY: role is NOT taken from the request ("mass assignment" protection).
      // Everyone who self-registers is a plain "user". Admins come from the seed script.
      const user = await userRepository.create(
        { email: input.email, passwordHash, name: input.name },
        db,
      );
      const tokens = await issueTokenPair(user, db);
      logger.info({ userId: user.id }, "user registered");
      return { user: toPublicUser(user), ...tokens };
    });
  } catch (err) {
    if ((err as { code?: string }).code === PG_UNIQUE_VIOLATION) {
      throw new ConflictError("An account with this email already exists", "EMAIL_TAKEN");
    }
    throw err;
  }
}

export async function login(input: { email: string; password: string }): Promise<AuthResult> {
  const user = await userRepository.findByEmail(input.email);

  // Always run bcrypt.compare (see DUMMY_HASH) so timing doesn't leak anything.
  const passwordOk = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_HASH);

  if (!user || !passwordOk) {
    logger.warn({ email: input.email }, "failed login attempt");
    throw new UnauthorizedError(INVALID_CREDENTIALS, "INVALID_CREDENTIALS");
  }

  const tokens = await issueTokenPair(user, pool);
  logger.info({ userId: user.id }, "user logged in");
  return { user: toPublicUser(user), ...tokens };
}

/**
 * REFRESH TOKEN ROTATION with REUSE DETECTION
 *
 * Every refresh token can be used exactly ONCE. Using it returns a NEW pair and
 * revokes the old refresh token. Normal clients always hold the newest one.
 *
 * If an ALREADY-REVOKED token shows up, two parties have the same token: the real
 * user and a thief. We can't tell which is which, so we revoke the WHOLE family
 * (that login session). Both must log in again - the thief can't (no password).
 */
export async function refresh(refreshToken: string): Promise<TokenPair> {
  const outcome = await withTransaction(async (db) => {
    const record = await refreshTokenRepository.findByHashForUpdate(hashToken(refreshToken), db);

    if (!record) return { kind: "invalid" as const };

    if (record.revokedAt) {
      // REUSE DETECTED. We return (not throw) so the transaction COMMITS the
      // family revocation - throwing would ROLL IT BACK.
      await refreshTokenRepository.revokeFamily(record.familyId, db);
      return { kind: "reused" as const, userId: record.userId };
    }

    if (record.expiresAt.getTime() <= Date.now()) return { kind: "expired" as const };

    const user = await userRepository.findById(record.userId, db);
    if (!user) return { kind: "invalid" as const };

    await refreshTokenRepository.revoke(record.id, db);
    // Same familyId: the new token continues this login session's chain.
    // The role is read fresh from the DB, so a role change applies on next refresh.
    const tokens = await issueTokenPair(user, db, record.familyId);
    return { kind: "ok" as const, tokens };
  });

  switch (outcome.kind) {
    case "ok":
      return outcome.tokens;
    case "reused":
      logger.warn({ userId: outcome.userId }, "refresh token reuse detected - session revoked");
      throw new UnauthorizedError("Refresh token has been revoked", "INVALID_REFRESH_TOKEN");
    case "expired":
      throw new UnauthorizedError("Refresh token has expired", "INVALID_REFRESH_TOKEN");
    case "invalid":
      throw new UnauthorizedError("Refresh token is invalid", "INVALID_REFRESH_TOKEN");
  }
}

/** Logout = revoke the refresh token. The (short-lived) access token simply expires. */
export async function logout(refreshToken: string): Promise<void> {
  await refreshTokenRepository.revokeByHash(hashToken(refreshToken));
}

export async function getProfile(userId: string): Promise<PublicUser> {
  const user = await userRepository.findById(userId);
  if (!user) throw new NotFoundError("User not found");
  return toPublicUser(user);
}
