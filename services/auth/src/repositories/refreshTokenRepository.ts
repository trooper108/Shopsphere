/**
 * REFRESH TOKEN REPOSITORY - SQL for the refresh_tokens table.
 * We only ever store and look up the SHA-256 HASH of a token (see tokenService).
 */

import { pool, type Queryable } from "../db/pool";

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

interface RefreshTokenRow {
  id: string;
  user_id: string;
  family_id: string;
  expires_at: Date;
  revoked_at: Date | null;
}

function mapRow(row: RefreshTokenRow): RefreshTokenRecord {
  return {
    id: row.id,
    userId: row.user_id,
    familyId: row.family_id,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
  };
}

export const refreshTokenRepository = {
  async insert(
    input: { userId: string; tokenHash: string; familyId: string; expiresAt: Date },
    db: Queryable = pool,
  ): Promise<void> {
    await db.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [input.userId, input.tokenHash, input.familyId, input.expiresAt],
    );
  },

  /**
   * Finds a token by its hash AND LOCKS THE ROW ("FOR UPDATE") until the
   * transaction ends. If the same refresh token is sent twice at the same moment,
   * the second request waits here, then sees it's already revoked. Without the
   * lock, both requests could rotate it and create two valid token chains.
   */
  async findByHashForUpdate(tokenHash: string, db: Queryable): Promise<RefreshTokenRecord | null> {
    const { rows } = await db.query<RefreshTokenRow>(
      `SELECT id, user_id, family_id, expires_at, revoked_at
       FROM refresh_tokens WHERE token_hash = $1
       FOR UPDATE`,
      [tokenHash],
    );
    return rows[0] ? mapRow(rows[0]) : null;
  },

  async revoke(id: string, db: Queryable = pool): Promise<void> {
    await db.query(
      `UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`,
      [id],
    );
  },

  /** Kills every token from one login session (used when theft is detected). */
  async revokeFamily(familyId: string, db: Queryable = pool): Promise<void> {
    await db.query(
      `UPDATE refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL`,
      [familyId],
    );
  },

  /** Logout by hash: revokes the token if it exists (no error if it doesn't). */
  async revokeByHash(tokenHash: string, db: Queryable = pool): Promise<void> {
    await db.query(
      `UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`,
      [tokenHash],
    );
  },
};
