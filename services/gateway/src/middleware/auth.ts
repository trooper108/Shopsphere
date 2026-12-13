/**
 * JWT AUTHENTICATION at the gateway
 *
 * A JWT (JSON Web Token) looks like  xxxxx.yyyyy.zzzzz
 *   header  . payload (the claims, e.g. user id + role) . signature
 * The signature is an HMAC of header+payload made with a SECRET only our servers know.
 * If anyone changes even one character of the payload (e.g. role "user" -> "admin"),
 * the signature no longer matches and verification fails. That's what makes it trustworthy.
 *
 * WHY CHECK AT THE GATEWAY? "Centralized authentication": every request passes
 * through here, so services behind it don't each need JWT code. The gateway verifies
 * the token once and forwards the user's id/role in trusted internal headers.
 *
 * Two separate ideas (classic interview question):
 *   AUTHENTICATION = WHO are you?   (valid token -> 401 if not)
 *   AUTHORIZATION  = WHAT may you do? (right role -> 403 if not)
 */

import jwt from "jsonwebtoken";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import {
  USER_ID_HEADER,
  USER_ROLE_HEADER,
  isRole,
  type AccessTokenPayload,
  type Role,
} from "@shopsphere/shared";
import { config } from "../config";

/** Small helper so every auth error has the same JSON shape. */
function reject(res: Response, status: 401 | 403, code: string, message: string): void {
  // For 401, tell the client which auth scheme we expect (HTTP standard).
  if (status === 401) res.setHeader("WWW-Authenticate", 'Bearer realm="shopsphere"');
  res.status(status).json({ error: { code, message } });
}

/** Checks that a decoded token really has the shape we expect. Never trust blindly. */
function isAccessPayload(value: unknown): value is AccessTokenPayload {
  if (typeof value !== "object" || value === null) return false;
  const claims = value as Record<string, unknown>;
  return typeof claims.sub === "string" && isRole(claims.role) && claims.type === "access";
}

/**
 * Runs on EVERY request.
 *  - No token?      -> continue as anonymous (the route decides if that's OK).
 *  - Valid token?   -> set req.user and the internal x-user-* headers.
 *  - Invalid token? -> 401 immediately (a bad token is never silently ignored).
 */
export function authenticate(req: Request, res: Response, next: NextFunction): void {
  // SECURITY (header spoofing): delete any x-user-* headers the CLIENT sent.
  // Otherwise an attacker could send "x-user-role: admin" with no token at all,
  // and the product service would believe it. Only the gateway may set these.
  delete req.headers[USER_ID_HEADER];
  delete req.headers[USER_ROLE_HEADER];

  const header = req.get("authorization");
  if (!header) {
    next();
    return;
  }

  // Expected format: "Authorization: Bearer <token>"
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) {
    reject(res, 401, "INVALID_TOKEN", "Authorization header must be: Bearer <token>");
    return;
  }

  try {
    const decoded = jwt.verify(token, config.jwtAccessSecret, {
      // SECURITY: pin the algorithm. Without this, old JWT libraries could be tricked
      // by a token whose header says {"alg":"none"} (no signature at all!) or by
      // "algorithm confusion" attacks. Always tell the verifier exactly what to accept.
      algorithms: ["HS256"],
    });

    if (!isAccessPayload(decoded)) {
      // e.g. someone sent a REFRESH token here - signed by us, but wrong type.
      reject(res, 401, "INVALID_TOKEN", "Token is not a valid access token");
      return;
    }

    req.user = { id: decoded.sub, role: decoded.role };
    // Forward identity to the downstream service as trusted internal headers.
    req.headers[USER_ID_HEADER] = decoded.sub;
    req.headers[USER_ROLE_HEADER] = decoded.role;
    next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      // A distinct code lets the frontend know it should use the refresh token (Phase 3/8).
      reject(res, 401, "TOKEN_EXPIRED", "Access token has expired");
    } else {
      // Bad signature, malformed token, wrong algorithm... Don't reveal which - it
      // helps attackers. Just say "invalid".
      reject(res, 401, "INVALID_TOKEN", "Access token is invalid");
    }
  }
}

/** Route guard: must be logged in. */
export const requireAuth: RequestHandler = (req, res, next) => {
  if (!req.user) {
    reject(res, 401, "UNAUTHENTICATED", "You must be logged in");
    return;
  }
  next();
};

/** Route guard: must be logged in AND have one of these roles. */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, res, next) => {
    if (!req.user) {
      reject(res, 401, "UNAUTHENTICATED", "You must be logged in");
      return;
    }
    if (!roles.includes(req.user.role)) {
      reject(res, 403, "FORBIDDEN", "You do not have permission to do this");
      return;
    }
    next();
  };
}
