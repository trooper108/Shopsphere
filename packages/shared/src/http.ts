/**
 * SHARED HTTP HELPERS for every Express-based service:
 *   - parseOrThrow / validateBody : zod validation -> 400 with field details
 *   - getForwardedUser / requireUser / requireAdmin : read identity set by the gateway
 *   - notFoundHandler / createErrorHandler : CENTRALIZED error handling
 *   - installProcessHandlers : last-resort handling of crashes outside requests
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

/** Errors thrown by express.json() (body-parser) carry a `type` and a `status`. */
const BODY_PARSER_ERRORS: Record<string, { status: number; code: string; message: string }> = {
  "entity.parse.failed": {
    status: 400,
    code: "INVALID_JSON",
    message: "Request body is not valid JSON",
  },
  "entity.too.large": {
    status: 413,
    code: "PAYLOAD_TOO_LARGE",
    message: "Request body is too large",
  },
  "encoding.unsupported": {
    status: 415,
    code: "UNSUPPORTED_ENCODING",
    message: "Unsupported content encoding",
  },
};

/**
 * CENTRALIZED ERROR HANDLER - the ONE place where errors become HTTP responses.
 *
 * Why centralize? Every route can simply `throw`. This handler guarantees:
 *   - the same JSON shape for every error:  { error: { code, message, ... } }
 *   - correct status codes,
 *   - internal details (stack traces, SQL, file paths) NEVER reach the client,
 *   - every unexpected error is logged once, with the request id for tracing.
 *
 * Express recognises an error handler by its FOUR parameters, and Express 5
 * forwards errors from async route handlers here automatically.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    const requestId = req.get(REQUEST_ID_HEADER);

    // The response already started streaming - we can't send a new one.
    if (res.headersSent) {
      logger.error({ err, requestId }, "error after response started");
      res.end();
      return;
    }

    // 1. Expected errors we threw on purpose (validation, 404, 409...).
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: { code: err.code, message: err.message, details: err.details },
      });
      return;
    }

    // 2. Malformed / oversized request bodies.
    const bodyError = BODY_PARSER_ERRORS[(err as { type?: string }).type ?? ""];
    if (bodyError) {
      res.status(bodyError.status).json({
        error: { code: bodyError.code, message: bodyError.message },
      });
      return;
    }

    // 3. Anything else is a BUG or an outage: log everything, reveal nothing.
    logger.error({ err, requestId, method: req.method, path: req.path }, "unhandled error");
    res.status(500).json({
      error: { code: "INTERNAL_ERROR", message: "Something went wrong", requestId },
    });
  };
}

/**
 * LAST LINE OF DEFENSE for errors OUTSIDE any request (a timer callback, an
 * event handler, a forgotten await). After an uncaught exception the process is
 * in an unknown state, so the safe move is: log it loudly, then exit and let
 * Docker/Render restart a clean process ("crash-only" design).
 */
export function installProcessHandlers(logger: Logger): void {
  process.on("unhandledRejection", (reason) => {
    logger.fatal({ err: reason }, "unhandled promise rejection - exiting");
    process.exit(1);
  });
  process.on("uncaughtException", (err) => {
    logger.fatal({ err }, "uncaught exception - exiting");
    process.exit(1);
  });
}
