/** CLI entry: `npm run migrate -w @shopsphere/auth` runs migrations without starting the server. */

import { runMigrations } from "./migrate";
import { pool } from "./pool";
import { logger } from "../logger";

runMigrations()
  .then(() => logger.info("migrations complete"))
  .catch((err: unknown) => {
    logger.error({ err }, "migrations failed");
    process.exitCode = 1;
  })
  .finally(() => pool.end());
