/**
 * NOTIFICATION SERVICE APP
 *   GET /   (public URL /api/notifications) -> the logged-in user's notifications
 */

import express from "express";
import { createErrorHandler, notFoundHandler, requireUser } from "@shopsphere/shared";
import { logger } from "./logger";
import { listNotifications, redis } from "./store";

export function createApp(): express.Express {
  const app = express();
  app.disable("x-powered-by");

  app.get("/health", async (_req, res) => {
    let redisStatus = "down";
    try {
      redisStatus = (await redis.ping()) === "PONG" ? "up" : "down";
    } catch {
      // stays "down"
    }
    res.status(redisStatus === "up" ? 200 : 503).json({
      service: "notification",
      status: redisStatus === "up" ? "ok" : "down",
      dependencies: { redis: redisStatus },
    });
  });

  app.get("/", async (req, res) => {
    const user = requireUser(req);
    res.json({ items: await listNotifications(user.id) });
  });

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
