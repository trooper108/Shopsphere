/**
 * ORDER SERVICE ENTRY POINT
 */

import { createApp } from "./app";
import { config } from "./config";
import { pool, runMigrations } from "./db";
import { logger } from "./logger";

async function main(): Promise<void> {
  await runMigrations();

  const server = createApp().listen(config.port, () => {
    logger.info(`order service listening on http://localhost:${config.port}`);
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
  logger.fatal({ err }, "order service failed to start");
  process.exit(1);
});
