/**
 * USER REPOSITORY - the ONLY place that writes SQL for the users table.
 *
 * "Repository pattern": business logic calls findByEmail(...) and doesn't care
 * whether the data comes from Postgres, Mongo or a test fake. Keeps SQL in one place.
 *
 * SQL INJECTION (top OWASP risk): we NEVER build SQL by gluing strings, like
 *     `SELECT * FROM users WHERE email = '${email}'`      <-- DANGEROUS
 * An email like  ' OR '1'='1  would change the query's meaning. Instead we use
 * PARAMETERIZED queries: `... WHERE email = $1` with values passed separately.
 * Postgres treats $1 strictly as DATA, never as SQL code.
 */

import type { Role } from "@shopsphere/shared";
import { pool, type Queryable } from "../db/pool";

/** A row exactly as Postgres returns it (snake_case columns). */
interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: Role;
  created_at: Date;
}

/** The user as our code uses it (camelCase). Includes the hash - INTERNAL ONLY. */
export interface User {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  role: Role;
  createdAt: Date;
}

/** The user as we send it to clients - NO password hash, ever. */
export type PublicUser = Omit<User, "passwordHash">;

export function toPublicUser({ passwordHash: _passwordHash, ...rest }: User): PublicUser {
  return rest;
}

function mapRow(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    name: row.name,
    role: row.role,
    createdAt: row.created_at,
  };
}

const COLUMNS = "id, email, password_hash, name, role, created_at";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const userRepository = {
  async findByEmail(email: string, db: Queryable = pool): Promise<User | null> {
    const { rows } = await db.query<UserRow>(`SELECT ${COLUMNS} FROM users WHERE email = $1`, [
      email,
    ]);
    return rows[0] ? mapRow(rows[0]) : null;
  },

  async findById(id: string, db: Queryable = pool): Promise<User | null> {
    // Postgres throws on a malformed UUID; treat it as "no such user" instead of a 500.
    if (!UUID_PATTERN.test(id)) return null;
    const { rows } = await db.query<UserRow>(`SELECT ${COLUMNS} FROM users WHERE id = $1`, [id]);
    return rows[0] ? mapRow(rows[0]) : null;
  },

  /**
   * Inserts a user. If the email already exists, Postgres raises error code 23505
   * (unique_violation) - the caller turns that into a 409 Conflict.
   * RETURNING gives us the inserted row back without a second query.
   */
  async create(
    input: { email: string; passwordHash: string; name: string; role?: Role },
    db: Queryable = pool,
  ): Promise<User> {
    const { rows } = await db.query<UserRow>(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, $3, $4)
       RETURNING ${COLUMNS}`,
      [input.email, input.passwordHash, input.name, input.role ?? "user"],
    );
    return mapRow(rows[0]!);
  },

  /** Used by the seed script to (re)set a demo account. */
  async upsert(
    input: { email: string; passwordHash: string; name: string; role: Role },
    db: Queryable = pool,
  ): Promise<User> {
    const { rows } = await db.query<UserRow>(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE
         SET password_hash = EXCLUDED.password_hash,
             name = EXCLUDED.name,
             role = EXCLUDED.role,
             updated_at = now()
       RETURNING ${COLUMNS}`,
      [input.email, input.passwordHash, input.name, input.role],
    );
    return mapRow(rows[0]!);
  },
};

/** Postgres error code for "duplicate key value violates unique constraint". */
export const PG_UNIQUE_VIOLATION = "23505";
