/**
 * REDIS CONNECTION
 *
 * Redis is an in-memory key-value store: extremely fast (sub-millisecond), and
 * shared by every copy of the gateway. That second point is the reason we use it
 * for rate limiting: if Render runs 3 gateway instances, counters stored in each
 * process' memory would let a client make 3x the allowed requests. A shared Redis
 * counter is correct no matter how many instances we run.
 */

import { Redis } from "ioredis";
import { config } from "./config";
import { logger } from "./logger";

export const redis = new Redis(config.redisUrl, {
  // Don't queue commands forever while Redis is down - fail quickly instead,
  // so a request isn't stuck waiting (see the fail-open logic in the rate limiter).
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
  // Reconnect with a growing delay: 100ms, 200ms ... capped at 2s.
  retryStrategy: (attempt) => Math.min(attempt * 100, 2000),
});

redis.on("ready", () => logger.info("connected to Redis"));
redis.on("error", (err) => logger.error({ err: err.message }, "Redis error"));
