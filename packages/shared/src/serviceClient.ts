/**
 * SERVICE-TO-SERVICE COMMUNICATION
 *
 * Microservices talk to each other over HTTP (synchronously) or via a message
 * broker (asynchronously - Phase 6). This file is the synchronous part:
 *
 *   callService()           - fetch() with a TIMEOUT and clean error handling
 *   forwardIdentity()       - pass the user's identity + request id along
 *   requireInternalCaller() - protect endpoints meant ONLY for other services
 *
 * TIMEOUTS ARE MANDATORY: without one, a hung product service would make the
 * order service hang, which makes the gateway hang... a "cascading failure".
 */

import { createHash, timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import { ForbiddenError, ServiceUnavailableError } from "./errors";
import { REQUEST_ID_HEADER, USER_ID_HEADER, USER_ROLE_HEADER } from "./auth";

/** Header carrying the shared secret that proves "I am another ShopSphere service". */
export const INTERNAL_TOKEN_HEADER = "x-internal-token";

export interface ServiceResponse<T> {
  status: number;
  data: T;
}

export async function callService<T = unknown>(options: {
  /** Name used in error messages and logs, e.g. "product". */
  service: string;
  baseUrl: string;
  path: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
}): Promise<ServiceResponse<T>> {
  const { service, baseUrl, path, method = "GET", body, headers = {}, timeoutMs = 5_000 } = options;

  let response: Response;
  try {
    response = await fetch(new URL(path, baseUrl), {
      method,
      headers: { ...(body !== undefined && { "Content-Type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      // Abort the request if no answer arrives in time.
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    // Connection refused, DNS failure or timeout: the dependency is unavailable.
    throw new ServiceUnavailableError(service);
  }

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: response.status, data: data as T };
}

/**
 * Headers to send when calling another service ON BEHALF OF the current user:
 * their identity (set by the gateway) and the request id (for tracing).
 */
export function forwardIdentity(req: Request): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of [USER_ID_HEADER, USER_ROLE_HEADER, REQUEST_ID_HEADER]) {
    const value = req.get(name);
    if (value) headers[name] = value;
  }
  return headers;
}

/**
 * Guards INTERNAL endpoints (e.g. "reserve stock"): only callers that know the
 * shared INTERNAL_SERVICE_TOKEN may use them. A normal user must never be able to
 * change stock directly.
 *
 * TIMING-SAFE COMPARISON: a normal `a === b` stops at the first different
 * character, so an attacker could measure response times to guess the secret one
 * character at a time. timingSafeEqual always takes the same time. We hash both
 * values first because timingSafeEqual needs equal-length inputs.
 */
export function requireInternalCaller(req: Request, expectedToken: string): void {
  const provided = req.get(INTERNAL_TOKEN_HEADER) ?? "";
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expectedToken).digest();
  if (!provided || !timingSafeEqual(a, b)) {
    throw new ForbiddenError("Internal endpoint");
  }
}
