/**
 * Small helpers for TESTS (exported so every service's tests can use them).
 */

import type { Redis } from "ioredis";

/**
 * Our Redis clients run with enableOfflineQueue: false (fail fast instead of
 * queueing commands while disconnected). So a test must wait until the client
 * is actually connected before sending its first command.
 */
export async function waitForRedis(client: Redis, timeoutMs = 10_000): Promise<void> {
  if (client.status === "ready") return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Redis not ready in time")), timeoutMs);
    client.once("ready", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}
