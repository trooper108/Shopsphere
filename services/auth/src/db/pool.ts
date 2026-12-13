/**
 * AUTH DATABASE CONNECTION - a Postgres pool from the shared helpers.
 * (See packages/shared/src/postgres.ts for how pools and transactions work.)
 */

import {
  createPgPool,
  withTransaction as sharedWithTransaction,
  type PoolClient,
} from "@shopsphere/shared";
import { config } from "../config";
import { logger } from "../logger";

export type { Queryable } from "@shopsphere/shared";

export const pool = createPgPool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl,
  logger,
});

/** Runs `work` in a transaction on the auth database. */
export function withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  return sharedWithTransaction(pool, work);
}
