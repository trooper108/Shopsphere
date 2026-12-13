/**
 * IN-APP NOTIFICATION INBOX in Redis (newest first, max 50 per user).
 *
 *   key "notifications:<userId>"  -> a Redis LIST of JSON notifications
 *
 * EXACTLY-ONCE DELIVERY TO THE INBOX: RabbitMQ may deliver an event twice. We must
 * (a) remember "event X handled" and (b) add the notification - and those two steps
 * must be ATOMIC: if we crash between them, we'd either lose the notification or
 * add it twice on redelivery.
 *
 * A Redis LUA SCRIPT solves this: Redis runs the whole script as ONE atomic
 * operation - no other command can run in the middle of it.
 */

import { createRedisClient } from "@shopsphere/shared";
import { config } from "./config";
import { logger } from "./logger";

export const redis = createRedisClient(config.redisUrl, logger);

export interface Notification {
  id: string; // = the event id that caused it
  type: string;
  title: string;
  message: string;
  orderId?: string;
  createdAt: string;
}

// KEYS[1] = dedup marker, KEYS[2] = user's list
// ARGV[1] = notification JSON, ARGV[2] = marker TTL, ARGV[3] = list max index, ARGV[4] = list TTL
const ADD_ONCE_SCRIPT = `
  if redis.call('SET', KEYS[1], '1', 'NX', 'EX', ARGV[2]) then
    redis.call('LPUSH', KEYS[2], ARGV[1])
    redis.call('LTRIM', KEYS[2], 0, ARGV[3])
    redis.call('EXPIRE', KEYS[2], ARGV[4])
    return 1
  end
  return 0
`;

const listKey = (userId: string) => `notifications:${userId}`;
const SEVEN_DAYS = 7 * 24 * 60 * 60;
const NINETY_DAYS = 90 * 24 * 60 * 60;

/** Returns false if this event was already processed (duplicate delivery). */
export async function addNotificationOnce(
  userId: string,
  notification: Notification,
): Promise<boolean> {
  const added = await redis.eval(
    ADD_ONCE_SCRIPT,
    2,
    `notification:processed:${notification.id}`,
    listKey(userId),
    JSON.stringify(notification),
    SEVEN_DAYS,
    config.maxPerUser - 1, // LTRIM's end index is inclusive
    NINETY_DAYS,
  );
  return added === 1;
}

export async function listNotifications(userId: string): Promise<Notification[]> {
  const raw = await redis.lrange(listKey(userId), 0, config.maxPerUser - 1);
  return raw.map((item) => JSON.parse(item) as Notification);
}
