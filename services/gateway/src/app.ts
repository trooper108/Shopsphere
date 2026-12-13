/**
 * THE GATEWAY APP - where all the middleware is assembled IN ORDER.
 *
 * Order matters! Express runs middleware top to bottom, like checkpoints:
 *
 *   request
 *     -> requestId       give it a trace id
 *     -> requestLogger   start the timer (logs when the response finishes)
 *     -> helmet          add security headers to every response
 *     -> cors            answer browser preflights, set CORS headers
 *     -> /health         answered here, never rate-limited or proxied
 *     -> authenticate    who is this? (verify JWT if present)
 *     -> rateLimit       too many requests? (per user, or per IP if anonymous)
 *     -> /api routes     route guards + proxy to the right service
 *     -> 404             nothing matched
 *     -> error handler   something threw
 *
 * We export a FUNCTION that builds the app (instead of starting a server here),
 * so tests in Phase 7 can create an app without opening a real port.
 */

import express from "express";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { createErrorHandler, notFoundHandler, registerHealthChecks } from "@shopsphere/shared";
import { openApiSpec } from "./docs/openapi";
import { config } from "./config";
import { logger } from "./logger";
import { redis } from "./redis";
import { authenticate } from "./middleware/auth";
import { corsMiddleware } from "./middleware/cors";
import { rateLimit } from "./middleware/rateLimit";
import { requestId, requestLogger } from "./middleware/requestContext";
import { buildApiRouter } from "./routes";

export function createApp(): express.Express {
  const app = express();

  // Hide "X-Powered-By: Express" - no need to tell attackers what we run.
  app.disable("x-powered-by");
  // How many proxies to trust for the real client IP (see config.ts).
  app.set("trust proxy", config.trustProxy);

  app.use(requestId);
  app.use(requestLogger);
  // Helmet sets safe default security headers (X-Content-Type-Options: nosniff,
  // Strict-Transport-Security, X-Frame-Options, ...). One line, lots of protection.
  app.use(helmet());
  app.use(corsMiddleware);

  // NOTE: no express.json() here! The proxy forwards the raw request body stream.
  // If we parsed the body first, the stream would be consumed and the service
  // would receive an EMPTY body - a classic gateway bug.

  // Health checks (/health, /health/live, /health/ready). The gateway still works
  // without Redis (rate limiting fails open), so Redis is NOT critical: "degraded".
  registerHealthChecks(app, "gateway", {
    redis: { critical: false, check: () => redis.ping() },
  });

  // API documentation: interactive Swagger UI + the raw OpenAPI document.
  // Public on purpose (it's a demo project); real companies often restrict it.
  app.get("/openapi.json", (_req, res) => {
    res.json(openApiSpec);
  });
  app.use(
    "/docs",
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec, {
      customSiteTitle: "ShopSphere API docs",
      swaggerOptions: { persistAuthorization: true },
    }),
  );

  app.use(authenticate);
  app.use(
    rateLimit({
      name: "api",
      windowSeconds: config.rateLimit.windowSeconds,
      max: config.rateLimit.max,
    }),
  );

  app.use("/api", buildApiRouter());

  // 404 + the SAME centralized error handler every service uses.
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
