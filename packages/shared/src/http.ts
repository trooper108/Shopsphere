/**
 * SHARED HTTP HELPERS for every Express-based service:
 *   - parseOrThrow / validateBody : zod validation -> 400 with field details
 *   - getForwardedUser / requireUser / requireAdmin : read identity set by the gateway
 *   - notFoundHandler / createErrorHandler : consistent 404 and error JSON
 *
 * Only TYPES are imported from express/zod here, so this package doesn't bundle
 * its own copy of them - each service brings its own.
 */

import type { ErrorRequestHandler, Request, RequestHandler } from "express";
import type { ZodType, output } from "zod";
import type { Logger } from "pino";
import { AppError, ForbiddenError, UnauthorizedError, ValidationError } from "./errors";
import { REQUEST_ID_HEADER, USER_ID_HEADER, USER_ROLE_HEADER, isRole, type AuthUser } from "./auth";

// ---------------------------------------------------------------- validation

/**
 * Validates `data` against a zod schema. Returns clean, TYPED data or throws a
 * ValidationError (-> 400) listing every problem, e.g.
 *   [{ field: "price", message: "Too small: expected number to be >=0" }]
 */
export function parseOrThrow<T extends ZodType>(schema: T, data: unknown): output<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ValidationError(
      result.error.issues.map((issue) => ({
        field: issue.path.join(".") || "(root)",
        message: issue.message,
      })),
    );
  }
  return result.data;
}

/** Middleware form: validates req.body and replaces it with the parsed result. */
export function validateBody(schema: ZodType): RequestHandler {
  return (req, _res, next) => {
    req.body = parseOrThrow(schema, req.body ?? {});
    next();
  };
}

// ---------------------------------------------------------------- identity

/**
 * Reads the identity the GATEWAY forwarded in x-user-id / x-user-role.
 * Safe only because the gateway strips these headers from client requests and
 * services aren't reachable from the internet directly.
 */
export function getForwardedUser(req: Request): AuthUser | null {
  const id = req.get(USER_ID_HEADER);
  const role = req.get(USER_ROLE_HEADER);
  return id && isRole(role) ? { id, role } : null;
}

export function requireUser(req: Request): AuthUser {
  const user = getForwardedUser(req);
  if (!user) throw new UnauthorizedError("You must be logged in");
  return user;
}

/**
 * DEFENSE IN DEPTH: the gateway already blocks non-admin writes, but services
 * check again. If someone misconfigures the gateway one day, data stays safe.
 */
export function requireAdmin(req: Request): AuthUser {
  const user = requireUser(req);
  if (user.role !== "admin") throw new ForbiddenError("Admin access required");
  return user;
}

// ---------------------------------------------------------------- errors

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: { code: "NOT_FOUND", message: `Route ${req.method} ${req.path} not found` },
  });
};

/**
 * CENTRAL ERROR HANDLER. Express recognises it by its FOUR parameters, and
 * Express 5 sends errors from async handlers here automatically.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    // 1. Expected errors we threw on purpose: send status/code/message as-is.
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: { code: err.code, message: err.message, details: err.details },
      });
      return;
    }

    // 2. Malformed JSON body (thrown by express.json()).
    if ((err as { type?: string }).type === "entity.parse.failed") {
      res.status(400).json({
        error: { code: "INVALID_JSON", message: "Request body is not valid JSON" },
      });
      return;
    }

    // 3. Anything else is a bug or an outage: log everything, reveal nothing
    //    internal to the client (stack traces/queries help attackers).
    const requestId = req.get(REQUEST_ID_HEADER);
    logger.error({ err, requestId }, "unhandled error");
    res.status(500).json({
      error: { code: "INTERNAL_ERROR", message: "Something went wrong", requestId },
    });
  };
}
