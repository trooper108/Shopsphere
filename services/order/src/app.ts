/**
 * ORDER SERVICE APP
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
import { orderRouter } from "./routes";

export function createApp(options: { bus?: EventBus } = {}): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "10kb" }));

  registerHealthChecks(app, "order", {
    postgres: { critical: true, check: () => pool.query("SELECT 1") },
    // NOT critical: while RabbitMQ is down, events wait in the outbox and
    // checkout keeps working. We report "degraded" instead of "down".
    ...(options.bus && { rabbitmq: { critical: false, check: () => options.bus!.healthCheck() } }),
  });

  app.use(orderRouter);
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
