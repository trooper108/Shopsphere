/**
 * PAYMENT SERVICE APP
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
import { pool } from "./db";
import { logger } from "./logger";
import { paymentRouter } from "./routes";

export function createApp(options: { bus?: EventBus } = {}): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "10kb" }));

  registerHealthChecks(app, "payment", {
    postgres: { critical: true, check: () => pool.query("SELECT 1") },
    // Events are buffered in the outbox, so RabbitMQ is not critical here.
    ...(options.bus && { rabbitmq: { critical: false, check: () => options.bus!.healthCheck() } }),
  });

  app.use(paymentRouter);
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
