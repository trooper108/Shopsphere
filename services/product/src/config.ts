/**
 * PRODUCT SERVICE CONFIGURATION - read once from env vars, typed, fail-fast.
 */

import { loadEnv, numberEnv, optionalEnv, requireEnv } from "@shopsphere/shared";

loadEnv();

export const config = {
  env: optionalEnv("NODE_ENV", "development"),
  port: numberEnv("PRODUCT_PORT", 4002),
  mongoUrl: requireEnv("PRODUCT_MONGO_URL"),
  redisUrl: requireEnv("REDIS_URL"),
  rabbitmqUrl: requireEnv("RABBITMQ_URL"),
  /** Shared secret other services send to use /internal/* endpoints. */
  internalToken: requireEnv("INTERNAL_SERVICE_TOKEN"),

  cache: {
    /** Lists change often (new products, stock) - keep them briefly. */
    listTtlSeconds: numberEnv("PRODUCT_LIST_CACHE_TTL", 60),
    /** A single product changes rarely - cache it longer. */
    itemTtlSeconds: numberEnv("PRODUCT_ITEM_CACHE_TTL", 300),
  },
} as const;
