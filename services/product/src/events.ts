/**
 * EVENT HANDLERS of the product service.
 *
 * "order.status_changed" with to = "cancelled" -> give the order's stock back.
 *
 * Before Phase 6 the order service called our release endpoint directly, and if
 * that call failed the stock was simply lost. Now the event waits in RabbitMQ
 * (and is retried) until we successfully process it. Much more reliable.
 *
 * IDEMPOTENCY with MongoDB: we record each processed event id in a collection
 * whose _id is UNIQUE. Inserting a duplicate id fails with error 11000 - that's
 * our signal "already done, skip it". Without this, a redelivered cancellation
 * would return the stock TWICE (inventory inflation).
 */

import { Schema, model } from "mongoose";
import type { EventOf } from "@shopsphere/shared";
import { logger } from "./logger";
import { releaseStock } from "./services/stockService";

const processedEventSchema = new Schema({
  _id: { type: String, required: true }, // "<consumer>:<eventId>"
  processedAt: { type: Date, default: Date.now },
});
// TTL INDEX: MongoDB deletes these records automatically after 30 days, so the
// collection doesn't grow forever. (Redeliveries happen within minutes, not months.)
processedEventSchema.index({ processedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export const ProcessedEvent = model("ProcessedEvent", processedEventSchema);

const MONGO_DUPLICATE_KEY = 11000;

export async function handleOrderStatusChanged(
  event: EventOf<"order.status_changed">,
): Promise<void> {
  if (event.data.to !== "cancelled") return; // we only care about cancellations

  const markerId = `product.release-stock:${event.id}`;
  try {
    await ProcessedEvent.create({ _id: markerId });
  } catch (err) {
    if ((err as { code?: number }).code === MONGO_DUPLICATE_KEY) {
      logger.info({ eventId: event.id }, "duplicate cancellation event ignored");
      return;
    }
    throw err;
  }

  try {
    await releaseStock(event.data.items);
    logger.info({ orderId: event.data.orderId }, "stock returned for cancelled order");
  } catch (err) {
    // Remove the marker so the RETRY of this message can try again.
    await ProcessedEvent.deleteOne({ _id: markerId });
    throw err;
  }
}
