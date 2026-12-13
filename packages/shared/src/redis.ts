/**
 * SHARED REDIS CLIENT FACTORY (gateway rate limiting, product caching, carts...).
 *
 * Settings chosen so that a Redis outage makes requests FAIL FAST instead of
 * hanging: callers catch the error and degrade gracefully (rate limiter lets the
 * request through, cache acts as a "miss" and reads the database).
 */

import { Redis } from "ioredis";
import type { Logger } from "pino";

export type { Redis };

export function createRedisClient(url: string, logger: Logger): Redis {
  const client = new Redis(url, {
    maxRetriesPerRequest: 1, // don't retry a command many times while Redis is down
    enableOfflineQueue: false, // don't queue commands while disconnected - fail now
    retryStrategy: (attempt) => Math.min(attempt * 100, 2000), // reconnect: 100ms..2s
  });

  client.on("ready", () => logger.info("connected to Redis"));
  client.on("error", (err) => logger.error({ err: err.message }, "Redis error"));
  return client;
}
