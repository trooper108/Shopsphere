/**
 * CART SERVICE CONFIGURATION
 */

import { loadEnv, numberEnv, optionalEnv, requireEnv } from "@shopsphere/shared";

loadEnv();

export const config = {
  env: optionalEnv("NODE_ENV", "development"),
  port: numberEnv("CART_PORT", 4003),
  redisUrl: requireEnv("REDIS_URL"),
  productServiceUrl: optionalEnv("PRODUCT_SERVICE_URL", "http://localhost:4002"),
  /** Abandoned carts are deleted automatically after this many days of inactivity. */
  cartTtlDays: numberEnv("CART_TTL_DAYS", 30),
  /** Limits keep one user from filling Redis with a giant cart. */
  maxDistinctItems: 50,
  maxQuantityPerItem: 99,
} as const;
