/**
 * NOTIFICATION SERVICE ENTRY POINT
 */

import { EventBus, installProcessHandlers, internalBindHost } from "@shopsphere/shared";
import { createApp } from "./app";
import { config } from "./config";
import { handleEvent } from "./handlers";
import { logger } from "./logger";
import { redis } from "./store";

installProcessHandlers(logger);

async function main(): Promise<void> {
  const bus = new EventBus(config.rabbitmqUrl, logger);
  // Topic wildcards: "order.*" matches order.created AND order.status_changed.
  bus.subscribe("notification.events", ["order.*", "payment.*"], handleEvent);
  await bus.start();

  const server = createApp({ bus }).listen({ port: config.port, host: internalBindHost() }, () => {
    logger.info(`notification service listening on http://localhost:${config.port}`);
  });

  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    server.close(() => {
      Promise.allSettled([bus.close(), redis.quit()]).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err: unknown) => {
  logger.fatal({ err }, "notification service failed to start");
  process.exit(1);
});
