/**
 * PRODUCT SERVICE ENTRY POINT
 * 1. Connect to MongoDB (and build indexes).  2. Start HTTP.  3. Graceful shutdown.
 */

import mongoose from "mongoose";
import { createApp } from "./app";
import { redis } from "./cache";
import { config } from "./config";
import { connectMongo } from "./db/mongo";
import { logger } from "./logger";
import { Product } from "./models/Product";

async function main(): Promise<void> {
  await connectMongo();
  // Make sure the indexes defined in the schema exist (creates missing ones).
  await Product.createIndexes();

  const server = createApp().listen(config.port, () => {
    logger.info(`product service listening on http://localhost:${config.port}`);
  });

  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    server.close(() => {
      Promise.allSettled([mongoose.disconnect(), redis.quit()]).finally(() => process.exit(0));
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
