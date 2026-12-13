/**
 * EVENT CONTRACT - the messages services send each other through RabbitMQ.
 *
 * SYNCHRONOUS (HTTP, Phase 5): "Product service, reserve this stock NOW and tell me
 * the result." The caller waits, and fails if the other service is down.
 *
 * ASYNCHRONOUS (events, Phase 6): "FYI: payment 123 succeeded." The publisher
 * doesn't know or care who listens. RabbitMQ stores the message until each
 * interested service processes it - even if that service is down right now.
 * Services become LOOSELY COUPLED: adding a new listener (e.g. an analytics
 * service) needs zero changes in the publisher.
 *
 * Events are named in the PAST TENSE (order.created, payment.succeeded): they
 * describe facts that already happened, not commands.
 */

import { randomUUID } from "node:crypto";

/** Every event travels inside this envelope. */
export interface DomainEvent<TType extends string = string, TData = unknown> {
  /** Unique id - consumers use it to detect DUPLICATE deliveries (idempotency). */
  id: string;
  /** Also the RabbitMQ routing key, e.g. "payment.succeeded". */
  type: TType;
  occurredAt: string;
  /** Which service published it. */
  source: string;
  data: TData;
}

export interface OrderItemRef {
  productId: string;
  quantity: number;
}

export interface EventPayloads {
  "order.created": {
    orderId: string;
    userId: string;
    totalCents: number;
    currency: string;
    items: OrderItemRef[];
  };
  "order.status_changed": {
    orderId: string;
    userId: string;
    from: string;
    to: string;
    /** Included so the product service can return stock on cancellation. */
    items: OrderItemRef[];
  };
  "payment.succeeded": {
    paymentId: string;
    orderId: string;
    userId: string;
    amountCents: number;
    currency: string;
  };
  "payment.failed": {
    paymentId: string;
    orderId: string;
    userId: string;
    amountCents: number;
    reason: string;
  };
}

export type EventType = keyof EventPayloads;
export type EventOf<T extends EventType> = DomainEvent<T, EventPayloads[T]>;

export function createEvent<T extends EventType>(
  type: T,
  source: string,
  data: EventPayloads[T],
): EventOf<T> {
  return { id: randomUUID(), type, occurredAt: new Date().toISOString(), source, data };
}
