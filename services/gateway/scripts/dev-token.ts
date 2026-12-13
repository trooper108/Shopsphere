/**
 * DEV-ONLY helper: prints a signed access token so we can test the gateway
 * BEFORE the auth service exists (Phase 3 will issue real tokens).
 *
 * Usage:
 *   npm run token -w @shopsphere/gateway              -> role "user"
 *   npm run token -w @shopsphere/gateway -- admin     -> role "admin"
 *   npm run token -w @shopsphere/gateway -- user 5s   -> expires in 5 seconds
 */

import jwt from "jsonwebtoken";
import { isRole, loadEnv, requireEnv, type AccessTokenPayload } from "@shopsphere/shared";

loadEnv();

if (process.env.NODE_ENV === "production") {
  throw new Error("dev-token must never be used in production");
}

const role = process.argv[2] ?? "user";
const expiresIn = (process.argv[3] ?? "15m") as jwt.SignOptions["expiresIn"];

if (!isRole(role)) {
  throw new Error(`Role must be "user" or "admin", got "${role}"`);
}

const payload: AccessTokenPayload = { sub: `dev-${role}-1`, role, type: "access" };
const token = jwt.sign(payload, requireEnv("JWT_ACCESS_SECRET"), {
  algorithm: "HS256",
  expiresIn,
});

console.log(token);
