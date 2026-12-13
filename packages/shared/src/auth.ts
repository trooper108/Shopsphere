/**
 * AUTH CONTRACT shared by the gateway and every service.
 *
 * The auth service (Phase 3) CREATES tokens with this shape.
 * The gateway (Phase 2) VERIFIES them and passes the user on to other services.
 * Keeping the shape in ONE shared file means both sides can never disagree.
 */

/** The two roles in ShopSphere. Admins can manage products. */
export const ROLES = ["user", "admin"] as const;
export type Role = (typeof ROLES)[number]; // => "user" | "admin"

/**
 * What we put INSIDE an access token (the JWT "payload" / "claims").
 *  - sub  = "subject", the standard JWT claim for "who is this token about" (user id)
 *  - role = used for authorization (who may do what)
 *  - type = "access", so a REFRESH token can never be used as an access token
 *
 * NOTE: a JWT payload is only base64-encoded, NOT encrypted. Anyone holding the
 * token can read it (paste one into jwt.io). Never put passwords or secrets in it.
 */
export interface AccessTokenPayload {
  sub: string;
  role: Role;
  type: "access";
}

/** The authenticated user, as services see it. */
export interface AuthUser {
  id: string;
  role: Role;
}

/**
 * Headers the GATEWAY adds when it forwards a request to an internal service.
 * Services trust these headers INSTEAD of re-checking the JWT.
 *
 * SECURITY: this is only safe because
 *   1. the gateway DELETES these headers from every incoming client request
 *      (so a client can't just send "x-user-role: admin"), and
 *   2. in production, internal services are not reachable from the internet directly.
 */
export const USER_ID_HEADER = "x-user-id";
export const USER_ROLE_HEADER = "x-user-role";

/** Header carrying a unique id per request, so we can trace it across services. */
export const REQUEST_ID_HEADER = "x-request-id";

/** Type guard: is this unknown value a valid Role? */
export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}
