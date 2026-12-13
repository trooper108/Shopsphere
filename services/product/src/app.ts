/**
 * PRODUCT SERVICE APP - builds the Express app (exported for tests in Phase 7).
 */

import express from "express";
import { createErrorHandler, notFoundHandler } from "@shopsphere/shared";
import { redis } from "./cache";
import { isMongoConnected } from "./db/mongo";
import { logger } from "./logger";
import { productRouter } from "./routes";

export function createApp(): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "50kb" }));

  app.get("/health", async (_req, res) => {
    const mongo = isMongoConnected() ? "up" : "down";
    let redisStatus = "down";
    try {
      redisStatus = (await redis.ping()) === "PONG" ? "up" : "down";
    } catch {
      // stays "down"
    }
    // Mongo down = we can't serve anything (503). Redis down = slower but working.
    const status = mongo === "down" ? "down" : redisStatus === "up" ? "ok" : "degraded";
    res
      .status(mongo === "up" ? 200 : 503)
      .json({ service: "product", status, dependencies: { mongo, redis: redisStatus } });
  });

  app.use(productRouter);
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
