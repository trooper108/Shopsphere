/**
 * PAYMENT SERVICE ENTRY POINT
 *   1. migrations   2. RabbitMQ (publish only)   3. outbox relay   4. HTTP
 */

import {
  EventBus,
  installProcessHandlers,
  internalBindHost,
  startOutboxRelay,
} from "@shopsphere/shared";
import { createApp } from "./app";
import { config } from "./config";
import { pool, runMigrations } from "./db";
import { logger } from "./logger";

installProcessHandlers(logger);

async function main(): Promise<void> {
  await runMigrations();

  const bus = new EventBus(config.rabbitmqUrl, logger);
  await bus.start();
  const relay = startOutboxRelay({ pool, bus, logger });

  const server = createApp({ bus }).listen({ port: config.port, host: internalBindHost() }, () => {
    logger.info(`payment service listening on http://localhost:${config.port}`);
  });

  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    relay.stop();
    server.close(() => {
      Promise.allSettled([bus.close(), pool.end()]).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err: unknown) => {
  logger.fatal({ err }, "payment service failed to start");
  process.exit(1);
});
