/**
 * PAYMENT SERVICE APP
 */

import express from "express";
import { createErrorHandler, notFoundHandler } from "@shopsphere/shared";
import { pool } from "./db";
import { logger } from "./logger";
import { paymentRouter } from "./routes";

export function createApp(): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "10kb" }));

  app.get("/health", async (_req, res) => {
    try {
      await pool.query("SELECT 1");
      res.json({ service: "payment", status: "ok", dependencies: { postgres: "up" } });
    } catch {
      res
        .status(503)
        .json({ service: "payment", status: "down", dependencies: { postgres: "down" } });
    }
  });

  app.use(paymentRouter);
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
