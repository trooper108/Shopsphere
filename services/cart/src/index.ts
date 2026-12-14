/**
 * CART SERVICE ENTRY POINT
 */

import { installProcessHandlers, internalBindHost } from "@shopsphere/shared";
import { createApp } from "./app";
import { redis } from "./cartStore";
import { config } from "./config";
import { logger } from "./logger";

installProcessHandlers(logger);

const server = createApp().listen({ port: config.port, host: internalBindHost() }, () => {
  logger.info(`cart service listening on http://localhost:${config.port}`);
});

function shutdown(signal: string): void {
  logger.info(`${signal} received, shutting down`);
  server.close(() => {
    redis.quit().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
