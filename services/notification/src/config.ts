/**
 * NOTIFICATION SERVICE CONFIGURATION
 */

import { loadEnv, numberEnv, optionalEnv, requireEnv } from "@shopsphere/shared";

loadEnv();

export const config = {
  env: optionalEnv("NODE_ENV", "development"),
  port: numberEnv("NOTIFICATION_PORT", 4006),
  redisUrl: requireEnv("REDIS_URL"),
  rabbitmqUrl: requireEnv("RABBITMQ_URL"),
  /** Keep only the newest N notifications per user. */
  maxPerUser: 50,
} as const;
