/**
 * Gateway's Redis connection (created by the shared factory).
 *
 * Why Redis for rate limiting? It's shared by EVERY copy of the gateway. If Render
 * runs 3 instances, counters kept in each process' memory would allow 3x the limit.
 * One shared Redis counter is correct no matter how many instances run.
 */

import { createRedisClient } from "@shopsphere/shared";
import { config } from "./config";
import { logger } from "./logger";

export const redis = createRedisClient(config.redisUrl, logger);
