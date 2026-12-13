/**
 * ORDER SERVICE CONFIGURATION
 */

import { loadEnv, numberEnv, optionalEnv, requireEnv } from "@shopsphere/shared";

loadEnv();

export const config = {
  env: optionalEnv("NODE_ENV", "development"),
  port: numberEnv("ORDER_PORT", 4004),
  databaseUrl: requireEnv("ORDER_DATABASE_URL"),
  databaseSsl: optionalEnv("DATABASE_SSL", "false") === "true",
  internalToken: requireEnv("INTERNAL_SERVICE_TOKEN"),
  productServiceUrl: optionalEnv("PRODUCT_SERVICE_URL", "http://localhost:4002"),
  cartServiceUrl: optionalEnv("CART_SERVICE_URL", "http://localhost:4003"),
  rabbitmqUrl: requireEnv("RABBITMQ_URL"),
} as const;
