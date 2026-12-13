/**
 * A TINY MIGRATION RUNNER (tools like Knex, Prisma or node-pg-migrate do this too).
 *
 * 1. Keep a table `schema_migrations` listing which .sql files already ran.
 * 2. Read every file in /migrations, sorted by name (001_, 002_, ...).
 * 3. Run each file that hasn't run yet - inside a transaction, so a broken
 *    migration leaves the database exactly as it was.
 *
 * Runs automatically when the service starts, so a fresh database (local or Neon)
 * gets its tables without any manual step.
 */

import fs from "node:fs";
import path from "node:path";
import { pool, withTransaction } from "./pool";
import { logger } from "../logger";

// This file lives in src/db (dev) or dist/db (prod) - both are two levels below
// the service root, so this path works in both cases.
const MIGRATIONS_DIR = path.resolve(__dirname, "../../migrations");

// Any fixed number. Used to make sure only ONE instance migrates at a time.
const MIGRATION_LOCK_ID = 727_001;

export async function runMigrations(): Promise<void> {
  const lockClient = await pool.connect();
  try {
    // ADVISORY LOCK: if 2 copies of the service start at the same moment, the
    // second one waits here until the first has finished migrating.
    await lockClient.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);

    await lockClient.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);

    const { rows } = await lockClient.query<{ name: string }>("SELECT name FROM schema_migrations");
    const applied = new Set(rows.map((row) => row.name));

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((file) => file.endsWith(".sql"))
      .sort();

    for (const file of files) {
      if (applied.has(file)) continue;

      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
      await withTransaction(async (client) => {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      });
      logger.info({ migration: file }, "migration applied");
    }
  } finally {
    await lockClient.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_ID]);
    lockClient.release();
  }
}
