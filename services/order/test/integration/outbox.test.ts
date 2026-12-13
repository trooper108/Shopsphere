/**
 * INTEGRATION TEST: transactional outbox + inbox against a REAL Postgres.
 *
 * The whole point of the outbox is ATOMICITY with the business data: if the
 * transaction rolls back, the event must disappear too. Only a real database
 * can prove that.
 */

import { randomUUID } from "node:crypto";
import { addToOutbox, claimEvent, createEvent } from "@shopsphere/shared";
import { pool, runMigrations, withTransaction } from "../../src/db";

const CONSUMER = `it-consumer-${randomUUID().slice(0, 8)}`;
const createdEventIds: string[] = [];

const sampleEvent = () => {
  const event = createEvent("order.created", "order", {
    orderId: randomUUID(),
    userId: "it-user",
    totalCents: 100,
    currency: "INR",
    items: [],
  });
  createdEventIds.push(event.id);
  return event;
};
const outboxRows = async (id: string) =>
  (await pool.query(`SELECT id, published_at FROM outbox WHERE id = $1`, [id])).rows;

beforeAll(() => runMigrations());
afterAll(async () => {
  await pool.query(`DELETE FROM outbox WHERE id = ANY($1::uuid[])`, [createdEventIds]);
  await pool.query(`DELETE FROM processed_events WHERE consumer = $1`, [CONSUMER]);
  await pool.end();
});

describe("transactional outbox", () => {
  it("saves the event when the transaction COMMITS", async () => {
    const event = sampleEvent();
    await withTransaction(async (db) => addToOutbox(db, event));
    const rows = await outboxRows(event.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].published_at).toBeNull(); // waiting for the relay
  });

  it("drops the event when the transaction ROLLS BACK", async () => {
    const event = sampleEvent();
    await expect(
      withTransaction(async (db) => {
        await addToOutbox(db, event);
        throw new Error("checkout failed after the event was written");
      }),
    ).rejects.toThrow("checkout failed");
    expect(await outboxRows(event.id)).toHaveLength(0);
  });
});

describe("inbox (processed_events)", () => {
  it("claims an event id only once per consumer", async () => {
    const eventId = randomUUID();
    expect(await claimEvent(pool, CONSUMER, eventId)).toBe(true);
    expect(await claimEvent(pool, CONSUMER, eventId)).toBe(false);
  });

  it("exactly one of many concurrent claims wins", async () => {
    const eventId = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => claimEvent(pool, CONSUMER, eventId)),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("a rolled-back claim can be claimed again (the retry must not be skipped)", async () => {
    const eventId = randomUUID();
    await expect(
      withTransaction(async (db) => {
        await claimEvent(db, CONSUMER, eventId);
        throw new Error("handler failed");
      }),
    ).rejects.toThrow();
    expect(await claimEvent(pool, CONSUMER, eventId)).toBe(true);
  });
});
