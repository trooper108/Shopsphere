/**
 * AUTH SERVICE APP - builds the Express app (exported for tests in Phase 7).
 */

import express from "express";
import { createErrorHandler, notFoundHandler } from "@shopsphere/shared";
import { pool } from "./db/pool";
import { logger } from "./logger";
import { authRouter } from "./routes";

export function createApp(): express.Express {
  const app = express();
  app.disable("x-powered-by");

  // Parse JSON bodies. The limit stops someone from sending a 500 MB body to
  // exhaust our memory - auth requests are tiny.
  app.use(express.json({ limit: "10kb" }));

  app.get("/health", async (_req, res) => {
    try {
      await pool.query("SELECT 1"); // can we actually reach Postgres?
      res.json({ service: "auth", status: "ok", dependencies: { postgres: "up" } });
    } catch {
      // 503 tells load balancers "don't send traffic here right now".
      res.status(503).json({ service: "auth", status: "down", dependencies: { postgres: "down" } });
    }
  });

  app.use(authRouter);

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger)); // must be LAST
  return app;
}
