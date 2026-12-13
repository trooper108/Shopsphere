/**
 * CART STORAGE IN REDIS
 *
 * WHY REDIS FOR CARTS? Carts are read and changed constantly, are small, belong to
 * one user, and losing an abandoned cart isn't a disaster. An in-memory store is
 * perfect: sub-millisecond reads/writes, and automatic expiry for abandoned carts.
 * (Orders are the opposite: permanent, relational, money involved -> Postgres.)
 *
 * DATA STRUCTURE: one Redis HASH per user (a hash is like a small object/map):
 *
 *   key  "cart:<userId>"
 *   ├── "<productId A>" -> "2"     (quantity)
 *   └── "<productId B>" -> "1"
 *
 * We store ONLY product ids and quantities - never prices or names. Prices are
 * looked up fresh from the product service every time, so the cart always shows
 * the current price, and a client can't sneak in a price of its own.
 */

import { createRedisClient } from "@shopsphere/shared";
import { config } from "./config";
import { logger } from "./logger";

export const redis = createRedisClient(config.redisUrl, logger);

const cartKey = (userId: string) => `cart:${userId}`;
const TTL_SECONDS = config.cartTtlDays * 24 * 60 * 60;

export const cartStore = {
  /** All items: { productId: quantity }. HGETALL returns the whole hash. */
  async getAll(userId: string): Promise<Record<string, number>> {
    const raw = await redis.hgetall(cartKey(userId));
    return Object.fromEntries(Object.entries(raw).map(([id, qty]) => [id, Number(qty)]));
  },

  async getQuantity(userId: string, productId: string): Promise<number> {
    return Number((await redis.hget(cartKey(userId), productId)) ?? 0);
  },

  async countItems(userId: string): Promise<number> {
    return redis.hlen(cartKey(userId)); // number of fields = distinct products
  },

  /**
   * Sets an item's quantity and refreshes the cart's expiry - in ONE MULTI
   * transaction, so we never end up with a cart that has no TTL.
   */
  async setQuantity(userId: string, productId: string, quantity: number): Promise<void> {
    const key = cartKey(userId);
    await redis.multi().hset(key, productId, quantity).expire(key, TTL_SECONDS).exec();
  },

  async removeItem(userId: string, productId: string): Promise<void> {
    await redis.hdel(cartKey(userId), productId);
  },

  async clear(userId: string): Promise<void> {
    await redis.del(cartKey(userId));
  },
};
