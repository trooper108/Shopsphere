/**
 * REDIS CACHE - the "cache-aside" (a.k.a. lazy loading) pattern.
 *
 *   READ:  1. look in Redis     -> HIT?  return it (sub-millisecond, no DB work)
 *          2. MISS -> read MongoDB, store the result in Redis with a TTL, return it
 *   WRITE: update MongoDB, then INVALIDATE (delete) the affected cache entries,
 *          so the next read fetches fresh data.
 *
 * "There are only two hard things in computer science: cache invalidation and
 * naming things." Our invalidation strategy:
 *   - single product  -> key "product:item:<id>"   -> just DELete it on update.
 *   - product LISTS   -> there are endless combinations (page, search, filters...),
 *     so we can't know which list keys contain the changed product. Instead every
 *     list key includes a VERSION number:  "product:list:v7:<query>".
 *     On any write we INCRement the version to 8; all v7 keys are simply never read
 *     again and expire on their own via TTL. No need to search for keys to delete.
 *
 * FAIL-SAFE: if Redis is down, every cache call behaves like a MISS and we read
 * the database. The cache makes us faster; it must never make us unavailable.
 */

import { createHash } from "node:crypto";
import { createRedisClient } from "@shopsphere/shared";
import { config } from "./config";
import { logger } from "./logger";

export const redis = createRedisClient(config.redisUrl, logger);

const LIST_VERSION_KEY = "product:list:version";

const itemKey = (id: string) => `product:item:${id}`;

/** Turns query params into a short, stable key: same params -> same key. */
function listKey(version: string, params: Record<string, unknown>): string {
  // Sort keys so {page:1, q:"x"} and {q:"x", page:1} produce the same key.
  const normalized = JSON.stringify(
    Object.keys(params)
      .sort()
      .map((key) => [key, params[key]]),
  );
  const hash = createHash("sha1").update(normalized).digest("hex").slice(0, 16);
  return `product:list:v${version}:${hash}`;
}

async function getJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await redis.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch (err) {
    logger.warn({ err: (err as Error).message, key }, "cache read failed - treating as miss");
    return null;
  }
}

async function setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  try {
    // "EX" = expire after N seconds. Every cache entry MUST have a TTL, so even a
    // missed invalidation can only serve stale data for a limited time.
    await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch (err) {
    logger.warn({ err: (err as Error).message, key }, "cache write failed");
  }
}

async function currentListVersion(): Promise<string> {
  try {
    return (await redis.get(LIST_VERSION_KEY)) ?? "0";
  } catch {
    return "0";
  }
}

export type CacheStatus = "HIT" | "MISS";

/**
 * Cache-aside helper: returns the cached value, or runs `load()` and caches its result.
 * Also reports HIT/MISS so we can show it in an X-Cache response header.
 */
async function remember<T>(
  key: string,
  ttlSeconds: number,
  load: () => Promise<T>,
): Promise<{ value: T; cache: CacheStatus }> {
  const cached = await getJson<T>(key);
  if (cached !== null) return { value: cached, cache: "HIT" };

  const value = await load();
  // Don't cache "not found" (null): a product created a second later would stay
  // invisible until the TTL expired.
  if (value !== null) await setJson(key, value, ttlSeconds);
  return { value, cache: "MISS" };
}

export const productCache = {
  item<T>(id: string, load: () => Promise<T>) {
    return remember(itemKey(id), config.cache.itemTtlSeconds, load);
  },

  async list<T>(params: Record<string, unknown>, load: () => Promise<T>) {
    const key = listKey(await currentListVersion(), params);
    return remember(key, config.cache.listTtlSeconds, load);
  },

  /** Call after ANY product write. */
  async invalidate(productId?: string): Promise<void> {
    try {
      const pipeline = redis.multi().incr(LIST_VERSION_KEY);
      if (productId) pipeline.del(itemKey(productId));
      await pipeline.exec();
    } catch (err) {
      // If this fails, stale entries still disappear when their TTL runs out.
      logger.warn({ err: (err as Error).message }, "cache invalidation failed");
    }
  },
};
