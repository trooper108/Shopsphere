/**
 * POSTGRES CONNECTION POOL
 *
 * Opening a database connection is slow (TCP + TLS + authentication). A POOL keeps
 * a few connections open and lends them out: a query borrows one, runs, returns it.
 * `pool.query()` does borrow + run + return for us automatically.
 *
 * For TRANSACTIONS we must use ONE connection for several queries in a row
 * (BEGIN ... COMMIT must run on the same connection), so we borrow a client
 * explicitly - see `withTransaction` below.
 */

import { Pool, type PoolClient } from "pg";
import { config } from "../config";
import { logger } from "../logger";

export const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: true } : undefined,
  max: 10, // at most 10 open connections (free-tier databases have low limits)
  idleTimeoutMillis: 30_000, // close connections unused for 30 s
  connectionTimeoutMillis: 5_000, // fail fast if the DB is unreachable
});

// An idle client erroring (e.g. DB restarted) must not crash the process.
pool.on("error", (err) => logger.error({ err: err.message }, "Postgres pool error"));

/** Anything that can run a query: the pool itself, or a client inside a transaction. */
export type Queryable = Pick<PoolClient, "query">;

/**
 * Runs `work` inside a database TRANSACTION.
 *
 * A transaction is "all or nothing" (the A in ACID = Atomicity): if any query
 * inside fails, ROLLBACK undoes ALL of them, as if nothing happened.
 */
export async function withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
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
