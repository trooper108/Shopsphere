/**
 * EVENT -> NOTIFICATION TEXT (pure functions: no Redis, no I/O).
 *
 * Keeping this logic free of side effects makes it trivial to UNIT TEST:
 * give it an event, check the text that comes out.
 */

import type { DomainEvent, EventOf } from "@shopsphere/shared";
import type { Notification } from "./store";

export const money = (cents: number) =>
  (cents / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });
const shortId = (id: string) => `#${id.slice(0, 8)}`;

/** Builds the notification for an event, or null if this event needs none. */
export function describeEvent(
  event: DomainEvent,
): { userId: string; notification: Notification } | null {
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
