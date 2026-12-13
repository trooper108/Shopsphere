/**
 * APPLICATION ERRORS
 *
 * Instead of writing `res.status(404).json(...)` in many places, business code
 * simply THROWS an AppError:
 *
 *     throw new NotFoundError("User not found");
 *
 * One central error-handling middleware catches it and turns it into a consistent
 * JSON response. Business logic stays clean, and every error looks the same to clients:
 *
 *     { "error": { "code": "NOT_FOUND", "message": "User not found" } }
 */

export class AppError extends Error {
  constructor(
    /** HTTP status code to send (400, 401, 404, ...). */
    public readonly statusCode: number,
    /** Machine-readable code the frontend can switch on. */
    public readonly code: string,
    message: string,
    /** Optional extra info, e.g. which form fields failed validation. */
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name; // e.g. "NotFoundError" in stack traces
  }
}

export class ValidationError extends AppError {
  constructor(details: unknown, message = "Request validation failed") {
    super(400, "VALIDATION_ERROR", message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required", code = "UNAUTHENTICATED") {
    super(401, code, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to do this") {
    super(403, "FORBIDDEN", message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found") {
    super(404, "NOT_FOUND", message);
  }
}

/** A service we depend on is down or too slow. */
export class ServiceUnavailableError extends AppError {
  constructor(service: string) {
    super(503, "SERVICE_UNAVAILABLE", `The ${service} service is currently unavailable`);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, code = "CONFLICT") {
    super(409, code, message);
  }
}
