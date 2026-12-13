/**
 * SHARED POSTGRES HELPERS (used by the auth and order services).
 *
 *   createPgPool    - a connection POOL: keeps a few connections open and lends them
 *                     out, because opening a new connection per query is slow.
 *   withTransaction - runs several queries as ONE all-or-nothing unit (ACID).
 *   runMigrations   - applies versioned .sql files in order, exactly once each.
 */

import fs from "node:fs";
import path from "node:path";
import { Pool, type PoolClient } from "pg";
import type { Logger } from "pino";

export type { Pool, PoolClient };

/** Anything that can run a query: the pool itself, or a client inside a transaction. */
export type Queryable = Pick<PoolClient, "query">;

export function createPgPool(options: {
  connectionString: string;
  /** Cloud Postgres (Neon) requires TLS; local Docker Postgres doesn't have it. */
  ssl: boolean;
  logger: Logger;
}): Pool {
  const pool = new Pool({
    connectionString: options.connectionString,
    ssl: options.ssl ? { rejectUnauthorized: true } : undefined,
    max: 10, // free-tier databases allow few connections
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000, // fail fast if the DB is unreachable
  });
  // An idle client erroring (e.g. DB restarted) must not crash the process.
  pool.on("error", (err) => options.logger.error({ err: err.message }, "Postgres pool error"));
  return pool;
}

/**
 * Runs `work` inside a TRANSACTION on ONE borrowed connection
 * (BEGIN/COMMIT must happen on the same connection).
 * Any error -> ROLLBACK: every query inside is undone, as if nothing happened.
 */
export async function withTransaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release(); // ALWAYS give the connection back, or the pool runs dry
  }
}

/**
 * A tiny migration runner:
 *  1. a `schema_migrations` table remembers which .sql files already ran,
 *  2. files in `dir` run in name order (001_, 002_, ...), each in a transaction,
 *  3. a Postgres ADVISORY LOCK makes sure only one instance migrates at a time.
 */
export async function runMigrations(options: {
  pool: Pool;
  dir: string;
  logger: Logger;
  /** Any fixed number, unique per service. */
  lockId: number;
}): Promise<void> {
  const { pool, dir, logger, lockId } = options;
  const lockClient = await pool.connect();
  try {
    await lockClient.query("SELECT pg_advisory_lock($1)", [lockId]);
    await lockClient.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);

    const { rows } = await lockClient.query<{ name: string }>("SELECT name FROM schema_migrations");
    const applied = new Set(rows.map((row) => row.name));
    const files = fs
      .readdirSync(dir)
      .filter((file) => file.endsWith(".sql"))
      .sort();

    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(dir, file), "utf8");
      await withTransaction(pool, async (client) => {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      });
      logger.info({ migration: file }, "migration applied");
    }
  } finally {
    await lockClient.query("SELECT pg_advisory_unlock($1)", [lockId]);
    lockClient.release();
  }
}
