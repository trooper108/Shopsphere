/**
 * AUTH SERVICE APP - builds the Express app WITHOUT starting a server, so tests
 * can call it directly with supertest.
 */

import express from "express";
import { createErrorHandler, notFoundHandler, registerHealthChecks } from "@shopsphere/shared";
import { pool } from "./db/pool";
import { logger } from "./logger";
import { authRouter } from "./routes";

export function createApp(): express.Express {
  const app = express();
  app.disable("x-powered-by");

  // Parse JSON bodies. The limit stops someone from sending a 500 MB body to
  // exhaust our memory - auth requests are tiny.
  app.use(express.json({ limit: "10kb" }));

  // Users live in Postgres: no Postgres = can't log anyone in (critical).
  registerHealthChecks(app, "auth", {
    postgres: { critical: true, check: () => pool.query("SELECT 1") },
  });

  app.use(authRouter);

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger)); // must be LAST
  return app;
}
