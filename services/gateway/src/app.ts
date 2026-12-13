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

import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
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

  // Health check: is the gateway up, and can it reach Redis?
  app.get("/health", async (_req, res) => {
    let redisStatus: "up" | "down" = "down";
    try {
      redisStatus = (await redis.ping()) === "PONG" ? "up" : "down";
    } catch {
      // keep "down"
    }
    // The gateway still works without Redis (rate limiting fails open),
    // so we report "degraded" instead of failing the health check.
    res.json({
      service: "gateway",
      status: redisStatus === "up" ? "ok" : "degraded",
      dependencies: { redis: redisStatus },
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  app.use(authenticate);
  app.use(
    rateLimit({
      name: "api",
      windowSeconds: config.rateLimit.windowSeconds,
      max: config.rateLimit.max,
    }),
  );

  app.use("/api", buildApiRouter());

  // 404 - no route matched.
  app.use((req, res) => {
    res.status(404).json({
      error: { code: "NOT_FOUND", message: `Route ${req.method} ${req.path} not found` },
    });
  });

  // Error handler - Express recognises it by its FOUR parameters.
  // In Express 5, errors thrown in async handlers also land here automatically.
  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    logger.error({ err, requestId: req.id }, "unhandled error");
    // Never send stack traces to clients: they reveal file paths and library versions.
    res.status(500).json({
      error: { code: "INTERNAL_ERROR", message: "Something went wrong", requestId: req.id },
    });
  });

  return app;
}
