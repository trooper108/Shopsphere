/**
 * CART SERVICE APP
 */

import express from "express";
import { createErrorHandler, notFoundHandler } from "@shopsphere/shared";
import { redis } from "./cartStore";
import { logger } from "./logger";
import { cartRouter } from "./routes";

export function createApp(): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "10kb" }));

  app.get("/health", async (_req, res) => {
    let redisStatus = "down";
    try {
      redisStatus = (await redis.ping()) === "PONG" ? "up" : "down";
    } catch {
      // stays "down"
    }
    // Carts LIVE in Redis, so without Redis this service can't work at all.
    res.status(redisStatus === "up" ? 200 : 503).json({
      service: "cart",
      status: redisStatus === "up" ? "ok" : "down",
      dependencies: { redis: redisStatus },
    });
  });

  app.use(cartRouter);
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
