/**
 * AUTH SERVICE ENTRY POINT
 * 1. Run pending database migrations.  2. Start HTTP server.  3. Shut down gracefully.
 */

import { installProcessHandlers, internalBindHost } from "@shopsphere/shared";
import { createApp } from "./app";
import { config } from "./config";
import { runMigrations } from "./db/migrate";
import { pool } from "./db/pool";
import { logger } from "./logger";

installProcessHandlers(logger);

async function main(): Promise<void> {
  await runMigrations();

  const server = createApp().listen({ port: config.port, host: internalBindHost() }, () => {
    logger.info(`auth service listening on http://localhost:${config.port}`);
  });

  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    server.close(() => {
      pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err: unknown) => {
  // e.g. database unreachable at startup -> crash loudly; Docker/Render will restart us.
  logger.fatal({ err }, "auth service failed to start");
  process.exit(1);
});
