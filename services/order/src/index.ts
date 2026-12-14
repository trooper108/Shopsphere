/**
 * ORDER SERVICE ENTRY POINT
 *   1. migrations   2. RabbitMQ (consume payment events)   3. outbox relay   4. HTTP
 */

import {
  EventBus,
  installProcessHandlers,
  internalBindHost,
  startOutboxRelay,
  type EventOf,
} from "@shopsphere/shared";
import { createApp } from "./app";
import { config } from "./config";
import { pool, runMigrations } from "./db";
import { logger } from "./logger";
import { handlePaymentSucceeded } from "./orderService";

installProcessHandlers(logger);

async function main(): Promise<void> {
  await runMigrations();

  const bus = new EventBus(config.rabbitmqUrl, logger);
  // This service's own queue; RabbitMQ copies every "payment.succeeded" into it.
  bus.subscribe("order.payment-events", ["payment.succeeded"], (event) =>
    handlePaymentSucceeded(event as EventOf<"payment.succeeded">),
  );
  await bus.start();

  // Publishes events saved in the outbox table (order.created, order.status_changed).
  const relay = startOutboxRelay({ pool, bus, logger });

  const server = createApp({ bus }).listen({ port: config.port, host: internalBindHost() }, () => {
    logger.info(`order service listening on http://localhost:${config.port}`);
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
  logger.fatal({ err }, "order service failed to start");
  process.exit(1);
});
