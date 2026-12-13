/**
 * CENTRAL ERROR HANDLER - every error thrown anywhere ends up here.
 * Express recognises an error handler by its FOUR parameters (err, req, res, next).
 * Express 5 also forwards errors from async handlers here automatically.
 */

import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError, REQUEST_ID_HEADER } from "@shopsphere/shared";
import { logger } from "../logger";

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: { code: "NOT_FOUND", message: `Route ${req.method} ${req.path} not found` },
  });
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  // 1. Our own, expected errors: send their status/code/message as-is.
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: { code: err.code, message: err.message, details: err.details },
    });
    return;
  }

  // 2. Malformed JSON body (thrown by express.json()).
  if ((err as { type?: string }).type === "entity.parse.failed") {
    res
      .status(400)
      .json({ error: { code: "INVALID_JSON", message: "Request body is not valid JSON" } });
    return;
  }

  // 3. Anything else is a BUG or an outage. Log everything, tell the client nothing
  //    internal (no stack traces, SQL or file paths - they help attackers).
  const requestId = req.get(REQUEST_ID_HEADER);
  logger.error({ err, requestId }, "unhandled error");
  res.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "Something went wrong", requestId },
  });
};
