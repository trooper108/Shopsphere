/**
 * PAYMENT SERVICE CONFIGURATION
 */

import { loadEnv, numberEnv, optionalEnv, requireEnv } from "@shopsphere/shared";

loadEnv();

export const config = {
  env: optionalEnv("NODE_ENV", "development"),
  port: numberEnv("PAYMENT_PORT", 4005),
  databaseUrl: requireEnv("PAYMENT_DATABASE_URL"),
  databaseSsl: optionalEnv("DATABASE_SSL", "false") === "true",
  rabbitmqUrl: requireEnv("RABBITMQ_URL"),
  internalToken: requireEnv("INTERNAL_SERVICE_TOKEN"),
  orderServiceUrl: optionalEnv("ORDER_SERVICE_URL", "http://localhost:4004"),
  /** Simulated provider latency, to make the demo feel realistic. */
  mockProviderDelayMs: numberEnv("MOCK_PAYMENT_DELAY_MS", 300),
} as const;
