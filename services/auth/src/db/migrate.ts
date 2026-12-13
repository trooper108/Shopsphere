/**
 * Runs the auth service's SQL migrations (see the shared runMigrations helper).
 * Called automatically at startup and by `npm run migrate -w @shopsphere/auth`.
 */

import path from "node:path";
import { runMigrations as sharedRunMigrations } from "@shopsphere/shared";
import { pool } from "./pool";
import { logger } from "../logger";

// src/db (dev) and dist/db (prod) are both two levels below the service root.
const MIGRATIONS_DIR = path.resolve(__dirname, "../../migrations");

export function runMigrations(): Promise<void> {
  return sharedRunMigrations({ pool, dir: MIGRATIONS_DIR, logger, lockId: 727_001 });
}
