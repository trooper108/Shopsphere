/**
 * GATEWAY ENTRY POINT - starts the HTTP server and shuts it down cleanly.
 */

import { installProcessHandlers } from "@shopsphere/shared";
import { createApp } from "./app";
import { config } from "./config";
import { logger } from "./logger";
import { redis } from "./redis";

// Crash loudly (and get restarted) on errors that escape every handler.
installProcessHandlers(logger);

const app = createApp();

const server = app.listen(config.port, () => {
  logger.info(`gateway listening on http://localhost:${config.port} (${config.env})`);
});

/**
 * GRACEFUL SHUTDOWN
 * When Docker/Render stops a container it sends SIGTERM and waits a few seconds.
 * We stop accepting NEW connections, let in-flight requests finish, close Redis,
 * then exit. Without this, users would see dropped requests on every deploy.
 */
function shutdown(signal: string): void {
  logger.info(`${signal} received, shutting down`);
  server.close(() => {
    redis.quit().finally(() => process.exit(0));
  });
  // Safety net: force exit if something hangs.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT")); // Ctrl+C
