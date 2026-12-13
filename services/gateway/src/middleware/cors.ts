/**
 * CORS - Cross-Origin Resource Sharing
 *
 * Browsers enforce the "Same-Origin Policy": JavaScript on http://localhost:5173
 * (our React app) may NOT read responses from http://localhost:4000 (our API)
 * unless the API explicitly says "I allow that origin" via CORS headers.
 *
 * For "non-simple" requests (e.g. JSON bodies, Authorization header) the browser
 * first sends a PREFLIGHT request: `OPTIONS /api/...` asking "may I?". The cors
 * middleware answers it automatically.
 *
 * IMPORTANT: CORS protects USERS' BROWSERS, not your server. curl/Postman ignore
 * it completely. It is NOT a replacement for authentication.
 */

import cors from "cors";
import { REQUEST_ID_HEADER } from "@shopsphere/shared";
import { config } from "../config";

export const corsMiddleware = cors({
  // An ALLOWLIST. Never use origin "*" together with credentials - browsers forbid
  // it, and reflecting any origin would let any website call our API as the user.
  origin(origin, callback) {
    // Requests with no Origin header come from non-browsers (curl, server-to-server).
    if (!origin || config.corsOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(null, false); // no CORS headers => the browser blocks the response
    }
  },
  credentials: true, // allow cookies/Authorization from the allowed origins
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", REQUEST_ID_HEADER, "Idempotency-Key"],
  // Response headers the frontend JS is allowed to READ (others are hidden by the browser).
  exposedHeaders: [
    REQUEST_ID_HEADER,
    "RateLimit-Limit",
    "RateLimit-Remaining",
    "RateLimit-Reset",
    "Retry-After",
    "Idempotent-Replayed",
  ],
  maxAge: 600, // the browser may cache the preflight answer for 10 minutes
});
