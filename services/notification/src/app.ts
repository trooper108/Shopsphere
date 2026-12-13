/**
 * NOTIFICATION SERVICE APP
 *   GET /   (public URL /api/notifications) -> the logged-in user's notifications
 *
 * `bus` is optional so tests can build the app without RabbitMQ.
 */

import express from "express";
import {
  createErrorHandler,
  notFoundHandler,
  registerHealthChecks,
  requireUser,
  type EventBus,
} from "@shopsphere/shared";
import { logger } from "./logger";
import { listNotifications, redis } from "./store";

export function createApp(options: { bus?: EventBus } = {}): express.Express {
  const app = express();
  app.disable("x-powered-by");

  registerHealthChecks(app, "notification", {
    // The inbox lives in Redis.
    redis: { critical: true, check: () => redis.ping() },
    // Without RabbitMQ no NEW notifications arrive, but reading the inbox works.
    ...(options.bus && { rabbitmq: { critical: false, check: () => options.bus!.healthCheck() } }),
  });

  app.get("/", async (req, res) => {
    const user = requireUser(req);
    res.json({ items: await listNotifications(user.id) });
  });

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
