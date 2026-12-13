/**
 * CART SERVICE APP
 */

import express from "express";
import { createErrorHandler, notFoundHandler, registerHealthChecks } from "@shopsphere/shared";
import { redis } from "./cartStore";
import { logger } from "./logger";
import { cartRouter } from "./routes";

export function createApp(): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "10kb" }));

  // Carts LIVE in Redis, so without Redis this service can't work at all.
  registerHealthChecks(app, "cart", {
    redis: { critical: true, check: () => redis.ping() },
  });

  app.use(cartRouter);
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
