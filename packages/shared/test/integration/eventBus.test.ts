/**
 * INTEGRATION TEST: the EventBus against a REAL RabbitMQ.
 *
 * Unit tests fake dependencies; integration tests prove the pieces really work
 * together: exchange routing, acks, retries and the dead-letter queue.
 *
 * Isolation: each test run uses its own random queue and routing key, so it
 * never touches the real services' queues, and cleans up afterwards.
 */

import { randomUUID } from "node:crypto";
import amqp from "amqplib";
import pino from "pino";
import { EventBus, createEvent, loadEnv, requireEnv, type DomainEvent } from "../../src";

loadEnv();
const RABBITMQ_URL = requireEnv("RABBITMQ_URL");
const logger = pino({ level: "silent" });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor<T>(fn: () => Promise<T | null> | T | null, timeoutMs = 10_000): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const value = await fn();
    if (value) return value;
    await sleep(100);
  }
  throw new Error("timed out waiting for condition");
}

/** A test event with a UNIQUE routing key that no real service listens to. */
const testEvent = (routingKey: string) =>
  ({ ...createEvent("order.created", "test", {} as never), type: routingKey }) as DomainEvent;

describe("EventBus (real RabbitMQ)", () => {
  const runId = randomUUID().slice(0, 8);
  const queues = ["ok", "flaky", "poison"].map((name) => `test.${runId}.${name}`);
  const [okQueue, flakyQueue, poisonQueue] = queues as [string, string, string];

  const received: DomainEvent[] = [];
  let flakyCalls = 0;
  let poisonCalls = 0;
  const bus = new EventBus(RABBITMQ_URL, logger);

  beforeAll(async () => {
    bus.subscribe(okQueue, [`${okQueue}.key`], async (event) => {
      received.push(event);
    });
    // Fails the first time, succeeds on the retry.
    bus.subscribe(flakyQueue, [`${flakyQueue}.key`], async () => {
      flakyCalls += 1;
      if (flakyCalls === 1) throw new Error("temporary failure");
    });
    // Always fails -> must end up in the dead-letter queue.
    bus.subscribe(poisonQueue, [`${poisonQueue}.key`], async () => {
      poisonCalls += 1;
      throw new Error("permanent failure");
    });
    await bus.start();
    await waitFor(() => bus.isConnected());
  });

  afterAll(async () => {
    await bus.close();
    // Remove the temporary queues (and their DLQs).
    const connection = await amqp.connect(RABBITMQ_URL);
    const channel = await connection.createChannel();
    for (const queue of queues) {
      await channel.deleteQueue(queue);
      await channel.deleteQueue(`${queue}.dlq`);
    }
    await connection.close();
  });

  it("delivers a published event to the subscribed queue", async () => {
    const event = testEvent(`${okQueue}.key`);
    await bus.publish(event);
    const got = await waitFor(() => received.find((e) => e.id === event.id) ?? null);
    expect(got).toEqual(event);
  });

  it("retries a failing handler and succeeds on the second attempt", async () => {
    await bus.publish(testEvent(`${flakyQueue}.key`));
    await waitFor(() => flakyCalls >= 2);
    await sleep(300);
    expect(flakyCalls).toBe(2); // first failure + one successful retry, no more
  });

  it("moves a message to the DEAD-LETTER QUEUE after 3 failed attempts", async () => {
    await bus.publish(testEvent(`${poisonQueue}.key`));

    const connection = await amqp.connect(RABBITMQ_URL);
    const channel = await connection.createChannel();
    try {
      const dlqCount = await waitFor(async () => {
        const { messageCount } = await channel.checkQueue(`${poisonQueue}.dlq`);
        return messageCount > 0 ? messageCount : null;
      });
      expect(dlqCount).toBe(1);
      expect(poisonCalls).toBe(3);
    } finally {
      await connection.close();
    }
  });
});
