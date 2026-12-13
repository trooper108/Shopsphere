/**
 * PAYMENT DATABASE: Postgres pool, transactions and migrations (shared helpers).
 */

import path from "node:path";
import {
  createPgPool,
  runMigrations as sharedRunMigrations,
  withTransaction as sharedWithTransaction,
  type PoolClient,
} from "@shopsphere/shared";
import { config } from "./config";
import { logger } from "./logger";

export const pool = createPgPool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl,
  logger,
});

export function withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  return sharedWithTransaction(pool, work);
}

const MIGRATIONS_DIR = path.resolve(__dirname, "../migrations");

export function runMigrations(): Promise<void> {
  return sharedRunMigrations({ pool, dir: MIGRATIONS_DIR, logger, lockId: 727_005 });
}
