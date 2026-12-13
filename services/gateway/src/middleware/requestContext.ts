/**
 * REQUEST ID + REQUEST LOGGING
 *
 * MIDDLEWARE = a function (req, res, next) that Express runs for a request
 * BEFORE the final handler. Each middleware can read/modify the request, end
 * the response early, or call next() to pass control to the next one.
 * Think of it as a series of checkpoints at an airport.
 */

import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { REQUEST_ID_HEADER } from "@shopsphere/shared";
import { logger } from "../logger";

/** Only accept a client-supplied id if it looks sane (stops log injection / huge headers). */
const SAFE_ID = /^[A-Za-z0-9-]{8,64}$/;

/**
 * Gives every request a unique id and returns it in the response header.
 *
 * Why? One click in the UI can touch gateway -> order -> payment -> notification.
 * If all of them log the SAME request id, you can search the logs for one id and
 * see the whole story of that request across every service ("distributed tracing").
 */
export function requestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.get(REQUEST_ID_HEADER);
  req.id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();

  // Overwrite the header so downstream services receive the (validated) id.
  req.headers[REQUEST_ID_HEADER] = req.id;
  res.setHeader(REQUEST_ID_HEADER, req.id);
  next();
}

/**
 * Logs one line per request when the response is FINISHED, including the status
 * code and how long it took. We can't log at the start because we don't know the
 * status yet - so we listen for the response's "finish" event.
 */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const start = process.hrtime.bigint(); // high-resolution timer (nanoseconds)

  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
    const entry = {
      requestId: req.id,
      method: req.method,
      // originalUrl = the full path, even after Express strips mount prefixes.
      url: req.originalUrl,
      status: res.statusCode,
      durationMs: Math.round(durationMs * 10) / 10,
      ip: req.ip,
      userId: req.user?.id,
    };

    // Pick the log level from the status: 5xx = our fault, 4xx = client's fault.
    if (res.statusCode >= 500) logger.error(entry, "request failed");
    else if (res.statusCode >= 400) logger.warn(entry, "request rejected");
    else logger.info(entry, "request completed");
  });

  next();
}
