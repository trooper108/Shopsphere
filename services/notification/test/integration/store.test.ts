/**
 * INTEGRATION TEST: the Redis inbox with atomic (Lua) de-duplication.
 */

import { randomUUID } from "node:crypto";
import request from "supertest";
import { waitForRedis } from "@shopsphere/shared";
import { createApp } from "../../src/app";
import { addNotificationOnce, listNotifications, redis, type Notification } from "../../src/store";

const USER = `it-user-${randomUUID()}`;
const usedIds: string[] = [];

const notification = (title = "Test"): Notification => {
  const id = randomUUID();
  usedIds.push(id);
  return {
    id,
    type: "order.created",
    title,
    message: "hello",
    createdAt: new Date().toISOString(),
  };
};

beforeAll(() => waitForRedis(redis));
afterAll(async () => {
  await redis.del(`notifications:${USER}`, ...usedIds.map((id) => `notification:processed:${id}`));
  await redis.quit();
});

describe("notification store", () => {
  it("adds a notification once and ignores the duplicate delivery", async () => {
    const n = notification();
    expect(await addNotificationOnce(USER, n)).toBe(true);
    expect(await addNotificationOnce(USER, n)).toBe(false);
    const items = await listNotifications(USER);
    expect(items.filter((item) => item.id === n.id)).toHaveLength(1);
  });

  it("concurrent duplicates still produce exactly one notification", async () => {
    const n = notification();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => addNotificationOnce(USER, n)),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("keeps only the newest 50, newest first", async () => {
    for (let i = 0; i < 55; i++) await addNotificationOnce(USER, notification(`n${i}`));
    const items = await listNotifications(USER);
    expect(items).toHaveLength(50);
    expect(items[0]!.title).toBe("n54");
  });

  it("GET / returns only the caller's notifications", async () => {
    const app = createApp();
    const mine = await request(app).get("/").set("x-user-id", USER).set("x-user-role", "user");
    expect(mine.status).toBe(200);
    expect(mine.body.items.length).toBe(50);

    const other = await request(app)
      .get("/")
      .set("x-user-id", `someone-else-${randomUUID()}`)
      .set("x-user-role", "user");
    expect(other.body.items).toEqual([]);

    expect((await request(app).get("/")).status).toBe(401);
  });
});
