/**
 * EVENT BUS on RabbitMQ (AMQP).
 *
 * RABBITMQ VOCABULARY
 *   exchange    - a "post office" that receives messages and routes them.
 *   queue       - a mailbox that STORES messages until a consumer takes them.
 *   binding     - a rule "copy messages with routing key X into queue Y".
 *   routing key - the address on the envelope; we use the event type.
 *
 * We use ONE "topic" exchange. Each service owns its own queue(s) and binds the
 * event types it cares about:
 *
 *   publisher ──> [exchange shopsphere.events] ──"payment.succeeded"──> order.payments queue
 *                                               └─"payment.*"────────> notification queue
 *
 * Each queue gets its OWN copy of a message, so several services can react to
 * the same event independently ("publish/subscribe").
 *
 * DELIVERY GUARANTEE: RabbitMQ is "AT-LEAST-ONCE". A consumer acknowledges (ack)
 * a message only AFTER processing it; if it crashes first, RabbitMQ redelivers.
 * So a message can arrive TWICE - every consumer must be IDEMPOTENT (see inbox).
 *
 * FAILED MESSAGES: a handler that keeps throwing would be redelivered forever (a
 * "poison message"). We retry a few times, then move it to a DEAD-LETTER QUEUE
 * (<queue>.dlq) where a human can inspect it in the RabbitMQ UI.
 */

import amqp, {
  type ChannelModel,
  type ConfirmChannel,
  type ConsumeMessage,
  type RecoveringChannelModel,
} from "amqplib";
import type { Logger } from "pino";
import type { DomainEvent } from "./events";

export const EVENTS_EXCHANGE = "shopsphere.events";
const DEAD_LETTER_EXCHANGE = "shopsphere.dlx";
const MAX_ATTEMPTS = 3;

export type EventHandler = (event: DomainEvent) => Promise<void>;

interface Subscription {
  queue: string;
  routingKeys: string[];
  handler: EventHandler;
}

export class EventBus {
  private connection: RecoveringChannelModel | null = null;
  private publishChannel: ConfirmChannel | null = null;
  private readonly subscriptions: Subscription[] = [];

  constructor(
    private readonly url: string,
    private readonly logger: Logger,
  ) {}

  /**
   * Registers a consumer. Call BEFORE start(): subscriptions are (re)created
   * every time the connection is (re)established.
   */
  subscribe(queue: string, routingKeys: string[], handler: EventHandler): void {
    this.subscriptions.push({ queue, routingKeys, handler });
  }

  /**
   * Connects WITH AUTOMATIC RECOVERY: if RabbitMQ restarts or the network drops,
   * amqplib reconnects with exponential backoff and runs `setup` again.
   * The service keeps running meanwhile - events wait safely in the outbox.
   */
  async start(): Promise<void> {
    this.connection = await amqp.connect(this.url, {
      recovery: {
        initialDelay: 500,
        maxDelay: 15_000,
        waitForConnect: false, // don't block startup if RabbitMQ isn't up yet
        setup: (model: ChannelModel) => this.setup(model),
      },
    });
    this.connection.on("connect", () => this.logger.info("connected to RabbitMQ"));
    this.connection.on("disconnect", (err: Error) => {
      this.publishChannel = null;
      this.logger.warn({ err: err.message }, "RabbitMQ disconnected - will reconnect");
    });
    this.connection.on("error", (err: Error) =>
      this.logger.error({ err: err.message }, "RabbitMQ error"),
    );
  }

  /** Declares exchanges/queues (idempotent "assert" calls) and starts consumers. */
  private async setup(model: ChannelModel): Promise<void> {
    // CONFIRM channel: RabbitMQ tells us when it has safely stored each message.
    const publishChannel = await model.createConfirmChannel();
    await publishChannel.assertExchange(EVENTS_EXCHANGE, "topic", { durable: true });
    await publishChannel.assertExchange(DEAD_LETTER_EXCHANGE, "direct", { durable: true });

    for (const sub of this.subscriptions) {
      const channel = await model.createChannel();
      // PREFETCH: at most 10 unacknowledged messages at a time per consumer,
      // so one slow consumer isn't flooded with the whole backlog.
      await channel.prefetch(10);

      await channel.assertQueue(`${sub.queue}.dlq`, { durable: true });
      await channel.bindQueue(`${sub.queue}.dlq`, DEAD_LETTER_EXCHANGE, sub.queue);
      // durable queue = survives a RabbitMQ restart. Rejected messages go to the DLX.
      await channel.assertQueue(sub.queue, {
        durable: true,
        deadLetterExchange: DEAD_LETTER_EXCHANGE,
        deadLetterRoutingKey: sub.queue,
      });
      for (const key of sub.routingKeys) {
        await channel.bindQueue(sub.queue, EVENTS_EXCHANGE, key);
      }

      await channel.consume(sub.queue, (msg) => {
        if (msg) void this.handleMessage(channel, sub, msg);
      });
      this.logger.info({ queue: sub.queue, routingKeys: sub.routingKeys }, "consuming events");
    }

    this.publishChannel = publishChannel;
  }

  private async handleMessage(
    channel: amqp.Channel,
    sub: Subscription,
    msg: ConsumeMessage,
  ): Promise<void> {
    let event: DomainEvent;
    try {
      event = JSON.parse(msg.content.toString()) as DomainEvent;
    } catch {
      this.logger.error({ queue: sub.queue }, "unparseable message - dead-lettering");
      channel.nack(msg, false, false); // requeue=false -> goes to the DLQ
      return;
    }

    try {
      await sub.handler(event);
      channel.ack(msg); // ONLY now does RabbitMQ delete the message
    } catch (err) {
      const attempts = Number(msg.properties.headers?.["x-attempts"] ?? 1);
      if (attempts < MAX_ATTEMPTS) {
        // Retry: put a copy back on the queue with attempts+1, ack the original.
        this.logger.warn(
          { err, eventId: event.id, type: event.type, attempts },
          "event handler failed - retrying",
        );
        channel.sendToQueue(sub.queue, msg.content, {
          ...msg.properties,
          headers: { ...msg.properties.headers, "x-attempts": attempts + 1 },
        });
        channel.ack(msg);
      } else {
        this.logger.error(
          { err, eventId: event.id, type: event.type, attempts },
          "event handler failed permanently - moved to dead-letter queue",
        );
        channel.nack(msg, false, false);
      }
    }
  }

  /**
   * Publishes an event and WAITS until RabbitMQ confirms it was stored.
   * Throws if we're disconnected - the outbox relay then retries later.
   */
  async publish(event: DomainEvent): Promise<void> {
    const channel = this.publishChannel;
    if (!channel) throw new Error("RabbitMQ not connected");

    channel.publish(EVENTS_EXCHANGE, event.type, Buffer.from(JSON.stringify(event)), {
      persistent: true, // write to disk, survive a broker restart
      contentType: "application/json",
      messageId: event.id,
      type: event.type,
      timestamp: Date.now(),
    });
    await channel.waitForConfirms();
  }

  /** True while we hold a working channel to RabbitMQ. */
  isConnected(): boolean {
    return this.publishChannel !== null;
  }

  /** For health checks: rejects while disconnected. */
  async healthCheck(): Promise<void> {
    if (!this.isConnected()) throw new Error("RabbitMQ not connected");
  }

  async close(): Promise<void> {
    await this.connection?.close().catch(() => undefined);
  }
}
