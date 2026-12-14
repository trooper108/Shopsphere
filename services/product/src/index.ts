/**
 * PRODUCT SERVICE ENTRY POINT
 *   1. MongoDB (+ indexes)   2. RabbitMQ consumer   3. HTTP   4. graceful shutdown
 */

import mongoose from "mongoose";
import {
  EventBus,
  installProcessHandlers,
  internalBindHost,
  type EventOf,
} from "@shopsphere/shared";
import { createApp } from "./app";
import { redis } from "./cache";
import { config } from "./config";
import { connectMongo } from "./db/mongo";
import { ProcessedEvent, handleOrderStatusChanged } from "./events";
import { logger } from "./logger";
import { Product } from "./models/Product";

installProcessHandlers(logger);

async function main(): Promise<void> {
  await connectMongo();
  // Make sure the indexes defined in the schemas exist (creates missing ones).
  await Product.createIndexes();
  await ProcessedEvent.createIndexes();

  const bus = new EventBus(config.rabbitmqUrl, logger);
  bus.subscribe("product.order-events", ["order.status_changed"], (event) =>
    handleOrderStatusChanged(event as EventOf<"order.status_changed">),
  );
  await bus.start();

  const server = createApp({ bus }).listen({ port: config.port, host: internalBindHost() }, () => {
    logger.info(`product service listening on http://localhost:${config.port}`);
  });

  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    server.close(() => {
      Promise.allSettled([bus.close(), mongoose.disconnect(), redis.quit()]).finally(() =>
        process.exit(0),
      );
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err: unknown) => {
  logger.fatal({ err }, "product service failed to start");
  process.exit(1);
});
