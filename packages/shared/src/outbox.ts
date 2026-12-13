/**
 * TRANSACTIONAL OUTBOX + INBOX - reliable events with Postgres.
 *
 * THE "DUAL WRITE" PROBLEM: after saving an order we must also publish
 * "order.created". Two separate systems:
 *     1. COMMIT order to Postgres   2. publish to RabbitMQ
 * If the process crashes between 1 and 2 -> the order exists but nobody hears
 * about it. Publish first instead? Then a failed commit announces an order that
 * doesn't exist. There's no shared transaction across Postgres and RabbitMQ.
 *
 * THE OUTBOX FIX: write the event into an `outbox` TABLE in the SAME database
 * transaction as the order. Either both are saved or neither is. A background
 * RELAY then reads unpublished rows, publishes them, and marks them published.
 * If RabbitMQ is down, rows simply wait and get published later.
 * (A crash after publish but before "mark published" re-publishes the event -
 * which is fine, because consumers are idempotent. At-least-once again.)
 *
 * THE INBOX (`processed_events`): the consumer side. Before handling an event,
 * insert its id; if it's already there, it's a duplicate - skip it. Done in the
 * SAME transaction as the handler's own changes -> each event takes effect once.
 */

import type { Logger } from "pino";
import type { Pool } from "pg";
import type { DomainEvent } from "./events";
import type { EventBus } from "./eventBus";
import type { Queryable } from "./postgres";

// Each service using these helpers creates the `outbox` and `processed_events`
// tables in its own migration (see services/order/migrations/002_outbox_inbox.sql).

/** Saves an event to the outbox. MUST be called with the transaction's client. */
export async function addToOutbox(db: Queryable, event: DomainEvent): Promise<void> {
  await db.query(`INSERT INTO outbox (id, type, payload) VALUES ($1, $2, $3)`, [
    event.id,
    event.type,
    JSON.stringify(event),
  ]);
}

/**
 * INBOX: returns true the FIRST time this consumer sees this event id, false for
 * duplicates. Call inside the same transaction as the event's side effects.
 */
export async function claimEvent(
  db: Queryable,
  consumer: string,
  eventId: string,
): Promise<boolean> {
  const result = await db.query(
    `INSERT INTO processed_events (consumer, event_id) VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [consumer, eventId],
  );
  return result.rowCount === 1;
}

/**
 * Starts the background RELAY: every `intervalMs`, publish pending outbox rows.
 *
 * FOR UPDATE SKIP LOCKED: if two instances of the service run, each locks the rows
 * it is publishing and the other SKIPS them, so they share the work instead of
 * publishing the same rows twice.
 */
export function startOutboxRelay(options: {
  pool: Pool;
  bus: EventBus;
  logger: Logger;
  intervalMs?: number;
}): { stop: () => void } {
  const { pool, bus, logger, intervalMs = 1000 } = options;
  let running = false;

  const tick = async () => {
    if (running) return; // never overlap two ticks
    running = true;
    const client = await pool.connect().catch(() => null);
    if (!client) {
      running = false;
      return;
    }
    try {
      await client.query("BEGIN");
      const { rows } = await client.query<{ id: string; payload: DomainEvent }>(
        `SELECT id, payload FROM outbox
         WHERE published_at IS NULL
         ORDER BY created_at
         LIMIT 50
         FOR UPDATE SKIP LOCKED`,
      );
      for (const row of rows) {
        await bus.publish(row.payload); // throws if RabbitMQ is down -> ROLLBACK, retry next tick
        await client.query(`UPDATE outbox SET published_at = now() WHERE id = $1`, [row.id]);
        logger.debug({ eventId: row.id, type: row.payload.type }, "event published");
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      logger.warn({ err: (err as Error).message }, "outbox relay: publish failed, will retry");
    } finally {
      client.release();
      running = false;
    }
  };

  const timer = setInterval(() => void tick(), intervalMs);
  return { stop: () => clearInterval(timer) };
}
