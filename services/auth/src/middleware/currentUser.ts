/**
 * Reads the user identity the GATEWAY forwarded in x-user-id / x-user-role.
 *
 * The gateway already verified the JWT, so this service trusts those headers.
 * That's only safe because the gateway strips them from client requests, and
 * this service is not exposed to the internet directly (see Phase 9).
 */

import type { Request } from "express";
import {
  USER_ID_HEADER,
  USER_ROLE_HEADER,
  UnauthorizedError,
  isRole,
  type AuthUser,
} from "@shopsphere/shared";

export function requireCurrentUser(req: Request): AuthUser {
  const id = req.get(USER_ID_HEADER);
  const role = req.get(USER_ROLE_HEADER);
  if (!id || !isRole(role)) {
    throw new UnauthorizedError("You must be logged in");
  }
  return { id, role };
}
