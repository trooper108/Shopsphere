/**
 * PRODUCT SERVICE APP - builds the Express app without starting a server.
 *
 * `bus` is optional so tests can build the app without RabbitMQ.
 */

import express from "express";
import {
  createErrorHandler,
  notFoundHandler,
  registerHealthChecks,
  type EventBus,
} from "@shopsphere/shared";
import { redis } from "./cache";
import { isMongoConnected } from "./db/mongo";
import { logger } from "./logger";
import { productRouter } from "./routes";

export function createApp(options: { bus?: EventBus } = {}): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "50kb" }));

  registerHealthChecks(app, "product", {
    // Mongo down = we can't serve anything (503).
    mongo: {
      critical: true,
      check: async () => {
        if (!isMongoConnected()) throw new Error("MongoDB not connected");
      },
    },
    // Redis is only a CACHE: without it we're slower, but still correct.
    redis: { critical: false, check: () => redis.ping() },
    // Missed cancellation events wait in the queue until we reconnect.
    ...(options.bus && { rabbitmq: { critical: false, check: () => options.bus!.healthCheck() } }),
  });

  app.use(productRouter);
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
