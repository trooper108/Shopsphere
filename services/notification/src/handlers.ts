/**
 * EVENT -> NOTIFICATION
 *
 * This service only LISTENS. The order and payment services don't know it exists -
 * that's the beauty of events: we added notifications without touching them.
 *
 * "Email" is simulated: we log what would be sent. Swapping in a real provider
 * (SendGrid, Amazon SES, Resend) would only change `sendEmail`.
 */

import type { DomainEvent, EventOf } from "@shopsphere/shared";
import { logger } from "./logger";
import { addNotificationOnce, type Notification } from "./store";

const money = (cents: number) =>
  (cents / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });
const shortId = (id: string) => `#${id.slice(0, 8)}`;

function sendEmail(userId: string, notification: Notification): void {
  logger.info(
    { to: `user:${userId}`, subject: notification.title, eventId: notification.id },
    `EMAIL (simulated): ${notification.message}`,
  );
}

/** Builds the notification for an event, or null if this event needs none. */
function describe(event: DomainEvent): { userId: string; notification: Notification } | null {
  const base = { id: event.id, type: event.type, createdAt: event.occurredAt };

  switch (event.type) {
    case "order.created": {
      const { data } = event as EventOf<"order.created">;
      return {
        userId: data.userId,
        notification: {
          ...base,
          orderId: data.orderId,
          title: "Order placed",
          message: `We received order ${shortId(data.orderId)} for ${money(data.totalCents)}. Complete the payment to confirm it.`,
        },
      };
    }
    case "payment.succeeded": {
      const { data } = event as EventOf<"payment.succeeded">;
      return {
        userId: data.userId,
        notification: {
          ...base,
          orderId: data.orderId,
          title: "Payment received",
          message: `Your payment of ${money(data.amountCents)} for order ${shortId(data.orderId)} was successful.`,
        },
      };
    }
    case "payment.failed": {
      const { data } = event as EventOf<"payment.failed">;
      return {
        userId: data.userId,
        notification: {
          ...base,
          orderId: data.orderId,
          title: "Payment failed",
          message: `Payment for order ${shortId(data.orderId)} failed: ${data.reason}. You can try again.`,
        },
      };
    }
    case "order.status_changed": {
      const { data } = event as EventOf<"order.status_changed">;
      const messages: Record<string, [string, string]> = {
        shipped: ["Order shipped", `Order ${shortId(data.orderId)} is on its way!`],
        delivered: ["Order delivered", `Order ${shortId(data.orderId)} has been delivered. Enjoy!`],
        cancelled: ["Order cancelled", `Order ${shortId(data.orderId)} has been cancelled.`],
      };
      const entry = messages[data.to];
      // "paid" is skipped: the customer already got "Payment received".
      if (!entry) return null;
      return {
        userId: data.userId,
        notification: { ...base, orderId: data.orderId, title: entry[0], message: entry[1] },
      };
    }
    default:
      return null;
  }
}

export async function handleEvent(event: DomainEvent): Promise<void> {
  const result = describe(event);
  if (!result) return;

  const isNew = await addNotificationOnce(result.userId, result.notification);
  if (!isNew) {
    logger.info({ eventId: event.id, type: event.type }, "duplicate event ignored");
    return;
  }
  sendEmail(result.userId, result.notification);
}
